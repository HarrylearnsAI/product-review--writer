import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { streamGeminiText } from '../ai/gemini.js';
import { normalizeReviewLines } from '../ai/finalize.js';
import { buildPrompt, isTone, PROMPT_VERSION, TONES, type Tone } from '../ai/prompt.js';
import { config } from '../config.js';
import { getPool } from '../db/index.js';
import { AppError, badRequest, errorMessage, notFound } from '../lib/errors.js';
import { createHistoryEntry, failReviewJob } from '../lib/history.js';
import { sleep } from '../lib/limiter.js';
import { endSse, initSse, sendComment, sendEvent } from '../lib/sse.js';
import { loadProductById, loadReviewsByProduct } from '../scrapers/ingest.js';

export const reviewsRouter = Router();

const startBody = z.object({
  productId: z.coerce.number().int().positive(),
  tone: z.enum(TONES).optional().default('natural'),
  userNote: z.string().max(config.userNoteMaxLength, `Keep your note under ${config.userNoteMaxLength} characters.`).optional(),
});

reviewsRouter.post('/start', async (req, res) => {
  const parsed = startBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw badRequest('invalid_request', issue?.message ?? 'Invalid review request.');
  }
  const { productId, tone } = parsed.data;
  const userNote = parsed.data.userNote?.trim() ? parsed.data.userNote.trim() : null;

  const product = await loadProductById(productId);
  if (!product) throw notFound('product_not_found', 'Scrape a product before generating a review.');

  const jobId = crypto.randomUUID();
  await getPool().query(
    `INSERT INTO review_jobs (id, product_id, snapshot_id, tone, user_note, status)
     VALUES ($1, $2, $3, $4, $5, 'queued')`,
    [jobId, product.id, null, tone, userNote],
  );

  res.status(201).json({ jobId, productId: product.id, tone, userNote });
});

interface JobRow {
  id: string;
  product_id: string | number;
  snapshot_id: string | number | null;
  tone: string;
  user_note: string | null;
  status: string;
  history_id: string | number | null;
  error: string | null;
}

async function getMarketplaceName(code: string): Promise<string | null> {
  const res = await getPool().query('SELECT name FROM marketplaces WHERE code = $1', [code]);
  return res.rows[0]?.name ?? null;
}

function modelConfig() {
  return {
    temperature: config.geminiTemperature,
    maxOutputTokens: config.geminiMaxTokens,
    thinkingLevel: config.geminiThinkingLevel,
    topP: 0.95,
  };
}

reviewsRouter.get('/stream/:jobId', async (req, res) => {
  const jobId = String(req.params.jobId ?? '');
  const pool = getPool();
  const jobRes = await pool.query('SELECT * FROM review_jobs WHERE id = $1', [jobId]);
  const job = jobRes.rows[0] as JobRow | undefined;
  if (!job) throw notFound('review_job_not_found', 'Review job not found. Click Get Review again.');

  // Reconnect / refresh after completion: replay the saved review word-by-word.
  if (job.status === 'done' && job.history_id) {
    const histRes = await pool.query('SELECT * FROM review_history WHERE id = $1', [job.history_id]);
    const history = histRes.rows[0];
    if (history) {
      initSse(res);
      sendEvent(res, 'meta', {
        jobId,
        model: history.model,
        tone: history.tone,
        promptVersion: history.prompt_version,
        replay: true,
        ...modelConfig(),
      });
      const words = String(history.review_text).match(/\S+\s*/g) ?? [];
      let closed = false;
      res.on('close', () => {
        closed = true;
      });
      for (const word of words) {
        if (closed || res.destroyed) return;
        sendEvent(res, 'token', { t: word });
        await sleep(18);
      }
      sendEvent(res, 'done', {
        historyId: Number(history.id),
        reviewText: history.review_text,
        lineCount: Number(history.line_count),
        tone: history.tone,
        userNote: history.user_note ?? null,
        model: history.model,
        usage: history.usage ?? {},
        createdAt: new Date(history.created_at).toISOString(),
        isFavorite: Boolean(history.is_favorite),
        replayed: true,
      });
      endSse(res);
      return;
    }
  }

  // Atomically claim the job for streaming.
  const claim = await pool.query(
    `UPDATE review_jobs SET status = 'streaming', error = NULL WHERE id = $1 AND status IN ('queued', 'failed') RETURNING id`,
    [jobId],
  );
  if (!claim.rowCount) {
    throw new AppError(409, 'already_streaming', 'This review is already being generated. Wait for it to finish or start a new one.');
  }

  const product = await loadProductById(Number(job.product_id));
  if (!product) {
    await failReviewJob(jobId, 'Product not found.');
    throw notFound('product_not_found', 'Product not found. Scrape it again.');
  }

  const tone: Tone = isTone(job.tone) ? job.tone : 'natural';
  const reviews = await loadReviewsByProduct(product.id);
  const marketplaceName = await getMarketplaceName(product.marketplace);
  const prompt = buildPrompt({ product, reviews, tone, userNote: job.user_note, marketplaceName });

  // From here on, errors are delivered over SSE.
  res.on('error', () => {});
  initSse(res);

  const abort = new AbortController();
  let finished = false;
  let clientClosed = false;
  res.on('close', () => {
    if (!finished) {
      clientClosed = true;
      abort.abort();
    }
  });

  const heartbeat = setInterval(() => sendComment(res, 'keep-alive'), 15_000);

  sendEvent(res, 'meta', {
    jobId,
    model: config.geminiModel,
    tone,
    promptVersion: PROMPT_VERSION,
    userNote: job.user_note,
    ...modelConfig(),
  });

  try {
    const result = await streamGeminiText({
      system: prompt.system,
      user: prompt.user,
      signal: abort.signal,
      onWord: (chunk) => sendEvent(res, 'token', { t: chunk }),
    });

    const final = normalizeReviewLines(result.text);
    if (!final.text) {
      throw new AppError(502, 'gemini_empty', 'Gemini returned an empty review. Please try again.');
    }

    const item = await createHistoryEntry({
      jobId,
      productId: product.id,
      snapshotId: job.snapshot_id !== null ? Number(job.snapshot_id) : null,
      url: product.url,
      marketplaceCode: product.marketplace,
      productName: product.name,
      productImage: product.images[0] ?? null,
      priceAmount: product.price,
      currency: product.currency,
      reviewText: final.text,
      lineCount: final.lineCount,
      tone,
      userNote: job.user_note,
      model: result.model,
      modelConfig: modelConfig(),
      promptVersion: PROMPT_VERSION,
      usage: { ...result.usage, finishReason: result.finishReason ?? 'STOP' },
    });

    finished = true;
    sendEvent(res, 'done', {
      historyId: item.id,
      reviewText: final.text,
      lineCount: final.lineCount,
      tone,
      userNote: item.userNote,
      model: result.model,
      usage: result.usage,
      finishReason: result.finishReason,
      promptVersion: PROMPT_VERSION,
      createdAt: item.createdAt,
      replayed: false,
    });
    endSse(res);
  } catch (err) {
    if (finished) return;
    finished = true;
    const message = errorMessage(err);
    if (clientClosed || (err instanceof AppError && err.code === 'client_closed')) {
      // Client stopped the stream: no history entry is saved.
      await failReviewJob(jobId, 'Cancelled by client before completion.');
    } else {
      sendEvent(res, 'error', {
        code: err instanceof AppError ? err.code : 'generation_failed',
        message: message || 'Review generation failed. Please try again.',
      });
      await failReviewJob(jobId, message);
      endSse(res);
    }
  } finally {
    clearInterval(heartbeat);
  }
});

import { config } from '../config.js';
import { AppError } from '../lib/errors.js';

export interface GeminiUsage {
  promptTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  thoughtsTokens?: number | null;
}

export interface GeminiStreamParams {
  system: string;
  user: string;
  signal?: AbortSignal;
  /** Called with whitespace-terminated word chunks as they arrive. */
  onWord: (chunk: string) => void;
}

export interface GeminiStreamResult {
  text: string;
  usage: GeminiUsage;
  finishReason: string | null;
  model: string;
}

function extractGeminiError(body: string): string {
  try {
    const parsed = JSON.parse(body) as any;
    const message = parsed?.error?.message ?? parsed?.message;
    if (message) return String(message).slice(0, 300);
  } catch {
    /* plain text */
  }
  return body.replace(/\s+/g, ' ').trim().slice(0, 300) || 'unknown error';
}

function toInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Streams text from Gemini's streamGenerateContent (SSE) endpoint.
 * - Keys stay on the server (sent via x-goog-api-key header, never in URLs).
 * - Thinking parts and empty parts (e.g. thoughtSignature-only chunks) are skipped.
 * - Emits complete words so the browser can render text word-by-word.
 */
export async function streamGeminiText(params: GeminiStreamParams): Promise<GeminiStreamResult> {
  if (!config.geminiApiKey) {
    throw new AppError(503, 'gemini_not_configured', 'GEMINI_API_KEY is not configured on the server.');
  }

  const model = `models/${config.geminiModel.replace(/^models\//, '')}`;
  const url = `https://generativelanguage.googleapis.com/v1beta/${model}:streamGenerateContent?alt=sse`;

  const body = {
    systemInstruction: { parts: [{ text: params.system }] },
    contents: [{ role: 'user', parts: [{ text: params.user }] }],
    generationConfig: {
      temperature: config.geminiTemperature,
      maxOutputTokens: config.geminiMaxTokens,
      topP: 0.95,
      // thinkingBudget is rejected by gemini-3.5-flash-lite; thinkingLevel is the supported knob.
      thinkingConfig: { thinkingLevel: config.geminiThinkingLevel },
    },
  };

  const timeout = AbortSignal.timeout(60_000);
  const signal = params.signal ? AbortSignal.any([timeout, params.signal]) : timeout;

  const requestInit: RequestInit = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': config.geminiApiKey,
    },
    body: JSON.stringify(body),
    signal,
  };

  // Transient capacity errors (common on "high demand" spikes) are retried with
  // a short backoff. Retries only happen before any token has been streamed.
  const MAX_ATTEMPTS = 3;
  const RETRYABLE = new Set([429, 500, 502, 503, 504]);
  let res: Response | null = null;
  let errorBody = '';
  let errorStatus = 0;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      res = await fetch(url, requestInit);
    } catch (err) {
      const name = (err as Error)?.name;
      if (params.signal?.aborted) throw new AppError(499, 'client_closed', 'Generation cancelled.');
      if (name === 'TimeoutError') throw new AppError(504, 'gemini_timeout', 'Gemini did not respond in time.');
      if (name === 'AbortError') throw new AppError(504, 'gemini_timeout', 'Gemini request timed out.');
      throw new AppError(502, 'gemini_unreachable', `Could not reach Gemini: ${(err as Error)?.message ?? 'network error'}`);
    }

    if (res.ok && res.body) break;

    errorStatus = res.status;
    errorBody = await res.text().catch(() => '');
    if (!RETRYABLE.has(errorStatus) || attempt === MAX_ATTEMPTS) break;
    await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
    if (params.signal?.aborted) throw new AppError(499, 'client_closed', 'Generation cancelled.');
    res = null;
  }

  if (!res || !res.ok || !res.body) {
    const detail = extractGeminiError(errorBody);
    if (errorStatus === 401 || errorStatus === 403) {
      throw new AppError(502, 'gemini_auth_failed', `Gemini rejected the API key (HTTP ${errorStatus}): ${detail}`);
    }
    if (errorStatus === 429) {
      throw new AppError(429, 'gemini_rate_limited', 'Gemini rate limit reached. Please try again in a moment.');
    }
    if (errorStatus === 503) {
      throw new AppError(503, 'gemini_overloaded', `Gemini is busy right now (high demand): ${detail}`);
    }
    throw new AppError(502, 'gemini_error', `Gemini error (HTTP ${errorStatus || 'unknown'}): ${detail}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let finishReason: string | null = null;
  let modelVersion = config.geminiModel;
  let usage: GeminiUsage = { promptTokens: null, outputTokens: null, totalTokens: null };
  let pending = '';
  let started = false;

  const flushWords = (final: boolean) => {
    if (!pending) return;
    if (final) {
      let chunk = pending;
      if (!started) {
        chunk = chunk.replace(/^\s+/, '');
        if (chunk) started = true;
      }
      if (chunk) params.onWord(chunk);
      pending = '';
      return;
    }
    // Find the last whitespace run so only complete words are emitted.
    let cut = -1;
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      if (/\s/.test(pending[i])) {
        cut = i;
        break;
      }
    }
    if (cut < 0) return;
    let chunk = pending.slice(0, cut + 1);
    pending = pending.slice(cut + 1);
    if (!started) {
      chunk = chunk.replace(/^\s+/, '');
      if (!chunk) return;
      started = true;
    }
    params.onWord(chunk);
  };

  const handleFrame = (frame: string, emit: boolean) => {
    const dataLines = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart());
    if (!dataLines.length) return;
    const payload = dataLines.join('\n').trim();
    if (!payload || payload === '[DONE]') return;

    let parsed: any;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return; // ignore partial/malformed frames
    }

    if (parsed?.modelVersion) modelVersion = String(parsed.modelVersion);
    if (parsed?.promptFeedback?.blockReason && !parsed?.candidates?.length) {
      throw new AppError(502, 'gemini_blocked', `Gemini blocked the request (${parsed.promptFeedback.blockReason}).`);
    }
    const candidate = parsed?.candidates?.[0];
    if (!candidate) return;
    if (candidate.finishReason) finishReason = String(candidate.finishReason);

    const parts = candidate?.content?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (!part || part.thought === true) continue;
        const text = typeof part.text === 'string' ? part.text : '';
        if (!text) continue;
        fullText += text;
        pending += text;
        if (emit) flushWords(false);
      }
    }

    const meta = parsed?.usageMetadata;
    if (meta) {
      usage = {
        promptTokens: toInt(meta.promptTokenCount),
        outputTokens: toInt(meta.candidatesTokenCount),
        totalTokens: toInt(meta.totalTokenCount),
        thoughtsTokens: toInt(meta.thoughtsTokenCount),
      };
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        handleFrame(frame, true);
        boundary = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleFrame(buffer.replace(/\r\n/g, '\n'), true);
    flushWords(true);
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (params.signal?.aborted) throw new AppError(499, 'client_closed', 'Generation cancelled.');
    const name = (err as Error)?.name;
    if (name === 'AbortError' || name === 'TimeoutError') {
      throw new AppError(504, 'gemini_timeout', 'Gemini stream timed out.');
    }
    throw new AppError(502, 'gemini_stream_error', `Gemini stream failed: ${(err as Error)?.message ?? 'unknown error'}`);
  } finally {
    reader.releaseLock?.();
  }

  if (finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT') {
    if (!fullText.trim()) {
      throw new AppError(502, 'gemini_blocked', `Gemini stopped the response (${finishReason}).`);
    }
  }
  if (!fullText.trim()) {
    throw new AppError(502, 'gemini_empty', 'Gemini returned an empty response. Please try again.');
  }

  return { text: fullText, usage, finishReason, model: modelVersion };
}

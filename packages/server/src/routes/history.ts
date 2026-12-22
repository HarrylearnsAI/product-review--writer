import { Router } from 'express';
import { z } from 'zod';
import { getPool } from '../db/index.js';
import { badRequest, notFound } from '../lib/errors.js';
import {
  deleteHistoryItem,
  getHistoryItem,
  listHistory,
  setHistoryFavorite,
} from '../lib/history.js';
import { loadProductById, loadReviewsByProduct } from '../scrapers/ingest.js';

export const historyRouter = Router();

historyRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 200) : undefined;
  const favRaw = typeof req.query.favorite === 'string' ? req.query.favorite.toLowerCase() : '';
  const favorite = favRaw === '1' || favRaw === 'true' ? true : favRaw === '0' || favRaw === 'false' ? false : undefined;
  const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 30;
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, limitRaw)) : 30;
  const cursorRaw = typeof req.query.cursor === 'string' ? Number.parseInt(req.query.cursor, 10) : null;
  const cursor = cursorRaw !== null && Number.isFinite(cursorRaw) && cursorRaw > 0 ? cursorRaw : null;

  const result = await listHistory({ q, favorite, limit, cursor });
  res.json(result);
});

historyRouter.get('/:id', async (req, res) => {
  const id = Number.parseInt(String(req.params.id), 10);
  if (!Number.isFinite(id) || id <= 0) throw badRequest('invalid_id', 'Invalid history id.');
  const item = await getHistoryItem(id);
  if (!item) throw notFound('history_not_found', 'That review is no longer in your history.');

  const rowRes = await getPool().query(
    'SELECT model_config, prompt_version, usage FROM review_history WHERE id = $1',
    [id],
  );
  const meta = rowRes.rows[0] ?? {};

  const product = item.productId ? await loadProductById(item.productId) : null;
  const existingReviews = item.productId ? await loadReviewsByProduct(item.productId) : [];

  res.json({
    item,
    product,
    existingReviews,
    meta: {
      modelConfig: meta.model_config ?? {},
      promptVersion: meta.prompt_version ?? null,
      usage: meta.usage ?? {},
    },
  });
});

const patchBody = z.object({
  isFavorite: z.boolean(),
});

historyRouter.patch('/:id', async (req, res) => {
  const id = Number.parseInt(String(req.params.id), 10);
  if (!Number.isFinite(id) || id <= 0) throw badRequest('invalid_id', 'Invalid history id.');
  const parsed = patchBody.safeParse(req.body ?? {});
  if (!parsed.success) throw badRequest('invalid_request', 'Send { "isFavorite": true | false }.');
  const item = await setHistoryFavorite(id, parsed.data.isFavorite);
  if (!item) throw notFound('history_not_found', 'That review is no longer in your history.');
  res.json({ item });
});

historyRouter.delete('/:id', async (req, res) => {
  const id = Number.parseInt(String(req.params.id), 10);
  if (!Number.isFinite(id) || id <= 0) throw badRequest('invalid_id', 'Invalid history id.');
  const deleted = await deleteHistoryItem(id);
  if (!deleted) throw notFound('history_not_found', 'That review is no longer in your history.');
  res.status(204).end();
});

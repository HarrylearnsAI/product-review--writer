import { Router } from 'express';
import { z } from 'zod';
import { getPool } from '../db/index.js';
import { badRequest, notFound } from '../lib/errors.js';
import { ingestProductUrl } from '../scrapers/ingest.js';

export const scrapeRouter = Router();

const scrapeBody = z.object({
  url: z.string().trim().min(3, 'Paste a product link first.').max(2048),
});

scrapeRouter.post('/', async (req, res) => {
  const parsed = scrapeBody.safeParse(req.body);
  if (!parsed.success) {
    throw badRequest('invalid_url', 'Paste a product link first.');
  }
  const result = await ingestProductUrl(parsed.data.url);
  res.json(result);
});

scrapeRouter.get('/jobs/:id', async (req, res) => {
  const id = String(req.params.id ?? '');
  if (!/^[0-9a-f-]{16,64}$/i.test(id)) throw badRequest('invalid_job_id', 'Invalid job id.');
  const result = await getPool().query(
    `SELECT id, url, canonical_url, marketplace_code, status, cached, snapshot_id, product_id,
            error_code, error, created_at, finished_at
       FROM scrape_jobs WHERE id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw notFound('job_not_found', 'Scrape job not found.');
  res.json({
    job: {
      id: row.id,
      url: row.url,
      canonicalUrl: row.canonical_url,
      marketplace: row.marketplace_code,
      status: row.status,
      cached: row.cached,
      snapshotId: row.snapshot_id !== null ? Number(row.snapshot_id) : null,
      productId: row.product_id !== null ? Number(row.product_id) : null,
      errorCode: row.error_code,
      error: row.error,
      createdAt: row.created_at,
      finishedAt: row.finished_at,
    },
  });
});

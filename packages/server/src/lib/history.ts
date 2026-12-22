import { getPool } from '../db/index.js';

export interface HistoryItemDto {
  id: number;
  productId: number | null;
  snapshotId: number | null;
  jobId: string | null;
  url: string;
  marketplace: string | null;
  productName: string;
  productImage: string | null;
  priceAmount: number | null;
  currency: string | null;
  reviewText: string;
  lineCount: number;
  tone: string;
  userNote: string | null;
  model: string;
  isFavorite: boolean;
  createdAt: string;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function rowToHistoryItem(row: any): HistoryItemDto {
  return {
    id: Number(row.id),
    productId: row.product_id !== null && row.product_id !== undefined ? Number(row.product_id) : null,
    snapshotId: row.snapshot_id !== null && row.snapshot_id !== undefined ? Number(row.snapshot_id) : null,
    jobId: row.job_id ?? null,
    url: String(row.url),
    marketplace: row.marketplace_code ?? null,
    productName: String(row.product_name),
    productImage: row.product_image ?? null,
    priceAmount: num(row.price_amount),
    currency: row.currency ?? null,
    reviewText: String(row.review_text),
    lineCount: Number(row.line_count ?? 0),
    tone: String(row.tone ?? 'natural'),
    userNote: row.user_note ?? null,
    model: String(row.model ?? ''),
    isFavorite: Boolean(row.is_favorite),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export interface CreateHistoryInput {
  jobId: string;
  productId: number;
  snapshotId: number | null;
  url: string;
  marketplaceCode: string;
  productName: string;
  productImage: string | null;
  priceAmount: number | null;
  currency: string | null;
  reviewText: string;
  lineCount: number;
  tone: string;
  userNote: string | null;
  model: string;
  modelConfig: Record<string, unknown>;
  promptVersion: string;
  usage: Record<string, unknown>;
}

/** Persists the final review and marks the review job done, in one transaction. */
export async function createHistoryEntry(input: CreateHistoryInput): Promise<HistoryItemDto> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO review_history
         (product_id, snapshot_id, job_id, url, marketplace_code, product_name, product_image,
          price_amount, currency, review_text, line_count, tone, user_note, model, model_config, prompt_version, usage)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17::jsonb)
       RETURNING *`,
      [
        input.productId,
        input.snapshotId,
        input.jobId,
        input.url,
        input.marketplaceCode,
        input.productName,
        input.productImage,
        input.priceAmount,
        input.currency,
        input.reviewText,
        input.lineCount,
        input.tone,
        input.userNote,
        input.model,
        JSON.stringify(input.modelConfig),
        input.promptVersion,
        JSON.stringify(input.usage),
      ],
    );
    const historyId = Number(inserted.rows[0].id);
    await client.query(
      `UPDATE review_jobs SET status = 'done', history_id = $2, error = NULL, finished_at = now() WHERE id = $1`,
      [input.jobId, historyId],
    );
    await client.query('COMMIT');
    return rowToHistoryItem(inserted.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function failReviewJob(jobId: string, message: string): Promise<void> {
  await getPool()
    .query(`UPDATE review_jobs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1 AND status <> 'done'`, [
      jobId,
      message.slice(0, 1000),
    ])
    .catch(() => {});
}

export interface ListHistoryOptions {
  q?: string;
  favorite?: boolean;
  limit: number;
  cursor?: number | null;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function listHistory(options: ListHistoryOptions): Promise<{ items: HistoryItemDto[]; nextCursor: number | null; total: number }> {
  const pool = getPool();
  const pattern = options.q?.trim() ? `%${escapeLike(options.q.trim())}%` : null;
  const favorite = options.favorite === undefined ? null : options.favorite;

  const filterSql = `
    WHERE ($1::text IS NULL OR (
            product_name ILIKE $1
         OR review_text ILIKE $1
         OR COALESCE(user_note, '') ILIKE $1
         OR url ILIKE $1))
      AND ($2::boolean IS NULL OR is_favorite = $2)
  `;

  const totalRes = await pool.query(`SELECT COUNT(*)::int AS total FROM review_history ${filterSql}`, [pattern, favorite]);

  const rows = await pool.query(
    `SELECT * FROM review_history
     ${filterSql}
       AND ($3::bigint IS NULL OR id < $3)
     ORDER BY created_at DESC, id DESC
     LIMIT $4`,
    [pattern, favorite, options.cursor ?? null, options.limit],
  );

  const items = rows.rows.map(rowToHistoryItem);
  const nextCursor = rows.rows.length === options.limit ? Number(rows.rows[rows.rows.length - 1].id) : null;
  return { items, nextCursor, total: totalRes.rows[0].total };
}

export async function getHistoryItem(id: number): Promise<HistoryItemDto | null> {
  const res = await getPool().query('SELECT * FROM review_history WHERE id = $1', [id]);
  return res.rows[0] ? rowToHistoryItem(res.rows[0]) : null;
}

export async function setHistoryFavorite(id: number, isFavorite: boolean): Promise<HistoryItemDto | null> {
  const res = await getPool().query('UPDATE review_history SET is_favorite = $2 WHERE id = $1 RETURNING *', [id, isFavorite]);
  return res.rows[0] ? rowToHistoryItem(res.rows[0]) : null;
}

export async function deleteHistoryItem(id: number): Promise<boolean> {
  const res = await getPool().query('DELETE FROM review_history WHERE id = $1 RETURNING id', [id]);
  return Boolean(res.rowCount);
}

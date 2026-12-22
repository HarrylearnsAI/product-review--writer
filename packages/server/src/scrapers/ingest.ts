import crypto from 'node:crypto';
import { config } from '../config.js';
import { getPool } from '../db/index.js';
import { AppError, errorMessage, upstream } from '../lib/errors.js';
import { SingleFlight } from '../lib/limiter.js';
import { cleanText, firstString, isRecord } from '../lib/normalize.js';
import { flipkartSkuFromUrl, parseProductUrl, type MarketplaceCode, type UrlInfo } from '../lib/url.js';
import { runBrightDataDataset } from './brightdata.js';
import { DATASETS } from './datasets.js';
import { REFERENCE_EXTRACTOR_VERSION } from './github-pinned/reference-extractor.js';
import {
  extractReviews,
  flipkartEmbeddedReviews,
  normalizeAmazonProduct,
  normalizeFlipkartProduct,
  normalizeGenericPage,
} from './normalizers.js';
import type { ScrapeOutcome, ScrapedReview } from './types.js';

export interface ProductDto {
  id: number;
  marketplace: string;
  externalId: string;
  name: string;
  description: string | null;
  price: number | null;
  currency: string;
  images: string[];
  brand: string | null;
  seller: string | null;
  availability: string | null;
  rating: number | null;
  ratingCount: number | null;
  category: string | null;
  features: string[];
  url: string;
}

export interface ExistingReviewDto {
  id: number;
  author: string | null;
  rating: number | null;
  title: string | null;
  text: string;
  date: string | null;
  verified: boolean | null;
}

export interface IngestResult {
  product: ProductDto;
  existingReviews: ExistingReviewDto[];
  snapshotId: number;
  adapter: string;
  cached: boolean;
  jobId: string;
  scrapedAt: string;
  warnings: string[];
}

const flight = new SingleFlight<Omit<IngestResult, 'jobId'>>();

function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function rowToProduct(row: any): ProductDto {
  return {
    id: Number(row.id),
    marketplace: String(row.marketplace_code),
    externalId: String(row.external_id),
    name: String(row.name),
    description: row.description ?? null,
    price: numOrNull(row.price_amount),
    currency: String(row.currency ?? 'INR'),
    images: Array.isArray(row.image_urls) ? row.image_urls : [],
    brand: row.brand ?? null,
    seller: row.seller ?? null,
    availability: row.availability ?? null,
    rating: numOrNull(row.rating),
    ratingCount: numOrNull(row.rating_count),
    category: row.category ?? null,
    features: Array.isArray(row.features) ? row.features : [],
    url: String(row.url),
  };
}

function rowToReview(row: any): ExistingReviewDto {
  return {
    id: Number(row.id),
    author: row.author ?? null,
    rating: numOrNull(row.rating),
    title: row.title ?? null,
    text: String(row.text),
    date: row.reviewed_at ?? null,
    verified: typeof row.verified === 'boolean' ? row.verified : null,
  };
}

export async function loadProductById(productId: number): Promise<ProductDto | null> {
  const pool = getPool();
  const res = await pool.query(
    `SELECT p.*, o.price_amount, o.seller, o.availability
       FROM products p
       LEFT JOIN LATERAL (
         SELECT price_amount, seller, availability
           FROM offers
          WHERE product_id = p.id
          ORDER BY scraped_at DESC, id DESC
          LIMIT 1
       ) o ON true
      WHERE p.id = $1`,
    [productId],
  );
  return res.rows[0] ? rowToProduct(res.rows[0]) : null;
}

export async function loadReviewsByProduct(productId: number, limit = config.maxReviewsStored): Promise<ExistingReviewDto[]> {
  const pool = getPool();
  const res = await pool.query(
    `SELECT id, author, rating, title, text, reviewed_at, verified
       FROM existing_reviews
      WHERE product_id = $1
      ORDER BY id
      LIMIT $2`,
    [productId, limit],
  );
  return res.rows.map(rowToReview);
}

function mergeReviews(primary: ScrapedReview[], secondary: ScrapedReview[], limit: number): ScrapedReview[] {
  const seen = new Set<string>();
  const out: ScrapedReview[] = [];
  for (const review of [...primary, ...secondary]) {
    const key = review.text.toLowerCase().replace(/\s+/g, ' ').slice(0, 140);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(review);
    if (out.length >= limit) break;
  }
  return out;
}

/** Real buyer quotes embedded in the Amazon product payload (used when the reviews dataset is slow/blocked). */
function amazonEmbeddedReviews(record: Record<string, any>): ScrapedReview[] {
  const candidates: Array<Record<string, any>> = [];
  if (Array.isArray(record.customers_say_topics)) {
    for (const topic of record.customers_say_topics) {
      if (!isRecord(topic)) continue;
      const topicName = cleanText(topic.topic ?? '');
      if (!Array.isArray(topic.example_quotes)) continue;
      for (const quote of topic.example_quotes) {
        const text = typeof quote === 'string' ? quote : isRecord(quote) ? (quote.text ?? quote.quote ?? '') : '';
        if (cleanText(text)) candidates.push({ review_text: text, review_header: topicName || undefined });
      }
    }
  }
  if (typeof record.top_review === 'string' && cleanText(record.top_review)) {
    candidates.unshift({ review_text: record.top_review, review_header: 'Top buyer review' });
  }
  return extractReviews(candidates, 'amazon-buyer-quotes');
}

async function runAmazon(info: UrlInfo, signal?: AbortSignal): Promise<ScrapeOutcome> {
  const warnings: string[] = [];
  const raw: Record<string, unknown> = {};

  const productRes = await runBrightDataDataset(DATASETS.amazonProducts, [{ url: info.rawUrl }], 'Amazon product', { signal });
  raw.product = productRes.raw;
  const productRec = productRes.records.find((r) => isRecord(r) && (r.title || r.title_clean || r.asin));
  if (!productRec) {
    throw upstream(502, 'empty_product_result', 'Bright Data returned no product data for this Amazon link.');
  }

  const product = normalizeAmazonProduct(productRec, info);
  if (!product.name) {
    throw upstream(502, 'incomplete_product', 'The Amazon listing did not include a product title.');
  }

  // Real buyer quotes embedded in the product payload (customers_say topics / top review)
  // are fast and reliable. Use them first; only pay for the slower reviews dataset when
  // the listing has too few of them.
  const embedded = amazonEmbeddedReviews(productRec);
  let reviews: ScrapedReview[] = embedded;
  if (embedded.length >= 4) {
    raw.reviews_source = 'embedded-product-quotes';
    raw.embedded_review_quotes = embedded.length;
  } else {
    try {
      const reviewsRes = await runBrightDataDataset(
        DATASETS.amazonReviews,
        [{ url: info.rawUrl, max_reviews: 12 }],
        'Amazon reviews',
        { signal, syncTimeoutMs: config.reviewsSyncTimeoutMs, pollTimeoutMs: config.reviewsPollTimeoutMs },
      );
      raw.reviews = reviewsRes.raw;
      raw.reviews_source = 'reviews-dataset';
      const fetched = extractReviews(reviewsRes.records, 'amazon');
      raw.embedded_review_quotes = embedded.length;
      reviews = mergeReviews(fetched, embedded, config.maxReviewsStored);
    } catch (err) {
      if (err instanceof AppError && err.code === 'client_closed') throw err;
      warnings.push(`Buyer reviews dataset unavailable (${errorMessage(err)}); using buyer quotes from the product listing.`);
      raw.reviews_error = errorMessage(err);
      raw.reviews_source = 'embedded-product-quotes';
      raw.embedded_review_quotes = embedded.length;
    }
  }

  return {
    product,
    reviews: reviews.slice(0, config.maxReviewsStored),
    adapter: 'brightdata:amazon',
    datasetIds: { products: DATASETS.amazonProducts, reviews: DATASETS.amazonReviews },
    raw,
    warnings,
  };
}

async function runFlipkart(info: UrlInfo, signal?: AbortSignal): Promise<ScrapeOutcome> {
  const warnings: string[] = [];
  const raw: Record<string, unknown> = {};

  const productRes = await runBrightDataDataset(DATASETS.flipkartProducts, [{ url: info.rawUrl }], 'Flipkart product', { signal });
  raw.product = productRes.raw;
  const productRec = productRes.records.find((r) => isRecord(r) && (r.title || r.item_id));
  if (!productRec) {
    throw upstream(502, 'empty_product_result', 'Bright Data returned no product data for this Flipkart link.');
  }

  const product = normalizeFlipkartProduct(productRec, info);
  if (!product.name) {
    throw upstream(502, 'incomplete_product', 'The Flipkart listing did not include a product title.');
  }

  let reviews = flipkartEmbeddedReviews(productRec);
  const sku = firstString(productRec.item_id, productRec.variant_id, flipkartSkuFromUrl(info.rawUrl), info.externalId);
  if (sku) {
    try {
      const reviewsRes = await runBrightDataDataset(
        DATASETS.flipkartReviews,
        [{ url: info.rawUrl, sku, pid: info.externalId }],
        'Flipkart reviews',
        { signal, syncTimeoutMs: config.reviewsSyncTimeoutMs, pollTimeoutMs: config.reviewsPollTimeoutMs },
      );
      raw.reviews = reviewsRes.raw;
      reviews = mergeReviews(extractReviews(reviewsRes.records, 'flipkart'), reviews, config.maxReviewsStored);
    } catch (err) {
      if (err instanceof AppError && err.code === 'client_closed') throw err;
      warnings.push(`Buyer reviews dataset unavailable: ${errorMessage(err)}`);
      raw.reviews_error = errorMessage(err);
    }
  } else {
    warnings.push('No Flipkart SKU found for this link; reviews were taken from the product listing only.');
  }

  return {
    product,
    reviews: reviews.slice(0, config.maxReviewsStored),
    adapter: 'brightdata:flipkart',
    datasetIds: { products: DATASETS.flipkartProducts, reviews: DATASETS.flipkartReviews },
    raw,
    warnings,
  };
}

async function runGeneric(info: UrlInfo, signal?: AbortSignal): Promise<ScrapeOutcome> {
  const fetchRes = await runBrightDataDataset(DATASETS.fetchPage, [{ url: info.rawUrl }], 'product page', { signal });
  const record = fetchRes.records.find((r) => isRecord(r) && (r.page_html || r.markdown || r.ld_json || r.html2text));
  if (!record) {
    throw upstream(502, 'empty_page_result', 'Bright Data could not fetch this product page.');
  }

  const { product, reviews } = normalizeGenericPage(record, info);
  if (!product.name && product.price === null && !product.description) {
    throw new AppError(
      422,
      'unparseable_page',
      "The page was fetched but no product details could be extracted. The store may render everything with JavaScript or block automated access.",
    );
  }
  if (!product.name) {
    product.name = firstString(record.page_title, `Product ${info.externalId}`) ?? 'Product';
  }

  return {
    product,
    reviews: reviews.slice(0, config.maxReviewsStored),
    adapter: `brightdata:fetch+${REFERENCE_EXTRACTOR_VERSION}`,
    datasetIds: { page: DATASETS.fetchPage },
    raw: fetchRes.raw,
    warnings: [],
  };
}

/** Primary dataset adapter first; if it fails for a non-auth/non-rate-limit reason, fall back to the generic Fetch API adapter. */
async function runWithFallback(
  primary: (info: UrlInfo, signal?: AbortSignal) => Promise<ScrapeOutcome>,
  info: UrlInfo,
  signal?: AbortSignal,
): Promise<ScrapeOutcome> {
  try {
    return await primary(info, signal);
  } catch (err) {
    const passThrough = new Set([
      'client_closed',
      'brightdata_auth_failed',
      'brightdata_not_configured',
      'brightdata_rate_limited',
    ]);
    if (err instanceof AppError && passThrough.has(err.code)) throw err;

    const primaryMessage = errorMessage(err);
    try {
      const fallback = await runGeneric(info, signal);
      fallback.warnings.push(`Primary adapter failed (${primaryMessage}); used the generic page fallback instead.`);
      return fallback;
    } catch (fallbackErr) {
      if (fallbackErr instanceof AppError && fallbackErr.code === 'client_closed') throw fallbackErr;
      throw new AppError(
        err instanceof AppError ? err.statusCode : 502,
        err instanceof AppError ? err.code : 'scrape_failed',
        `${primaryMessage} Fallback also failed: ${errorMessage(fallbackErr)}`,
      );
    }
  }
}

async function findCached(info: UrlInfo): Promise<Omit<IngestResult, 'jobId'> | null> {
  const pool = getPool();
  const res = await pool.query(
    `SELECT s.id AS snapshot_id, s.adapter, s.created_at AS scraped_at, p.id AS product_id
       FROM scraper_snapshots s
       JOIN products p ON p.latest_snapshot_id = s.id
      WHERE s.url_hash = $1
        AND s.status = 'ok'
        AND s.expires_at > now()
      ORDER BY s.created_at DESC
      LIMIT 1`,
    [info.urlHash],
  );
  const row = res.rows[0];
  if (!row) return null;

  const product = await loadProductById(Number(row.product_id));
  if (!product) return null;
  const existingReviews = await loadReviewsByProduct(product.id);
  return {
    product,
    existingReviews,
    snapshotId: Number(row.snapshot_id),
    adapter: String(row.adapter),
    cached: true,
    scrapedAt: new Date(row.scraped_at).toISOString(),
    warnings: [],
  };
}

async function persistOutcome(
  info: UrlInfo,
  outcome: ScrapeOutcome,
  jobId: string,
  durationMs: number,
): Promise<Omit<IngestResult, 'jobId'>> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const snapshotRes = await client.query(
      `INSERT INTO scraper_snapshots
         (marketplace_code, url_hash, url, canonical_url, adapter, dataset_ids, raw_payload, normalized, status, duration_ms, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, 'ok', $9, now() + ($10 * interval '1 hour'))
       RETURNING id`,
      [
        info.marketplace,
        info.urlHash,
        info.rawUrl,
        info.canonicalUrl,
        outcome.adapter,
        JSON.stringify(outcome.datasetIds),
        JSON.stringify(outcome.raw ?? {}),
        JSON.stringify({ product: outcome.product, reviews: outcome.reviews, warnings: outcome.warnings }),
        durationMs,
        config.snapshotTtlHours,
      ],
    );
    const snapshotId = Number(snapshotRes.rows[0].id);

    const productRes = await client.query(
      `INSERT INTO products
         (marketplace_code, external_id, url, canonical_url, name, description, brand, category, features, image_urls, rating, rating_count, currency, latest_snapshot_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12, $13, $14)
       ON CONFLICT (marketplace_code, external_id) DO UPDATE SET
         url = EXCLUDED.url,
         canonical_url = EXCLUDED.canonical_url,
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         brand = EXCLUDED.brand,
         category = EXCLUDED.category,
         features = EXCLUDED.features,
         image_urls = EXCLUDED.image_urls,
         rating = EXCLUDED.rating,
         rating_count = EXCLUDED.rating_count,
         currency = EXCLUDED.currency,
         latest_snapshot_id = EXCLUDED.latest_snapshot_id,
         updated_at = now()
       RETURNING id`,
      [
        info.marketplace,
        outcome.product.externalId || info.externalId,
        outcome.product.url || info.rawUrl,
        info.canonicalUrl,
        outcome.product.name,
        outcome.product.description,
        outcome.product.brand,
        outcome.product.category,
        JSON.stringify(outcome.product.features ?? []),
        JSON.stringify(outcome.product.images ?? []),
        outcome.product.rating,
        outcome.product.ratingCount,
        outcome.product.currency || 'INR',
        snapshotId,
      ],
    );
    const productId = Number(productRes.rows[0].id);

    await client.query(
      `INSERT INTO offers (product_id, price_amount, currency, seller, availability, raw_snapshot_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        productId,
        outcome.product.price,
        outcome.product.currency || 'INR',
        outcome.product.seller,
        outcome.product.availability,
        snapshotId,
      ],
    );

    await client.query('DELETE FROM existing_reviews WHERE product_id = $1', [productId]);
    for (const review of outcome.reviews) {
      await client.query(
        `INSERT INTO existing_reviews (product_id, author, rating, title, text, reviewed_at, verified, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          productId,
          review.author,
          review.rating,
          review.title,
          review.text,
          review.date,
          review.verified,
          review.source,
        ],
      );
    }

    await client.query(
      `UPDATE scrape_jobs SET status = 'done', cached = false, snapshot_id = $2, product_id = $3, finished_at = now() WHERE id = $1`,
      [jobId, snapshotId, productId],
    );

    // A non-fatal warning from review fetching should not fail the ingestion.
    const committed = await client.query('COMMIT');
    void committed;

    const product = (await loadProductById(productId))!;
    const existingReviews = await loadReviewsByProduct(productId);
    return {
      product,
      existingReviews,
      snapshotId,
      adapter: outcome.adapter,
      cached: false,
      scrapedAt: new Date().toISOString(),
      warnings: outcome.warnings,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Full ingestion pipeline for a pasted product URL.
 * Validates the URL, serves fresh snapshots from cache, otherwise runs the
 * marketplace adapter (Bright Data primary, Fetch API + reference extractor fallback),
 * persists raw + normalized data, and returns the normalized preview payload.
 */
export async function ingestProductUrl(inputUrl: string, opts: { signal?: AbortSignal } = {}): Promise<IngestResult> {
  const info = parseProductUrl(inputUrl);
  const pool = getPool();
  const jobId = crypto.randomUUID();

  await pool.query(
    `INSERT INTO scrape_jobs (id, url, url_hash, canonical_url, marketplace_code, status)
     VALUES ($1, $2, $3, $4, $5, 'running')`,
    [jobId, info.rawUrl, info.urlHash, info.canonicalUrl, info.marketplace],
  );

  const ADAPTERS: Record<MarketplaceCode, (i: UrlInfo, s?: AbortSignal) => Promise<ScrapeOutcome>> = {
    amazon: (i, s) => runWithFallback(runAmazon, i, s),
    flipkart: (i, s) => runWithFallback(runFlipkart, i, s),
    meesho: runGeneric,
    other: runGeneric,
  };

  try {
    const result = await flight.run(info.urlHash, async () => {
      const cached = await findCached(info);
      if (cached) {
        await pool.query(
          `UPDATE scrape_jobs SET status = 'done', cached = true, snapshot_id = $2, product_id = $3, finished_at = now() WHERE id = $1`,
          [jobId, cached.snapshotId, cached.product.id],
        );
        return cached;
      }

      const started = Date.now();
      let outcome: ScrapeOutcome;
      try {
        outcome = await ADAPTERS[info.marketplace](info, opts.signal);
      } catch (err) {
        await markJobFailed(pool, jobId, err);
        throw err;
      }
      return persistOutcome(info, outcome, jobId, Date.now() - started);
    });

    // Ensure the caller's job row reflects the result (matters when requests were coalesced).
    await pool.query(
      `UPDATE scrape_jobs SET status = 'done', cached = $2, snapshot_id = $3, product_id = $4, finished_at = COALESCE(finished_at, now()) WHERE id = $1`,
      [jobId, result.cached, result.snapshotId, result.product.id],
    );

    return { ...result, jobId };
  } catch (err) {
    await markJobFailed(pool, jobId, err);
    throw err;
  }
}

async function markJobFailed(pool: ReturnType<typeof getPool>, jobId: string, err: unknown): Promise<void> {
  try {
    const code = err instanceof AppError ? err.code : 'internal_error';
    await pool.query(
      `UPDATE scrape_jobs SET status = 'failed', error_code = $2, error = $3, finished_at = now() WHERE id = $1 AND status <> 'done'`,
      [jobId, code, errorMessage(err).slice(0, 1000)],
    );
  } catch {
    /* best-effort */
  }
}

-- 001_init.sql — initial schema for Review Writer
-- Catalog (marketplaces, products, offers, buyer reviews), raw scrape snapshots,
-- scrape/review jobs, and searchable review history.

CREATE TABLE IF NOT EXISTS marketplaces (
  id            SERIAL PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  domain_patterns TEXT[] NOT NULL DEFAULT '{}',
  adapter       TEXT NOT NULL DEFAULT 'brightdata',
  notes         TEXT,
  sort_order    INT NOT NULL DEFAULT 100,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Raw scraped payloads are kept separately from normalized fields so parser or
-- prompt changes never force a paid re-scrape.
CREATE TABLE IF NOT EXISTS scraper_snapshots (
  id               BIGSERIAL PRIMARY KEY,
  marketplace_code TEXT NOT NULL REFERENCES marketplaces(code),
  url_hash         TEXT NOT NULL,
  url              TEXT NOT NULL,
  canonical_url    TEXT NOT NULL,
  adapter          TEXT NOT NULL,
  dataset_ids      JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_payload      JSONB NOT NULL DEFAULT '{}'::jsonb,
  normalized       JSONB NOT NULL DEFAULT '{}'::jsonb,
  status           TEXT NOT NULL DEFAULT 'ok',           -- ok | error
  error            TEXT,
  duration_ms      INT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at       TIMESTAMPTZ NOT NULL DEFAULT now() + interval '24 hours'
);
CREATE INDEX IF NOT EXISTS idx_snapshots_url_hash ON scraper_snapshots (url_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_snapshots_created  ON scraper_snapshots (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_snapshots_raw_gin  ON scraper_snapshots USING gin (raw_payload jsonb_path_ops);

CREATE TABLE IF NOT EXISTS products (
  id                 BIGSERIAL PRIMARY KEY,
  marketplace_code   TEXT NOT NULL REFERENCES marketplaces(code),
  external_id        TEXT NOT NULL,
  url                TEXT NOT NULL,
  canonical_url      TEXT NOT NULL,
  name               TEXT NOT NULL,
  description        TEXT,
  brand              TEXT,
  category           TEXT,
  features           JSONB NOT NULL DEFAULT '[]'::jsonb,
  image_urls         JSONB NOT NULL DEFAULT '[]'::jsonb,
  rating             NUMERIC(3,2),
  rating_count       INT,
  currency           TEXT NOT NULL DEFAULT 'INR',
  latest_snapshot_id BIGINT REFERENCES scraper_snapshots(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (marketplace_code, external_id)
);
CREATE INDEX IF NOT EXISTS idx_products_canonical ON products (canonical_url);

CREATE TABLE IF NOT EXISTS offers (
  id              BIGSERIAL PRIMARY KEY,
  product_id      BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price_amount    NUMERIC(12,2),
  currency        TEXT NOT NULL DEFAULT 'INR',
  seller          TEXT,
  availability    TEXT,
  scraped_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  raw_snapshot_id BIGINT REFERENCES scraper_snapshots(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_offers_product_scraped ON offers (product_id, scraped_at DESC);

CREATE TABLE IF NOT EXISTS existing_reviews (
  id          BIGSERIAL PRIMARY KEY,
  product_id  BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  author      TEXT,
  rating      NUMERIC(3,2),
  title       TEXT,
  text        TEXT NOT NULL,
  reviewed_at TEXT,
  verified    BOOLEAN,
  source      TEXT NOT NULL DEFAULT 'marketplace',
  scraped_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_existing_reviews_product ON existing_reviews (product_id, id);

CREATE TABLE IF NOT EXISTS scrape_jobs (
  id               TEXT PRIMARY KEY,
  url              TEXT NOT NULL,
  url_hash         TEXT NOT NULL,
  canonical_url    TEXT,
  marketplace_code TEXT,
  status           TEXT NOT NULL DEFAULT 'queued',      -- queued | running | done | failed
  cached           BOOLEAN NOT NULL DEFAULT false,
  snapshot_id      BIGINT REFERENCES scraper_snapshots(id) ON DELETE SET NULL,
  product_id       BIGINT REFERENCES products(id) ON DELETE SET NULL,
  error_code       TEXT,
  error            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_scrape_jobs_created ON scrape_jobs (created_at DESC);

CREATE TABLE IF NOT EXISTS review_jobs (
  id          TEXT PRIMARY KEY,
  product_id  BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  snapshot_id BIGINT REFERENCES scraper_snapshots(id) ON DELETE SET NULL,
  tone        TEXT NOT NULL DEFAULT 'natural',
  user_note   TEXT,
  status      TEXT NOT NULL DEFAULT 'queued',           -- queued | streaming | done | failed
  history_id  BIGINT,
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_review_jobs_product ON review_jobs (product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS review_history (
  id            BIGSERIAL PRIMARY KEY,
  product_id    BIGINT REFERENCES products(id) ON DELETE SET NULL,
  snapshot_id   BIGINT REFERENCES scraper_snapshots(id) ON DELETE SET NULL,
  job_id        TEXT REFERENCES review_jobs(id) ON DELETE SET NULL,
  url           TEXT NOT NULL,
  marketplace_code TEXT,
  product_name  TEXT NOT NULL,
  product_image TEXT,
  price_amount  NUMERIC(12,2),
  currency      TEXT,
  review_text   TEXT NOT NULL,
  line_count    INT NOT NULL DEFAULT 0,
  tone          TEXT NOT NULL DEFAULT 'natural',
  user_note     TEXT,
  model         TEXT NOT NULL,
  model_config  JSONB NOT NULL DEFAULT '{}'::jsonb,
  prompt_version TEXT NOT NULL DEFAULT 'v1',
  usage         JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_favorite   BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_history_created         ON review_history (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_history_product_created ON review_history (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_favorite        ON review_history (id) WHERE is_favorite;

-- Trigram indexes power the history search. pg_trgm may be unavailable in a
-- minimal Postgres build, in which case search still works via ILIKE (slower).
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX IF NOT EXISTS idx_history_review_trgm ON review_history USING gin (review_text gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS idx_history_name_trgm   ON review_history USING gin (product_name gin_trgm_ops);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm unavailable, skipping trigram indexes: %', SQLERRM;
END $$;

-- Seed marketplaces
INSERT INTO marketplaces (code, name, domain_patterns, adapter, notes, sort_order) VALUES
  ('amazon',   'Amazon',   ARRAY['amazon.', 'amzn.to', 'amzn.in', 'amzn.eu'], 'brightdata',   'Bright Data Scraper API: Amazon products + Amazon reviews datasets.', 10),
  ('flipkart', 'Flipkart', ARRAY['flipkart.com', 'fkrt.it'],                    'brightdata',   'Bright Data Scraper API: Flipkart products (unified) + Flipkart reviews datasets.', 20),
  ('meesho',   'Meesho',   ARRAY['meesho.com'],                                'generic-fetch','No pre-built Bright Data dataset: fetched with the Fetch API dataset and parsed with the generic JSON-LD / meta extractor.', 30),
  ('other',    'Other stores', ARRAY['*'],                                     'generic-fetch','Any other shopping site is fetched with the Bright Data Fetch API dataset and parsed generically.', 40)
ON CONFLICT (code) DO UPDATE
  SET name = EXCLUDED.name,
      domain_patterns = EXCLUDED.domain_patterns,
      adapter = EXCLUDED.adapter,
      notes = EXCLUDED.notes,
      sort_order = EXCLUDED.sort_order;

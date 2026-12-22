import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/** Resolves to `packages/server` for both `src/` (tsx) and `dist/` (compiled). */
export const SERVER_ROOT = path.resolve(moduleDir, '..');
export const REPO_ROOT = path.resolve(SERVER_ROOT, '../..');

// Keys live only on the server. Never expose these to the client bundle.
dotenv.config({ path: path.join(REPO_ROOT, '.env') });
dotenv.config({ path: path.join(SERVER_ROOT, '.env'), override: false });

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function numEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export const config = {
  port: intEnv('PORT', 8787),
  host: process.env.HOST?.trim() || '0.0.0.0',

  // Gemini (server-side only)
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? '',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  // Requested guardrail: temperature 0.5-0.8, output <= ~350 tokens.
  geminiTemperature: clamp(numEnv('GEMINI_TEMPERATURE', 0.7), 0.5, 0.8),
  geminiMaxTokens: clamp(intEnv('GEMINI_MAX_OUTPUT_TOKENS', 350), 120, 400),
  // MINIMAL avoids hidden thinking tokens eating the 350-token output budget:
  // with LOW, a real prompt spent 343 of 350 tokens thinking and truncated the review.
  geminiThinkingLevel: process.env.GEMINI_THINKING_LEVEL?.trim() || 'MINIMAL',

  // Bright Data (server-side only)
  brightDataApiKey: process.env.BRIGHT_DATA_API_KEY?.trim() ?? '',
  brightDataZone: process.env.BRIGHT_DATA_ZONE?.trim() || 'ecommerce_scrapper',
  brightDataBaseUrl: 'https://api.brightdata.com',
  brightDataSyncTimeoutMs: intEnv('BRIGHT_DATA_SYNC_TIMEOUT_MS', 95_000),
  brightDataPollTimeoutMs: intEnv('BRIGHT_DATA_POLL_TIMEOUT_MS', 180_000),
  brightDataPollIntervalMs: intEnv('BRIGHT_DATA_POLL_INTERVAL_MS', 4_000),
  // Reviews datasets are slower and more often blocked; never hold the product
  // preview hostage to them. After the sync window + this grace they are skipped
  // and the product payload's embedded buyer quotes are used instead.
  reviewsSyncTimeoutMs: intEnv('REVIEWS_SYNC_TIMEOUT_MS', 65_000),
  reviewsPollTimeoutMs: intEnv('REVIEWS_POLL_TIMEOUT_MS', 12_000),
  maxScrapeConcurrency: clamp(intEnv('MAX_SCRAPE_CONCURRENCY', 2), 1, 8),

  // Database
  databaseUrl: process.env.DATABASE_URL?.trim() ?? '',
  embeddedPg: {
    port: intEnv('EMBEDDED_PG_PORT', 54329),
    dir: process.env.EMBEDDED_PG_DIR?.trim() || path.join(SERVER_ROOT, '.pgdata'),
    user: 'postgres',
    password: 'postgres',
    database: 'review_writter',
  },

  // Behaviour
  snapshotTtlHours: numEnv('SNAPSHOT_TTL_HOURS', 24),
  maxReviewsForPrompt: clamp(intEnv('MAX_REVIEWS_FOR_PROMPT', 10), 3, 20),
  maxReviewsStored: clamp(intEnv('MAX_REVIEWS_STORED', 24), 3, 60),
  userNoteMaxLength: 600,

  // Client build (served by Express in production)
  webDistDir: path.resolve(SERVER_ROOT, '../web/dist'),
};

export function assertConfig(): string[] {
  const problems: string[] = [];
  if (!config.geminiApiKey) problems.push('GEMINI_API_KEY is missing (.env).');
  if (!config.brightDataApiKey) problems.push('BRIGHT_DATA_API_KEY is missing (.env) — scraping will fail.');
  return problems;
}

/** Safe, non-secret view of configuration for /api/health and /api/marketplaces. */
export function publicConfig() {
  return {
    model: config.geminiModel,
    temperature: config.geminiTemperature,
    maxOutputTokens: config.geminiMaxTokens,
    thinkingLevel: config.geminiThinkingLevel,
    promptMaxReviews: config.maxReviewsForPrompt,
    snapshotTtlHours: config.snapshotTtlHours,
    geminiConfigured: Boolean(config.geminiApiKey),
    brightDataConfigured: Boolean(config.brightDataApiKey),
    brightDataZone: config.brightDataZone,
  };
}

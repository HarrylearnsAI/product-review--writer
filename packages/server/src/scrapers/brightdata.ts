import { config } from '../config.js';
import { AppError, errorMessage, upstream } from '../lib/errors.js';
import { Semaphore, sleep } from '../lib/limiter.js';

/** Global limiter: Bright Data accounts have per-account concurrency caps. */
export const brightDataLimiter = new Semaphore(config.maxScrapeConcurrency);

function authHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${config.brightDataApiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

function snippet(text: string, max = 240): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}\u2026` : t;
}

function extractErrorMessage(text: string): string {
  try {
    const parsed = JSON.parse(text) as any;
    if (parsed?.error) return String(parsed.error);
    if (parsed?.message) return String(parsed.message);
  } catch {
    /* plain text */
  }
  return snippet(text);
}

function combineSignals(timeoutMs: number, outer?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!outer) return timeout;
  return AbortSignal.any([timeout, outer]);
}

function parseRecords(text: string): any[] {
  const body = text.trim();
  if (!body) return [];
  try {
    const parsed = JSON.parse(body);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed.data)) return parsed.data;
      if (Array.isArray(parsed.results)) return parsed.results;
      if (Array.isArray(parsed.records)) return parsed.records;
      return [parsed];
    }
    return [];
  } catch {
    // NDJSON fallback
    const records: any[] = [];
    for (const line of body.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        records.push(JSON.parse(trimmed));
      } catch {
        /* skip malformed line */
      }
    }
    return records;
  }
}

function isErrorRecord(record: any): boolean {
  if (!record || typeof record !== 'object') return false;
  const hasDataField = ['title', 'review_text', 'text', 'page_html', 'markdown', 'name', 'product_name'].some(
    (k) => record[k] !== undefined && record[k] !== null && String(record[k]).trim() !== '',
  );
  if (hasDataField) return false;
  return Boolean(record.error || record.error_code);
}

/** Turns raw Bright Data records into either data records or a descriptive upstream error. */
function handleRecords(records: any[], datasetId: string, label: string): { records: any[]; errors: string[] } {
  const errors: string[] = [];
  const data: any[] = [];
  for (const record of records) {
    if (isErrorRecord(record)) {
      const msg = String(record.error ?? record.error_code ?? 'unknown error');
      errors.push(msg);
    } else {
      data.push(record);
    }
  }
  if (data.length === 0 && errors.length > 0) {
    throw upstream(502, 'brightdata_scrape_failed', `Bright Data could not scrape ${label}: ${snippet(errors[0], 200)}`, {
      datasetId,
    });
  }
  return { records: data, errors };
}

async function waitForSnapshot(
  snapshotId: string,
  datasetId: string,
  label: string,
  pollTimeoutMs: number,
  signal?: AbortSignal,
): Promise<any[]> {
  const started = Date.now();
  const progressUrl = `${config.brightDataBaseUrl}/datasets/v3/progress/${encodeURIComponent(snapshotId)}`;
  const snapshotUrl = `${config.brightDataBaseUrl}/datasets/v3/snapshot/${encodeURIComponent(snapshotId)}?format=json`;

  while (Date.now() - started < pollTimeoutMs) {
    if (signal?.aborted) throw new AppError(499, 'client_closed', 'Request cancelled.');

    let status = 'running';
    let raw = '';
    try {
      const res = await fetch(progressUrl, {
        headers: authHeaders(),
        signal: combineSignals(30_000, signal),
      });
      raw = await res.text();
      if (res.status === 401 || res.status === 403) {
        throw upstream(502, 'brightdata_auth_failed', 'Bright Data rejected the API key. Check BRIGHT_DATA_API_KEY.');
      }
      if (res.ok) {
        try {
          const parsed = JSON.parse(raw);
          status = String(parsed?.status ?? parsed?.state ?? 'running').toLowerCase();
        } catch {
          status = raw.trim().toLowerCase() || 'running';
        }
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      // Transient progress poll failure — keep polling until the deadline.
    }

    if (status === 'ready' || status === 'done') {
      const res = await fetch(snapshotUrl, {
        headers: authHeaders(),
        signal: combineSignals(60_000, signal),
      });
      const text = await res.text();
      if (!res.ok) {
        throw upstream(502, 'brightdata_snapshot_failed', `Could not download Bright Data snapshot (${res.status}): ${snippet(text)}`);
      }
      return handleRecords(parseRecords(text), datasetId, label).records;
    }
    if (status === 'failed' || status === 'canceled' || status === 'cancelled') {
      throw upstream(502, 'brightdata_scrape_failed', `Bright Data job ${status} for ${label}.`, { datasetId, snapshotId });
    }

    await sleep(config.brightDataPollIntervalMs, signal);
  }

  throw upstream(
    504,
    'brightdata_timeout',
    `Bright Data did not finish ${label} within ${Math.max(1, Math.round(pollTimeoutMs / 1000))}s.`,
  );
}

export interface DatasetRunOptions {
  signal?: AbortSignal;
  syncTimeoutMs?: number;
  pollTimeoutMs?: number;
}

export interface DatasetRunResult {
  records: any[];
  errors: string[];
  raw: unknown;
  via: 'sync' | 'async';
}

/**
 * Runs one Bright Data Scraper API dataset synchronously.
 * Falls back to trigger+poll via the snapshot returned on HTTP 202.
 */
export async function runBrightDataDataset(
  datasetId: string,
  inputs: Array<Record<string, unknown>>,
  label: string,
  opts: DatasetRunOptions = {},
): Promise<DatasetRunResult> {
  if (!config.brightDataApiKey) {
    throw upstream(503, 'brightdata_not_configured', 'BRIGHT_DATA_API_KEY is not configured on the server.');
  }

  const { signal, syncTimeoutMs = config.brightDataSyncTimeoutMs, pollTimeoutMs = config.brightDataPollTimeoutMs } = opts;

  return brightDataLimiter.run(async () => {
    const url = `${config.brightDataBaseUrl}/datasets/v3/scrape?dataset_id=${encodeURIComponent(datasetId)}&format=json&include_errors=true`;
    let res: Response;
    let text: string;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ input: inputs }),
        signal: combineSignals(syncTimeoutMs, signal),
      });
      text = await res.text();
    } catch (err) {
      if (err instanceof AppError) throw err;
      const name = (err as Error)?.name;
      if (name === 'AbortError' || name === 'TimeoutError') {
        throw upstream(504, 'brightdata_timeout', `Bright Data did not answer within ${Math.round(syncTimeoutMs / 1000)}s for ${label}.`);
      }
      throw upstream(502, 'brightdata_unreachable', `Could not reach Bright Data: ${errorMessage(err)}`);
    }

    if (res.status === 200) {
      const records = parseRecords(text);
      const handled = handleRecords(records, datasetId, label);
      return { records: handled.records, errors: handled.errors, raw: records, via: 'sync' };
    }

      if (res.status === 202) {
      let snapshotId: string | undefined;
      try {
        snapshotId = (JSON.parse(text) as any)?.snapshot_id;
      } catch {
        /* fall through */
      }
      if (!snapshotId) {
        throw upstream(502, 'brightdata_unexpected_response', 'Bright Data accepted the job but returned no snapshot id.');
      }
      const records = await waitForSnapshot(snapshotId, datasetId, label, pollTimeoutMs, signal);
      return { records, errors: [], raw: { snapshot_id: snapshotId, records }, via: 'async' };
    }

    if (res.status === 401 || res.status === 403) {
      throw upstream(502, 'brightdata_auth_failed', `Bright Data rejected the API key (HTTP ${res.status}): ${extractErrorMessage(text)}`);
    }
    if (res.status === 429) {
      throw upstream(429, 'brightdata_rate_limited', 'Bright Data rate limit reached. Wait a few seconds and try again.');
    }
    if (res.status === 404) {
      throw upstream(502, 'brightdata_dataset_not_found', `Bright Data: ${extractErrorMessage(text) || 'dataset not found'}`);
    }
    if (res.status === 400) {
      throw upstream(502, 'brightdata_bad_request', `Bright Data rejected the input for ${label}: ${extractErrorMessage(text)}`);
    }
    throw upstream(502, 'brightdata_upstream_error', `Bright Data error (HTTP ${res.status}) for ${label}: ${extractErrorMessage(text)}`);
  });
}

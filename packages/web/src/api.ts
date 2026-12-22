import type {
  AppConfig,
  HealthInfo,
  HistoryDetailResponse,
  HistoryItem,
  HistoryListResponse,
  MarketplaceInfo,
  ScrapeResult,
  StartReviewResponse,
  Tone,
} from './types';

/**
 * Empty in the default setup: Vite proxies /api in dev and Express serves the
 * built SPA in production. Set VITE_API_BASE (e.g. http://10.0.2.2:8787/api-host)
 * when the UI is hosted separately (Cordova builds, static hosting).
 */
const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = 'request_failed', status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return 'Something went wrong. Please try again.';
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError('Could not reach the server. Check that the API is running.', 'network_error');
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let payload: any = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      /* non-JSON error page */
    }
  }

  if (!res.ok) {
    const err = payload?.error;
    throw new ApiError(
      typeof err?.message === 'string' ? err.message : `Request failed (HTTP ${res.status}).`,
      typeof err?.code === 'string' ? err.code : 'request_failed',
      res.status,
    );
  }
  return payload as T;
}

export interface HistoryQuery {
  q?: string;
  favorite?: boolean;
  limit?: number;
  cursor?: number | null;
}

export const api = {
  getConfig(): Promise<AppConfig> {
    return request<AppConfig>('/api/config');
  },

  getHealth(): Promise<HealthInfo> {
    return request<HealthInfo>('/api/health');
  },

  async getMarketplaces(): Promise<MarketplaceInfo[]> {
    const res = await request<{ marketplaces: MarketplaceInfo[] }>('/api/marketplaces');
    return res.marketplaces;
  },

  scrapeProduct(url: string): Promise<ScrapeResult> {
    return request<ScrapeResult>('/api/scrape', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  startReview(input: { productId: number; tone: Tone; userNote?: string }): Promise<StartReviewResponse> {
    return request<StartReviewResponse>('/api/reviews/start', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  reviewStreamUrl(jobId: string): string {
    return apiUrl(`/api/reviews/stream/${encodeURIComponent(jobId)}`);
  },

  getHistory(query: HistoryQuery = {}): Promise<HistoryListResponse> {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.favorite !== undefined) params.set('favorite', String(query.favorite));
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.cursor !== undefined && query.cursor !== null) params.set('cursor', String(query.cursor));
    const qs = params.toString();
    return request<HistoryListResponse>(`/api/history${qs ? `?${qs}` : ''}`);
  },

  getHistoryItem(id: number): Promise<HistoryDetailResponse> {
    return request<HistoryDetailResponse>(`/api/history/${id}`);
  },

  async setFavorite(id: number, isFavorite: boolean): Promise<HistoryItem> {
    const res = await request<{ item: HistoryItem }>(`/api/history/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isFavorite }),
    });
    return res.item;
  },

  deleteHistory(id: number): Promise<void> {
    return request<void>(`/api/history/${id}`, { method: 'DELETE' });
  },
};

import type { UrlInfo } from '../lib/url.js';

export interface ScrapedProduct {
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
  marketplace: string;
}

export interface ScrapedReview {
  author: string | null;
  rating: number | null;
  title: string | null;
  text: string;
  date: string | null;
  verified: boolean | null;
  source: string;
}

export interface ScrapeOutcome {
  product: ScrapedProduct;
  reviews: ScrapedReview[];
  adapter: string;
  datasetIds: Record<string, string>;
  raw: unknown;
  warnings: string[];
}

export interface AdapterContext {
  info: UrlInfo;
  signal?: AbortSignal;
}

export interface ScraperAdapter {
  name: string;
  datasetIds: Record<string, string>;
  run(ctx: AdapterContext): Promise<ScrapeOutcome>;
}

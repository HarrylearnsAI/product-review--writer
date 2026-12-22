export type Tone = 'natural' | 'friendly' | 'concise';
export type View = 'home' | 'saved' | 'marketplaces' | 'settings';

export interface AppConfig {
  model: string;
  temperature: number;
  maxOutputTokens: number;
  thinkingLevel: string;
  promptMaxReviews: number;
  snapshotTtlHours: number;
  geminiConfigured: boolean;
  brightDataConfigured: boolean;
  brightDataZone: string;
  userNoteMaxLength: number;
  tones: Tone[];
}

export interface HealthInfo {
  ok: boolean;
  db: string;
  pgMode: string;
  model: string;
  temperature: number;
  maxOutputTokens: number;
  thinkingLevel: string;
  promptMaxReviews: number;
  snapshotTtlHours: number;
  geminiConfigured: boolean;
  brightDataConfigured: boolean;
  brightDataZone: string;
  time: string;
}

export interface Product {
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

export interface ExistingReview {
  id: number;
  author: string | null;
  rating: number | null;
  title: string | null;
  text: string;
  date: string | null;
  verified: boolean | null;
}

export interface ScrapeResult {
  product: Product;
  existingReviews: ExistingReview[];
  snapshotId: number;
  adapter: string;
  cached: boolean;
  jobId: string;
  scrapedAt: string;
  warnings: string[];
}

export interface HistoryItem {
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

export interface HistoryListResponse {
  items: HistoryItem[];
  nextCursor: number | null;
  total: number;
}

export interface HistoryDetailResponse {
  item: HistoryItem;
  product: Product | null;
  existingReviews: ExistingReview[];
  meta: {
    modelConfig: Record<string, unknown>;
    promptVersion: string | null;
    usage: Record<string, unknown>;
  };
}

export interface StartReviewResponse {
  jobId: string;
  productId: number;
  tone: Tone;
  userNote: string | null;
}

export interface ReviewMeta {
  jobId: string;
  model: string;
  tone: Tone;
  promptVersion: string;
  userNote?: string | null;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingLevel?: string;
  replay?: boolean;
}

export interface ReviewUsage {
  promptTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  thoughtsTokens?: number | null;
  finishReason?: string | null;
}

export interface ReviewDone {
  historyId: number;
  reviewText: string;
  lineCount: number;
  tone: string;
  userNote: string | null;
  model: string;
  usage: ReviewUsage;
  finishReason?: string | null;
  promptVersion?: string;
  createdAt: string;
  replayed?: boolean;
  isFavorite?: boolean;
}

export interface MarketplaceInfo {
  code: string;
  name: string;
  domains: string[];
  adapter: string;
  notes: string;
  configured: boolean;
}

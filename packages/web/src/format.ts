import type { Tone } from './types';

const MARKETPLACE_NAMES: Record<string, string> = {
  amazon: 'Amazon',
  flipkart: 'Flipkart',
  meesho: 'Meesho',
  other: 'Other store',
};

export function marketplaceLabel(code: string | null | undefined): string {
  if (!code) return 'Store';
  return MARKETPLACE_NAMES[code] ?? code.charAt(0).toUpperCase() + code.slice(1);
}

export const TONE_LABELS: Record<Tone, string> = {
  natural: 'Natural',
  friendly: 'Friendly',
  concise: 'Concise',
};

export function toneLabel(tone: string): string {
  return TONE_LABELS[tone as Tone] ?? tone;
}

export function formatPrice(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return 'Price not listed';
  const code = (currency || 'INR').toUpperCase();
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toLocaleString('en-IN')}`;
  }
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return value.toLocaleString('en-IN');
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function adapterLabel(adapter: string): string {
  if (adapter === 'brightdata') return 'Dedicated Bright Data dataset';
  if (adapter === 'generic-fetch') return 'Bright Data Fetch API + generic parser';
  return adapter;
}

/** Pretty, privacy-safe summary of the scraper adapter recorded on a scrape. */
export function scrapeSourceLabel(adapter: string): string {
  if (adapter.startsWith('brightdata:amazon')) return 'Amazon listing + buyer quotes';
  if (adapter.startsWith('brightdata:flipkart')) return 'Flipkart listing + reviews';
  if (adapter.startsWith('brightdata:fetch')) return 'Generic page extractor';
  return adapter;
}

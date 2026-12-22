import crypto from 'node:crypto';
import { badRequest } from './errors.js';

export type MarketplaceCode = 'amazon' | 'flipkart' | 'meesho' | 'other';

export interface UrlInfo {
  /** Cleaned URL passed to scrapers (tracking params removed, product identity kept). */
  rawUrl: string;
  /** Stable URL used as cache/product identity. */
  canonicalUrl: string;
  urlHash: string;
  marketplace: MarketplaceCode;
  externalId: string;
  host: string;
}

const TRACKING_PARAM_PATTERNS: RegExp[] = [
  /^utm_/i,
  /^pf_rd_/i,
  /^pd_rd_/i,
  /^_encoding$/i,
  /^ref$/i,
  /^ref_$/i,
  /^tag$/i,
  /^linkcode$/i,
  /^linkid$/i,
  /^psc$/i,
  /^th$/i,
  /^dib$/i,
  /^dib_tag_se$/i,
  /^qid$/i,
  /^sr$/i,
  /^sprefix$/i,
  /^crid$/i,
  /^keywords$/i,
  /^spm$/i,
  /^affid$/i,
  /^fbclid$/i,
  /^gclid$/i,
  /^igshid$/i,
  /^marketplace$/i,
  /^searchtext$/i,
  /^otracker$/i,
  /^icid$/i,
  /^prk$/i,
  /^ssid$/i,
  /^purl$/i,
  /^lid$/i,
  /^pid_$/i,
];

function isTrackingParam(key: string): boolean {
  return TRACKING_PARAM_PATTERNS.some((re) => re.test(key));
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function detectMarketplace(hostname: string): MarketplaceCode {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  if (
    host === 'amzn.to' ||
    host === 'amzn.in' ||
    host === 'amzn.eu' ||
    host === 'a.co' ||
    host === 'amazon' ||
    host.startsWith('amazon.') ||
    /(^|\.)amazon\.[a-z.]+$/i.test(host)
  ) {
    return 'amazon';
  }
  if (host === 'flipkart.com' || host.endsWith('.flipkart.com') || host === 'fkrt.it') return 'flipkart';
  if (host === 'meesho.com' || host.endsWith('.meesho.com')) return 'meesho';
  return 'other';
}

function extractAmazonAsin(url: URL): string | null {
  const path = url.pathname;
  const patterns = [
    /\/(?:dp|gp\/product|gp\/aw\/d|product|asin)\/([A-Z0-9]{10})(?:[/?]|$)/i,
    /\/gp\/offer-listing\/([A-Z0-9]{10})(?:[/?]|$)/i,
  ];
  for (const re of patterns) {
    const m = path.match(re);
    if (m) return m[1].toUpperCase();
  }
  const qp = url.searchParams.get('asin');
  if (qp && /^[A-Z0-9]{10}$/i.test(qp)) return qp.toUpperCase();
  return null;
}

function extractFlipkartPid(url: URL): string | null {
  const pid = url.searchParams.get('pid');
  if (pid) return pid.trim().toUpperCase();
  const m = url.pathname.match(/\/p\/(itm[a-z0-9]+)/i);
  return m ? m[1].toLowerCase() : null;
}

function extractMeeshoId(pathname: string): string | null {
  const m = pathname.match(/\/p\/(\d+)(?:\/)?$/i);
  if (m) return m[1];
  const tail = pathname.match(/(\d{5,})(?:\/)?$/);
  return tail ? tail[1] : null;
}

/**
 * Parses, validates and canonicalises a pasted product URL.
 * Throws a 400 AppError for anything that is not an http(s) URL.
 */
export function parseProductUrl(input: string): UrlInfo {
  const trimmed = String(input ?? '').trim();
  if (!trimmed) throw badRequest('invalid_url', 'Paste a product link first.');

  let candidate = trimmed;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    candidate = `https://${candidate.replace(/^\/+/, '')}`;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw badRequest('invalid_url', 'That does not look like a valid product link.');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw badRequest('invalid_url', 'Only http(s) product links are supported.');
  }
  if (url.username || url.password) {
    throw badRequest('invalid_url', 'URLs containing credentials are not supported.');
  }
  if (!url.hostname || (!url.hostname.includes('.') && url.hostname !== 'localhost')) {
    throw badRequest('invalid_url', 'The link needs a valid domain name.');
  }

  const host = url.hostname.toLowerCase();
  const marketplace = detectMarketplace(host);

  // Strip tracking parameters but keep everything that identifies the product/variant.
  const kept = new URLSearchParams();
  for (const [key, value] of url.searchParams.entries()) {
    if (!isTrackingParam(key)) kept.append(key, value);
  }
  const cleanPath = url.pathname.replace(/\/{2,}/g, '/');
  const query = kept.toString();
  const cleanUrl = `https://${host}${cleanPath}${query ? `?${query}` : ''}`;

  let canonicalUrl = cleanUrl;
  let externalId: string;

  if (marketplace === 'amazon') {
    const asin = extractAmazonAsin(url);
    externalId = asin ?? sha256(cleanUrl).slice(0, 16);
    const bareHost = host.replace(/^(www|smile|m)\./, '');
    canonicalUrl = asin ? `https://${bareHost}/dp/${asin}` : `https://${bareHost}${cleanPath.replace(/\/$/, '') || '/'}`;
    // A bare /dp/ASIN URL is the most reliable Amazon product input for scrapers.
    if (asin) {
      return {
        rawUrl: `https://${host}/dp/${asin}`,
        canonicalUrl,
        urlHash: sha256(canonicalUrl),
        marketplace,
        externalId,
        host,
      };
    }
  } else if (marketplace === 'flipkart') {
    const pid = extractFlipkartPid(url);
    externalId = pid ?? sha256(cleanUrl).slice(0, 16);
    const basePath = cleanPath.replace(/\/$/, '');
    const scrapeHost = host === 'm.flipkart.com' || host === 'fkrt.it' ? 'www.flipkart.com' : host;
    canonicalUrl = `https://www.flipkart.com${basePath}${pid ? `?pid=${encodeURIComponent(pid)}` : ''}`;
    return {
      rawUrl: `https://${scrapeHost}${basePath}${pid ? `?pid=${encodeURIComponent(pid)}` : ''}`,
      canonicalUrl,
      urlHash: sha256(canonicalUrl),
      marketplace,
      externalId,
      host,
    };
  } else if (marketplace === 'meesho') {
    const id = extractMeeshoId(cleanPath);
    externalId = id ?? sha256(cleanUrl).slice(0, 16);
    const barePath = cleanPath.replace(/\/$/, '');
    canonicalUrl = `https://www.meesho.com${barePath}`;
    return {
      rawUrl: `https://www.meesho.com${barePath}`,
      canonicalUrl,
      urlHash: sha256(canonicalUrl),
      marketplace,
      externalId,
      host,
    };
  } else {
    externalId = sha256(cleanUrl).slice(0, 16);
    canonicalUrl = `https://${host}${cleanPath.replace(/\/$/, '') || '/'}`;
  }

  return {
    rawUrl: cleanUrl,
    canonicalUrl,
    urlHash: sha256(canonicalUrl),
    marketplace,
    externalId,
    host,
  };
}

/** Extracts a Flipkart SKU from the URL (pid) for the reviews dataset input. */
export function flipkartSkuFromUrl(rawUrl: string): string | null {
  try {
    return extractFlipkartPid(new URL(rawUrl));
  } catch {
    return null;
  }
}

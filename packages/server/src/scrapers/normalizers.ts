import { config } from '../config.js';
import { findProductNodes, firstMarkdownHeading } from '../lib/html.js';
import {
  cleanText,
  collectImageCandidates,
  dedupeStrings,
  firstString,
  isRecord,
  softString,
  toAbsoluteUrl,
  toNumber,
  truncate,
} from '../lib/normalize.js';
import type { UrlInfo } from '../lib/url.js';
import { extractReferenceFields, normalizeLdReviews, normalizeOffer } from './github-pinned/reference-extractor.js';
import type { ScrapedProduct, ScrapedReview } from './types.js';

const CURRENCY_SYMBOLS: Record<string, string> = {
  '\u20b9': 'INR',
  'RS': 'INR',
  'RS.': 'INR',
  'INR': 'INR',
  'RUPEE': 'INR',
  'RUPEES': 'INR',
  '$': 'USD',
  'US$': 'USD',
  'USD': 'USD',
  '\u00a3': 'GBP',
  'GBP': 'GBP',
  '\u20ac': 'EUR',
  'EUR': 'EUR',
  '\u00a5': 'JPY',
  'JPY': 'JPY',
  'AED': 'AED',
  'SAR': 'SAR',
  'CAD': 'CAD',
  'AUD': 'AUD',
  'SGD': 'SGD',
};

export function normalizeCurrency(raw: unknown, fallback = 'INR'): string {
  const text = cleanText(raw).toUpperCase().replace(/\s+/g, '');
  if (!text) return fallback;
  if (CURRENCY_SYMBOLS[text]) return CURRENCY_SYMBOLS[text];
  const code = text.match(/[A-Z]{3}/);
  return code ? code[0] : fallback;
}

function firstDefined(...values: unknown[]): unknown {
  for (const v of values) {
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

function imagesFrom(record: Record<string, any>, fields: string[], baseUrl: string): string[] {
  const out: string[] = [];
  for (const field of fields) {
    for (const candidate of collectImageCandidates(record[field])) {
      const abs = toAbsoluteUrl(candidate, baseUrl);
      if (abs) out.push(abs);
    }
  }
  return dedupeStrings(out);
}

function toStringArray(value: unknown, max = 12): string[] {
  const out: string[] = [];
  const push = (item: unknown) => {
    if (typeof item === 'string') {
      const text = cleanText(item);
      if (text) out.push(text);
    } else if (isRecord(item)) {
      const text = firstString(item.text, item.value, item.name, item.title, softString(item));
      if (text) out.push(text);
    }
  };
  if (Array.isArray(value)) value.forEach(push);
  else if (isRecord(value)) Object.values(value).forEach(push);
  return dedupeStrings(out).slice(0, max);
}

/** Normalizes a single review-shaped record from any marketplace dataset. */
export function normalizeReviewRecord(raw: Record<string, any>, source: string): ScrapedReview | null {
  if (!isRecord(raw)) return null;
  const text = cleanText(
    firstDefined(raw.review_text, raw.text, raw.reviewBody, raw.review_body, raw.review, raw.comment, raw.content, raw.body, raw.reviewContent),
  );
  if (!text || text.length < 4) return null;

  const authorRaw = raw.author_name ?? raw.author ?? raw.reviewer ?? raw.reviewerName ?? raw.user_name ?? raw.customer_name ?? raw.userName;
  const author = isRecord(authorRaw) ? firstString(authorRaw.name, softString(authorRaw)) : firstString(authorRaw);

  const ratingRaw = firstDefined(raw.rating, raw.review_rating, raw.star_rating, raw.reviewRating?.ratingValue, raw.ratingValue, raw.stars);
  const verifiedRaw = firstDefined(raw.is_verified, raw.is_verified_purchase, raw.verified, raw.verifiedPurchase, raw.isVerified);

  return {
    author: author || null,
    rating: toNumber(ratingRaw),
    title: firstString(raw.review_header, raw.review_title, raw.title, raw.heading, raw.reviewTitle),
    text: truncate(text, 1400),
    date: firstString(raw.review_posted_date, raw.date, raw.review_date, raw.date_text, raw.datePublished, raw.reviewed_at, raw.created_at),
    verified: typeof verifiedRaw === 'boolean' ? verifiedRaw : null,
    source,
  };
}

/** Extracts reviews from a flat record list or records wrapping a `reviews` array. */
export function extractReviews(records: any[], source: string, limit = config.maxReviewsStored): ScrapedReview[] {
  const out: ScrapedReview[] = [];
  const seen = new Set<string>();
  const add = (review: ScrapedReview | null) => {
    if (!review) return;
    const key = review.text.toLowerCase().replace(/\s+/g, ' ').slice(0, 140);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(review);
  };

  const visit = (item: unknown) => {
    if (!isRecord(item)) return;
    const single = normalizeReviewRecord(item, source);
    if (single) {
      add(single);
      return;
    }
    if (Array.isArray(item.reviews)) item.reviews.forEach(visit);
    if (isRecord(item.reviews)) Object.values(item.reviews).forEach(visit);
  };

  for (const record of records) {
    if (out.length >= limit) break;
    visit(record);
  }
  return out.slice(0, limit);
}

export function normalizeAmazonProduct(record: Record<string, any>, info: UrlInfo): ScrapedProduct {
  const baseUrl = info.rawUrl;
  const features = toStringArray(record.features ?? record.about_this_item, 10);
  const descriptionCandidates: Array<unknown> = [
    record.description,
    record.product_description,
    record.from_the_brand,
    record.editorial_reviews,
  ];
  let description = '';
  for (const candidate of descriptionCandidates) {
    if (!candidate) continue;
    if (typeof candidate === 'string') description = cleanText(candidate);
    else if (Array.isArray(candidate)) description = candidate.map((x) => cleanText(softString(x) ?? x)).filter(Boolean).join('\n');
    if (description) break;
  }
  if (!description && features.length) description = features.join('\n');

  const images = imagesFrom(record, ['images', 'image_url', 'image', 'variant_images', 'videos'], baseUrl);

  return {
    externalId: firstString(record.asin, record.input_asin, record.parent_asin) ?? info.externalId,
    name: firstString(record.title, record.title_clean, record.product_name) ?? '',
    description: description ? truncate(description, 4000) : null,
    price: toNumber(firstDefined(record.final_price, record.initial_price, record.price, record.prices_breakdown?.price, record.buybox_prices?.price)),
    currency: normalizeCurrency(firstDefined(record.currency, record.price_currency), 'INR'),
    images: images.slice(0, 10),
    brand: firstString(record.brand, record.manufacturer),
    seller: firstString(record.buybox_seller, record.seller_name, record.ships_from),
    availability:
      firstString(record.availability) ??
      (record.is_available === true ? 'In stock' : record.is_available === false ? 'Out of stock' : null),
    rating: toNumber(record.rating),
    ratingCount: toNumber(record.reviews_count),
    category: firstString(record.root_bs_category, record.bs_category, record.department),
    features,
    url: info.rawUrl,
    marketplace: 'amazon',
  };
}

export function normalizeFlipkartProduct(record: Record<string, any>, info: UrlInfo): ScrapedProduct {
  const baseUrl = info.rawUrl;
  const images = imagesFrom(record, ['image_url', 'additional_image_urls', 'images', 'variants'], baseUrl);
  const features = toStringArray(record.highlights ?? record.key_features ?? record.features, 10);

  return {
    externalId: firstString(record.item_id, record.variant_id, record.group_id, record.pid) ?? info.externalId,
    name: firstString(record.title, record.product_name) ?? '',
    description: firstString(record.description) ? truncate(String(firstString(record.description)), 4000) : null,
    price: toNumber(firstDefined(record.sale_price, record.price, record.final_price)),
    currency: normalizeCurrency(record.currency, 'INR'),
    images: images.slice(0, 10),
    brand: firstString(record.brand),
    seller: firstString(record.store_name, record.seller_name),
    availability: firstString(record.availability),
    rating: toNumber(firstDefined(record.star_rating, record.rating)),
    ratingCount: toNumber(record.review_count),
    category: firstString(record.product_category),
    features,
    url: info.rawUrl,
    marketplace: 'flipkart',
  };
}

/** Flipkart product records sometimes embed a small `reviews` array already. */
export function flipkartEmbeddedReviews(record: Record<string, any>): ScrapedReview[] {
  if (!Array.isArray(record.reviews)) return [];
  return extractReviews(record.reviews.map((r: unknown) => (isRecord(r) ? { ...r, reviews: undefined } : r)), 'flipkart-listing');
}

function ldImagesFromNode(node: Record<string, any>, baseUrl: string): string[] {
  const out: string[] = [];
  const push = (value: unknown) => {
    if (!value) return;
    if (typeof value === 'string') {
      const abs = toAbsoluteUrl(value, baseUrl);
      if (abs) out.push(abs);
    } else if (Array.isArray(value)) value.forEach(push);
    else if (isRecord(value)) {
      const url = value.url ?? value.contentUrl ?? value['@id'];
      if (typeof url === 'string') push(url);
    }
  };
  push(node.image);
  return dedupeStrings(out);
}

/**
 * Some storefronts (e.g. Shopify themes) put only the brand in JSON-LD `name`.
 * When that happens, fall back to the page title / og:title and trim the usual
 * "Product Name | Store or Collection" suffix.
 */
function tidyStoreTitle(title: string, brandName: string | null): string {
  const cleaned = cleanText(title);
  if (!cleaned) return '';
  const segments = cleaned.split(/\s+[|•·]\s+|\s+[-–—]\s+/).map((s) => s.trim()).filter(Boolean);
  if (segments.length <= 1) return cleaned;
  if (brandName && cleaned.toLowerCase() === brandName.toLowerCase()) return cleaned;
  if (segments[0].length >= 10) return segments[0];
  return cleaned;
}

/**
 * Generic extractor for Meesho and other stores without a Bright Data dataset.
 * Uses the Fetch API dataset output (ld_json, page_html, markdown) plus the
 * vendored reference extractor as a second pass.
 */
export function normalizeGenericPage(
  record: Record<string, any>,
  info: UrlInfo,
): { product: ScrapedProduct; reviews: ScrapedReview[] } {
  const pageHtml = typeof record.page_html === 'string' ? record.page_html : '';
  const markdown =
    typeof record.markdown === 'string' && record.markdown.trim()
      ? record.markdown
      : typeof record.html2text === 'string'
        ? record.html2text
        : '';
  const pageTitle = firstString(record.page_title);
  const baseUrl = firstString(record.final_url, record.url) ?? info.rawUrl;

  // Structured JSON-LD supplied by the Fetch API dataset (string or parsed).
  let ldBlocks: unknown[] = [];
  if (typeof record.ld_json === 'string' && record.ld_json.trim()) {
    try {
      const parsed = JSON.parse(record.ld_json);
      ldBlocks = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      /* fall back to reference extractor over page_html below */
    }
  } else if (record.ld_json && typeof record.ld_json === 'object') {
    ldBlocks = Array.isArray(record.ld_json) ? record.ld_json : [record.ld_json];
  }
  const nodes: Record<string, any>[] = [];
  for (const block of ldBlocks) findProductNodes(block, 0, nodes);

  // Pinned reference pass: JSON-LD scripts in page_html + OpenGraph/meta + markdown heuristics.
  const ref = extractReferenceFields({ html: pageHtml, markdown, pageTitle });

  let name: string | null = null;
  let description: string | null = null;
  let brand: string | null = null;
  let category: string | null = null;
  let price: number | null = null;
  let currency: string | null = null;
  let availability: string | null = null;
  let rating: number | null = null;
  let ratingCount: number | null = null;
  const nodeImages: string[] = [];
  const rawReviews: Record<string, any>[] = [];

  for (const node of nodes) {
    name ??= firstString(node.name, node.title);
    description ??= firstString(node.description);
    category ??= firstString(node.category);
    if (!brand) brand = typeof node.brand === 'string' ? cleanText(node.brand) : firstString(node.brand?.name);
    const offer = normalizeOffer(node.offers);
    price ??= offer.price;
    currency ??= offer.currency;
    availability ??= offer.availability;
    if (isRecord(node.aggregateRating)) {
      rating ??= toNumber(node.aggregateRating.ratingValue);
      ratingCount ??= toNumber(node.aggregateRating.reviewCount) ?? toNumber(node.aggregateRating.ratingCount);
    }
    nodeImages.push(...ldImagesFromNode(node, baseUrl));
    if (node.review) rawReviews.push(...(Array.isArray(node.review) ? node.review : [node.review]));
  }

  const images = dedupeStrings([...nodeImages, ...ref.images.map((u) => toAbsoluteUrl(u, baseUrl)).filter((u): u is string => Boolean(u))]).slice(0, 10);
  const resolvedBrand = brand ?? ref.brand ?? null;
  let finalName = firstString(name, ref.name, pageTitle, firstMarkdownHeading(markdown)) ?? '';
  const ldNameIsBrandOnly =
    Boolean(resolvedBrand) && finalName.trim().toLowerCase() === resolvedBrand!.trim().toLowerCase();
  if (ldNameIsBrandOnly) {
    // The reference extractor trusts JSON-LD too, so prefer the page title here.
    const alt = tidyStoreTitle(firstString(pageTitle, ref.name) ?? '', resolvedBrand);
    if (alt && alt.toLowerCase() !== resolvedBrand!.trim().toLowerCase()) finalName = alt;
  }
  const finalDescription = firstString(description, ref.description);
  const finalPrice = price ?? ref.price;
  const finalCurrency = normalizeCurrency(currency ?? ref.currency, 'INR');

  // Reviews: JSON-LD <script> blocks in HTML (via reference extractor) + ld_json reviews.
  const ldJsonReviews = rawReviews.flatMap((r) => normalizeLdReviews([r]));
  const allReviewInputs: Array<Record<string, any>> = [
    ...ldJsonReviews.map((r) => ({
      author_name: r.author,
      rating: r.rating,
      title: r.title,
      text: r.text,
      date: r.date,
    })),
    ...ref.reviews.map((r) => ({
      author_name: r.author,
      rating: r.rating,
      title: r.title,
      text: r.text,
      date: r.date,
    })),
    ...(Array.isArray(record.reviews) ? record.reviews : []),
  ];
  const reviews = extractReviews(allReviewInputs, 'marketplace-listing');

  const product: ScrapedProduct = {
    externalId: info.externalId,
    name: finalName,
    description: finalDescription ? truncate(finalDescription, 4000) : null,
    price: finalPrice,
    currency: finalCurrency,
    images,
    brand: resolvedBrand,
    seller: null,
    availability: availability ?? ref.availability ?? null,
    rating: rating ?? ref.rating,
    ratingCount: ratingCount ?? ref.ratingCount,
    category,
    features: [],
    url: info.rawUrl,
    marketplace: info.marketplace,
  };

  return { product, reviews };
}

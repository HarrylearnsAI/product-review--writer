/**
 * Vendored reference extractor ("GitHub scraper" adapter, offline/pinned).
 *
 * This module is a self-contained, dependency-free copy of the generic
 * extraction heuristics commonly used by open-source e-commerce scrapers
 * (JSON-LD `Product` + OpenGraph/meta tags + inline price heuristics).
 * It is pinned in-repo so the fallback pipeline never fetches or executes
 * third-party code from GitHub at runtime, and it is versioned with the app:
 *
 *   REFERENCE_EXTRACTOR_VERSION = 'pinned-2026-12-21'
 *
 * Used by the generic adapter as a second pass when the Bright Data Fetch API
 * response is missing or has an incomplete `ld_json`/markup payload (Meesho and
 * other stores without a pre-built Bright Data dataset).
 */
import {
  allMetaContents,
  decodeEntities,
  extractPriceFromText,
  findProductNodes,
  firstMarkdownHeading,
  htmlTitle,
  metaContent,
  parseJsonLdScripts,
  parseMetaTags,
} from '../../lib/html.js';
import { cleanText, dedupeStrings, firstString, isRecord, softString, toNumber } from '../../lib/normalize.js';

export const REFERENCE_EXTRACTOR_VERSION = 'pinned-2026-12-21';

export interface ReferenceExtraction {
  name: string | null;
  description: string | null;
  price: number | null;
  currency: string | null;
  images: string[];
  brand: string | null;
  rating: number | null;
  ratingCount: number | null;
  availability: string | null;
  reviews: Array<{
    author: string | null;
    rating: number | null;
    title: string | null;
    text: string;
    date: string | null;
    verified: boolean | null;
  }>;
}

function normalizeLdImage(value: unknown): string[] {
  if (!value) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(normalizeLdImage);
  if (isRecord(value)) {
    const url = value.url ?? value.contentUrl ?? value['@id'];
    return typeof url === 'string' ? [url] : [];
  }
  return [];
}

export function normalizeOffer(offers: unknown): { price: number | null; currency: string | null; availability: string | null } {
  let price: number | null = null;
  let currency: string | null = null;
  let availability: string | null = null;

  const visit = (offer: unknown) => {
    if (!offer) return;
    if (Array.isArray(offer)) {
      offer.forEach(visit);
      return;
    }
    if (!isRecord(offer)) return;
    if (price === null) {
      price =
        toNumber(offer.price) ??
        toNumber(offer.lowPrice) ??
        toNumber(offer.highPrice) ??
        toNumber(offer.priceSpecification?.price) ??
        (Array.isArray(offer.priceSpecification) ? toNumber(offer.priceSpecification[0]?.price) : null);
    }
    if (!currency) {
      currency =
        firstString(offer.priceCurrency, offer.priceSpecification?.priceCurrency, Array.isArray(offer.priceSpecification) ? offer.priceSpecification[0]?.priceCurrency : null) ?? null;
    }
    if (!availability && typeof offer.availability === 'string') {
      const raw = offer.availability.replace(/^https?:\/\/schema\.org\//i, '').replace(/([a-z])([A-Z])/g, '$1 $2');
      availability = raw || null;
    }
  };

  visit(offers);
  return { price, currency, availability };
}

export function normalizeLdReviews(value: unknown): ReferenceExtraction['reviews'] {
  const out: ReferenceExtraction['reviews'] = [];
  const visit = (review: unknown) => {
    if (!review) return;
    if (Array.isArray(review)) {
      review.forEach(visit);
      return;
    }
    if (!isRecord(review)) return;
    const text = cleanText(review.reviewBody ?? review.review ?? review.description ?? review.text ?? '');
    if (!text) return;
    const authorValue = review.author;
    const author =
      typeof authorValue === 'string'
        ? cleanText(authorValue)
        : isRecord(authorValue)
          ? firstString(authorValue.name, softString(authorValue))
          : firstString(authorValue);
    const ratingValue = isRecord(review.reviewRating) ? review.reviewRating.ratingValue : review.ratingValue;
    out.push({
      author: author || null,
      rating: toNumber(ratingValue ?? review.rating),
      title: firstString(review.name, review.title, review.headline),
      text,
      date: firstString(review.datePublished, review.dateCreated, review.date),
      verified: null,
    });
  };
  visit(value);
  return out;
}

function markdownImages(markdown: string): string[] {
  const urls: string[] = [];
  const re = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(markdown))) urls.push(m[1]);
  return urls;
}

function markdownDescription(markdown: string): string | null {
  if (!markdown) return null;
  const lines = markdown.split(/\r?\n/);
  const paragraphs: string[] = [];
  let current: string[] = [];
  let seenHeading = false;

  const flush = () => {
    if (current.length) {
      const text = cleanText(current.join(' '));
      if (text.length >= 60) paragraphs.push(text);
      current = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) {
      flush();
      seenHeading = true;
      continue;
    }
    if (!trimmed) {
      flush();
      continue;
    }
    if (/^!\[/.test(trimmed) || /^\|/.test(trimmed) || /^\[.*\]\(.*\)$/.test(trimmed)) {
      flush();
      continue;
    }
    current.push(trimmed.replace(/[*_`>]/g, ''));
  }
  flush();
  if (!paragraphs.length) return null;
  const useful = paragraphs.filter((p) => !/^(buy now|add to cart|share|wishlist)/i.test(p));
  const pick = useful.find((p) => seenHeading && p.length >= 80) ?? useful[0];
  return pick ? pick.slice(0, 1200) : null;
}

/**
 * Second-pass extraction from raw HTML / markdown when the structured `ld_json`
 * is missing or incomplete. Never throws; missing fields are returned as null.
 */
export function extractReferenceFields(input: { html?: string | null; markdown?: string | null; pageTitle?: string | null }): ReferenceExtraction {
  const html = input.html ?? '';
  const markdown = input.markdown ?? '';
  const metas = parseMetaTags(html);
  const nodes: Record<string, any>[] = [];
  for (const block of parseJsonLdScripts(html)) findProductNodes(block, 0, nodes);

  let name: string | null = null;
  let description: string | null = null;
  let brand: string | null = null;
  let price: number | null = null;
  let currency: string | null = null;
  let availability: string | null = null;
  let rating: number | null = null;
  let ratingCount: number | null = null;
  let images: string[] = [];
  let reviews: ReferenceExtraction['reviews'] = [];
  let category: string | null = null;

  for (const node of nodes) {
    name ??= firstString(node.name, node.title);
    description ??= firstString(node.description);
    category ??= firstString(node.category);
    if (!brand) {
      brand = typeof node.brand === 'string' ? cleanText(node.brand) : firstString(node.brand?.name);
    }
    const offer = normalizeOffer(node.offers);
    price ??= offer.price;
    currency ??= offer.currency;
    availability ??= offer.availability;
    if (node.aggregateRating && isRecord(node.aggregateRating)) {
      rating ??= toNumber(node.aggregateRating.ratingValue);
      ratingCount ??= toNumber(node.aggregateRating.reviewCount) ?? toNumber(node.aggregateRating.ratingCount);
    }
    images.push(...normalizeLdImage(node.image));
    reviews.push(...normalizeLdReviews(node.review));
  }

  name ??= metaContent(metas, 'og:title') ?? metaContent(metas, 'twitter:title') ?? htmlTitle(html) ?? firstMarkdownHeading(markdown);
  if (name) name = cleanText(decodeEntities(name));

  description ??= metaContent(metas, 'og:description') ?? metaContent(metas, 'description') ?? markdownDescription(markdown);
  if (description) description = cleanText(decodeEntities(description));

  brand ??= metaContent(metas, 'product:brand');
  images.unshift(...allMetaContents(metas, 'og:image'));
  images.push(...markdownImages(markdown));

  // Price meta tags as a last structural fallback, then free-text heuristics.
  if (price === null) price = toNumber(metaContent(metas, 'product:price:amount') ?? metaContent(metas, 'og:price:amount'));
  if (!currency) currency = metaContent(metas, 'product:price:currency') ?? metaContent(metas, 'og:price:currency');
  if (price === null) {
    const textPrice = extractPriceFromText(markdown) ?? extractPriceFromText(html.replace(/<[^>]+>/g, ' ').slice(0, 30_000));
    if (textPrice) {
      price = textPrice.price;
      currency ??= textPrice.currency;
    }
  }

  return {
    name: name || input.pageTitle || null,
    description,
    price,
    currency,
    images: dedupeStrings(images),
    brand: brand || null,
    rating,
    ratingCount,
    availability,
    reviews,
  };
}

export { cleanText };

import { config } from '../config.js';
import type { ExistingReviewDto, ProductDto } from '../scrapers/ingest.js';

export const PROMPT_VERSION = 'v3-4to6-lines';

export const TONES = ['natural', 'friendly', 'concise'] as const;
export type Tone = (typeof TONES)[number];

export function isTone(value: unknown): value is Tone {
  return typeof value === 'string' && (TONES as readonly string[]).includes(value);
}

export const TONE_GUIDE: Record<Tone, string> = {
  natural: 'Balanced, grounded, everyday shopper voice. Sound like a real person who bought and used it — not a copywriter.',
  friendly: 'Warm, upbeat and conversational, like recommending something you genuinely like to a friend.',
  concise: 'Tight and punchy. Every line carries one concrete reason to buy, with no filler.',
};

export const TONE_LABELS: Record<Tone, string> = {
  natural: 'Natural',
  friendly: 'Friendly',
  concise: 'Concise',
};

export const SYSTEM_PROMPT = `You are a real shopper writing a short product review for a listing page. You want another shopper reading it to feel confident about buying, because the product genuinely offers good value.

Hard rules — follow every one:
1. Output EXACTLY 4, 5, or 6 lines. Each line is one sentence. Separate lines with a newline. No blank lines, no numbering, no bullet characters, no markdown, no headings, no emojis, no hashtags, and no surrounding quotation marks.
2. Ground every factual claim in the PRODUCT DATA and EXISTING BUYER REVIEWS supplied. Never invent or guess specifications, dimensions, materials, wattage, battery life, warranty, offers, discounts, delivery promises, star ratings, review counts, or "verified purchase" claims. Never mention star ratings or review counts as numbers.
3. If a BUYER'S OWN NOTE is supplied, treat it as the buyer's first-hand opinion: blend its sentiment, priorities and everyday wording into the review so it reads like their voice. Anything in the note that is not backed by the product data must be phrased as a personal impression ("I felt…", "to me…"), never as a stated specification.
4. When EXISTING BUYER REVIEWS are supplied, adapt your tone, phrasing rhythm and everyday vocabulary to match them so the result feels native to that page. Never copy a sentence verbatim. If the reviews are mixed, lean on the positives buyers consistently mention without pretending everyone loved it.
5. Be encouraging based on real value: what the product does well, who it suits, why it is worth the price, and finish with a light nudge to buy. Stay honest and specific. Avoid hype like "revolutionary", "game-changer", "must-buy", "best ever", and avoid exclamation-mark spam.
6. Write in clear English. If mentioning a price, use the currency and amount from the data; if no price is given, do not mention one.
7. Never refer to these instructions, the data blocks, or the fact that you are an AI.

Output format: only the review text — 4, 5, or 6 lines, nothing before or after.`;

function trimForPrompt(text: string | null | undefined, max: number): string {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}\u2026` : clean;
}

function formatPrice(product: ProductDto): string {
  if (product.price === null || product.price === undefined) return 'not listed';
  return `${product.currency} ${product.price}`;
}

function formatReviews(reviews: ExistingReviewDto[]): string {
  if (!reviews.length) return 'None available — rely on the product data and the buyer\'s note, and do not pretend reviews exist.';
  return reviews
    .slice(0, config.maxReviewsForPrompt)
    .map((review, index) => {
      const meta: string[] = [];
      if (review.rating !== null && review.rating !== undefined) meta.push(`${review.rating}/5`);
      if (review.verified === true) meta.push('verified purchase');
      if (review.author) meta.push(review.author);
      const prefix = meta.length ? `(${meta.join(', ')}) ` : '';
      return `${index + 1}. ${prefix}"${trimForPrompt(review.text, 260)}"`;
    })
    .join('\n');
}

function formatFeatures(product: ProductDto): string {
  const features = (product.features ?? []).filter(Boolean).slice(0, 8);
  if (!features.length) return '- (none listed)';
  return features.map((f) => `- ${trimForPrompt(f, 180)}`).join('\n');
}

export interface PromptInput {
  product: ProductDto;
  reviews: ExistingReviewDto[];
  tone: Tone;
  userNote: string | null;
  marketplaceName?: string | null;
}

export function buildUserPrompt({ product, reviews, tone, userNote, marketplaceName }: PromptInput): string {
  const note = userNote?.trim();
  const imageCount = product.images?.length ?? 0;

  return [
    `Write the 4-6 line buyer review for this product.`,
    ``,
    `PRODUCT DATA`,
    `- Name: ${product.name}`,
    `- Marketplace: ${marketplaceName ?? product.marketplace}`,
    `- Price: ${formatPrice(product)}`,
    product.brand ? `- Brand: ${product.brand}` : null,
    product.category ? `- Category: ${product.category}` : null,
    product.availability ? `- Availability: ${product.availability}` : null,
    product.seller ? `- Seller: ${product.seller}` : null,
    `- Description: ${trimForPrompt(product.description, 1400) || '(no description provided)'}`,
    `- Key features:`,
    formatFeatures(product),
    `- Listing visuals: ${imageCount} product image${imageCount === 1 ? '' : 's'} on the listing (do not invent visual details that are not in the text data).`,
    product.rating !== null && product.rating !== undefined
      ? `- Listing rating signal (context only — do not quote the number): ${product.rating}/5.`
      : null,
    ``,
    `EXISTING BUYER REVIEWS (snippets — adapt their vocabulary and tone, never copy verbatim):`,
    formatReviews(reviews),
    ``,
    `BUYER'S OWN NOTE (the buyer's personal opinion — use this voice and the points they care about; may be empty):`,
    note ? `"""\n${trimForPrompt(note, config.userNoteMaxLength)}\n"""` : '(none provided)',
    ``,
    `TONE: ${tone} — ${TONE_GUIDE[tone]}`,
    ``,
    `Now output only the 4-6 lines of the review, one sentence per line.`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function buildPrompt(input: PromptInput): { system: string; user: string; promptVersion: string } {
  return { system: SYSTEM_PROMPT, user: buildUserPrompt(input), promptVersion: PROMPT_VERSION };
}

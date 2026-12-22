import { cleanText, isRecord } from './normalize.js';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '\u2019',
  lsquo: '\u2018',
  ldquo: '\u201c',
  rdquo: '\u201d',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  rupee: '\u20b9',
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const hex = body[1]?.toLowerCase() === 'x';
      const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code)) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** Returns all <meta> tags as an attribute map (keyed by property/name/itemprop). */
export function parseMetaTags(html: string): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  const re = /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(parseAttributes(m[0]));
  return out;
}

export function metaContent(metas: Array<Record<string, string>>, key: string): string | null {
  const wanted = key.toLowerCase();
  for (const meta of metas) {
    const name = (meta.property ?? meta.name ?? meta.itemprop ?? '').toLowerCase();
    if (name === wanted && meta.content) return meta.content.trim();
  }
  return null;
}

export function allMetaContents(metas: Array<Record<string, string>>, key: string): string[] {
  const wanted = key.toLowerCase();
  const out: string[] = [];
  for (const meta of metas) {
    const name = (meta.property ?? meta.name ?? meta.itemprop ?? '').toLowerCase();
    if (name === wanted && meta.content) out.push(meta.content.trim());
  }
  return out;
}

/** Parses every <script type="application/ld+json"> block. Invalid blocks are skipped. */
export function parseJsonLdScripts(html: string): unknown[] {
  const out: unknown[] = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const raw = m[1].trim().replace(/^<!--|-->$/g, '').trim();
    if (!raw) continue;
    try {
      out.push(JSON.parse(raw));
    } catch {
      // Some sites emit multiple concatenated JSON objects or trailing commas; try a tolerant pass.
      try {
        out.push(JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')));
      } catch {
        /* ignore malformed block */
      }
    }
  }
  return out;
}

/** Deep-collects objects whose @type includes "Product" from arbitrary JSON-LD. */
export function findProductNodes(value: unknown, depth = 0, out: Record<string, any>[] = []): Record<string, any>[] {
  if (!value || depth > 8) return out;
  if (Array.isArray(value)) {
    for (const item of value) findProductNodes(item, depth + 1, out);
    return out;
  }
  if (!isRecord(value)) return out;

  const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
  const typeNames = types.filter((t): t is string => typeof t === 'string').map((t) => t.toLowerCase());
  if (typeNames.some((t) => t === 'product' || t === 'productgroup' || t.endsWith('/product'))) {
    out.push(value);
  }
  if (value['@graph']) findProductNodes(value['@graph'], depth + 1, out);
  if (value.mainEntity) findProductNodes(value.mainEntity, depth + 1, out);
  if (value.itemListElement) findProductNodes(value.itemListElement, depth + 1, out);
  if (value.hasVariant) findProductNodes(value.hasVariant, depth + 1, out);
  return out;
}

export function htmlTitle(html: string): string | null {
  const m = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return m ? cleanText(decodeEntities(m[1])) || null : null;
}

export function firstMarkdownHeading(markdown: string): string | null {
  const m = markdown.match(/^\s{0,3}#{1,2}\s+(.+)$/m);
  if (!m) return null;
  const text = cleanText(m[1].replace(/[*_`#>]/g, ''));
  return text && text.length <= 300 ? text : null;
}

/** Extracts the first INR-ish price found in free text ("₹1,299", "Rs. 1299", "INR 1,299.00"). */
export function extractPriceFromText(text: string): { price: number; currency: string } | null {
  if (!text) return null;
  const re = /(?:₹|rs\.?|inr|\$|usd|£|gbp|€|eur)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;
  const m = text.match(re);
  if (!m) return null;
  const price = Number.parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(price) || price <= 0) return null;
  const token = m[0].trim().toLowerCase();
  let currency = 'INR';
  if (token.startsWith('$') || token.startsWith('usd')) currency = 'USD';
  else if (token.startsWith('£') || token.startsWith('gbp')) currency = 'GBP';
  else if (token.startsWith('€') || token.startsWith('eur')) currency = 'EUR';
  return { price, currency };
}

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  // "₹1,299.00", "Rs. 1299", "1299.5", "1,299 - 1,499" → first numeric group
  const cleaned = value.replace(/,/g, '');
  const m = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number.parseFloat(m[0]);
  return Number.isFinite(n) ? n : null;
}

export function cleanText(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'string' ? value : String(value);
  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&rsquo;|&#8217;/gi, '\u2019')
    .replace(/&ldquo;|&#8220;/gi, '\u201c')
    .replace(/&rdquo;|&#8221;/gi, '\u201d')
    .replace(/&mdash;|&#8212;/gi, '\u2014')
    .replace(/\u00a0/g, ' ');
  return text.replace(/[ \t\f\v]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

export function firstString(...values: unknown[]): string | null {
  for (const v of values) {
    const s = cleanText(v);
    if (s) return s;
  }
  return null;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}\u2026`;
}

export function toAbsoluteUrl(src: unknown, base: string): string | null {
  if (typeof src !== 'string') return null;
  const raw = src.trim();
  if (!raw) return null;
  try {
    const resolved = new URL(raw, base);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

export function dedupeStrings(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    if (!v) continue;
    const key = v.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Pulls a string out of a value that could be a string, object (name/url) or nested array. */
export function softString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const s = softString(item);
      if (s) return s;
    }
    return null;
  }
  if (isRecord(value)) {
    for (const key of ['name', 'text', 'value', 'title', 'content']) {
      if (typeof value[key] === 'string' && value[key].trim()) return value[key];
    }
  }
  return null;
}

/** Collects image URLs from arbitrary shapes: string, array, or object with url/src/... keys. */
export function collectImageCandidates(value: unknown, depth = 0): string[] {
  if (!value || depth > 4) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((item) => collectImageCandidates(item, depth + 1));
  if (isRecord(value)) {
    for (const key of ['url', 'src', 'large', 'hi_res', 'hiRes', 'image_url', 'imageUrl', 'link', 'original', 'main']) {
      if (typeof value[key] === 'string' && value[key].trim()) return [value[key]];
    }
  }
  return [];
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

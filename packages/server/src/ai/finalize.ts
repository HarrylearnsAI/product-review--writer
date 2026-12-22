/**
 * Turns raw model output into the final 4-6 line review stored in history.
 * Removes markdown artifacts and enforces the line structure where possible
 * without inventing new content.
 */
export interface FinalizedReview {
  text: string;
  lines: string[];
  lineCount: number;
}

const MIN_LINES = 4;
const MAX_LINES = 6;

function splitSentences(line: string): string[] {
  return line
    .split(/(?<=[.!?\u2026])\s+(?=[A-Z0-9"'\u201c\u2018(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function cleanLine(raw: string): string {
  let line = raw.trim();
  // Remove markdown code fences, headings, emphasis, bullets/numbering.
  line = line.replace(/^```[a-z]*\s*/i, '').replace(/```$/g, '');
  line = line.replace(/^#{1,6}\s+/, '');
  line = line.replace(/^>\s?/, '');
  line = line.replace(/^(?:[-*\u2022\u2013\u2014]|\d+[.)])\s+/, '');
  line = line.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1');
  line = line.replace(/^\*(.+)\*$/, '$1');
  // Remove wrapping quotes around a whole line.
  const quoted = line.match(/^["\u201c\u2018'](.+)["\u201d\u2019']$/);
  if (quoted) line = quoted[1].trim();
  line = line.replace(/\s+/g, ' ').trim();
  return line;
}

function mergeToMax(lines: string[], max: number): string[] {
  if (lines.length <= max) return lines;
  return [...lines.slice(0, max - 1), lines.slice(max - 1).join(' ')];
}

function expandToMin(lines: string[], min: number, max: number): string[] {
  // Only redistributes existing sentences; never adds new content.
  const sentences = lines.flatMap(splitSentences).filter(Boolean);
  if (sentences.length >= min && sentences.length <= max) return sentences;
  if (sentences.length > max) return mergeToMax(sentences, max);
  return lines;
}

export function normalizeReviewLines(raw: string): FinalizedReview {
  const withoutFences = raw
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  let lines = withoutFences
    .split('\n')
    .map(cleanLine)
    .filter(Boolean);

  if (lines.length === 1) {
    lines = splitSentences(lines[0]);
  }

  if (lines.length > 0 && lines.length < MIN_LINES) {
    lines = expandToMin(lines, MIN_LINES, MAX_LINES);
  }
  if (lines.length > MAX_LINES) {
    lines = mergeToMax(lines, MAX_LINES);
  }

  // Final dedupe of accidental repeated lines, preserving order.
  const seen = new Set<string>();
  lines = lines.filter((line) => {
    const key = line.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (lines.length > MAX_LINES) lines = mergeToMax(lines, MAX_LINES);
  if (lines.length > 0 && lines.length < MIN_LINES) {
    lines = expandToMin(lines, MIN_LINES, MAX_LINES);
  }
  if (lines.length > MAX_LINES) lines = mergeToMax(lines, MAX_LINES);

  return { text: lines.join('\n'), lines, lineCount: lines.length };
}

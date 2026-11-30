/** Splits a transcript into tokens that keep their exact character span. No lookbehind, no \p{}: both are risky on Hermes. */
export type TokenKind = 'word' | 'num' | 'ord' | 'time' | 'date' | 'label' | 'sym' | 'punct';
export interface Token {
  kind: TokenKind; text: string;
  /** Lower case, straight apostrophes, possessive 's removed. */
  lower: string;
  start: number; end: number;
  /** Starts with a capital letter. */
  cap: boolean;
  /** Touches the previous token. */
  glued: boolean;
  poss: boolean;
}

const L = 'A-Za-z\\u00AA\\u00B5\\u00BA\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u1FFF\\u2C00-\\u2DFF\\u3040-\\uD7FF\\uF900-\\uFDFF\\uFE70-\\uFEFE';
const at = (src: string, flags = '') => new RegExp(src, `y${flags}`);
// Sticky: lastIndex is always set before use, so these carry no state between calls.
const RULES: [RegExp, TokenKind][] = [
  [at('\\d{4}-\\d{1,2}-\\d{1,2}(?![\\d-])'), 'date'],
  [at('\\d{1,2}([/.-])\\d{1,2}\\1\\d{4}(?!\\d)'), 'date'],
  [at('\\d{1,2}/\\d{1,2}(?![\\d/-])'), 'date'],
  [at('\\d{1,2}:\\d{2}(?:\\s?(?:[ap]m\\b|[ap]\\.m\\.))?', 'i'), 'time'],
  [at('\\d{1,2}\\s?(?:[ap]m\\b|[ap]\\.m\\.)', 'i'), 'time'],
  [at('\\d{1,2}(?:st|nd|rd|th)\\b', 'i'), 'ord'],
  [at('\\d+(?:,\\d+)+(?!,?\\d|\\.\\d)'), 'num'], // also "3,50" and "1,2000": one number, flagged by oddGrouping
  [at('(?:\\d{1,3}(?:,\\d{3})+|\\d{1,2}(?:,\\d{2})+,\\d{3}|\\d+)(?:\\.\\d+)?(?![\\d])'), 'num'],
  [at('\\d+'), 'num'],
  [at('(?:rs|pkr|usd|inr|eur|gbp|aed|sar|cad|aud)(?=\\d)', 'i'), 'word'],
  [at('rs\\.(?=\\s?\\d)', 'i'), 'word'],
  [at('us(?=\\$)', 'i'), 'word'],
  [at('(?:mr|mrs|ms|dr)\\.', 'i'), 'word'],
  [at(`[${L}]+\\d[${L}\\d]*`), 'label'],
  [at(`[${L}\\u0300-\\u036F\\u064B-\\u0652]+(?:['\\u2019][${L}]+)*`), 'word'],
];
const TAIL = at(`[${L}]+`);
const SUFFIX = /^(?:k|m|mn|bn|cr|crores?|lakhs?|lacs?|lak|million|thousand|rs|pkr|usd|inr|eur|gbp|aed|sar|rupees?|dollars?|euros?|kgs?|g|gm|gms|grams?|ml|l|ltr|litres?|liters?|km|kms|gb|mb|mins?|hrs?|pcs)$/i;
const KEEP_S = /^(?:it|that|he|she|let|what|there|who|here|how|where|everything|today)$/;
const SYMBOLS = '$€£¥₹₨%&/+-';

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch !== '\n' && /\s/.test(ch)) { i++; continue; }
    let kind: TokenKind = SYMBOLS.includes(ch) ? 'sym' : 'punct';
    let end = i + 1;
    for (const [re, k] of RULES) {
      re.lastIndex = i;
      const m = re.exec(text);
      if (m) { kind = k; end = i + m[0].length; break; }
    }
    if (kind === 'num') { // "7up", "4G", "0300123": labels. "5k", "2kg": number plus a glued unit.
      TAIL.lastIndex = end;
      const m = TAIL.exec(text);
      if (m && !SUFFIX.test(m[0])) { kind = 'label'; end += m[0].length; }
    }
    // Hyphens inside words ("twenty-five", "t-shirt") only separate.
    if (ch === '-' && i > 0 && /[A-Za-z]/.test(text[i - 1] ?? '') && /[A-Za-z]/.test(text[i + 1] ?? '')) { i++; continue; }
    const raw = text.slice(i, end);
    let lower = raw.toLowerCase().replace(/\u2019/g, "'");
    const p = /^(.+)'s$/.exec(lower);
    const poss = !!p && !KEEP_S.test(p[1]!);
    if (poss) lower = p![1]!;
    if (/^(?:s|[a-z]{3,}s)'$/.test(lower)) lower = lower.slice(0, -1);
    lower = lower.replace(/^rs\.$/, 'rs').replace(/^(i|we|they|you)'(?:ve|m|d|re)$/, '$1').replace(/^(he|she|it|that|there)'(?:s|d)$/, '$1');
    if (kind === 'word' && /^(?:mr|mrs|ms|dr)\.$/.test(lower)) lower = lower.slice(0, -1);
    out.push({ kind, text: raw, lower, start: i, end, cap: /^[A-Z\u00C0-\u00DE]/.test(raw), glued: out.length > 0 && out[out.length - 1]!.end === i, poss });
    i = end;
  }
  return out;
}

/** Commas that are not thousands or lakh grouping ("3,50"), or a dot that may be grouping ("45.000"). */
export const oddGrouping = (text: string): boolean => text.includes(',') && !/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$/.test(text);
export const dotGrouping = (text: string): boolean => /^\d{1,3}\.\d{3}$/.test(text) && !/^0/.test(text);

/** Ends a sentence. */
export const isBreak = (t: Token | undefined): boolean => !!t && t.kind === 'punct' && /^[.!?;\n\u2026\u061F\u06D4]$/.test(t.text);

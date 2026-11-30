/** Number normaliser: digits, spoken numbers, currencies. Values are exact integers (micro units, BigInt); no floats. */
import { getCurrency, pow10 } from '@/lib/currency';
import { MAX_AMOUNT_MINOR } from '@/lib/limits';
import { dotGrouping, isBreak, oddGrouping, type Token } from './tokenize';
import { CONNECTORS, HARD_LABELS, LABEL_BEFORE, MONTHS, PREPOSITIONS, QUANTITY_UNITS, SCALES, STOP, TENS, UNITS, VERBS } from './vocab';

const MICRO = BigInt(1_000_000), ZERO = BigInt(0), HUNDRED = BigInt(100);
const big = (n: number) => BigInt(n) * MICRO;

/** Spoken ISO codes. Every currency named in this file must exist in src/lib/currency.ts (parity test). */
export const ISO = new Set('usd pkr inr eur gbp aed sar cad aud jpy cny qar kwd bhd omr chf sgd myr bdt lkr npr thb zar nzd hkd sek nok dkk krw idr'.split(' '));
const DOLLARS = new Set(['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD']), RUPEES = new Set(['PKR', 'INR', 'LKR', 'NPR']);
const DINARS = new Set(['KWD', 'BHD', 'JOD', 'IQD', 'TND', 'LYD']);
const pick = (base: string, group: ReadonlySet<string>, otherwise: string) => (group.has(base) ? base : otherwise);
export const ADJECTIVES: Record<string, string> = {
  'us dollar': 'USD', 'american dollar': 'USD', 'canadian dollar': 'CAD', 'australian dollar': 'AUD', 'singapore dollar': 'SGD', 'new zealand dollar': 'NZD',
  'pakistani rupee': 'PKR', 'indian rupee': 'INR', 'sri lankan rupee': 'LKR', 'nepali rupee': 'NPR', 'saudi riyal': 'SAR', 'qatari riyal': 'QAR',
  'omani rial': 'OMR', 'omani riyal': 'OMR', 'uae dirham': 'AED', 'emirati dirham': 'AED', 'kuwaiti dinar': 'KWD', 'bahraini dinar': 'BHD',
  'british pound': 'GBP', 'turkish lira': 'TRY', 'swiss franc': 'CHF',
};
export interface CurrencyHit { code: string; len: number; sub?: boolean; slang?: boolean }

function nounCurrency(word: string, base: string): Omit<CurrencyHit, 'len'> | undefined {
  switch (word) {
    case '$': case 'dollar': return { code: pick(base, DOLLARS, 'USD') };
    case '€': case 'euro': return { code: 'EUR' };
    case '£': case 'pound': case 'quid': case 'sterling': return { code: 'GBP' };
    case '¥': return { code: base === 'CNY' ? 'CNY' : 'JPY' };
    case 'yen': return { code: 'JPY' };
    case 'yuan': case 'rmb': return { code: 'CNY' };
    case '₹': return { code: 'INR' };
    case '₨': case 'rs': case 'rupee': case 'rupay': case 'rupaye': case 'rupiya': return { code: pick(base, RUPEES, 'PKR') };
    case 'riyal': case 'rial': return { code: pick(base, new Set(['SAR', 'QAR', 'OMR']), 'SAR') };
    case 'dirham': return { code: base === 'MAD' ? 'MAD' : 'AED' };
    case 'dinar': return { code: pick(base, DINARS, 'KWD') };
    case 'lira': return { code: 'TRY' };
    case 'taka': return { code: 'BDT' };
    case 'ringgit': return { code: 'MYR' };
    case 'franc': return { code: 'CHF' };
    case 'rand': return { code: 'ZAR' };
    case 'buck': return { code: base, slang: true };
    case 'cent': return { code: pick(base, new Set([...DOLLARS, 'EUR', 'ZAR']), 'USD'), sub: true };
    case 'paisa': case 'paise': return { code: pick(base, RUPEES, 'PKR'), sub: true };
    case 'pence': case 'penny': case 'pennie': return { code: 'GBP', sub: true };
    case 'fil': return { code: pick(base, new Set([...DINARS, 'AED']), 'AED'), sub: true };
    case 'halala': return { code: 'SAR', sub: true };
    default: return undefined;
  }
}
const one = (w: string) => (w === 'rs' || w.length < 4 ? w : w.replace(/s$/, ''));

export function currencyAt(T: readonly Token[], i: number, base: string): CurrencyHit | undefined {
  const t = T[i], n = T[i + 1], n2 = T[i + 2];
  if (!t || (t.kind !== 'word' && t.kind !== 'sym')) return undefined;
  if (t.lower === 'us' && n?.text === '$') return { code: 'USD', len: 2 };
  if (n?.kind === 'word') {
    const two = ADJECTIVES[`${t.lower} ${one(n.lower)}`];
    if (two) return { code: two, len: 2 };
    const three = n2 && ADJECTIVES[`${t.lower} ${n.lower} ${one(n2.lower)}`];
    if (three) return { code: three, len: 3 };
  }
  if (t.lower === '/' && n?.text === '-') return { code: base, len: 2 };
  if (ISO.has(t.lower)) return { code: t.lower.toUpperCase(), len: 1 };
  const c = nounCurrency(one(t.lower), base);
  return c && { ...c, len: 1 };
}

export interface NumberPhrase {
  from: number; to: number; micro: bigint | null; ambiguous: boolean; scaled: boolean; literal: boolean;
  /** Ends in words below 100 that may be a second amount: "eight hundred | fifty" or "two thousand and | fifty". */
  tail?: 'plain' | 'and';
}

function decimal(text: string): bigint {
  const [int = '0', frac = ''] = text.replace(/,/g, '').split('.');
  return BigInt(int) * MICRO + BigInt((frac + '000000').slice(0, 6));
}
const small = (t: Token | undefined) => (t?.kind === 'word' ? UNITS[t.lower] ?? TENS[t.lower] : undefined);
const scaleOf = (t: Token | undefined): number | undefined =>
  !t || t.kind !== 'word' || (t.lower === 'm' && !t.glued) ? undefined : Object.hasOwn(SCALES, t.lower) ? SCALES[t.lower] : undefined;
const isHundred = (t: Token | undefined) => t?.lower === 'hundred' || t?.lower === 'hundreds';

/** Reads the longest number starting at token `i`, without any currency. */
export function readNumber(T: readonly Token[], i: number, blocked?: readonly boolean[]): NumberPhrase | undefined {
  const tok = (k: number) => (blocked?.[k] ? undefined : T[k]);
  const word = (k: number) => tok(k)?.lower;
  const magnitude = (k: number) => (isHundred(tok(k)) ? HUNDRED : scaleOf(tok(k)) ? BigInt(scaleOf(tok(k))!) : undefined);
  const start = word(i);
  if (!tok(i)) return undefined;
  const make = (to: number, micro: bigint | null, ambiguous: boolean, scaled = true): NumberPhrase => ({ from: i, to, micro, ambiguous, scaled, literal: false });

  { // half a million, quarter million, a couple of hundred, a few thousand, thousands
    let p = i + (start === 'a' || start === 'an' ? 1 : 0);
    const w = word(p);
    if (w === 'half' || w === 'quarter' || w === 'couple' || w === 'few' || w === 'several') {
      const first = p++;
      while (word(p) === 'of' || word(p) === 'a') p++;
      const m = magnitude(p);
      if (m && (p > first)) {
        if (w === 'half') return make(p + 1, (m * MICRO) / BigInt(2), false);
        if (w === 'quarter') return make(p + 1, (m * MICRO) / BigInt(4), false);
        return make(p + 1, w === 'couple' ? m * BigInt(2) * MICRO : null, true);
      }
      return undefined;
    }
    if (start && /^(?:hundreds|thousands|lakhs|lacs|millions|crores)$/.test(start)) return make(i + 1, null, true);
  }

  let p = i, total = ZERO, cur: bigint | null = null, last = ZERO, kind = 'none', amb = false, scaled = false, groupStart = i, literal = false, sawAnd = false;
  let undo: { p: number; cur: bigint; kind: string } | undefined;
  for (;;) {
    const t = tok(p);
    if (!t) break;
    if (p === i && (t.lower === 'a' || t.lower === 'an') && magnitude(p + 1)) { cur = MICRO; kind = 'unit'; p++; continue; }
    if (t.kind === 'num') {
      const v = decimal(t.text);
      if (oddGrouping(t.text)) amb = true;
      if (cur === null && (p === i || kind === 'scaled') && (last === ZERO || v < last)) { groupStart = p; cur = v; kind = 'lit'; literal = p === i; p++; continue; }
      if (kind === 'hund' && v < big(100) && v % MICRO === ZERO) { undo = { p, cur: cur!, kind }; cur = cur! + v; kind = 'added'; p++; continue; }
      break;
    }
    const s = small(t);
    if (s !== undefined) {
      const v = big(s), tens = Object.hasOwn(TENS, t.lower);
      if (cur === null) { groupStart = p; cur = v; kind = tens ? 'tens' : s < 10 ? 'unit' : 'teen'; p++; continue; }
      if (kind === 'tens' && !tens && s > 0 && s < 10) { cur += v; kind = 'tensunit'; p++; continue; }
      if (kind === 'hund') { undo = { p, cur, kind }; cur += v; kind = tens ? 'tens' : 'added'; p++; continue; }
      // "two fifty", "fifteen fifty": said for 250 and 1550, but not certain.
      if (!undo && s >= 10 && (kind === 'teen' || kind === 'tens' || kind === 'tensunit' || (kind === 'unit' && T[p - 1]?.lower !== 'a')) && cur > ZERO) {
        cur = cur * HUNDRED + v; kind = tens ? 'tens' : 'added'; amb = true; p++; continue;
      }
      break;
    }
    if (/^(?:oh|o)$/.test(t.lower) && cur !== null && cur > ZERO && cur < big(100) && kind !== 'lit' && kind !== 'frac' && last === ZERO) { // "one oh five"
      const u = tok(p + 1)?.kind === 'word' ? UNITS[word(p + 1)!] : undefined;
      if (u === undefined || u === 0 || u > 9) break;
      cur = cur * HUNDRED + big(u); kind = 'added'; amb = true; p += 2; continue;
    }
    if (isHundred(t)) {
      if (undo) { p = undo.p; cur = undo.cur; kind = undo.kind; break; } // "five hundred | two hundred"
      if (cur === null && p === i) { cur = big(100); kind = 'hund'; scaled = true; p++; continue; }
      if (cur !== null && cur < big(100) && kind !== 'hund') { cur *= HUNDRED; kind = 'hund'; scaled = true; p++; continue; }
      break;
    }
    const sc = scaleOf(t);
    if (sc !== undefined) {
      const bare = cur === null;
      if (bare && (p !== i || /^(?:k|m|mn|bn|cr|grand|lak)$/.test(t.lower))) break;
      const m = BigInt(sc);
      if (last !== ZERO && m * MICRO >= last) { p = groupStart; cur = null; break; }
      total += (cur ?? MICRO) * m; cur = null; last = m * MICRO; kind = 'scaled'; scaled = true; undo = undefined; p++; continue;
    }
    if (t.lower === 'point' && p === i && cur === null && (UNITS[word(p + 1) ?? ''] !== undefined || tok(p + 1)?.kind === 'num')) { cur = ZERO; kind = 'unit'; } // "point five lakh"
    if (t.lower === 'point' && cur !== null && kind !== 'hund') {
      let digits = '', q = p + 1;
      for (; ; q++) {
        const d = tok(q), u = d && UNITS[d.lower];
        if (d?.kind === 'num' && /^\d+$/.test(d.text)) digits += d.text;
        else if (u !== undefined && u < 10) digits += String(u);
        else break;
      }
      if (!digits) break;
      cur += BigInt((digits + '000000').slice(0, 6)); kind = 'frac'; p = q; continue;
    }
    if (t.lower === 'and') {
      if (cur !== null && kind !== 'hund' && (word(p + 1) === 'a' || word(p + 1) === 'one') && word(p + 2) === 'half') { cur += MICRO / BigInt(2); kind = 'frac'; p += 3; continue; }
      const n = tok(p + 1), ns = small(n) ?? (n?.kind === 'num' && /^\d{1,2}$/.test(n.text) ? Number(n.text) : undefined);
      if (kind === 'hund' && ns !== undefined && ns > 0) {
        let q = p + 2;
        if (n!.kind === 'word' && ns >= 20 && small(tok(q)) !== undefined && small(tok(q))! < 10) q++;
        if (isHundred(tok(q))) break;
        if (scaleOf(tok(q)) && ns < 20) amb = true;
        undo = { p, cur: cur!, kind };
        cur = cur! + big(ns);
        if (q > p + 2) cur += big(small(tok(q - 1))!);
        kind = 'added'; sawAnd = true; p = q; continue;
      }
      if (kind === 'scaled' && cur === null && n) {
        const r = readNumber(T, p + 1, blocked);
        if (r?.micro != null && r.micro > ZERO && r.micro < last && (ns !== undefined || r.micro >= big(100) || n.lower === 'a')) {
          if (r.micro >= big(100)) amb = true;
          total += r.micro; amb ||= r.ambiguous; sawAnd = true; p = r.to;
        }
        break;
      }
      break;
    }
    if (t.text === ',' && kind === 'scaled' && cur === null) { // "two thousand, five hundred rupees"
      const r = readNumber(T, p + 1, blocked);
      if (r?.micro != null && r.micro < last && r.micro >= big(100) && (currencyAt(T, r.to, 'PKR') || (VERBS.has(word(i - 1) ?? '') && /^(?:on|for)$/.test(word(r.to) ?? '')))) { total += r.micro; amb = true; p = r.to; }
      break;
    }
    break;
  }
  if (p === i) return undefined;
  const rest = cur ?? ZERO, micro = total + rest;
  // "five thousand five", "two lakh fifty": often said for 5500 and 250000.
  if (last >= big(1000) && rest > ZERO && !sawAnd && kind !== 'frac' && (rest < big(10) || (last >= big(100_000) && rest < big(100)))) amb = true;
  const tens = micro % big(100), tail = !literal && scaled && micro > big(100) && tens > ZERO && tens % MICRO === ZERO ? (sawAnd ? 'and' as const : 'plain' as const) : undefined;
  return { from: i, to: p, micro, ambiguous: amb, scaled, literal, ...(tail ? { tail } : {}) };
}

/** Value of a spoken or written number, as a plain decimal string; undefined when it is not one complete number. */
export function normalizeNumber(T: readonly Token[]): string | undefined {
  const r = readNumber(T, 0);
  if (!r || r.to !== T.length || r.micro === null) return undefined;
  const frac = (r.micro % MICRO).toString().padStart(6, '0').replace(/0+$/, '');
  return `${r.micro / MICRO}${frac ? `.${frac}` : ''}`;
}

/** Exact conversion. `exact` is false when the spoken value has more decimals than the currency. */
export function toMinor(micro: bigint, currency: string): { minor: number | null; exact: boolean } {
  const scaled = micro * pow10(getCurrency(currency).exponent);
  const exact = scaled % MICRO === ZERO;
  const v = (scaled + MICRO / BigInt(2)) / MICRO;
  return v <= ZERO || v > BigInt(MAX_AMOUNT_MINOR) ? { minor: null, exact: false } : { minor: Number(v), exact };
}

export interface Amount {
  from: number; to: number; micro: bigint | null; currency?: string; ambiguous: boolean; slang: boolean;
  /** Replaced by a spoken correction, or a second alternative; never becomes an entry. */
  dead: boolean;
  /** Correction that replaced an earlier amount. */
  corrected: boolean;
  /** Replaced by a correction further on: its words stay a piece of their own. */
  orphan?: boolean;
  /** A correction that also changed the direction ("paid 500, sorry, received 500"). */
  conflict?: boolean;
  /** What was left after change was given back ("1000 ... returned 260, so milk was 740"). */
  net?: boolean;
  tail?: 'plain' | 'and';
  /** "45.000": the dot may be a thousands separator. */
  dot?: boolean;
}

const APPROX = /^(?:around|about|roughly|approximately|almost|nearly|approx|maybe|probably|perhaps)$/;
const contentWord = (t: Token | undefined) => !!t && t.kind === 'word' && !STOP.has(t.lower) && !VERBS.has(t.lower) && !PREPOSITIONS.has(t.lower);
const QUANTITY_OR_PLURAL = (t: Token | undefined) => contentWord(t) || QUANTITY_UNITS.has(t?.lower ?? '');
const splitter = (t: Token | undefined) => !t || isBreak(t) || t.text === ',' || CONNECTORS.has(t.lower);

/** "320 per kg", "270 a litre": a price for one, never multiplied. Monthly and yearly prices are the amount itself. */
const said = (T: readonly Token[], from: number, to: number) => T.slice(Math.max(0, from), to).map((t) => t.lower).join(' ');
export const unitPrice = (T: readonly Token[], to: number): boolean => {
  const w = T[to]?.lower ?? '', u = T[to + 1]?.lower ?? '';
  if (/^(?:ago|back|earlier|later)$/.test(T[to + 2]?.lower ?? '')) return false;
  if (T[to]?.text === '/') return QUANTITY_UNITS.has(u) && !/^(?:month|year)s?$/.test(u);
  if (w === 'per') return !/^(?:month|year|annum)$/.test(u);
  if (w === 'for' && (u === 'each' || u === 'one')) return true;
  return /^(?:a|an|every)$/.test(w) && (QUANTITY_UNITS.has(u) || /^(?:kilo|kg|litre|liter|dozen|piece|hour|day|night|person|head|packet|box|bottle|plate|cup|ticket|metre|meter|yard)$/.test(u)) && !/^(?:month|year|couple)$/.test(u);
};
/** Words about sharing or repeating, anywhere in the entry: the spoken number may not be the whole price. */
export const sharedPrice = (T: readonly Token[], from: number, to: number): boolean => T.slice(from, to).some((t, i) => {
  const next = T[from + i + 1]?.lower ?? '', next2 = T[from + i + 2]?.lower ?? '';
  return /^(?:each|apiece|twice|thrice)$/.test(t.lower) || (/^(?:split|divided|divide|shared|splitting)$/.test(t.lower) && (/^(?:between|among|amongst|by|into|with|it)$/.test(next) || next === 'the')) || (/^(?:my|our)$/.test(t.lower) && next === 'share' && next2 === 'of');
});

/** Every money amount in the transcript. `blocked` marks date tokens. */
export function findAmounts(T: readonly Token[], blocked: readonly boolean[], base: string): Amount[] {
  type Cand = Amount & { plain: boolean; phrase: NumberPhrase };
  const cands: Cand[] = [];
  for (let i = 0; i < T.length;) {
    if (blocked[i]) { i++; continue; }
    const start = i; let cur = currencyAt(T, i, base);
    let num: NumberPhrase | undefined;
    if (cur && !cur.sub) {
      let j = i + cur.len;
      if (T[j]?.text === '.' && T[j]?.glued && T[j + 1]?.kind === 'num') j++;
      num = readNumber(T, j, blocked);
      if (!num) { i += cur.len; continue; }
    } else {
      cur = undefined;
      num = readNumber(T, i, blocked);
    }
    if (!num) { i++; continue; }
    let { micro } = num, to = num.to, ambiguous = num.ambiguous, currency = cur?.code, slang = !!cur?.slang;
    const suffix = currencyAt(T, to, base);
    const weight = suffix && /^pounds?$/.test(T[to]!.lower) && T[to + 1]?.lower === 'of';
    if (suffix && !weight && !blocked[to]) {
      if (suffix.sub) {
        if (!currency) { currency = suffix.code; micro = micro === null ? null : micro / HUNDRED; to += suffix.len; }
      } else if (!currency || currency === suffix.code || cur?.slang) {
        currency = suffix.code; slang = !!suffix.slang; to += suffix.len;
      } else if (T[start]?.text === '$' && suffix.code !== base) { // "$20 CAD"
        currency = suffix.code; to += suffix.len;
      }
    }
    if (currency && micro !== null && !weight && !suffix?.sub) { // "12 dollars (and) 50 cents", "12 dollars 50"
      const j = to + (T[to]?.lower === 'and' ? 1 : 0);
      const r = suffix ? readNumber(T, j, blocked) : undefined;
      if (r?.micro != null && r.micro < big(100) && !r.scaled) {
        const sub = currencyAt(T, r.to, base), n = T[r.to];
        if (sub?.sub) { micro += r.micro / HUNDRED; to = r.to + sub.len; }
        else if (j === to && r.micro >= big(10) && !sub && (!n || n.kind === 'punct' || /^(?:on|for|at|and|plus|also|then|but)$/.test(n.lower))) { micro += r.micro / HUNDRED; to = r.to; ambiguous = true; }
      }
    }
    const plain = !currency && !num.scaled && !cur;
    const dot = T.slice(start, to).some((t) => t.kind === 'num' && dotGrouping(t.text));
    cands.push({ from: start, to, micro, ...(currency ? { currency } : {}), ambiguous, slang, dead: false, corrected: false, plain, phrase: num, ...(num.tail ? { tail: num.tail } : {}), ...(dot ? { dot } : {}) });
    i = Math.max(to, i + 1);
  }

  const window = (c: Cand, other: Cand) => {
    const [a, b] = c.from < other.from ? [c, other] : [other, c];
    for (let k = a.to; k < b.from; k++) if (splitter(T[k])) return false;
    return true;
  };
  const sentence: number[] = [];
  T.forEach((t, k) => sentence.push((k ? sentence[k - 1]! : 0) + (isBreak(t) ? 1 : 0)));
  const sameSentence = (c: Cand, o: Cand) => sentence[c.from] === sentence[o.from];
  const isAmount = (c: Cand): boolean => {
    const prev = T[c.from - 1], next = T[c.to], first = T[c.from]!, nextW = next?.lower ?? '';
    if (next?.text === '%' || nextW === 'percent') return false;
    if (/^notes?$/.test(nextW) && cands.some((o) => o !== c && sameSentence(c, o))) return false; // "paid with a 5000 note"
    if (!c.plain) return true;
    if (c.micro === null) return true;
    const isWeight = /^pounds?$/.test(nextW);
    if (QUANTITY_UNITS.has(nextW) || isWeight) return false;
    if (first.kind === 'num' && (/^0\d/.test(first.text) || (/^\d{11,}$/.test(first.text)))) return false;
    if (first.kind === 'num' && prev?.kind === 'num' && /^0\d/.test(prev.text)) return false; // "0300 1234567"
    if (first.glued && prev && /[/:-]/.test(prev.text) && T[c.from - 2]?.kind === 'num') return false;
    const others = cands.filter((o) => o !== c && window(c, o)), near = cands.some((o) => o !== c && sameSentence(c, o));
    if (prev && LABEL_BEFORE.has(prev.lower) && !VERBS.has(prev.lower) && /^\d{1,4}$/.test(first.text) && c.micro < big(2000)) return false;
    if (prev && /^\d+$/.test(first.text) && near && (prev.lower === 'number' || HARD_LABELS.has(prev.lower) || (/^(?:order|ticket|token|receipt|flight|bill)$/.test(prev.lower) && T.slice(c.to, c.to + 4).some((t) => VERBS.has(t.lower)) && cands.some((o) => o.from > c.to && sameSentence(c, o)) && /^\d{3,}$/.test(first.text) && c.micro % big(50) !== ZERO))) return false; // "order number 4567 paid 1200"
    if (prev?.lower === 'bus' && others.length > 0 && /^\d{1,3}$/.test(first.text) && (/^(?:the|on|in|took|take|by|number)$/.test(T[c.from - 2]?.lower ?? '') || VERBS.has(nextW))) return false;
    if (/^(?:seven|7)$/.test(first.lower) && nextW === 'up') return false;
    if (nextW === 'x' && T[c.to + 1]?.kind === 'num') return false;
    if (prev && (Object.hasOwn(MONTHS, prev.lower) && (prev.cap || !/^(?:may|mar|march)$/.test(prev.lower))) && (c.micro <= big(31) || /^(?:19|20)\d\d$/.test(first.text)) && !/^(?:may|mar|march)$/.test(prev.lower)) return false;
    if (prev?.lower === 'past' || (prev?.lower === 'to' && /^(?:quarter|half)$/.test(T[c.from - 2]?.lower ?? ''))) return false;
    const n = c.micro % MICRO === ZERO ? Number(c.micro / MICRO) : -1;
    if (prev?.lower === 'at' && n >= 1 && n <= 12) return false;
    if (n >= 2000 && n <= 2035 && /^\d{4}$/.test(first.text) && /^(?:in|since|of|year|for|till|until|from|next)$/.test(prev?.lower ?? '') && ((others.length > 0 && prev!.lower !== 'for') || (prev!.lower === 'for' && near && VERBS.has(nextW)))) return false;
    if (first.lower === 'one' && c.phrase.to === c.from + 1 && first.kind === 'word') return false;
    const counting = (t: Token | undefined) => t?.kind === 'word' && Object.hasOwn(UNITS, t.lower);
    if (first.kind === 'word' && n <= 12 && n >= 0 && (counting(prev) || counting(next) || nextW === 'of')) return false; // "one two", "two of us"
    if (n < 0 || n > 100) return true;
    const bigger = others.some((o) => o.micro === null || !o.plain || o.micro > c.micro!);
    const adjective = contentWord(next) && contentWord(T[c.to + 1]) && /s$/.test(T[c.to + 1]!.lower);
    const plural = contentWord(next) && ((/s$/.test(nextW) && !/(?:ss|us|is|^gas)$/.test(nextW)) || adjective) && !currencyAt(T, c.to, base);
    // "3 chai and 2 paratha 380"
    if (n >= 1 && n <= 12 && !contentWord(prev) && !PREPOSITIONS.has(prev?.lower ?? '') && contentWord(next) && cands.some((o) => o !== c && o.from > c.to && o.micro !== null && o.micro >= c.micro! * BigInt(20) && sameSentence(c, o))) return false;
    // "tea 20 snacks 30": the number belongs to the word before it.
    if (n <= 20 && plural && contentWord(prev) && cands.some((o) => o.from === c.to + 1)) return true;
    if (n <= 20 && plural) return false; // "3 shirts", "two large coffees"
    if (bigger && contentWord(next)) {
      const price = others.find((o) => o.micro === null || !o.plain || o.micro > c.micro!)!;
      if (price.from > c.to && T.slice(c.to, price.from).some((t) => /^(?:for|at|worth|cost|costs|costing|charged|was|were|is)$/.test(t.lower))) return false;
      if (price.to <= c.from && /^(?:on|for|of|with|buy|buying)$/.test(prev?.lower ?? '')) return false;
    }
    if (n <= 12 && bigger && /^(?:for|of|with|at)$/.test(prev?.lower ?? '')) return false; // "dinner for two 3000"
    if (n <= 12 && bigger && contentWord(next) && n > 0 && n <= 5 && first.kind === 'word') return false;
    return true;
  };
  // "2 pizzas and 1 drink": a counted list stays a list.
  const rejected: Cand[] = [];
  const counted = (c: Cand) => {
    const prev = T[c.from - 1]?.lower, last = rejected[rejected.length - 1];
    if (!c.plain || c.micro === null || c.micro > big(20) || !contentWord(T[c.to])) return false;
    if (c.micro === MICRO) return true;
    return !!last && (prev === 'and' || prev === ',') && c.from - last.to <= 5 && QUANTITY_OR_PLURAL(T[last.to]);
  };
  // "500-600" is a range and "1500/2" a share: the first number is kept, flagged, with the larger end of a range.
  for (const c of cands) {
    const sign = T[c.from - 1], a = cands.find((o) => o.to === c.from - 1);
    if (!a || !sign?.glued || !T[c.from]!.glued || !/^[-/]$/.test(sign.text) || c.micro === null || a.micro === null || c.micro === ZERO) continue;
    const phone = [a, c].some((x) => /^0\d|^\d{7,}/.test(T[x.from]!.text)) || (T[c.to]?.text === sign.text && T[c.to]!.glued && T[c.to + 1]?.kind === 'num');
    if (phone) { a.micro = ZERO; continue; }
    a.ambiguous = true;
    if (sign.text === '-' && c.micro > a.micro) a.micro = c.micro;
    if (c.currency && !a.currency) a.currency = c.currency;
    a.plain &&= c.plain;
  }
  // "eggs 12 360", "2 1500 rupee shirts": a small count in front of the price.
  const count = (c: Cand) => {
    const b = cands.find((o) => o.from === c.to);
    if (!b || !c.plain || !c.phrase.literal || c.phrase.scaled || c.micro === null || b.micro === null || c.micro > big(24) || c.micro === ZERO || b.micro <= c.micro) return false;
    b.ambiguous = true;
    return true;
  };
  const kept = cands.filter((c) => {
    const phone = c.micro === ZERO && /^-$/.test(T[c.to]?.text ?? '');
    const glued = T[c.from]!.glued && /^[-/]$/.test(T[c.from - 1]?.text ?? '') && cands.some((o) => o.to === c.from - 1);
    const ok = !phone && !glued && isAmount(c) && !counted(c) && !count(c);
    if (!ok) rejected.push(c);
    return ok;
  });
  const roundScale = (c: Cand) => c.phrase.scaled && c.micro !== null;
  for (const c of kept) {
    const prev = T[c.from - 1], prev2 = T[c.from - 2], next = T[c.to];
    if (T[c.from]!.kind === 'word' && prev?.kind === 'word' && Object.hasOwn(UNITS, prev.lower) && c.phrase.scaled) c.ambiguous = true; // "two three hundred"
    if (prev?.lower === 'minus' || (prev?.text === '-' && T[c.from]!.glued) || prev?.text === '/') c.ambiguous = true;
    if (prev?.text === '.' && T[c.from]!.glued && !prev.glued) c.ambiguous = true; // ".5 lakh"
    if (prev?.lower === 'x' || /(?:^| )(?:half|third|quarter|percent|most|some|part) of(?: (?:the|my|his|her|their|about))?$/.test(said(T, c.from - 4, c.from)) || /^notes?$/.test(next?.lower ?? '')) c.ambiguous = true;
    if (unitPrice(T, c.to)) c.ambiguous = true;
    // "lunch 5 and dinner 7 hundred": the scale may cover both.
    if (c.plain && c.phrase.literal && c.micro !== null && c.micro < big(10) && kept.some((o) => o !== c && roundScale(o) && sameSentence(c, o))) c.ambiguous = true;
    if (prev && APPROX.test(prev.lower)) c.ambiguous = true;
    if (prev?.lower === 'than' && prev2 && /^(?:more|less)$/.test(prev2.lower)) c.ambiguous = true;
    if (next && /^(?:each|apiece|something|ish|odd)$/.test(next.lower)) c.ambiguous = true;
  }
  return kept.map(({ plain: _p, phrase: _n, ...a }) => a);
}

/** Longest first. `strong` phrases say plainly that the last thing was wrong. */
const MARKS: readonly (readonly [string, boolean])[] = ([
  ['i made a mistake', true], ['i meant to say', true], ['i mean to say', true], ['change that to', true], ['change it to', true], ['made a mistake', true],
  ['no wait', true], ['wait no', true], ['i mean', true], ['i meant', true], ['scratch that', true], ['make that', true], ['make it', true], ['no no', true], ['my mistake', true], ['my bad', true],
  ['change that', true], ['change to', true], ['but really', true], ['or rather', true], ['correction', true],
  ['let me think', false], ['let me see', false], ['hold on', false], ['hang on', false], ['no', false], ['wait', false], ['sorry', false], ['oops', false], ['actually', false], ['rather', false], ['nope', false],
] as [string, boolean][]);
const MARK_HEADS: ReadonlySet<string> = new Set(MARKS.map(([text]) => text.split(' ')[0]!));
export interface Marker { from: number; to: number; strong: boolean }

/** "had to wait", "no problem", "sorry for": ordinary speech, not a correction. */
function ordinary(T: readonly Token[], k: number): boolean {
  const w = T[k]!.lower, prev = T[k - 1]?.lower ?? '', next = T[k + 1]?.lower ?? '';
  if (w === 'wait') return /^(?:to|the|a|long|had|can't|will|didn't)$/.test(prev) || /^(?:for|time|until|till)$/.test(next);
  if (w === 'no') return /^(?:one|problem|idea|more|longer|matter|doubt|money|need|reason|clue)$/.test(next) || /^(?:is|was|are|were|had|has|have|with|there)$/.test(prev);
  if (w === 'sorry') return /^(?:for|about|to)$/.test(next) || /^(?:am|was|said|say|felt|feel)$/.test(prev);
  if (w === 'rather') return /^(?:than|expensive|cheap|costly|big|small|good|bad)$/.test(next) || /^(?:would|i'd|is|was)$/.test(prev);
  return false;
}

/** Spoken corrections: "no wait", "sorry", "I mean", "make that". */
export function findMarkers(T: readonly Token[]): Marker[] {
  const out: Marker[] = [];
  const phrase = (k: number, text: string): number => { // end of the phrase at k, or -1; commas may sit between its words
    let j = k;
    for (const w of text.split(' ')) {
      if (j > k && T[j]?.text === ',') j++;
      if (T[j]?.lower !== w) return -1;
      j++;
    }
    return j;
  };
  for (let i = 0; i < T.length; i++) {
    let j = i, strong = false;
    for (;;) {
      let k = j;
      while (j > i && T[k]?.text === ',') k++;
      const hit = MARK_HEADS.has(T[k]?.lower ?? '') ? MARKS.map(([text, s]) => [phrase(k, text), s] as const).find(([end]) => end > 0) : undefined;
      if (hit && !(hit[0] === k + 1 && ordinary(T, k))) { strong ||= hit[1]; j = hit[0]; }
      else if (T[k]?.lower === 'instead' && j > i) j = k + 1;
      else break;
    }
    if (j > i) { out.push({ from: i, to: j, strong }); i = j - 1; }
  }
  return out;
}


/**
 * Numbers that only describe another amount: "2000 of the 5000 he owes", "down from 5000", "a 1000 discount", "300 change",
 * "of which 500", "which is 56000 rupees". They are marked dead and glued to the amount they describe.
 */
export function applyContext(T: readonly Token[], amounts: Amount[], base: string): [number, number][] {
  const glue: [number, number][] = [];
  const kill = (x: Amount, keep: Amount, unsure: boolean) => { x.dead = true; keep.ambiguous ||= unsure; glue.push([Math.min(x.from, keep.from), Math.max(x.to, keep.to)]); };
  const code = (x: Amount) => x.currency ?? base;
  for (let i = 0; i < amounts.length; i++) {
    const b = amounts[i]!;
    if (b.dead) continue;
    const before = amounts.slice(0, i).reverse().find((x) => !x.dead), c = amounts[i + 1];
    const a = before && !T.slice(before.to, b.from).some((t) => isBreak(t)) ? before : undefined;
    const lead = said(T, b.from - 4, b.from), after = said(T, b.to, b.to + 3), gap = a ? said(T, a.to, b.from) : '';
    if (a && /^(?:from|against|towards?|off) (?:the|my|his|her|their)$/.test(gap) && /\b(?:owes?|owed|loan|debt|lent|borrowed|udhaar)\b/.test(said(T, b.to, b.to + 4))) { kill(b, a, false); continue; }
    if (a && a.micro === b.micro && /^,? ?(?:yes|yeah|right|okay|ok|exactly)(?: (?:it was|that is|that's))?$/.test(gap)) { kill(b, a, false); continue; } // "450, yes 450"
    if (a && /^(?:\S+ ){1,2}(?:for|at)$/.test(gap) && /^(?:after|with) (?:the |a )?(?:discount|sale)/.test(after)) { kill(a, b, true); b.corrected = true; continue; }
    if (a && /^(?:out )?of(?: (?:the|my|his|her|their|a|that|total))*$/.test(gap) && a.micro !== null && b.micro !== null && b.micro >= a.micro) { kill(b, a, false); continue; }
    if (c && !c.dead && !a && /^out of (?:the|my)$/.test(said(T, b.from - 3, b.from)) && b.micro !== null && c.micro !== null && b.micro >= c.micro && !T.slice(b.to, c.from).some((t) => isBreak(t))) { kill(b, c, false); continue; } // "out of the 10000 I borrowed I returned 4000"
    if (a && /^(?:each|apiece|per \S+|an? \S+)(?: ,)? (?:so|total|that is|that's|makes|=)(?: (?:total|a total of))?$/.test(gap) && (/total$/.test(gap) || /^(?:total|in total|altogether)\b/.test(after))) { kill(a, b, false); continue; } // "at 800 each, so 1600 total"
    const reduced = /(?:^| )(?:(?:down|reduced|discounted|marked down|cut) from|instead of|rather than)(?: (?:the|rs|about))?$/.test(lead);
    if (reduced && a) { kill(b, a, false); continue; }
    if (reduced && c && !T.slice(b.to, c.from).some((t) => isBreak(t))) { kill(b, c, false); continue; }
    const off = /^(?:discount|off(?! (?:to|from work)))(?: |$)/.test(after) || /discount of(?: (?:rs|about))?$/.test(lead), change = /^(?:in |as |of )?change(?! (?:of|the|to))(?: |$)/.test(after);
    if (off || change) {
      if (a) { kill(b, a, true); continue; }
      if (c && !T.slice(b.to, c.from).some((t) => isBreak(t))) { kill(b, c, change); continue; }
      b.ambiguous = true;
    }
    if (a && (/(?:of which|out of which|including|includes|inclusive of)(?: (?:the|rs|a|about|around))?$/.test(lead) || (/^of (?:that|it|this|them|those|which)(?: |$)/.test(after) && /(?:^|,|and|with|\() ?$/.test(gap.slice(-4)) && !/\b(?:used|spent|paid)$/.test(gap)))) { kill(b, a, false); continue; }
    if (a && code(a) !== code(b)) {
      if (a.currency && b.currency && /(?:(?:which|that) (?:is|was)|that's|equals|equal to|equivalent to|equal|means|=)(?: (?:about|around|roughly))?$|^,? ?(?:or |so )?(?:about|around|roughly|approximately)$/.test(gap) && !/^(?:on|for) /.test(after)) { kill(b, a, false); continue; }
      if (/^(?:for|into|to)$/.test(gap) && /(?:^| )(?:sold|bought|buy|exchanged|converted|changed|exchange)(?: |$)/.test(said(T, a.from - 5, a.from))) { kill(a, b, true); b.conflict = true; continue; }
    }
    if (a && /^,? ?(?:(?:but )(?:i |we )?(?:got|bought|paid|took)(?: (?:it|them))?(?: for)?|but (?:he|she|they) (?:only |just )?(?:took|charged|asked)(?: me)?|(?:i |we )?(?:got|bought|took) (?:it|them) for)$/.test(gap) && (/ (?:it|them)(?: |$)/.test(gap) || !/^(?:for|on) /.test(after))) { kill(a, b, true); b.corrected = true; continue; }
    if (a && a.micro === b.micro && /\bso (?:now )?i owe\b/.test(gap)) { kill(a, b, false); continue; }
    if (a && c && !c.dead && a.micro !== null && b.micro !== null && c.micro === a.micro - b.micro && /\bso\b/.test(said(T, b.to, c.from)) && !T.slice(b.to, c.from).some((t) => isBreak(t))) { kill(a, c, true); kill(b, c, true); c.net = true; continue; }
    // "bill was 1800, paid 2000 and got 200 back"
    if (a && c && !c.dead && a.micro !== null && b.micro !== null && c.micro !== null && a.micro === b.micro - c.micro && /\b(?:got|gave|returned|received)\b/.test(said(T, b.to, c.from)) && /\b(?:paid|gave)\b/.test(gap) && /^(?:back|change|in change)\b/.test(said(T, c.to, c.to + 2)) && !T.slice(b.to, c.from).some((t) => isBreak(t))) { kill(b, a, true); kill(c, a, true); a.net = true; }
  }
  return glue;
}

/** Filler a correction may contain between its marker and the new amount. */
const BRIDGE = /^(?:it|was|is|its|it's|that|that's|make|i|we|paid|spent|gave|lent|borrowed|cost|costs|rather|um|uh|umm|like|only|just|for|about|the|a|should|be|not|,|to|total|amount|of|him|her|me|okay|ok|well|so|think|meant|mean|say|said|really|\.|rs|around)$/;
const INFLOW = /^(?:GOT|REC|EARN|SOLD|CREDIT|REFUND)$/, OUTFLOW = /^(?:PAY|SPEND|BUY|GIVE|SEND|ORDER|DONATE)$/;

export interface Heard {
  /** Keywords and content words in a token range; people are not included. */
  words: (from: number, to: number) => string[];
  /** Person keys in a token range. */
  people: (from: number, to: number) => string[];
}

/**
 * Marks replaced amounts as dead and returns token ranges that must stay in one entry. An amount is replaced only when the
 * correction is clearly about the same item; otherwise both entries stay and both are flagged.
 */
export function applyCorrections(T: readonly Token[], amounts: Amount[], markers: readonly Marker[], heard: Heard): [number, number][] {
  const glue: [number, number][] = [];
  const clauseEnd = (k: number) => { let e = k; while (e < T.length && !splitter(T[e]) && !amounts.some((a) => a.from === e)) e++; return e; };
  const clauseStart = (k: number) => { let s = k; while (s > 0 && !isBreak(T[s - 1]) && !amounts.some((a) => a.to === s)) s--; return s; };
  const verbsIn = (from: number, to: number) => T.slice(from, to).flatMap((t) => VERBS.get(t.lower) ?? []);
  let live: Amount | undefined;
  for (const b of amounts) {
    if (b.dead) continue;
    const a = live;
    live = b;
    const negated = T[b.from - 1]?.lower === 'not' || (T[b.from - 1]?.lower === 'and' && T[b.from - 2]?.lower === 'not');
    if (!a) continue;
    const between = T.slice(a.to, b.from);
    const has = (w: string) => between.some((t) => t.lower === w);
    if (negated && between.every((t) => /^(?:not|and|,|it|was|is)$/.test(t.lower))) { b.dead = true; glue.push([a.from, b.to]); live = a; continue; }
    if (T[a.from - 1]?.lower === 'not' && T[a.to]?.text === ',' && (!T[a.from - 2] || isBreak(T[a.from - 2]))) { a.dead = true; b.corrected = true; glue.push([a.from - 1, b.to]); continue; } // "not 3000, fuel was 2000"
    if (T[a.from - 1]?.lower === 'not' && between.length <= 4 && !between.some((t) => isBreak(t)) && between.every((t) => BRIDGE.test(t.lower) || t.lower === 'but')) {
      a.dead = true; b.corrected = true; glue.push([a.from - 1, b.to]); continue;
    }
    if ((/^,? ?or (?:was it|is it|maybe|around|about|perhaps)$/.test(said(T, a.to, b.from))) || between.length === 1 && (has('or') || ((has('to') || has('-')) && !a.currency) || (has('and') && T[a.from - 1]?.lower === 'between'))) {
      // "500 or 600", "two or three hundred": a range, never settled here.
      const keep = a.micro !== null && b.micro !== null && a.micro * HUNDRED <= b.micro ? b : a;
      const drop = keep === a ? b : a;
      keep.ambiguous = true; drop.dead = true;
      if (keep === a && b.currency && !a.currency) a.currency = b.currency;
      glue.push([a.from, b.to]); live = keep; continue;
    }
    const m = markers.find((x) => x.from >= a.to && x.to <= b.from);
    if (!m || b.from - m.to > 7 || m.from - a.to > 14) continue;
    // Anything else financial between the old amount and the marker means it corrects nothing.
    const bridge = T.slice(m.to, b.from);
    if (bridge.some((t) => /^(?:also|another|plus|then|and|forgot|missed)$/.test(t.lower))) continue;
    const startA = clauseStart(a.from), end = clauseEnd(b.to);
    const before = heard.words(startA, m.from), after = heard.words(m.to, end), fresh = after.filter((w) => !before.includes(w)), same = fresh.length < after.length;
    const whoA = heard.people(startA, m.from), whoB = heard.people(m.to, end), newWho = whoB.some((w) => !whoA.includes(w));
    const plainBridge = bridge.every((t) => BRIDGE.test(t.lower)), equal = a.micro === b.micro, firm = m.strong || T.slice(m.from, m.to).some((t) => /^no(?:pe)?$/.test(t.lower));
    const va = verbsIn(startA, m.from), vb = verbsIn(m.to, end);
    const turned = (va.some((v) => INFLOW.test(v)) && vb.some((v) => OUTFLOW.test(v))) || (va.some((v) => OUTFLOW.test(v)) && vb.some((v) => INFLOW.test(v)));
    const more = T.slice(b.to, end).some((t) => /^(?:too|also|another)$/.test(t.lower));
    const replaces = (plainBridge && !fresh.length && !newWho)
      || (plainBridge && !before.length && !whoA.length)
      || (same && !newWho)
      || (equal && (fresh.length ? firm && !vb.length : newWho ? !more && (firm || !vb.length || vb.some((v) => va.includes(v))) : true));
    if (replaces) {
      a.dead = true; b.corrected = true;
      if (turned) { b.conflict = true; b.ambiguous = true; }
      if (!b.currency && a.currency) b.currency = a.currency;
      glue.push([a.from, b.to]);
      continue;
    }
    // "Tea 100, fuel 2000, sorry tea 150": the correction is about an earlier item.
    const earlier = same ? undefined : amounts.filter((x) => !x.dead && x !== b && x !== a && x.to <= a.from && b.from - x.to <= 40).reverse()
      .find((x) => { const own = heard.words(clauseStart(x.from), clauseEnd(x.to)); return after.length > 0 && after.every((w) => own.includes(w)); });
    if (earlier) { earlier.dead = true; earlier.orphan = true; b.corrected = true; continue; }
    if (T[m.from - 1] && T[m.from - 1]!.kind === 'word' && /^(?:i|we|he|she|they|it|that|was|is)$/.test(T[m.from - 1]!.lower)) continue; // "I actually paid"
    a.ambiguous = true; b.ambiguous = true;
  }
  return glue;
}

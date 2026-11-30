import { divRound, getCurrency, pow10, LibError } from './currency';
import { dateParts, type LocalDate } from './dates';
import { toAscii, toBigMinor, WHOLE } from './money';

/** Subset of the exchange_rates row: 1 unit of fromCurrency = rateDecimal units of toCurrency. */
export interface RateRow { fromCurrency: string; toCurrency: string; rateDecimal: string; effectiveFrom: LocalDate }

const INT_DIGITS = 12, FRAC_DIGITS = 12;
/** TextInput maxLength for rate fields. */
export const RATE_INPUT_MAX = INT_DIGITS + 1 + FRAC_DIGITS;
const RATE = /^(\d{1,12})(?:\.(\d{1,12}))?$/;

const GROUPED = new RegExp(`^(?:${WHOLE})(?:\\.\\d+)?$`);

interface Rate { digits: bigint; scale: number }
function parseRate(text: string): Rate | null {
  const m = RATE.exec(text);
  if (!m) return null;
  const frac = (m[2] ?? '').replace(/0+$/, '');
  const digits = BigInt(m[1]! + frac);
  return digits > 0n ? { digits, scale: frac.length } : null;
}

export type RateResult = { ok: true; rateDecimal: string } | { ok: false; code: 'RATE_INVALID'; message: string };
/** Checks typed rate text and returns the canonical form to store (0280.50 becomes 280.5). */
export function parseRateInput(text: string): RateResult {
  // Same digits and grouping as amount fields.
  const typed = toAscii(text.trim());
  const r = GROUPED.test(typed) ? parseRate(typed.replace(/,/g, '')) : null;
  if (!r) {
    const message = `[RATE_INVALID] "${text.trim()}" is not a valid rate. Use a positive number such as 278.5, up to ${INT_DIGITS} digits before and ${FRAC_DIGITS} after the point.`;
    return { ok: false, code: 'RATE_INVALID', message };
  }
  const s = r.digits.toString().padStart(r.scale + 1, '0');
  return { ok: true, rateDecimal: r.scale === 0 ? s : `${s.slice(0, -r.scale)}.${s.slice(-r.scale)}` };
}

/** Exact conversion, rounded half-up on the magnitude, so -x always mirrors x. */
export function convertMinorBig(minor: bigint, from: string, to: string, rateDecimal: string): bigint {
  const ef = getCurrency(from).exponent, et = getCurrency(to).exponent;
  const rate = parseRate(rateDecimal);
  if (!rate) throw new LibError('RATE_INVALID', `"${rateDecimal}" is not a valid rate for ${from} to ${to}.`);
  if (from === to) {
    if (rate.digits !== 1n || rate.scale !== 0) throw new LibError('RATE_SAME_CURRENCY', `${from} to ${to} must use rate 1, got ${rateDecimal}.`);
    return minor;
  }
  return divRound(minor * rate.digits * pow10(et), pow10(rate.scale + ef));
}

/** Number form for one entry; throws rather than return an inexact result. */
export function convertMinor(minor: number, from: string, to: string, rateDecimal: string): number {
  const out = Number(convertMinorBig(toBigMinor(minor), from, to, rateDecimal));
  if (!Number.isSafeInteger(out)) throw new LibError('CONVERT_OVERFLOW', `${minor} ${from} minor units is too large to convert to ${to}.`);
  return out;
}

/** Latest row for exactly this direction effective on or before date. Inverse rates are never derived. */
export function pickRateRow<T extends RateRow>(rates: readonly T[], from: string, to: string, date: LocalDate): T | null {
  getCurrency(from); getCurrency(to); dateParts(date);
  let best: T | null = null;
  for (const r of rates) {
    if (r.fromCurrency !== from || r.toCurrency !== to) continue;
    dateParts(r.effectiveFrom);
    if (r.effectiveFrom <= date && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  }
  return best;
}

/** Rate text for convertMinor. '1' only for the same currency; null means no rate, so show it as missing. */
export function pickRate(rates: readonly RateRow[], from: string, to: string, date: LocalDate): string | null {
  const row = pickRateRow(rates, from, to, date);
  return from === to ? '1' : row === null ? null : row.rateDecimal;
}

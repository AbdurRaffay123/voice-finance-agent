import { divRound, getCurrency, isCurrency, pow10, LibError } from './currency';
import { MAX_AMOUNT_MINOR } from './limits';

/** TextInput maxLength for amount fields. */
export const AMOUNT_INPUT_MAX = 32;
export type AmountErrorCode =
  | 'CURRENCY_UNKNOWN' | 'AMOUNT_EMPTY' | 'AMOUNT_TOO_LONG' | 'AMOUNT_INVALID' | 'AMOUNT_NEGATIVE'
  | 'AMOUNT_DECIMALS' | 'AMOUNT_ZERO' | 'AMOUNT_TOO_LARGE';
export type AmountResult = { ok: true; minor: number } | { ok: false; code: AmountErrorCode; message: string };

const fail = (code: AmountErrorCode, text: string): AmountResult => ({ ok: false, code, message: `[${code}] ${text}` });
/** Regex source. Plain digits, Western groups (1,234,567) or South Asian groups (12,34,567). */
export const WHOLE = '\\d+|\\d{1,3}(?:,\\d{3})+|\\d{1,2}(?:,\\d{2})*,\\d{3}';
const NUMBER = new RegExp(`^(${WHOLE})?(?:\\.(\\d*))?$`);

/** Arabic-Indic and Urdu digits and separators, as typed on those keyboards. */
export const toAscii = (s: string): string =>
  s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, '.').replace(/٬/g, ',').replace(/−/g, '-');

/** Typed amount (no symbol) to integer minor units. Strict: nothing is rounded or guessed. */
export function parseAmountInput(text: string, currency: string): AmountResult {
  if (!isCurrency(currency)) return fail('CURRENCY_UNKNOWN', `Currency "${currency}" is not supported.`);
  const { exponent } = getCurrency(currency);
  if (text.length > AMOUNT_INPUT_MAX) return fail('AMOUNT_TOO_LONG', `Amount can have at most ${AMOUNT_INPUT_MAX} characters.`);
  const ascii = toAscii(text.trim());
  if (ascii === '') return fail('AMOUNT_EMPTY', 'Enter an amount.');
  const negative = ascii.startsWith('-');
  const m = NUMBER.exec(negative ? ascii.slice(1) : ascii);
  const whole = (m?.[1] ?? '').replace(/,/g, '');
  const frac = m?.[2] ?? '';
  if (!m || whole + frac === '') return fail('AMOUNT_INVALID', `"${text.trim()}" is not a valid amount.`);
  if (negative) return fail('AMOUNT_NEGATIVE', 'Amount must be more than zero, without a minus sign.');
  if (frac.length > exponent) {
    return fail('AMOUNT_DECIMALS', exponent === 0 ? `${currency} has no decimals.` : `${currency} allows at most ${exponent} decimals.`);
  }
  const minor = BigInt(whole + frac.padEnd(exponent, '0'));
  if (minor === 0n) return fail('AMOUNT_ZERO', 'Amount must be more than zero.');
  if (minor > BigInt(MAX_AMOUNT_MINOR)) {
    return fail('AMOUNT_TOO_LARGE', `Amount can be at most ${formatMoney(MAX_AMOUNT_MINOR, currency)}.`);
  }
  return { ok: true, minor: Number(minor) };
}

/** Exact BigInt of a minor amount; rejects floats and numbers past 2^53. */
export function toBigMinor(minor: number | bigint): bigint {
  if (typeof minor === 'bigint') return minor;
  if (!Number.isSafeInteger(minor)) throw new LibError('MONEY_NOT_INTEGER', `${minor} is not a safe integer of minor units.`);
  return BigInt(minor);
}

const group = (digits: string): string => digits.replace(/\B(?=(\d{3})+$)/g, ',');
function split(abs: bigint, exponent: number): [string, string] {
  const s = abs.toString().padStart(exponent + 1, '0');
  return exponent === 0 ? [s, ''] : [s.slice(0, -exponent), s.slice(-exponent)];
}

const TIERS: readonly (readonly [number, string])[] = [[3, 'K'], [6, 'M'], [9, 'B'], [12, 'T']];
/** One decimal, half-up. Null under 1,000 units, where the full figure is already short. */
function compactBody(abs: bigint, exponent: number): string | null {
  let i = -1;
  while (i + 1 < TIERS.length && abs >= pow10(TIERS[i + 1]![0] + exponent)) i++;
  if (i < 0) return null;
  let tenths = divRound(abs * 10n, pow10(TIERS[i]![0] + exponent));
  if (tenths >= 10000n && i + 1 < TIERS.length) { i++; tenths = 10n; } // 999.95K becomes 1M
  const [w, f] = split(tenths, 1);
  return group(w) + (f === '0' ? '' : `.${f}`) + TIERS[i]![1];
}

export interface FormatMoneyOptions {
  /** auto: minus when negative. always: also plus when positive. never: magnitude only. */
  sign?: 'auto' | 'always' | 'never';
  /** 12.5K style, for tiles and chart axes. */
  compact?: boolean;
  /** symbol (Rs 10.00), code (PKR 10.00) or none (10.00). */
  display?: 'symbol' | 'code' | 'none';
}

/** The only money formatter. Alphabetic prefixes get a non-breaking space. */
export function formatMoney(minor: number | bigint, currency: string, opts: FormatMoneyOptions = {}): string {
  const { exponent, symbol, code } = getCurrency(currency);
  const { sign = 'auto', compact = false, display = 'symbol' } = opts;
  const v = toBigMinor(minor);
  const abs = v < 0n ? -v : v;
  const [whole, frac] = split(abs, exponent);
  const body = (compact ? compactBody(abs, exponent) : null) ?? group(whole) + (frac ? `.${frac}` : '');
  const prefix = display === 'none' ? '' : display === 'code' ? code : symbol;
  const gap = /\p{L}$/u.test(prefix) ? ' ' : '';
  const mark = sign === 'never' || v === 0n ? '' : v < 0n ? '-' : sign === 'always' ? '+' : '';
  return mark + prefix + gap + body;
}

/** Ungrouped plain decimal (1234.50) for edit fields and CSV; parseAmountInput reads it back. */
export function minorToDecimal(minor: number | bigint, currency: string): string {
  const v = toBigMinor(minor);
  const [whole, frac] = split(v < 0n ? -v : v, getCurrency(currency).exponent);
  return (v < 0n ? '-' : '') + whole + (frac ? `.${frac}` : '');
}

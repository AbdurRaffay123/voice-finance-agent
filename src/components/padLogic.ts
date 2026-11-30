import { getCurrency } from '@/lib/currency';
import { AMOUNT_INPUT_MAX, formatMoney, parseAmountInput, type AmountResult } from '@/lib/money';
import { describeError } from './errorInfo';

export const PAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'] as const;
export type PadKey = (typeof PAD_KEYS)[number];

/** Next typed text. A key that would make an impossible amount changes nothing. */
export function pressKey(text: string, key: PadKey | 'clear', currency: string): string {
  const { exponent } = getCurrency(currency);
  if (key === 'clear') return '';
  if (key === 'back') return text.slice(0, -1);
  if (key === '.') return exponent === 0 || text.includes('.') ? text : text === '' ? '0.' : `${text}.`;
  const next = text === '0' ? key : text + key;
  const frac = next.split('.')[1];
  if (frac !== undefined && frac.length > exponent) return text;
  if (next.length > AMOUNT_INPUT_MAX) return text;
  const r = parseAmountInput(next, currency);
  return !r.ok && r.code === 'AMOUNT_TOO_LARGE' ? text : next;
}
/** What was typed, with grouping and the currency symbol, through the one formatter. Keeps a trailing "." and typed decimals. */
export function typedAmount(text: string, currency: string): string {
  const { exponent } = getCurrency(currency);
  const [whole = '', frac] = text.split('.');
  const digits = whole.replace(/\D/g, '');
  const full = formatMoney(BigInt((digits === '' ? '0' : digits) + '0'.repeat(exponent)), currency);
  const head = exponent === 0 ? full : full.slice(0, -(exponent + 1));
  return frac === undefined ? head : `${head}.${frac}`;
}
/** Text for parseAmountInput: "5." counts as 5. */
export const padToInput = (text: string): string => (text.endsWith('.') ? text.slice(0, -1) : text);
/** Reads what was typed. The message is plain words, to show under the amount. */
export function readAmount(text: string, currency: string): AmountResult {
  const r = parseAmountInput(padToInput(text), currency);
  return r.ok ? r : { ...r, message: describeError(r.message).message };
}

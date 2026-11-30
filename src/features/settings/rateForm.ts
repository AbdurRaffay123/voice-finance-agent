import { isCurrency } from '@/lib/currency';
import { parseRateInput } from '@/lib/rates';

export type RateForm = { ok: true; from: string; rateDecimal: string } | { ok: false; fromError?: string; rateError?: string };
export function rateForm(v: { from: string | null; to: string; text: string }): RateForm {
  const r = parseRateInput(v.text);
  const fromError = v.from === null || !isCurrency(v.from) ? 'Choose a currency.' : v.from === v.to ? `${v.to} is already your main currency. Choose another one.` : undefined;
  const rateError = v.text.trim() === '' ? 'Type the rate.' : r.ok ? undefined : 'Type a number above zero, for example 278.5.';
  return fromError === undefined && rateError === undefined && r.ok && v.from !== null ? { ok: true, from: v.from, rateDecimal: r.rateDecimal } : { ok: false, ...(fromError ? { fromError } : {}), ...(rateError ? { rateError } : {}) };
}
/** A rate is a ratio, not money, so it keeps all its digits and uses codes. */
export const rateSentence = (from: string, to: string, rateDecimal: string): string => `1 ${from} = ${rateDecimal} ${to}`;

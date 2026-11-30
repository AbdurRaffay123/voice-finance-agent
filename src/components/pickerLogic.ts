import type { Currency } from '@/lib/currency';

const norm = (s: string) => s.trim().toLocaleLowerCase('en');
/** Same person name, ignoring case and spacing. */
export const sameName = (a: string, b: string): boolean => norm(a).replace(/\s+/g, ' ') === norm(b).replace(/\s+/g, ' ');
/** Matches code, symbol or any part of the name. `first` codes lead, in their own order; the table order follows. */
export function matchCurrencies(all: readonly Currency[], text: string, first: readonly string[]): Currency[] {
  const q = norm(text), rank = (c: Currency) => { const i = first.indexOf(c.code); return i < 0 ? first.length : i; };
  return all.map((c, i) => ({ c, i })).filter(({ c }) => q === '' || [c.code, c.symbol, c.name].some((s) => norm(s).includes(q)))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map(({ c }) => c);
}

import type { Flow } from '@/db/queries/insights';
import { LibError } from '@/lib/currency';
import { addDays, type DateRange, type LocalDate } from '@/lib/dates';
import { convertMinor, pickRate, pickRateRow, type RateRow } from '@/lib/rates';

/** One day, type, category and currency, as in categoryDays. */
export interface FlowRow { date: LocalDate; type: Flow; categoryId: string | null; currency: string; count: number; totalMinor: number }
/** baseMinor null = no exchange rate on that date; never counted as zero. */
export interface BaseRow extends FlowRow { baseMinor: number | null }

/** Adds minor units; a sum that is not exact is an error, never a rounded number. */
export function addMinor(a: number, b: number): number {
  const s = a + b;
  if (!Number.isSafeInteger(s)) throw new LibError('SUM_UNSAFE', 'This total is too large to be exact.');
  return s;
}

export type ToBase = (minor: number, currency: string, date: LocalDate) => number | null;
/** Each amount uses the rate in force on its own date, in this direction only. */
export function makeToBase(rates: readonly RateRow[], base: string): ToBase {
  const pair = new Map<string, RateRow[]>(), seen = new Map<string, string | null>();
  for (const r of rates) if (r.toCurrency === base) pair.set(r.fromCurrency, [...(pair.get(r.fromCurrency) ?? []), r]);
  return (minor, currency, date) => {
    if (currency === base) return minor;
    const key = `${currency}|${date}`;
    let rate = seen.get(key);
    if (rate === undefined) { rate = pickRate(pair.get(currency) ?? [], currency, base, date); seen.set(key, rate); }
    return rate === null ? null : convertMinor(minor, currency, base, rate);
  };
}
export const convertRows = (rows: readonly FlowRow[], toBase: ToBase): BaseRow[] => rows.map((r) => ({ ...r, baseMinor: toBase(r.totalMinor, r.currency, r.date) }));

export interface Missing { type: Flow; currency: string; count: number; totalMinor: number }
/** Amounts without a rate, kept in their own currency and listed apart from the totals. */
export function missingOf(rows: readonly BaseRow[]): Missing[] {
  const m = new Map<string, Missing>();
  for (const r of rows) {
    if (r.baseMinor !== null) continue;
    const key = `${r.currency}|${r.type}`, old = m.get(key);
    m.set(key, { type: r.type, currency: r.currency, count: (old?.count ?? 0) + r.count, totalMinor: addMinor(old?.totalMinor ?? 0, r.totalMinor) });
  }
  return [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v);
}

export interface RateSegment extends DateRange { rateDecimal: string }
/** Stretches of the range with one constant rate. Inside each, order by original amount is order by converted amount. Days without a rate are left out. */
export function rateSegments(rates: readonly RateRow[], currency: string, base: string, range: DateRange): RateSegment[] {
  const own = rates.filter((r) => r.fromCurrency === currency && r.toCurrency === base);
  const starts = [...new Set([range.from, ...own.map((r) => r.effectiveFrom).filter((d) => d > range.from && d <= range.to)])].sort();
  const out: RateSegment[] = [];
  starts.forEach((from, i) => {
    const next = starts[i + 1], to = next === undefined ? range.to : addDays(next, -1);
    const row = pickRateRow(own, currency, base, from);
    if (row === null) return;
    const last = out[out.length - 1];
    if (last && last.rateDecimal === row.rateDecimal && addDays(last.to, 1) === from) last.to = to;
    else out.push({ from, to, rateDecimal: row.rateDecimal });
  });
  return out;
}

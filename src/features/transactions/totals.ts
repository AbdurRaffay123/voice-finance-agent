import type { DayTotal } from '@/db/queries/transactions';
import type { DayFlow } from '@/db/queries/insights';
import type { Balance, BalanceTotal } from '@/db/queries/people';
import { makeToBase } from '@/features/insights/convert';
import { getCurrency, LibError } from '@/lib/currency';
import { addDays, inRange, periodRange, type DateRange, type LocalDate, type Weekday } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { RateRow } from '@/lib/rates';

export interface CurrencyAmount { currency: string; minor: number }
/** A total in the main currency. `missing` has no exchange rate, so it stays in its own currency and is never mixed in. */
export interface MoneySum { minor: number; /** false = nothing is in `minor`; show only `missing`. */ has: boolean; /** Exchange rates were used. */ approx: boolean; missing: CurrencyAmount[] }

const exact = (v: bigint): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new LibError('SUM_UNSAFE', 'A total is too large to show exactly.');
  return n;
};
const byCurrency = (base: string) => (a: CurrencyAmount, b: CurrencyAmount): number =>
  a.currency === b.currency ? 0 : a.currency === base ? -1 : b.currency === base ? 1 : a.currency < b.currency ? -1 : 1;

/** Converted by the one rule Insights uses: the rate of that day. Pass the same rows (categoryDays), so both screens round alike. No rate = listed under `missing`, never 1:1. */
export function sumFlows(rows: readonly { date: LocalDate; currency: string; totalMinor: number }[], base: string, rates: readonly RateRow[]): MoneySum {
  getCurrency(base);
  const toBase = makeToBase(rates, base);
  let total = 0n, has = false, approx = false;
  const left = new Map<string, bigint>();
  for (const r of rows) {
    const v = toBase(r.totalMinor, r.currency, r.date);
    if (v === null) { left.set(r.currency, (left.get(r.currency) ?? 0n) + BigInt(r.totalMinor)); continue; }
    total += BigInt(v);
    has = true;
    approx ||= r.currency !== base;
  }
  return { minor: exact(total), has, approx, missing: [...left].map(([currency, v]) => ({ currency, minor: exact(v) })).sort(byCurrency(base)) };
}
/** income minus expense, currency by currency for the parts that have no rate. */
export function subtract(income: MoneySum, expense: MoneySum, base: string): MoneySum {
  const left = new Map<string, bigint>();
  for (const m of income.missing) left.set(m.currency, (left.get(m.currency) ?? 0n) + BigInt(m.minor));
  for (const m of expense.missing) left.set(m.currency, (left.get(m.currency) ?? 0n) - BigInt(m.minor));
  return {
    minor: exact(BigInt(income.minor) - BigInt(expense.minor)), has: income.has || expense.has, approx: income.approx || expense.approx,
    missing: [...left].filter(([, v]) => v !== 0n).map(([currency, v]) => ({ currency, minor: exact(v) })).sort(byCurrency(base)),
  };
}
/** "about Rs 5,000.00, plus $200.00 not converted". Also the spoken text of a total. */
export function sumSentence(s: MoneySum, base: string): string {
  const main = s.has || s.missing.length === 0 ? `${s.approx ? 'about ' : ''}${formatMoney(s.minor, base)}` : null;
  const rest = s.missing.map((m) => `${formatMoney(m.minor, m.currency)} not converted`);
  return [main, ...rest.map((r) => (main === null ? r : `plus ${r}`))].filter(Boolean).join(', ');
}

export interface HomeRanges { today: DateRange; week: DateRange; month: DateRange; /** Covers all three. */ all: DateRange }
export function homeRanges(today: LocalDate, weekStartsOn: Weekday): HomeRanges {
  const week = periodRange({ kind: 'week', weekStartsOn }, today), month = periodRange({ kind: 'month' }, today);
  return { today: { from: today, to: today }, week, month, all: { from: week.from < month.from ? week.from : month.from, to: week.to > month.to ? week.to : month.to } };
}
export interface HomeSums { spentToday: MoneySum; spentWeek: MoneySum; spentMonth: MoneySum; inMonth: MoneySum; leftMonth: MoneySum; missing: boolean }
export function homeSums(rows: readonly Pick<DayFlow, 'type' | 'date' | 'currency' | 'totalMinor'>[], r: HomeRanges, base: string, rates: readonly RateRow[]): HomeSums {
  const pick = (type: DayFlow['type'], range: DateRange) => sumFlows(rows.filter((x) => x.type === type && inRange(x.date, range)), base, rates);
  const spentToday = pick('expense', r.today), spentWeek = pick('expense', r.week), spentMonth = pick('expense', r.month), inMonth = pick('income', r.month);
  return { spentToday, spentWeek, spentMonth, inMonth, leftMonth: subtract(inMonth, spentMonth, base), missing: [spentWeek, spentMonth, inMonth].some((s) => s.missing.length > 0) };
}

export interface OwedSide { totals: CurrencyAmount[]; people: Balance[]; /** People not shown. */ more: number }
/** One side of the loans: totals per currency and the biggest balances, main currency first. Currencies are never added together. */
export function owedSide(side: 'owedToMe' | 'iOwe', totals: readonly BalanceTotal[], balances: readonly Balance[], base: string, show: number): OwedSide {
  const mine = balances.filter((b) => (side === 'owedToMe' ? b.balanceMinor > 0 : b.balanceMinor < 0));
  const people = [...mine].sort((a, b) => byCurrency(base)({ currency: a.currency, minor: 0 }, { currency: b.currency, minor: 0 })
    || Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor) || (a.personId < b.personId ? -1 : 1));
  const names = new Set(mine.map((b) => b.personId)), shown = people.slice(0, show);
  return {
    totals: totals.map((t) => ({ currency: t.currency, minor: side === 'owedToMe' ? t.owedToMeMinor : t.iOweMinor })).filter((t) => t.minor !== 0).sort(byCurrency(base)),
    people: shown, more: names.size - new Set(shown.map((b) => b.personId)).size,
  };
}

export interface FlowTotal { currency: string; expenseMinor: number; incomeMinor: number; count: number }
/** Adds day totals up per currency, for the line above search results. */
export function totalPerCurrency(days: readonly DayTotal[]): FlowTotal[] {
  const out = new Map<string, { e: bigint; i: bigint; n: number }>();
  for (const d of days) {
    const o = out.get(d.currency) ?? { e: 0n, i: 0n, n: 0 };
    out.set(d.currency, { e: o.e + BigInt(d.expenseMinor), i: o.i + BigInt(d.incomeMinor), n: o.n + d.count });
  }
  return [...out].map(([currency, o]) => ({ currency, expenseMinor: exact(o.e), incomeMinor: exact(o.i), count: o.n })).sort((a, b) => (a.currency < b.currency ? -1 : 1));
}
export const entryCount = (n: number): string => `${n} ${n === 1 ? 'entry' : 'entries'}`;

/** Quick date choices of the search screen. */
export function datePresets(today: LocalDate, weekStartsOn: Weekday): { label: string; range: DateRange }[] {
  const month = periodRange({ kind: 'month' }, today);
  return [
    { label: 'This week', range: periodRange({ kind: 'week', weekStartsOn }, today) }, { label: 'This month', range: month },
    { label: 'Last month', range: periodRange({ kind: 'month' }, addDays(month.from, -1)) }, { label: 'This year', range: periodRange({ kind: 'year' }, today) },
  ];
}

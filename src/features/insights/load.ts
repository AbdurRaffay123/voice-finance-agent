import * as categories from '@/db/queries/categories';
import { biggestExpenses, categoryDays, type Flow } from '@/db/queries/insights';
import * as loans from '@/db/queries/loans';
import * as people from '@/db/queries/people';
import * as rates from '@/db/queries/rates';
import { list as listTx, type TxListRow } from '@/db/queries/transactions';
import { allPages, PAGE_MAX, type SqlDb } from '@/db/sqldb';
import { eachDay, type DateRange, type LocalDate, type Weekday } from '@/lib/dates';
import { convertMinor, type RateRow } from '@/lib/rates';
import { averagePerDay, categorySums, changeOf, comparable, flowMinor, heatDays, totalsOf, trendPoints, within, type CategoryInfo, type CategorySum, type Change, type DaySpend, type Totals, type TrendPoint } from './aggregate';
import { convertRows, makeToBase, missingOf, rateSegments, type BaseRow, type Missing } from './convert';
import { daysIn, trendBuckets } from './period';
import type { BigExpense } from './sentences';

export const BIGGEST = 5;
export interface InsightsQuery { base: string; today: LocalDate; weekStartsOn: Weekday; /** Whole period. */ full: DateRange; /** From comparisonToDate. */ current: DateRange; previous: DateRange; trend: DateRange }
export interface FlowView { sums: CategorySum[]; /** To date against the previous period. */ change: Change; /** Same, per top-level category id ('none' without one). */ categoryChange: Record<string, Change> }
export interface InsightsView {
  totals: Totals; /** Part of totals dated after the compared days. */ later: Totals;
  expense: FlowView; income: FlowView;
  trend: TrendPoint[]; trendApprox: boolean; trendMissing: Missing[];
  biggest: BigExpense[]; days: number; averageMinor: number; averageChange: Change; missing: Missing[];
}

async function readRates(db: SqlDb, base: string): Promise<RateRow[]> {
  return (await allPages((after: rates.RateCursor | null) => rates.list(db, after, PAGE_MAX))).filter((r) => r.toCurrency === base);
}
async function readCategories(db: SqlDb): Promise<Map<string, CategoryInfo>> {
  const all = await allPages((after: categories.CategoryCursor | null) => categories.list(db, { includeArchived: true }, after, PAGE_MAX));
  return new Map(all.map((c) => [c.id, c]));
}
/** Exact top list across currencies: per currency and per stretch of constant rate, then merged. Entries without a rate are left out. */
async function readBiggest(db: SqlDb, r: DateRange, base: string, currencies: readonly string[], all: readonly RateRow[]): Promise<BigExpense[]> {
  const out: BigExpense[] = [];
  for (const c of currencies) {
    if (c === base) { out.push(...(await biggestExpenses(db, r, c, BIGGEST)).map((row) => ({ row, baseMinor: row.amountMinor }))); continue; }
    for (const s of rateSegments(all, c, base, r)) {
      out.push(...(await biggestExpenses(db, { from: s.from, to: s.to }, c, BIGGEST)).map((row) => ({ row, baseMinor: convertMinor(row.amountMinor, c, base, s.rateDecimal) })));
    }
  }
  return out.sort((a, b) => b.baseMinor - a.baseMinor || (a.row.date < b.row.date ? 1 : a.row.date > b.row.date ? -1 : a.row.id < b.row.id ? 1 : -1)).slice(0, BIGGEST);
}

const key = (id: string | null): string => id ?? 'none';
function flowView(type: Flow, rows: readonly BaseRow[], now: readonly BaseRow[], before: readonly BaseRow[], base: string, cats: ReadonlyMap<string, CategoryInfo>): FlowView {
  const ok = comparable(type, now, before);
  const then = new Map(categorySums(before, type, cats).map((c) => [key(c.id), c.totalMinor])), here = new Map(categorySums(now, type, cats).map((c) => [key(c.id), c.totalMinor]));
  const sums = categorySums(rows, type, cats);
  return {
    sums, change: changeOf(flowMinor(totalsOf(now, base), type), flowMinor(totalsOf(before, base), type), ok),
    categoryChange: Object.fromEntries(sums.map((c) => [key(c.id), changeOf(here.get(key(c.id)) ?? 0, then.get(key(c.id)) ?? 0, ok)])),
  };
}

export async function loadInsights(db: SqlDb, q: InsightsQuery): Promise<InsightsView> {
  const rateRows = await readRates(db, q.base), cats = await readCategories(db), toBase = makeToBase(rateRows, q.base);
  const rows = convertRows(await categoryDays(db, q.full), toBase), before = convertRows(await categoryDays(db, q.previous), toBase);
  const same = q.trend.from === q.full.from && q.trend.to === q.full.to;
  const trendRows = same ? rows : convertRows(await categoryDays(db, q.trend), toBase);
  const now = within(rows, q.current), later = rows.filter((r) => r.date > q.current.to);
  const spent = [...new Set(rows.filter((r) => r.type === 'expense').map((r) => r.currency))].sort();
  const expense = flowView('expense', rows, now, before, q.base, cats);
  const days = daysIn(q.current), averageMinor = averagePerDay(totalsOf(now, q.base).expenseMinor, days);
  return {
    totals: totalsOf(rows, q.base), later: totalsOf(later, q.base), expense, income: flowView('income', rows, now, before, q.base, cats),
    trend: trendPoints(trendRows, trendBuckets(q.trend, q.weekStartsOn), q.today), trendApprox: totalsOf(trendRows, q.base).approx, trendMissing: missingOf(trendRows),
    biggest: await readBiggest(db, q.full, q.base, spent, rateRows), days, averageMinor,
    averageChange: changeOf(averageMinor, averagePerDay(totalsOf(before, q.base).expenseMinor, daysIn(q.previous)), comparable('expense', now, before)),
    missing: missingOf(rows),
  };
}

export interface HeatView { days: DaySpend[]; approx: boolean; missing: Missing[] }
/** One calendar month of spending per day. */
export async function loadHeat(db: SqlDb, month: DateRange, base: string): Promise<HeatView> {
  const toBase = makeToBase(await readRates(db, base), base);
  const rows = convertRows(await categoryDays(db, month), toBase).filter((r) => r.type === 'expense');
  return { days: heatDays(rows, eachDay(month)), approx: totalsOf(rows, base).approx, missing: missingOf(rows) };
}

export const LOAN_PEOPLE = 5;
export interface LoansView { totals: loans.LoanTotal[]; balances: people.BalanceTotal[]; /** Main currency first, then the biggest. */ shown: people.Balance[]; more: number }
export async function loadLoans(db: SqlDb, base: string): Promise<LoansView> {
  const totals = await loans.totals(db), balances = await people.balanceTotals(db);
  const open = (await people.balances(db, { includeSettled: false })).sort((a, b) =>
    Number(b.currency === base) - Number(a.currency === base) || (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0)
    || Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor) || (a.personId < b.personId ? -1 : 1));
  return { totals, balances, shown: open.slice(0, LOAN_PEOPLE), more: Math.max(0, open.length - LOAN_PEOPLE) };
}

export const DRILL_ROWS = 5;
/** Latest entries of one category (its subcategories included). */
export async function loadCategoryEntries(db: SqlDb, type: Flow, categoryId: string | null, r: DateRange): Promise<{ rows: TxListRow[]; more: boolean }> {
  const page = await listTx(db, { types: [type], from: r.from, to: r.to, ...(categoryId === null ? { uncategorised: true } : { categoryIds: [categoryId] }) }, null, DRILL_ROWS);
  return { rows: page.rows, more: page.next !== null };
}

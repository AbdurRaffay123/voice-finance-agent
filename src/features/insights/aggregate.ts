import type { Flow } from '@/db/queries/insights';
import { divRound } from '@/lib/currency';
import { inRange, type DateRange, type LocalDate } from '@/lib/dates';
import { addMinor, type BaseRow } from './convert';
import type { Bucket } from './period';

export interface Totals { incomeMinor: number; expenseMinor: number; /** Income minus expense. */ netMinor: number; incomeCount: number; expenseCount: number; /** Some of it was converted with a rate. */ approx: boolean }
export function totalsOf(rows: readonly BaseRow[], base: string): Totals {
  let incomeMinor = 0, expenseMinor = 0, incomeCount = 0, expenseCount = 0, approx = false;
  for (const r of rows) {
    if (r.baseMinor === null) continue;
    if (r.currency !== base) approx = true;
    if (r.type === 'income') { incomeMinor = addMinor(incomeMinor, r.baseMinor); incomeCount += r.count; }
    else { expenseMinor = addMinor(expenseMinor, r.baseMinor); expenseCount += r.count; }
  }
  return { incomeMinor, expenseMinor, netMinor: addMinor(incomeMinor, -expenseMinor), incomeCount, expenseCount, approx };
}
export const flowMinor = (t: Totals, type: Flow): number => (type === 'income' ? t.incomeMinor : t.expenseMinor);

/** Whole percent, half up. null when there is nothing to divide by. */
export function percentOf(part: number, whole: number): number | null {
  return whole === 0 ? null : Number(divRound(BigInt(part) * 100n, BigInt(whole)));
}
/** Net as a percent of income; undefined (null) without income. */
export const savingsRate = (t: Totals): number | null => percentOf(t.netMinor, t.incomeMinor);
export const averagePerDay = (totalMinor: number, days: number): number => Number(divRound(BigInt(totalMinor), BigInt(days)));

export type Change =
  /** Some amount on either side has no rate, so a percent would mislead. */ | { kind: 'unknown' }
  | { kind: 'none' } | { kind: 'new' } | { kind: 'same' } | { kind: 'up' | 'down'; percent: number; /** Whole multiples, for very large rises. */ times: number };
export function changeOf(current: number, previous: number, comparable: boolean): Change {
  if (!comparable) return { kind: 'unknown' };
  if (previous === 0) return current === 0 ? { kind: 'none' } : { kind: 'new' };
  const percent = percentOf(current - previous, previous)!;
  if (percent === 0) return { kind: 'same' };
  return percent > 0 ? { kind: 'up', percent, times: Math.round(1 + percent / 100) } : { kind: 'down', percent: -percent, times: 0 };
}
/** True when every amount of this type could be converted in all the row sets. */
export const comparable = (type: Flow, ...sets: (readonly BaseRow[])[]): boolean => sets.every((rows) => rows.every((r) => r.type !== type || r.baseMinor !== null));

export interface CategoryInfo { id: string; name: string; parentId: string | null; icon: string; color: string }
export interface SubTotal { id: string; name: string; totalMinor: number; count: number }
/** id null = no category. Subcategories are rolled up; `parts` splits them when there are any. */
export interface CategorySum { id: string | null; name: string; icon: string | null; totalMinor: number; count: number; percent: number; parts: SubTotal[] }

/** Biggest first; ties by name, then id, so the order never jumps. */
export function categorySums(rows: readonly BaseRow[], type: Flow, categories: ReadonlyMap<string, CategoryInfo>): CategorySum[] {
  interface Acc { id: string | null; totalMinor: number; count: number; parts: Map<string, { totalMinor: number; count: number }> }
  const acc = new Map<string | null, Acc>();
  let all = 0;
  for (const r of rows) {
    if (r.type !== type || r.baseMinor === null) continue;
    all = addMinor(all, r.baseMinor);
    const parent = r.categoryId === null ? null : categories.get(r.categoryId)?.parentId ?? r.categoryId;
    const a = acc.get(parent) ?? { id: parent, totalMinor: 0, count: 0, parts: new Map() };
    a.totalMinor = addMinor(a.totalMinor, r.baseMinor); a.count += r.count;
    if (r.categoryId !== null) {
      const p = a.parts.get(r.categoryId) ?? { totalMinor: 0, count: 0 };
      a.parts.set(r.categoryId, { totalMinor: addMinor(p.totalMinor, r.baseMinor), count: p.count + r.count });
    }
    acc.set(parent, a);
  }
  const name = (id: string) => categories.get(id)?.name ?? 'Unknown category';
  return [...acc.values()].map((a): CategorySum => {
    const split = [...a.parts.keys()].some((id) => id !== a.id);
    return {
      id: a.id, name: a.id === null ? 'No category' : name(a.id), icon: a.id === null ? null : categories.get(a.id)?.icon ?? null,
      totalMinor: a.totalMinor, count: a.count, percent: percentOf(a.totalMinor, all) ?? 0,
      parts: split ? [...a.parts].map(([id, p]) => ({ id, name: id === a.id ? `${name(id)}, general` : name(id), ...p })).sort(order) : [],
    };
  }).sort(order);
}
const order = (a: { totalMinor: number; name: string; id: string | null }, b: typeof a): number =>
  b.totalMinor - a.totalMinor || (a.name < b.name ? -1 : a.name > b.name ? 1 : (a.id ?? '') < (b.id ?? '') ? -1 : 1);

export interface Segment { key: string; label: string; icon: string | null; totalMinor: number; count: number; percent: number; /** More than one = the Other segment. */ members: CategorySum[] }
export const DONUT_TOP = 5;
/** Top five and one Other. A sixth category alone keeps its own name. */
export function donutSegments(sums: readonly CategorySum[]): Segment[] {
  const one = (c: CategorySum): Segment => ({ key: c.id ?? 'none', label: c.name, icon: c.icon, totalMinor: c.totalMinor, count: c.count, percent: c.percent, members: [c] });
  if (sums.length <= DONUT_TOP + 1) return sums.map(one);
  const rest = sums.slice(DONUT_TOP), totalMinor = rest.reduce((n, c) => addMinor(n, c.totalMinor), 0), all = sums.reduce((n, c) => addMinor(n, c.totalMinor), 0);
  return [...sums.slice(0, DONUT_TOP).map(one), {
    key: 'rest', label: `Other (${rest.length} categories)`, icon: 'circle-ellipsis', totalMinor,
    count: rest.reduce((n, c) => n + c.count, 0), percent: percentOf(totalMinor, all) ?? 0, members: rest,
  }];
}

export interface TrendPoint extends Bucket { incomeMinor: number; expenseMinor: number; /** Not started yet. */ future: boolean; /** Entries without a rate: not in the amounts. */ missingCount: number }
export function trendPoints(rows: readonly BaseRow[], buckets: readonly Bucket[], today: LocalDate): TrendPoint[] {
  const points = buckets.map((b): TrendPoint => ({ ...b, incomeMinor: 0, expenseMinor: 0, future: b.from > today, missingCount: 0 }));
  for (const r of rows) {
    const p = points.find((x) => inRange(r.date, x));
    if (!p) continue;
    if (r.baseMinor === null) p.missingCount += r.count;
    else if (r.type === 'income') p.incomeMinor = addMinor(p.incomeMinor, r.baseMinor);
    else p.expenseMinor = addMinor(p.expenseMinor, r.baseMinor);
  }
  return points;
}

export interface DaySpend { date: LocalDate; expenseMinor: number; count: number; /** 0 none, 1-4 share of the biggest day. */ level: number; /** Entries without a rate: not in expenseMinor. */ missingCount: number }
export function heatDays(rows: readonly BaseRow[], days: readonly LocalDate[]): DaySpend[] {
  const sum = new Map(days.map((d) => [d, { expenseMinor: 0, count: 0, missingCount: 0 }]));
  for (const r of rows) {
    const s = r.type === 'expense' ? sum.get(r.date) : undefined;
    if (!s) continue;
    if (r.baseMinor === null) { s.missingCount += r.count; continue; }
    s.expenseMinor = addMinor(s.expenseMinor, r.baseMinor); s.count += r.count;
  }
  const max = Math.max(0, ...[...sum.values()].map((s) => s.expenseMinor));
  return [...sum].map(([date, s]) => ({ date, ...s, level: max === 0 || s.expenseMinor === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((s.expenseMinor / max) * 4))) }));
}
export const within = (rows: readonly BaseRow[], r: DateRange): BaseRow[] => rows.filter((x) => inRange(x.date, r));

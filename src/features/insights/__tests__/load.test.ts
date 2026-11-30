import { addCat, addPerson, day, openTest, rng, tx } from '@/db/__tests__/nodeDb';
import * as rates from '@/db/queries/rates';
import { insertMany, softDelete } from '@/db/queries/transactions';
import type { NewTx } from '@/db/validate';
import { comparisonToDate, periodRange } from '@/lib/dates';
import { convertMinor, pickRate } from '@/lib/rates';
import { ENTRY_TYPES } from '@/types/parser';
import { loadCategoryEntries, loadHeat, loadInsights, loadLoans } from '../load';
import { trendRange } from '../period';

const month = { kind: 'month' } as const;
const query = (today: string, at = today) => { const full = periodRange(month, at); return { base: 'PKR', today, weekStartsOn: 1 as const, full, trend: trendRange(month, full), ...comparisonToDate(month, today, at) }; };

describe.each([31, 32])('equal to brute force (seed %i)', (seed) => {
  async function seeded() {
    const { db } = await openTest(), r = rng(seed);
    await addCat(db, 'food'); await addCat(db, 'snack', { parentId: 'food' }); await addCat(db, 'pay', { kind: 'income' }); await addPerson(db, 'ali');
    const RATES = [['USD', '280', day(0)], ['USD', '410.25', day(40)], ['USD', '150', day(52)], ['KWD', '905.5', day(45)]] as const;
    for (const [i, [fromCurrency, rateDecimal, effectiveFrom]] of RATES.entries()) await rates.set(db, { id: `r${i}`, fromCurrency, toCurrency: 'PKR', rateDecimal, effectiveFrom }, 1);
    const all: NewTx[] = Array.from({ length: 900 }, (_, i) => {
      const type = r.pick(ENTRY_TYPES), flow = type === 'expense' || type === 'income';
      return tx(`t${i}`, { type, amountMinor: r.int(1, 1e6), currency: r.pick(['PKR', 'USD', 'KWD']), date: day(r.int(0, 80)), personId: flow ? null : 'ali', categoryId: type === 'income' ? r.pick(['pay', null]) : type === 'expense' ? r.pick(['food', 'snack', null]) : null });
    });
    await insertMany(db, all, 1);
    const gone = new Set(all.filter(() => r.chance(0.1)).map((x) => x.id));
    await softDelete(db, [...gone], 2);
    const list = RATES.map(([fromCurrency, rateDecimal, effectiveFrom]) => ({ fromCurrency, toCurrency: 'PKR', rateDecimal, effectiveFrom }));
    const live = all.filter((t) => !gone.has(t.id) && (t.type === 'expense' || t.type === 'income'));
    const val = (t: NewTx) => { const x = pickRate(list, t.currency, 'PKR', t.date); return x === null ? null : convertMinor(t.amountMinor, t.currency, 'PKR', x); };
    return { db, live, val };
  }
  test('totals, missing, categories, trend, heat and biggest agree', async () => {
    const { db, live, val } = await seeded(), today = day(50), q = query(today), v = await loadInsights(db, q);
    const inside = live.filter((t) => t.date >= q.full.from && t.date <= q.full.to);
    const sum = (xs: NewTx[]) => xs.reduce((n, t) => n + (val(t) ?? 0), 0);
    const of = (type: string, xs = inside) => xs.filter((t) => t.type === type);
    // One rounding per day, category and currency, against one per entry here.
    const near = (got: number, xs: NewTx[]) => expect(Math.abs(got - sum(xs))).toBeLessThanOrEqual(xs.length);
    near(v.totals.expenseMinor, of('expense')); near(v.totals.incomeMinor, of('income'));
    near(v.later.expenseMinor, of('expense').filter((t) => t.date > today));
    expect(v.missing.reduce((n, m) => n + m.count, 0)).toBe(inside.filter((t) => val(t) === null).length);
    expect(v.missing.length).toBeGreaterThan(0);
    // Every view adds up to the same total.
    expect(v.expense.sums.reduce((n, c) => n + c.totalMinor, 0)).toBe(v.totals.expenseMinor);
    expect(v.trend.reduce((n, p) => n + p.expenseMinor, 0)).toBe(v.totals.expenseMinor);
    expect(v.trend.reduce((n, p) => n + p.incomeMinor, 0)).toBe(v.totals.incomeMinor);
    const heat = await loadHeat(db, q.full, 'PKR');
    expect(heat.days.reduce((n, d) => n + d.expenseMinor, 0)).toBe(v.totals.expenseMinor);
    const food = v.expense.sums.find((c) => c.id === 'food')!;
    near(food.totalMinor, of('expense').filter((t) => t.categoryId === 'food' || t.categoryId === 'snack'));
    const want = of('expense').filter((t) => val(t) !== null).map((t) => val(t)!).sort((a, b) => b - a).slice(0, 5);
    expect(v.biggest.map((b) => b.baseMinor)).toEqual(want);
    expect(v.expense.change).toEqual({ kind: 'unknown' }); // KWD has no rate early on
    expect(v.days).toBe(Number(today.slice(8)));
  });
  test('drill-down is the same category, newest first', async () => {
    const { db, live } = await seeded(), r = query(day(50)).full;
    const want = live.filter((t) => t.type === 'expense' && t.date >= r.from && t.date <= r.to);
    const food = await loadCategoryEntries(db, 'expense', 'food', r), none = await loadCategoryEntries(db, 'expense', null, r);
    expect(food.rows.every((x) => x.categoryId === 'food' || x.categoryId === 'snack')).toBe(true);
    expect(none.rows.every((x) => x.categoryId === null)).toBe(true);
    expect(food.rows[0]!.date).toBe(want.filter((t) => t.categoryId !== null).map((t) => t.date).sort().pop());
  });
});
test('an unfinished month compares the same days, and later entries stay out of it', async () => {
  const { db } = await openTest();
  await addCat(db, 'food');
  await insertMany(db, [tx('a', { date: '2026-11-03', amountMinor: 300, categoryId: 'food' }), tx('b', { date: '2026-10-04', amountMinor: 200, categoryId: 'food' }), tx('c', { date: '2026-10-25', amountMinor: 9000, categoryId: 'food' }), tx('d', { date: '2026-11-20', amountMinor: 7000 })], 1);
  const v = await loadInsights(db, query('2026-11-10'));
  expect(v.totals.expenseMinor).toBe(7300);
  expect(v.later.expenseMinor).toBe(7000);
  expect(v.expense.change).toEqual({ kind: 'up', percent: 50, times: 2 });
  expect(v.expense.categoryChange.food).toEqual({ kind: 'up', percent: 50, times: 2 });
  expect([v.days, v.averageMinor]).toEqual([10, 30]);
  const whole = await loadInsights(db, query('2026-11-10', '2026-10-15'));
  expect([whole.totals.expenseMinor, whole.days, whole.expense.change.kind]).toEqual([9200, 31, 'new']);
});
test('an empty period is empty, not an error', async () => {
  const { db } = await openTest(), v = await loadInsights(db, query('2026-11-10'));
  expect(v).toMatchObject({ missing: [], biggest: [], expense: { sums: [], change: { kind: 'none' } }, averageMinor: 0 });
  expect(await loadLoans(db, 'PKR')).toEqual({ totals: [], balances: [], shown: [], more: 0 });
});
test('loans: main currency first, biggest first, the rest counted', async () => {
  const { db } = await openTest();
  for (const n of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) await addPerson(db, n);
  await insertMany(db, [
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((p, i) => tx(p, { type: 'loan_given', personId: p, amountMinor: 100 * (i + 1) })),
    tx('x', { type: 'loan_taken', personId: 'g', amountMinor: 250 }), tx('u', { type: 'loan_given', personId: 'a', currency: 'USD', amountMinor: 99999 }), tx('p', { type: 'repayment_in', personId: 'f', amountMinor: 600 }),
  ], 1);
  const v = await loadLoans(db, 'PKR');
  expect(v.shown.map((b) => [b.personId, b.currency, b.balanceMinor])).toEqual([['e', 'PKR', 500], ['d', 'PKR', 400], ['c', 'PKR', 300], ['g', 'PKR', -250], ['b', 'PKR', 200]]);
  expect(v.more).toBe(2);
  expect(v.totals.find((t) => t.currency === 'PKR')).toEqual({ currency: 'PKR', lentMinor: 2100, repaidToMeMinor: 600, borrowedMinor: 250, repaidByMeMinor: 0 });
});

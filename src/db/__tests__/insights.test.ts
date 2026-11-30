import { MAX_AMOUNT_MINOR } from '@/lib/limits';
import { ENTRY_TYPES } from '@/types/parser';
import * as budgets from '../queries/budgets';
import * as categories from '../queries/categories';
import * as insights from '../queries/insights';
import * as q from '../queries/transactions';
import { minor } from '../sqldb';
import type { NewTx } from '../validate';
import { addCat, addPerson, day, openTest, rng, tx } from './nodeDb';

const R = { from: day(10), to: day(40) };
async function seeded(seed: number) {
  const { db } = await openTest(), r = rng(seed);
  await addCat(db, 'food'); await addCat(db, 'food1', { parentId: 'food' }); await addCat(db, 'pay', { kind: 'income' }); await addPerson(db, 'ali');
  const rows: NewTx[] = Array.from({ length: 800 }, (_, i) => {
    const type = r.pick(ENTRY_TYPES);
    return tx(`t${i}`, { type, amountMinor: r.int(1, 1e7), currency: r.pick(['PKR', 'USD', 'KWD']), date: day(r.int(0, 60)), personId: type === 'expense' || type === 'income' ? null : 'ali',
      categoryId: type === 'income' ? r.pick(['pay', null]) : r.pick(['food', 'food1', null]) });
  });
  await q.insertMany(db, rows, 1);
  const gone = new Set(rows.filter(() => r.chance(0.1)).map((x) => x.id));
  await q.softDelete(db, [...gone], 2);
  const flows = rows.filter((t) => !gone.has(t.id) && (t.type === 'expense' || t.type === 'income'));
  return { db, flows, inRange: flows.filter((t) => t.date >= R.from && t.date <= R.to) };
}
const group = (rows: NewTx[], key: (t: NewTx) => string) => {
  const m = new Map<string, { count: number; sum: number; max: number }>();
  for (const t of rows) { const g = m.get(key(t)) ?? { count: 0, sum: 0, max: 0 }; m.set(key(t), { count: g.count + 1, sum: g.sum + t.amountMinor, max: Math.max(g.max, t.amountMinor) }); }
  return m;
};
describe.each([21, 22, 23])('insights equal brute force (seed %i)', (seed) => {
  let s: Awaited<ReturnType<typeof seeded>>;
  beforeAll(async () => { s = await seeded(seed); });
  const same = (got: { count: number; totalMinor: number }[], keys: string[], want: ReturnType<typeof group>) =>
    expect(new Map(got.map((g, i) => [keys[i], [g.count, g.totalMinor]]))).toEqual(new Map([...want].map(([k, v]) => [k, [v.count, v.sum]])));
  test('by type, by category, by day, by category and day', async () => {
    const a = await insights.totalsByType(s.db, R);
    same(a, a.map((x) => `${x.type} ${x.currency}`), group(s.inRange, (t) => `${t.type} ${t.currency}`));
    const b = await insights.totalsByCategory(s.db, R);
    same(b, b.map((x) => `${x.type} ${x.categoryId} ${x.currency}`), group(s.inRange, (t) => `${t.type} ${t.categoryId} ${t.currency}`));
    expect(b.find((x) => x.categoryId === 'food1')?.parentId).toBe('food');
    const c = await insights.dailySeries(s.db, R);
    same(c, c.map((x) => `${x.date} ${x.type} ${x.currency}`), group(s.inRange, (t) => `${t.date} ${t.type} ${t.currency}`));
    expect(c.map((x) => x.date)).toEqual([...c.map((x) => x.date)].sort());
    const d = await insights.categoryDays(s.db, R);
    same(d, d.map((x) => `${x.date} ${x.type} ${x.categoryId} ${x.currency}`), group(s.inRange, (t) => `${t.date} ${t.type} ${t.categoryId} ${t.currency}`));
  });
  test('biggest expenses', async () => {
    const want = s.inRange.filter((t) => t.type === 'expense' && t.currency === 'PKR').sort((a, b) => b.amountMinor - a.amountMinor).slice(0, 10).map((t) => t.amountMinor);
    expect((await insights.biggestExpenses(s.db, R, 'PKR', 10)).map((t) => t.amountMinor)).toEqual(want);
  });
  test('amount stats', async () => {
    const want = Object.fromEntries([...group(s.flows.filter((t) => t.categoryId !== null), (t) => `${t.categoryId}:${t.currency}`)].map(([k, g]) => [k, { count: g.count, meanMinor: Math.floor((g.sum + Math.floor(g.count / 2)) / g.count), maxMinor: g.max }]));
    expect(await insights.amountStats(s.db)).toEqual(want);
  });
  test('budgets count subcategories, only in their own currency', async () => {
    await budgets.set(s.db, { id: 'b1', categoryId: 'food', amountMinor: 5, currency: 'PKR' }, 1);
    await budgets.set(s.db, { id: 'b2', categoryId: 'food1', amountMinor: 5, currency: 'USD' }, 1);
    const spent = (ids: string[], c: string) => s.inRange.filter((t) => t.type === 'expense' && ids.includes(t.categoryId ?? '') && t.currency === c).reduce((x, t) => x + t.amountMinor, 0);
    const p1 = await budgets.progress(s.db, R, null, 1), p2 = await budgets.progress(s.db, R, p1.next, 1);
    expect(p1.rows[0]).toMatchObject({ id: 'b1', spentMinor: spent(['food', 'food1'], 'PKR'), otherCurrencyCount: s.inRange.filter((t) => t.type === 'expense' && t.categoryId?.startsWith('food') && t.currency !== 'PKR').length });
    expect(p2.rows[0]).toMatchObject({ id: 'b2', spentMinor: spent(['food1'], 'USD') });
    expect(p2.next).toBeNull();
  });
});
test('empty ranges are empty lists, bad ranges are errors, budgets need an expense category', async () => {
  const { db } = await openTest();
  expect(await insights.totalsByType(db, R)).toEqual([]);
  expect(await insights.amountStats(db)).toEqual({});
  await expect(insights.totalsByType(db, { from: 'x', to: 'y' })).rejects.toThrow('[DB_INVALID]');
  await addCat(db, 'pay', { kind: 'income' }); await addCat(db, 'food');
  await expect(budgets.set(db, { id: 'b', categoryId: 'pay', amountMinor: 1, currency: 'PKR' }, 1)).rejects.toThrow('[BUDGET_CATEGORY]');
  await budgets.set(db, { id: 'b', categoryId: 'food', amountMinor: 1, currency: 'PKR' }, 1);
  await budgets.set(db, { id: 'other', categoryId: 'food', amountMinor: 2, currency: 'USD' }, 2);
  expect((await budgets.progress(db, R, null, 10)).rows).toMatchObject([{ id: 'b', amountMinor: 2, currency: 'USD', spentMinor: 0 }]);
  await addCat(db, 'fun');
  expect(await budgets.set(db, { id: 'x', categoryId: 'food', amountMinor: 3, currency: 'PKR' }, 3)).toBe('b'); // the stored id
  expect(await budgets.set(db, { id: 'b', categoryId: 'fun', amountMinor: 4, currency: 'PKR' }, 4)).toBe('b'); // edit by id
  expect((await budgets.progress(db, R, null, 10)).rows).toMatchObject([{ id: 'b', categoryId: 'fun', amountMinor: 4, createdAt: 1, updatedAt: 4 }]);
  expect(await budgets.set(db, { id: 'c', categoryId: 'food', amountMinor: 5, currency: 'PKR' }, 5)).toBe('c');
  await expect(budgets.set(db, { id: 'c', categoryId: 'fun', amountMinor: 5, currency: 'PKR' }, 6)).rejects.toThrow('[BUDGET_TAKEN]');
  await expect(categories.update(db, 'food', { kind: 'income' }, 7)).rejects.toThrow('[CATEGORY_HAS_BUDGET]');
  expect([await budgets.remove(db, 'c'), await budgets.remove(db, 'b')]).toEqual([true, true]);
  await categories.update(db, 'food', { kind: 'income' }, 8);
});
test('a total JS cannot hold exactly is an error, never a rounded number', async () => {
  const { db } = await openTest();
  const big = (n: number, from: number) => Array.from({ length: n }, (_, i) => tx(`t${from + i}`, { amountMinor: MAX_AMOUNT_MINOR - 1, date: day(20) }));
  await q.insertMany(db, big(90, 0), 1);
  expect((await insights.totalsByType(db, R))[0]?.totalMinor).toBe(90 * (MAX_AMOUNT_MINOR - 1));
  await q.insertMany(db, big(2, 90), 1);
  await expect(insights.totalsByType(db, R)).rejects.toThrow('[SUM_UNSAFE]');
  expect(() => minor(null)).toThrow('[SUM_UNSAFE]');
});

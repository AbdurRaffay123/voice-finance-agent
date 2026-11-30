import { averagePerDay, categorySums, changeOf, comparable, donutSegments, heatDays, percentOf, savingsRate, totalsOf, trendPoints, type CategoryInfo } from '../aggregate';
import type { BaseRow } from '../convert';

const row = (o: Partial<BaseRow> = {}): BaseRow => ({ date: '2026-11-05', type: 'expense', categoryId: 'food', currency: 'PKR', count: 1, totalMinor: 100, baseMinor: 100, ...o });
const info = (id: string, parentId: string | null = null): [string, CategoryInfo] => [id, { id, name: id.toUpperCase(), parentId, icon: 'tag', color: '#112233' }];
const CATS = new Map([info('food'), info('snack', 'food'), info('rent'), info('pay')]);

test('totals leave out amounts without a rate and say when a rate was used', () => {
  expect(totalsOf([row(), row({ type: 'income', baseMinor: 400 }), row({ baseMinor: null, currency: 'USD' })], 'PKR')).toEqual({ incomeMinor: 400, expenseMinor: 100, netMinor: 300, incomeCount: 1, expenseCount: 1, approx: false });
  expect(totalsOf([row({ currency: 'USD' })], 'PKR').approx).toBe(true);
});
test('savings rate is undefined without income', () => {
  expect(savingsRate(totalsOf([row()], 'PKR'))).toBeNull();
  expect(savingsRate(totalsOf([], 'PKR'))).toBeNull();
  expect(savingsRate(totalsOf([row(), row({ type: 'income', baseMinor: 300 })], 'PKR'))).toBe(67);
  expect(savingsRate(totalsOf([row({ baseMinor: 450 }), row({ type: 'income', baseMinor: 300 })], 'PKR'))).toBe(-50);
});
test('percent and average round half up, exactly', () => {
  expect([percentOf(1, 200), percentOf(1, 201), percentOf(0, 5), percentOf(5, 0)]).toEqual([1, 0, 0, null]);
  expect(percentOf(9_000_000_000_000_000, 9_007_199_254_740_991)).toBe(100);
  expect([averagePerDay(100, 3), averagePerDay(5, 2)]).toEqual([33, 3]);
});
test('change', () => {
  expect(changeOf(112, 100, true)).toEqual({ kind: 'up', percent: 12, times: 1 });
  expect(changeOf(25, 100, true)).toEqual({ kind: 'down', percent: 75, times: 0 });
  expect(changeOf(0, 100, true)).toMatchObject({ kind: 'down', percent: 100 });
  expect(changeOf(1001, 1000, true)).toEqual({ kind: 'same' });
  expect(changeOf(5, 0, true)).toEqual({ kind: 'new' });
  expect(changeOf(0, 0, true)).toEqual({ kind: 'none' });
  expect(changeOf(5, 1, false)).toEqual({ kind: 'unknown' });
  expect(changeOf(1500, 100, true)).toEqual({ kind: 'up', percent: 1400, times: 15 });
  expect(comparable('expense', [row()], [row({ baseMinor: null })])).toBe(false);
  expect(comparable('income', [row()], [row({ baseMinor: null })])).toBe(true);
});
test('subcategories roll up; ranking never jumps', () => {
  const s = categorySums([row(), row({ categoryId: 'snack', baseMinor: 50, count: 2 }), row({ categoryId: 'rent', baseMinor: 150 }), row({ categoryId: null, baseMinor: 10 }), row({ categoryId: 'pay', type: 'income' })], 'expense', CATS);
  expect(s.map((c) => [c.id, c.totalMinor, c.count, c.percent])).toEqual([['food', 150, 3, 48], ['rent', 150, 1, 48], [null, 10, 1, 3]]);
  expect(s[0]!.parts).toEqual([{ id: 'food', name: 'FOOD, general', totalMinor: 100, count: 1 }, { id: 'snack', name: 'SNACK', totalMinor: 50, count: 2 }]);
  expect([s[1]!.parts, s[2]!.name, s[2]!.icon]).toEqual([[], 'No category', null]);
});
test('donut is top five and Other; a lone sixth keeps its name', () => {
  const sums = (n: number) => categorySums(Array.from({ length: n }, (_, i) => row({ categoryId: `c${i}`, baseMinor: 100 - i })), 'expense', new Map(Array.from({ length: n }, (_, i) => info(`c${i}`))));
  expect(donutSegments(sums(0))).toEqual([]);
  expect(donutSegments(sums(6)).map((s) => s.label)).toEqual(['C0', 'C1', 'C2', 'C3', 'C4', 'C5']);
  const d = donutSegments(sums(9));
  expect(d).toHaveLength(6);
  expect(d[5]).toMatchObject({ key: 'rest', label: 'Other (4 categories)', totalMinor: 95 + 94 + 93 + 92, count: 4 });
  expect(d.reduce((n, s) => n + s.totalMinor, 0)).toBe(sums(9).reduce((n, s) => n + s.totalMinor, 0));
});
test('trend points: inclusive ends, missing kept apart, future marked', () => {
  const b = [{ from: '2026-11-01', to: '2026-11-05', label: 'a', name: 'A' }, { from: '2026-11-06', to: '2026-11-10', label: 'b', name: 'B' }];
  const p = trendPoints([row(), row({ date: '2026-11-06', type: 'income' }), row({ date: '2026-11-10', baseMinor: null, count: 2 }), row({ date: '2026-12-01' })], b, '2026-11-05');
  expect(p).toEqual([{ ...b[0], incomeMinor: 0, expenseMinor: 100, future: false, missingCount: 0 }, { ...b[1], incomeMinor: 100, expenseMinor: 0, future: true, missingCount: 2 }]);
});
test('heat levels follow the biggest day', () => {
  const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'];
  const h = heatDays([row({ date: days[0], baseMinor: 1 }), row({ date: days[1], baseMinor: 1000 }), row({ date: days[2], baseMinor: 400 }), row({ date: days[3], baseMinor: null }), row({ date: days[3], type: 'income', baseMinor: 5000 })], days);
  expect(h.map((d) => [d.level, d.count, d.missingCount])).toEqual([[1, 1, 0], [4, 1, 0], [2, 1, 0], [0, 0, 1]]);
  expect(heatDays([], days).every((d) => d.level === 0)).toBe(true);
});

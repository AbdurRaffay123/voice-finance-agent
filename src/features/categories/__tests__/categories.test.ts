import { CATEGORY_COLORS, CATEGORY_ICONS } from '@/components/iconNames';
import type { BudgetProgress } from '@/db/queries/budgets';
import type { Category } from '@/db/queries/categories';
import { zCategory } from '@/db/validate';
import { LIMITS } from '@/lib/limits';
import { formatMoney } from '@/lib/money';
import { budgetStatus, budgetTotals, byShare, leftText, otherCurrencyText } from '../budgetLogic';
import { categoryNameClash, categoryRows, categorySchema, COLOR_NAMES, colorName, emptyCategory, iconLabel, nextSortOrder, offered, parentChoices, sharedKeywords, sharedText } from '../categoryLogic';

const c = (id: string, o: Partial<Category> = {}): Category => ({ id, name: id, parentId: null, icon: 'tag', color: '#112233', kind: 'expense', keywords: [], sortOrder: 0, archivedAt: null, createdAt: 1, updatedAt: 1, ...o });
const all = [c('Food', { keywords: ['lunch'] }), c('Home', { sortOrder: 4 }), c('Paint', { parentId: 'Home' }), c('Tiles', { parentId: 'Home', archivedAt: 3 }), c('Salary', { kind: 'income' }), c('Old', { archivedAt: 2 })];
describe('categories', () => {
  test('every color has its own name, every icon a readable one', () => {
    expect(Object.keys(COLOR_NAMES).sort()).toEqual([...CATEGORY_COLORS].sort());
    expect(new Set(CATEGORY_COLORS.map(colorName)).size).toBe(CATEGORY_COLORS.length);
    expect(new Set(CATEGORY_ICONS.map(iconLabel)).size).toBe(CATEGORY_ICONS.length);
    expect(iconLabel('gamepad-2')).toBe('gamepad');
  });
  test('a stored own color stays on offer', () => { expect(offered(CATEGORY_COLORS, '#112233')[0]).toBe('#112233'); expect(offered(CATEGORY_COLORS, CATEGORY_COLORS[0])).toEqual([...CATEGORY_COLORS]); expect(offered(['a'], null)).toEqual(['a']); });
  test('tree', () => {
    expect(categoryRows(all, 'expense', false).map((r) => [r.category.id, r.level, r.children])).toEqual([['Food', 0, 0], ['Home', 0, 1], ['Paint', 1, 0]]);
    expect(categoryRows(all, 'expense', true).map((r) => r.category.id)).toEqual(['Food', 'Home', 'Paint', 'Tiles', 'Old']);
    expect(categoryRows(all, 'income', false).map((r) => r.category.id)).toEqual(['Salary']);
  });
  test('parents: same kind, active, top level, and none when it has subcategories', () => {
    expect(parentChoices(all, null, 'expense').map((x) => x.id)).toEqual(['Food', 'Home']);
    expect(parentChoices(all, 'Home', 'expense')).toEqual([]);
    expect(parentChoices(all, 'Food', 'expense').map((x) => x.id)).toEqual(['Home']);
  });
  test('names and words', () => {
    expect(categoryNameClash(all, null, { name: ' food', parentId: null, kind: 'expense' })).toContain('already have Food');
    expect(categoryNameClash(all, null, { name: 'old', parentId: null, kind: 'expense' })).toContain('archived');
    expect(categoryNameClash(all, 'Food', { name: 'Food', parentId: null, kind: 'expense' })).toBeNull();
    expect(categoryNameClash(all, null, { name: 'Paint', parentId: null, kind: 'expense' })).toBeNull();
    expect(sharedKeywords(all, null, ['Lunch', 'salary', 'old', 'free'])).toEqual([{ word: 'Lunch', owner: 'Food' }, { word: 'salary', owner: 'Salary' }]);
    expect(sharedText([])).toBeUndefined();
    expect(sharedText([{ word: 'lunch', owner: 'Food' }])).toContain('Food');
  });
  test('form limits equal the database limits; a new main category has no chosen look', () => {
    expect(emptyCategory(null)).toMatchObject({ icon: '', color: '', parentId: null });
    expect(emptyCategory(all[0]!)).toMatchObject({ icon: 'tag', color: '#112233', parentId: 'Food' });
    const ok = (o: object) => categorySchema.safeParse({ ...emptyCategory(all[0]!), name: 'Pets', ...o }).success;
    expect(ok({})).toBe(true);
    expect(ok({ name: 'x'.repeat(LIMITS.categoryName + 1) })).toBe(false);
    expect(ok({ keywords: Array.from({ length: LIMITS.keywordsMax + 1 }, String) })).toBe(false);
    expect(ok({ color: '' })).toBe(false);
    const db = { id: 'x', name: 'x'.repeat(LIMITS.categoryName), parentId: null, icon: 'tag', color: CATEGORY_COLORS[0], kind: 'expense', keywords: ['a'], sortOrder: nextSortOrder(all) };
    expect(zCategory.safeParse(db).success).toBe(true);
    expect(nextSortOrder(all)).toBe(5);
    expect(nextSortOrder([])).toBe(0);
  });
});
describe('budgets', () => {
  const b = (id: string, spentMinor: number, amountMinor: number, o: Partial<BudgetProgress> = {}): BudgetProgress => ({ id, categoryId: id, amountMinor, currency: 'PKR', createdAt: 1, updatedAt: 1, categoryName: id, spentMinor, otherCurrencyCount: 0, ...o });
  test.each([[0, 'ok', 0], [799, 'ok', 79], [800, 'nearly', 80], [999, 'nearly', 99], [1000, 'used', 100], [1001, 'over', 100], [2500, 'over', 250]])('spent %d of 1000', (spent, kind, percent) => {
    expect(budgetStatus(b('x', spent, 1000))).toEqual({ kind, percent, leftMinor: 1000 - spent });
  });
  test('exact with very large amounts', () => expect(budgetStatus(b('x', 99_999_999_999_999, 100_000_000_000_000)).percent).toBe(99));
  test('texts', () => {
    expect(leftText(b('x', 300, 1000))).toBe(`${formatMoney(700, 'PKR')} left`);
    expect(leftText(b('x', 1300, 1000))).toBe(`${formatMoney(300, 'PKR')} over`);
    expect([otherCurrencyText(0), otherCurrencyText(1), otherCurrencyText(2)]).toEqual([null, '1 entry in another currency is not counted.', '2 entries in other currencies are not counted.']);
  });
  test('needs attention first', () => expect([b('a', 1, 100), b('b', 99, 100), b('c', 500, 100), b('d', 0, 5)].sort(byShare).map((x) => x.id)).toEqual(['c', 'b', 'a', 'd']));
  test('totals: per currency, and a subcategory is not counted twice', () => {
    const rows = [b('Home', 500, 1000), b('Paint', 300, 400), b('Trip', 10, 20, { currency: 'USD' }), b('Tiles', 5, 9, { currency: 'USD' })];
    const parents = new Map([['Paint', 'Home'], ['Tiles', 'Home'], ['Home', null], ['Trip', null]]);
    expect(budgetTotals(rows, parents, 'PKR')).toEqual([{ currency: 'PKR', spentMinor: 500, amountMinor: 1000 }, { currency: 'USD', spentMinor: 15, amountMinor: 29 }]);
  });
});

import { ENTRY_META } from '@/components/entryMeta';
import type { Tx } from '@/db/queries/transactions';
import { zTx } from '@/db/validate';
import { LIMITS } from '@/lib/limits';
import { ENTRY_TYPES, type EntryType } from '@/types/parser';
import { changeType, emptyValues, entrySchema, nextPick, patchOf, personLabel, readType, toFields, valuesFromTx, type EntryValues } from '../entryModel';
import { amountLabel, dateLabel, filterChips, NO_CATEGORY, NO_FILTERS, parseAmountRange, readParams, toTxFilter } from '../filters';
import { dayTitle, groupByDay } from '../listItems';
import { datePresets, entryCount, homeRanges, homeSums, owedSide, subtract, sumFlows, sumSentence, totalPerCurrency } from '../totals';

const rate = (fromCurrency: string, rateDecimal: string, effectiveFrom = '2026-01-01', toCurrency = 'PKR') => ({ fromCurrency, toCurrency, rateDecimal, effectiveFrom });
const flow = (type: 'expense' | 'income', date: string, currency: string, totalMinor: number) => ({ type, date, currency, totalMinor, count: 1 });

describe('totals', () => {
  test('uses the rate of each day and says it is approximate', () => {
    const rates = [rate('USD', '280'), rate('USD', '300', '2026-11-15')];
    expect(sumFlows([flow('expense', '2026-11-14', 'USD', 100), flow('expense', '2026-11-15', 'USD', 100), flow('expense', '2026-11-15', 'PKR', 50)], 'PKR', rates))
      .toEqual({ minor: 28000 + 30000 + 50, has: true, approx: true, missing: [] });
  });
  test('a missing rate is listed, never 1:1, and an inverse rate does not count', () => {
    const s = sumFlows([flow('expense', '2026-11-14', 'USD', 20000), flow('expense', '2026-11-15', 'USD', 500), flow('expense', '2026-11-15', 'EUR', 100), flow('expense', '2026-11-15', 'PKR', 700)], 'PKR', [rate('PKR', '0.0036', '2026-01-01', 'USD')]);
    expect(s).toEqual({ minor: 700, has: true, approx: false, missing: [{ currency: 'EUR', minor: 100 }, { currency: 'USD', minor: 20500 }] });
    expect(sumSentence(s, 'PKR')).toBe('Rs 7.00, plus €1.00 not converted, plus $205.00 not converted');
  });
  test('a rate that starts later does not reach back', () => {
    expect(sumFlows([flow('expense', '2026-11-14', 'USD', 100)], 'PKR', [rate('USD', '280', '2026-11-15')]).missing).toEqual([{ currency: 'USD', minor: 100 }]);
  });
  test('only foreign money without a rate never shows a zero in the main currency', () => {
    expect(sumSentence(sumFlows([flow('income', '2026-11-14', 'USD', 20000)], 'PKR', []), 'PKR')).toBe('$200.00 not converted');
    expect(sumSentence(sumFlows([], 'PKR', []), 'PKR')).toBe('Rs 0.00');
  });
  test('left = income minus expense, also for parts without a rate', () => {
    const inc = sumFlows([flow('income', '2026-11-14', 'PKR', 1000), flow('income', '2026-11-14', 'USD', 500)], 'PKR', []);
    const exp = sumFlows([flow('expense', '2026-11-14', 'PKR', 1500), flow('expense', '2026-11-14', 'USD', 200), flow('expense', '2026-11-14', 'EUR', 9)], 'PKR', []);
    expect(subtract(inc, exp, 'PKR')).toEqual({ minor: -500, has: true, approx: false, missing: [{ currency: 'EUR', minor: -9 }, { currency: 'USD', minor: 300 }] });
    expect(subtract(inc, { ...exp, missing: [{ currency: 'USD', minor: 500 }] }, 'PKR').missing).toEqual([]);
  });
  test('too large to show exactly is an error, not a rounded number', () => {
    const big = Array.from({ length: 2 }, () => flow('income', '2026-11-14', 'PKR', Number.MAX_SAFE_INTEGER));
    expect(() => sumFlows(big, 'PKR', [])).toThrow('[SUM_UNSAFE]');
  });
  test('home: today, week and month; the week may start in the month before', () => {
    const r = homeRanges('2026-12-01', 1); // Tuesday
    expect(r).toEqual({ today: { from: '2026-12-01', to: '2026-12-01' }, week: { from: '2026-11-30', to: '2026-12-06' }, month: { from: '2026-12-01', to: '2026-12-31' }, all: { from: '2026-11-30', to: '2026-12-31' } });
    const s = homeSums([flow('expense', '2026-11-30', 'PKR', 100), flow('expense', '2026-12-01', 'PKR', 20), flow('expense', '2026-12-31', 'PKR', 3), flow('income', '2026-12-02', 'PKR', 1000), flow('income', '2026-11-30', 'PKR', 7)], r, 'PKR', []);
    expect([s.spentToday.minor, s.spentWeek.minor, s.spentMonth.minor, s.inMonth.minor, s.leftMonth.minor, s.missing]).toEqual([20, 120, 23, 1000, 977, false]);
    expect(homeSums([flow('expense', '2026-11-30', 'USD', 100)], r, 'PKR', []).missing).toBe(true);
    expect(homeRanges('2026-11-30', 0).all).toEqual({ from: '2026-11-01', to: '2026-12-05' });
  });
  test('owed sides keep currencies apart, main currency first, biggest first', () => {
    const b = (personId: string, currency: string, balanceMinor: number) => ({ personId, name: personId, currency, balanceMinor });
    const bal = [b('ali', 'PKR', 500), b('ali', 'USD', 900), b('sara', 'PKR', 800), b('zed', 'PKR', -300), b('omar', 'EUR', 1)];
    const totals = [{ currency: 'EUR', owedToMeMinor: 1, iOweMinor: 0 }, { currency: 'PKR', owedToMeMinor: 1300, iOweMinor: 300 }, { currency: 'USD', owedToMeMinor: 900, iOweMinor: 0 }];
    const mine = owedSide('owedToMe', totals, bal, 'PKR', 2);
    expect(mine.totals).toEqual([{ currency: 'PKR', minor: 1300 }, { currency: 'EUR', minor: 1 }, { currency: 'USD', minor: 900 }]);
    expect(mine.people.map((p) => `${p.personId}${p.currency}`)).toEqual(['saraPKR', 'aliPKR']);
    expect(mine.more).toBe(1); // omar; ali is already shown
    expect(owedSide('iOwe', totals, bal, 'PKR', 3)).toEqual({ totals: [{ currency: 'PKR', minor: 300 }], people: [b('zed', 'PKR', -300)], more: 0 });
  });
  test('per currency totals and wording', () => {
    const d = (date: string, currency: string, expenseMinor: number, incomeMinor: number, count: number) => ({ date, currency, expenseMinor, incomeMinor, count });
    expect(totalPerCurrency([d('2026-11-02', 'USD', 1, 2, 1), d('2026-11-02', 'PKR', 10, 0, 2), d('2026-11-01', 'PKR', 5, 7, 3)])).toEqual([
      { currency: 'PKR', expenseMinor: 15, incomeMinor: 7, count: 5 }, { currency: 'USD', expenseMinor: 1, incomeMinor: 2, count: 1 }]);
    expect([entryCount(1), entryCount(2)]).toEqual(['1 entry', '2 entries']);
    expect(datePresets('2026-01-10', 1).map((p) => [p.label, p.range.from, p.range.to])).toEqual([['This week', '2026-01-05', '2026-01-11'], ['This month', '2026-01-01', '2026-01-31'], ['Last month', '2025-12-01', '2025-12-31'], ['This year', '2026-01-01', '2026-12-31']]);
  });
});

const CAT = { id: 'food', name: 'Food', icon: 'utensils', color: '#112233' };
const good = (type: EntryType, o: Partial<EntryValues> = {}): EntryValues => ({ ...emptyValues({ type, currency: 'PKR', date: '2026-12-01', person: ENTRY_META[type].needsPerson ? { id: 'ali', name: 'Ali', isNew: false } : null }), amountText: '1500.5', category: ENTRY_META[type].categoryKind ? CAT : null, ...o });
const errors = (v: EntryValues): string[] => { const r = entrySchema.safeParse(v); return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`); };
const row = (o: Partial<Tx> = {}): Tx => ({ id: 'a', type: 'expense', amountMinor: 150050, currency: 'PKR', categoryId: 'food', personId: null, sourceName: null, date: '2026-12-01', note: 'lunch', batchId: null, origin: 'voice', dueDate: null, reminderAt: null, deletedAt: null, createdAt: 1, updatedAt: 1, ...o });

describe('entry form', () => {
  test.each(ENTRY_TYPES)('%s: valid values become a row the database accepts', (type) => {
    const v = good(type);
    expect(errors(v)).toEqual([]);
    const f = toFields(v, null);
    expect(zTx.safeParse({ id: 'x', batchId: null, origin: 'manual', ...f }).success).toBe(true);
    expect(f.amountMinor).toBe(150050);
  });
  test('nothing is chosen for the user', () => {
    const v = emptyValues({ type: null, currency: 'PKR', date: '2026-12-01', person: null });
    expect([v.type, v.category, v.person, v.dueDate, v.amountText]).toEqual([null, null, null, null, '']);
    expect(errors(v)).toEqual(['type: Choose what kind of entry this is.', 'amountText: Enter an amount.']);
    expect(() => toFields(v, null)).toThrow('[ENTRY_TYPE_MISSING]');
  });
  test('missing category, person, amount and wrong due date are explained', () => {
    expect(errors(good('expense', { category: null }))).toEqual(['category: Choose a category, or choose "No category".']);
    expect(errors(good('expense', { category: 'none' }))).toEqual([]);
    expect(errors(good('loan_given', { person: null }))).toEqual(['person: Choose a person.']);
    expect(errors(good('loan_taken', { dueDate: '2026-11-30' }))).toEqual(['dueDate: The due date is before the loan date.']);
    expect(errors(good('expense', { amountText: '0' }))).toEqual(['amountText: Amount must be more than zero.']);
    expect(errors(good('expense', { currency: 'JPY' }))).toEqual(['amountText: JPY has no decimals.']);
    expect(errors(good('expense', { amountText: '12.' }))).toEqual([]);
  });
  test('text limits match the shared limits', () => {
    expect(errors(good('expense', { note: 'x'.repeat(LIMITS.note) }))).toEqual([]);
    expect(errors(good('expense', { note: 'x'.repeat(LIMITS.note + 1) }))).toHaveLength(1);
    expect(errors(good('income', { sourceName: 'x'.repeat(LIMITS.sourceName + 1) }))).toHaveLength(1);
  });
  test('changing type asks for the category again only when its kind changes', () => {
    expect(changeType(good('expense'), 'income').category).toBeNull();
    expect(changeType(good('loan_given', { dueDate: '2026-12-05' }), 'loan_taken').dueDate).toBe('2026-12-05');
    expect(changeType(good('loan_given', { dueDate: '2026-12-05' }), 'repayment_in').dueDate).toBeNull();
    expect(changeType({ ...good('expense'), type: null, category: null }, 'expense').type).toBe('expense');
  });
  test('next step after the amount', () => {
    expect([nextPick(good('expense', { category: null })), nextPick(good('loan_given', { person: null })), nextPick(good('expense')), nextPick({ ...good('expense'), type: null })]).toEqual(['category', 'person', null, null]);
  });
  test('an untouched edit changes nothing', () => {
    for (const t of [row(), row({ categoryId: null, note: null }), row({ type: 'loan_given', categoryId: null, personId: 'ali', dueDate: '2026-12-09', reminderAt: 99, amountMinor: 100000 }), row({ type: 'income', sourceName: 'Client' })]) {
      const v = valuesFromTx(t, t.categoryId ? CAT : null, t.personId ? { id: 'ali', name: 'Ali' } : null);
      expect(errors(v)).toEqual([]);
      expect(toFields(v, t.reminderAt)).toEqual(patchOf(t));
    }
    expect(valuesFromTx(row({ amountMinor: 150000 }), CAT, null).amountText).toBe('1500');
    expect(valuesFromTx(row({ amountMinor: 150000, currency: 'JPY' }), CAT, null).amountText).toBe('150000');
  });
  test('spaces become nothing, and a loan that is no longer due loses its reminder', () => {
    expect(toFields(good('income', { note: '  ', sourceName: ' Bilal ' }), null)).toMatchObject({ note: null, sourceName: 'Bilal' });
    expect(toFields(good('loan_given', { dueDate: null }), 99).reminderAt).toBeNull();
    expect(toFields(good('expense', { dueDate: '2026-12-09' }), 99)).toMatchObject({ dueDate: null, reminderAt: null });
  });
  test('route type and person wording', () => {
    expect([readType('income'), readType(['loan_given', 'x']), readType('nope'), readType(undefined)]).toEqual(['income', 'loan_given', null, null]);
    expect(new Set(ENTRY_TYPES.filter((t) => ENTRY_META[t].needsPerson).map(personLabel)).size).toBe(4);
    expect(personLabel('expense')).toBe('Person (optional)');
  });
});

describe('filters', () => {
  test('nothing asked is null, everything asked is passed on', () => {
    expect(toTxFilter(NO_FILTERS)).toBeNull();
    expect(toTxFilter({ ...NO_FILTERS, search: '   ' })).toBeNull();
    expect(toTxFilter({ search: ' milk ', types: ['income', 'expense'], category: { id: 'food', name: 'Food' }, person: { id: 'ali', name: 'Ali' }, amount: { currency: 'PKR', min: 1, max: null }, hasReceipt: false, from: '2026-01-01', to: '2026-01-31' }))
      .toEqual({ search: 'milk', types: ['expense', 'income'], categoryIds: ['food'], personId: 'ali', amount: { currency: 'PKR', min: 1 }, hasReceipt: false, from: '2026-01-01', to: '2026-01-31' });
    expect(toTxFilter({ ...NO_FILTERS, category: 'none' })).toEqual({ uncategorised: true });
  });
  test('chips say what is active, and removing each one ends with no filter', () => {
    let f = { ...NO_FILTERS, types: ['expense', 'loan_given'] as const, category: 'none' as const, person: { id: 'ali', name: 'Ali' }, amount: { currency: 'PKR', min: 50000, max: 200000 }, hasReceipt: true, from: '2026-01-01', to: null };
    expect(filterChips(f).map((c) => c.label)).toEqual(['Spent', 'You lent', 'No category', 'Ali', 'Rs 500.00 to Rs 2,000.00', 'Has a receipt', 'From 1 Jan 2026']);
    for (let left = filterChips(f); left.length > 0; left = filterChips(f)) f = left[0]!.without as typeof f;
    expect(f).toEqual(NO_FILTERS);
  });
  test('labels', () => {
    expect([amountLabel({ currency: 'PKR', min: 100, max: null }), amountLabel({ currency: 'PKR', min: null, max: 100 }), amountLabel({ currency: 'USD', min: null, max: null }), amountLabel({ currency: 'USD', min: 100, max: 100 })]).toEqual(['Rs 1.00 or more', 'Rs 1.00 or less', 'In USD', '$1.00']);
    expect([dateLabel(null, null), dateLabel(null, '2026-01-02'), dateLabel('2026-01-02', '2026-01-02')]).toEqual(['Any date', 'Until 2 Jan 2026', '2 Jan 2026']);
  });
  test('amount range', () => {
    expect(parseAmountRange('500', '', 'PKR')).toEqual({ ok: true, range: { currency: 'PKR', min: 50000, max: null } });
    expect(parseAmountRange('', '', 'PKR')).toEqual({ ok: true, range: { currency: 'PKR', min: null, max: null } });
    expect(parseAmountRange('x', '', 'PKR')).toMatchObject({ ok: false, field: 'min' });
    expect(parseAmountRange('', '1.5', 'JPY')).toMatchObject({ ok: false, field: 'max', message: 'JPY has no decimals.' });
    expect(parseAmountRange('5', '4', 'PKR')).toMatchObject({ ok: false, field: 'max' });
  });
  test('route params: bad values are reported', () => {
    expect(readParams({ type: 'expense', from: '2026-12-01', to: ['2026-12-31'], categoryId: 'food' })).toEqual({ categoryId: 'food', personId: null, from: '2026-12-01', to: '2026-12-31', types: ['expense'], bad: [] });
    expect(readParams({ type: 'expense,nope', from: '2026-02-30' })).toMatchObject({ types: ['expense'], from: null, bad: ['type: nope', 'from: 2026-02-30'] });
    expect(readParams({ from: '2026-12-31', to: '2026-12-01' })).toMatchObject({ from: null, to: null, bad: ['dates: 2026-12-31 is after 2026-12-01'] });
    expect(readParams({ categoryId: NO_CATEGORY })).toMatchObject({ categoryId: NO_CATEGORY, bad: [] });
    expect(toTxFilter({ ...NO_FILTERS, category: NO_CATEGORY })).toEqual({ uncategorised: true });
    expect(readParams({ personId: '' })).toMatchObject({ personId: null, bad: [] });
  });
});

describe('day groups', () => {
  test('one header per day, keys unique', () => {
    const e = (id: string, date: string) => ({ row: { ...row({ id, date }), categoryName: null, categoryIcon: null, categoryColor: null, personName: null, receiptCount: 0 }, day: [] });
    const items = groupByDay([e('c', '2026-12-01'), e('b', '2026-12-01'), e('a', '2026-11-30')]);
    expect(items.map((i) => i.key)).toEqual(['day-2026-12-01', 'c', 'b', 'day-2026-11-30', 'a']);
    expect(groupByDay([])).toEqual([]);
    expect([dayTitle('2026-12-01', '2026-12-01'), dayTitle('2026-11-30', '2026-12-01'), dayTitle('2026-11-24', '2026-12-01')]).toEqual(['Today', 'Yesterday', 'Tue, 24 Nov 2026']);
  });
});

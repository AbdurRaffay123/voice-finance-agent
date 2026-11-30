import { MAX_AMOUNT_MINOR } from '@/lib/limits';
import { addMinor, convertRows, makeToBase, missingOf, rateSegments, type FlowRow } from '../convert';

const rate = (fromCurrency: string, rateDecimal: string, effectiveFrom: string, toCurrency = 'PKR') => ({ fromCurrency, toCurrency, rateDecimal, effectiveFrom });
const RATES = [rate('USD', '280', '2026-11-01'), rate('USD', '290.5', '2026-11-10'), rate('PKR', '0.0035', '2026-01-01', 'EUR')];
const row = (o: Partial<FlowRow> = {}): FlowRow => ({ date: '2026-11-05', type: 'expense', categoryId: null, currency: 'PKR', count: 1, totalMinor: 100, ...o });

test('the rate of the entry date, never a later one, never the inverse', () => {
  const to = makeToBase(RATES, 'PKR');
  expect(to(1000, 'PKR', '2020-01-01')).toBe(1000);
  expect(to(1000, 'USD', '2026-10-31')).toBeNull();
  expect(to(1000, 'USD', '2026-11-09')).toBe(280000);
  expect(to(1000, 'USD', '2026-11-10')).toBe(290500);
  expect(to(1000, 'EUR', '2026-11-10')).toBeNull();
  expect(makeToBase([rate('KWD', '900', '2026-01-01'), rate('JPY', '1.9', '2026-01-01')], 'PKR')(1500, 'KWD', '2026-02-01')).toBe(135000); // 1.500 KWD
  expect(makeToBase([rate('JPY', '1.9', '2026-01-01')], 'PKR')(100, 'JPY', '2026-02-01')).toBe(19000); // 100 yen
  expect(() => to(1, 'XXX', '2026-11-10')).toThrow('[CURRENCY_UNKNOWN]');
});
test('missing amounts stay in their currency', () => {
  const rows = convertRows([row(), row({ currency: 'USD', date: '2026-10-01', count: 2 }), row({ currency: 'USD', date: '2026-10-02', totalMinor: 50 }), row({ currency: 'EUR', type: 'income' }), row({ currency: 'USD' })], makeToBase(RATES, 'PKR'));
  expect(rows.map((r) => r.baseMinor)).toEqual([100, null, null, null, 28000]);
  expect(missingOf(rows)).toEqual([{ type: 'income', currency: 'EUR', count: 1, totalMinor: 100 }, { type: 'expense', currency: 'USD', count: 3, totalMinor: 150 }]);
});
test('sums are exact or an error', () => {
  expect(addMinor(2, -5)).toBe(-3);
  expect(() => addMinor(Number.MAX_SAFE_INTEGER, MAX_AMOUNT_MINOR)).toThrow('[SUM_UNSAFE]');
  expect(() => addMinor(Number.MAX_SAFE_INTEGER, 1)).toThrow('[SUM_UNSAFE]');
});
test('stretches of one rate', () => {
  const r = { from: '2026-10-20', to: '2026-11-30' };
  expect(rateSegments(RATES, 'USD', 'PKR', r)).toEqual([{ from: '2026-11-01', to: '2026-11-09', rateDecimal: '280' }, { from: '2026-11-10', to: '2026-11-30', rateDecimal: '290.5' }]);
  expect(rateSegments(RATES, 'USD', 'PKR', { from: '2026-11-03', to: '2026-11-04' })).toEqual([{ from: '2026-11-03', to: '2026-11-04', rateDecimal: '280' }]);
  expect(rateSegments([rate('USD', '280', '2026-11-01'), rate('USD', '280', '2026-11-10')], 'USD', 'PKR', r)).toEqual([{ from: '2026-11-01', to: '2026-11-30', rateDecimal: '280' }]);
  expect(rateSegments(RATES, 'EUR', 'PKR', r)).toEqual([]);
});

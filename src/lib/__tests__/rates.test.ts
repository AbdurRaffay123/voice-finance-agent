import { parseAmountInput } from '@/lib/money';
import { convertMinor, convertMinorBig, parseRateInput, pickRate, pickRateRow, RATE_INPUT_MAX } from '@/lib/rates';

describe('convertMinor', () => {
  test.each([
    [100, 'USD', 'PKR', '278.5', 27850], [1, 'USD', 'PKR', '0.5', 1], [1, 'USD', 'PKR', '0.49', 0], [3, 'USD', 'PKR', '0.5', 2], [-3, 'USD', 'PKR', '0.5', -2],
    [-1, 'USD', 'PKR', '0.49', 0], [0, 'USD', 'PKR', '278.5', 0],
    [1000, 'JPY', 'PKR', '1.85', 185000], [185000, 'PKR', 'JPY', '0.54', 999], [150, 'USD', 'JPY', '1', 2], [149, 'USD', 'JPY', '1', 1],
    [1000, 'KWD', 'PKR', '905.25', 90525], [1, 'KWD', 'PKR', '905.25', 91], [100, 'PKR', 'KWD', '0.0011', 1], [100, 'USD', 'KWD', '0.307', 307],
    [1000, 'KWD', 'JPY', '487.5', 488], [1, 'JPY', 'KWD', '0.0020512', 2], [1000, 'BHD', 'OMR', '1.021', 1021],
    [5, 'PKR', 'PKR', '1', 5], [5, 'PKR', 'PKR', '1.000', 5],
    [100, 'USD', 'PKR', '0.1', 10], [1005, 'USD', 'EUR', '0.1', 101], [100, 'USD', 'EUR', '1.005', 101], [300, 'USD', 'EUR', '0.335', 101],
  ])('%p %s to %s at %s = %p', (m, f, t, rate, out) => expect(convertMinor(m, f, t, rate)).toBe(out));

  test('is exact where floats are not', () => {
    expect(convertMinor(9007199254740991, 'USD', 'EUR', '0.999999999999')).toBe(9007199254731984);
    expect(convertMinorBig(9223372036854775807n, 'USD', 'PKR', '278.123456789012')).toBe((9223372036854775807n * 278123456789012n + 500000000000n) / 1000000000000n);
  });
  test('sign is symmetrical', () => {
    for (let i = 0; i < 500; i++) expect(convertMinor(-i, 'USD', 'PKR', '0.125') + convertMinor(i, 'USD', 'PKR', '0.125')).toBe(0);
  });
  test('errors', () => {
    expect(() => convertMinor(1.5, 'USD', 'PKR', '1')).toThrow('[MONEY_NOT_INTEGER]');
    expect(() => convertMinor(NaN, 'USD', 'PKR', '1')).toThrow('[MONEY_NOT_INTEGER]');
    expect(() => convertMinor(1, 'USD', 'XXX', '1')).toThrow('[CURRENCY_UNKNOWN]');
    expect(() => convertMinor(1, 'XXX', 'XXX', '1')).toThrow('[CURRENCY_UNKNOWN]');
    expect(() => convertMinor(1, 'PKR', 'PKR', '2')).toThrow('[RATE_SAME_CURRENCY]');
    expect(() => convertMinor(1, 'PKR', 'PKR', '1.01')).toThrow('[RATE_SAME_CURRENCY]');
    expect(() => convertMinor(9007199254740991, 'USD', 'PKR', '278')).toThrow('[CONVERT_OVERFLOW]');
    expect(() => convertMinor(1, 'USD', 'PKR', 'abc')).toThrow('[RATE_INVALID]');
    expect(() => convertMinor(1, 'PKR', 'PKR', '')).toThrow('[RATE_INVALID]');
  });
});

describe('parseRateInput', () => {
  test.each([
    ['278.5', '278.5'], ['0278.50', '278.5'], ['1', '1'], ['1.000', '1'], ['0.0036', '0.0036'], [' 2 ', '2'], ['0.000000000001', '0.000000000001'],
    ['100', '100'], ['999999999999.999999999999', '999999999999.999999999999'],
  ])('%p stores %p', (t, out) => {
    expect(parseRateInput(t)).toEqual({ ok: true, rateDecimal: out });
    expect(out.length).toBeLessThanOrEqual(RATE_INPUT_MAX);
  });
  test.each(['', ' ', '0', '0.000', '-1', '+1', '1.', '.5', '1,5', '1e3', 'NaN', 'Infinity', '1.2.3', '1 2', '0x1', '1234567890123', '0.0000000000001', '۱٫', '1\n2', '12,3,456', ',123', '1,234,', '1,234.5,6'])(
    '%p is rejected', (t) => {
      expect(parseRateInput(t)).toEqual({ ok: false, code: 'RATE_INVALID', message: expect.stringMatching(/^\[RATE_INVALID\] /) });
      expect(() => convertMinor(1, 'USD', 'PKR', t)).toThrow('[RATE_INVALID]');
    });
});

test.each([['۲۷۸٫۵', '278.5'], ['٢٧٨٫٥', '278.5'], ['1,234.5', '1234.5'], ['1,23,456', '123456'], ['۱٬۲۳۴٫۵۰', '1234.5']])('typed rate %p reads like an amount: %p', (t, out) => {
  expect(parseRateInput(t)).toEqual({ ok: true, rateDecimal: out });
  expect(parseAmountInput(t, 'KWD').ok).toBe(true);
  expect(() => convertMinor(1, 'USD', 'PKR', t)).toThrow('[RATE_INVALID]'); // stored text must be canonical
});

describe('pickRate', () => {
  const row = (fromCurrency: string, toCurrency: string, rateDecimal: string, effectiveFrom: string) => ({ fromCurrency, toCurrency, rateDecimal, effectiveFrom });
  const rates = [row('USD', 'PKR', '280', '2026-06-01'), row('USD', 'PKR', '270', '2026-01-01'), row('USD', 'PKR', '290', '2026-12-31'), row('EUR', 'PKR', '300', '2026-01-01')];
  test.each([
    ['2025-12-31', null], ['2026-01-01', '270'], ['2026-05-31', '270'], ['2026-06-01', '280'], ['2026-12-30', '280'], ['2026-12-31', '290'], ['2030-01-01', '290'],
  ])('on %s = %p', (d, out) => {
    expect(pickRate(rates, 'USD', 'PKR', d)).toBe(out);
    expect(pickRate([...rates].reverse(), 'USD', 'PKR', d)).toBe(out);
  });
  test('missing is null: never inverse, cross or 1:1', () => {
    expect(pickRate(rates, 'PKR', 'USD', '2026-12-01')).toBeNull();
    expect(pickRate(rates, 'EUR', 'USD', '2026-12-01')).toBeNull();
    expect(pickRate([], 'USD', 'PKR', '2026-12-01')).toBeNull();
  });
  test('same currency is 1 even with no rates', () => expect(pickRate([], 'PKR', 'PKR', '2026-12-01')).toBe('1'));
  test('row keeps the caller type', () => expect(pickRateRow(rates.map((x, i) => ({ ...x, id: `r${i}` })), 'USD', 'PKR', '2026-07-01')?.id).toBe('r0'));
  test('errors', () => {
    expect(() => pickRate(rates, 'USD', 'PKR', '2026-7-1')).toThrow('[DATE_INVALID]');
    expect(() => pickRate([row('USD', 'PKR', '1', '2026-7-1')], 'USD', 'PKR', '2026-12-01')).toThrow('[DATE_INVALID]');
    expect(() => pickRate(rates, 'XXX', 'XXX', '2026-12-01')).toThrow('[CURRENCY_UNKNOWN]');
  });
});

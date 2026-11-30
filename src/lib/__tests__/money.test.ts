import { CURRENCIES, pow10 } from '@/lib/currency';
import { MAX_AMOUNT_MINOR } from '@/lib/limits';
import { AMOUNT_INPUT_MAX, formatMoney, minorToDecimal, parseAmountInput } from '@/lib/money';

const N = ' ';

describe('parseAmountInput', () => {
  test.each([
    ['1', 'PKR', 100], ['1.5', 'PKR', 150], ['1.05', 'PKR', 105], ['0.01', 'PKR', 1], ['.5', 'USD', 50], ['5.', 'USD', 500],
    ['0.29', 'USD', 29], ['1.15', 'USD', 115], ['4.35', 'USD', 435], ['1.005', 'KWD', 1005], ['0.001', 'BHD', 1], ['7', 'OMR', 7000],
    ['500', 'JPY', 500], ['5.', 'JPY', 5], ['1,234.50', 'USD', 123450], ['1,50,000', 'PKR', 15000000], ['12,34,567.89', 'INR', 123456789],
    ['1,234,567', 'PKR', 123456700], ['  42  ', 'PKR', 4200], ['007', 'PKR', 700], ['۱۲۳٫۴۵', 'PKR', 12345], ['٥٠٠', 'PKR', 50000],
    ['۱٬۲۳۴', 'PKR', 123400],
  ])('%p %s = %i', (text, cur, minor) => expect(parseAmountInput(text, cur)).toEqual({ ok: true, minor }));

  test.each([
    ['', 'PKR', 'AMOUNT_EMPTY'], ['   ', 'PKR', 'AMOUNT_EMPTY'], ['0', 'PKR', 'AMOUNT_ZERO'], ['0.00', 'PKR', 'AMOUNT_ZERO'],
    ['.0', 'PKR', 'AMOUNT_ZERO'], ['-5', 'PKR', 'AMOUNT_NEGATIVE'], ['−5', 'PKR', 'AMOUNT_NEGATIVE'], ['-0.01', 'USD', 'AMOUNT_NEGATIVE'],
    ['1.005', 'PKR', 'AMOUNT_DECIMALS'], ['5.000', 'PKR', 'AMOUNT_DECIMALS'], ['1.0', 'JPY', 'AMOUNT_DECIMALS'], ['1.0001', 'KWD', 'AMOUNT_DECIMALS'],
    ['.', 'PKR', 'AMOUNT_INVALID'], ['-', 'PKR', 'AMOUNT_INVALID'], ['--5', 'PKR', 'AMOUNT_INVALID'], ['+5', 'PKR', 'AMOUNT_INVALID'],
    ['1.2.3', 'PKR', 'AMOUNT_INVALID'], ['1e3', 'PKR', 'AMOUNT_INVALID'], ['abc', 'PKR', 'AMOUNT_INVALID'], ['1 000', 'PKR', 'AMOUNT_INVALID'],
    ['1,5', 'PKR', 'AMOUNT_INVALID'], ['1,50', 'PKR', 'AMOUNT_INVALID'], ['1234,567', 'PKR', 'AMOUNT_INVALID'], [',500', 'PKR', 'AMOUNT_INVALID'],
    ['5,', 'PKR', 'AMOUNT_INVALID'], ['1,,000', 'PKR', 'AMOUNT_INVALID'], ['1.000,50', 'EUR', 'AMOUNT_INVALID'], ['Rs 5', 'PKR', 'AMOUNT_INVALID'],
    ['Infinity', 'PKR', 'AMOUNT_INVALID'], ['NaN', 'PKR', 'AMOUNT_INVALID'], ['0x10', 'PKR', 'AMOUNT_INVALID'],
    ['5', 'XXX', 'CURRENCY_UNKNOWN'], ['5', 'pkr', 'CURRENCY_UNKNOWN'], ['9'.repeat(AMOUNT_INPUT_MAX), 'PKR', 'AMOUNT_TOO_LARGE'],
    ['9'.repeat(AMOUNT_INPUT_MAX + 1), 'PKR', 'AMOUNT_TOO_LONG'],
  ])('%p %s fails %s', (text, cur, code) => {
    expect(parseAmountInput(text, cur)).toEqual({ ok: false, code, message: expect.stringContaining(`[${code}] `) });
  });

  test.each(CURRENCIES.map((c) => c.code))('%s limit is exact, round-trips, and fits the input', (cur) => {
    const max = minorToDecimal(MAX_AMOUNT_MINOR, cur);
    expect(parseAmountInput(max, cur)).toEqual({ ok: true, minor: MAX_AMOUNT_MINOR });
    expect(parseAmountInput(formatMoney(MAX_AMOUNT_MINOR, cur, { display: 'none' }), cur)).toEqual({ ok: true, minor: MAX_AMOUNT_MINOR });
    expect(parseAmountInput(minorToDecimal(MAX_AMOUNT_MINOR + 1, cur), cur)).toMatchObject({ ok: false, code: 'AMOUNT_TOO_LARGE' });
    for (const minor of [1, 9, 10, 99, 101, 1000, 123456789]) {
      expect(parseAmountInput(minorToDecimal(minor, cur), cur)).toEqual({ ok: true, minor });
    }
  });

  test('too-large message shows the limit in the currency', () => {
    const r = parseAmountInput('1000000000000.01', 'USD');
    expect(r.ok ? '' : r.message).toBe('[AMOUNT_TOO_LARGE] Amount can be at most $1,000,000,000,000.00.');
  });
});

describe('formatMoney', () => {
  test.each([
    [123450, 'PKR', `Rs${N}1,234.50`], [0, 'PKR', `Rs${N}0.00`], [-0, 'PKR', `Rs${N}0.00`], [5, 'USD', '$0.05'], [50, 'USD', '$0.50'],
    [-5, 'USD', '-$0.05'], [1234, 'JPY', '¥1,234'], [0, 'JPY', '¥0'], [1005, 'KWD', `KD${N}1.005`], [7, 'OMR', `OMR${N}0.007`],
    [100000000, 'INR', '₹1,000,000.00'], [99999, 'EUR', '€999.99'], [-123456, 'GBP', '-£1,234.56'], [100, 'AUD', 'A$1.00'], [100, 'AED', `AED${N}1.00`],
  ])('%p %s = %p', (minor, cur, out) => expect(formatMoney(minor, cur)).toBe(out));

  test('sign option', () => {
    expect(formatMoney(100, 'USD', { sign: 'always' })).toBe('+$1.00');
    expect(formatMoney(-100, 'USD', { sign: 'always' })).toBe('-$1.00');
    expect(formatMoney(0, 'USD', { sign: 'always' })).toBe('$0.00');
    expect(formatMoney(-100, 'USD', { sign: 'never' })).toBe('$1.00');
  });

  test('display option', () => {
    expect(formatMoney(-100, 'PKR', { display: 'code' })).toBe(`-PKR${N}1.00`);
    expect(formatMoney(100, 'PKR', { display: 'none' })).toBe('1.00');
  });

  test.each([
    [0, '$0.00'], [99999, '$999.99'], [100000, '$1K'], [104999, '$1K'], [105000, '$1.1K'], [-125000, '-$1.3K'], [1234500, '$12.3K'],
    [99994999, '$999.9K'], [99995000, '$1M'], [100000000, '$1M'], [150000000, '$1.5M'], [99999999999, '$1B'], [2500000000000, '$25B'],
    [100000000000000, '$1T'], [MAX_AMOUNT_MINOR * 90, '$90T'],
  ])('compact %p = %p', (minor, out) => expect(formatMoney(minor, 'USD', { compact: true })).toBe(out));

  test('compact follows the exponent and the other options', () => {
    expect(formatMoney(1500, 'JPY', { compact: true })).toBe('¥1.5K');
    expect(formatMoney(1500, 'KWD', { compact: true })).toBe(`KD${N}1.500`);
    expect(formatMoney(1500000, 'KWD', { compact: true, sign: 'always', display: 'none' })).toBe('+1.5K');
    expect(formatMoney(12345n * pow10(14), 'USD', { compact: true })).toBe('$12,345T');
  });

  test('64-bit sums stay exact as bigint', () => expect(formatMoney(9223372036854775807n, 'USD')).toBe('$92,233,720,368,547,758.07'));

  test.each([1.5, 0.1 + 0.2, NaN, Infinity, 2 ** 53])('rejects non-integer %p', (v) => {
    expect(() => formatMoney(v, 'PKR')).toThrow('[MONEY_NOT_INTEGER]');
    expect(() => minorToDecimal(v, 'PKR')).toThrow('[MONEY_NOT_INTEGER]');
  });
  test('rejects an unknown currency', () => expect(() => formatMoney(1, 'XXX')).toThrow('[CURRENCY_UNKNOWN]'));
});

test.each([[123450, 'PKR', '1234.50'], [-5, 'USD', '-0.05'], [1234567, 'JPY', '1234567'], [5, 'KWD', '0.005'], [0, 'PKR', '0.00']])(
  'minorToDecimal %p %s = %p', (minor, cur, out) => expect(minorToDecimal(minor, cur)).toBe(out));

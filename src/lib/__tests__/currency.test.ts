import { CURRENCIES, divRound, getCurrency, isCurrency, LibError, pow10 } from '@/lib/currency';

test('table is well formed and unique', () => {
  expect(CURRENCIES.length).toBeGreaterThanOrEqual(40);
  for (const c of CURRENCIES) {
    expect(c.code).toMatch(/^[A-Z]{3}$/);
    expect([0, 2, 3]).toContain(c.exponent);
    expect(c.symbol.trim()).toBe(c.symbol);
    expect(c.symbol.length * c.name.length).toBeGreaterThan(0);
  }
  for (const key of ['code', 'symbol', 'name'] as const) {
    expect(new Set(CURRENCIES.map((c) => c[key])).size).toBe(CURRENCIES.length);
  }
});

test.each([
  ['PKR', 2], ['USD', 2], ['JPY', 0], ['KWD', 3], ['BHD', 3], ['OMR', 3], ['AED', 2], ['SAR', 2], ['INR', 2], ['EUR', 2],
  ['GBP', 2], ['JOD', 3], ['TND', 3], ['KRW', 0], ['VND', 0],
])('%s has exponent %i', (code, exp) => expect(getCurrency(code).exponent).toBe(exp));

test.each(['XXX', '', 'pkr', ' PKR', 'constructor', '__proto__'])('unknown code %p', (code) => {
  expect(isCurrency(code)).toBe(false);
  expect(() => getCurrency(code)).toThrow('[CURRENCY_UNKNOWN]');
});

test('entries are frozen', () => expect(Object.isFrozen(getCurrency('PKR')) && Object.isFrozen(CURRENCIES)).toBe(true));

test('LibError carries its code', () => {
  const e = new LibError('X_Y', 'boom');
  expect(e).toBeInstanceOf(Error);
  expect([e.code, e.message]).toEqual(['X_Y', '[X_Y] boom']);
});

test('divRound rounds half away from zero', () => {
  expect([1n, 2n, 3n, 5n, -1n, -2n, -3n].map((x) => divRound(x, 2n))).toEqual([1n, 1n, 2n, 3n, -1n, -1n, -2n]);
  expect([1n, 2n, -1n, -2n].map((x) => divRound(x, 3n))).toEqual([0n, 1n, 0n, -1n]);
  expect([pow10(0), pow10(3)]).toEqual([1n, 1000n]);
});

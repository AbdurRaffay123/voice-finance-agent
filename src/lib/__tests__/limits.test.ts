import { LIMITS, MAX_AMOUNT_MINOR } from '@/lib/limits';
test('limits are sane', () => {
  expect(Object.values(LIMITS).every((v) => Number.isInteger(v) && v > 0)).toBe(true);
  expect(MAX_AMOUNT_MINOR * 90).toBeLessThan(Number.MAX_SAFE_INTEGER);
});

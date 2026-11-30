import { randomBytes } from 'crypto';
import { newId } from '@/lib/ids';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('sets version and variant bits, keeps the rest', () => {
  expect(newId((n) => new Uint8Array(n))).toBe('00000000-0000-4000-8000-000000000000');
  expect(newId((n) => new Uint8Array(n).fill(255))).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  expect(newId((n) => Uint8Array.from({ length: n }, (_, i) => i))).toBe('00010203-0405-4607-8809-0a0b0c0d0e0f');
});
test('asks for 16 bytes and does not change the buffer', () => {
  const buf = new Uint8Array(16).fill(255), rng = jest.fn((_n: number) => buf);
  newId(rng);
  expect(rng.mock.calls).toEqual([[16]]);
  expect(buf.every((x) => x === 255)).toBe(true);
});
test('5000 ids are valid and distinct', () => {
  const ids = Array.from({ length: 5000 }, () => newId(randomBytes));
  expect(ids.every((x) => V4.test(x))).toBe(true);
  expect(new Set(ids).size).toBe(5000);
});
test.each([0, 15, 17])('%i bytes throws', (n) => expect(() => newId(() => new Uint8Array(n))).toThrow('[ID_RANDOM]'));

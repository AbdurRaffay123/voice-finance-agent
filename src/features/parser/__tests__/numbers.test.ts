import { CURRENCIES, isCurrency } from '@/lib/currency';
import { ADJECTIVES, findAmounts, ISO, normalizeNumber, toMinor } from '../numbers';
import { tokenize } from '../tokenize';
import { one } from './helpers';

const value = (s: string) => normalizeNumber(tokenize(s));
test.each([
  ['fifteen hundred', '1500'], ['one thousand five hundred', '1500'], ['1,500', '1500'], ['1.5k', '1500'], ['two lakh', '200000'], ['5 lac', '500000'], ['ten thousand', '10000'],
  ['twenty five hundred', '2500'], ['a hundred and fifty', '150'], ['two and a half thousand', '2500'], ['1.5 lakh', '150000'], ['half a million', '500000'], ['one crore', '10000000'],
  ['two thousand and fifty', '2050'], ['twelve hundred fifty', '1250'], ['1,50,000', '150000'], ['12.50', '12.5'], ['twenty-five', '25'], ['one point five lakh', '150000'],
  ['one hundred and five thousand two hundred and one', '105201'], ['three crore twenty lakh', '32000000'], ['five grand', '5000'], ['half a lakh', '50000'], ['two and a half', '2.5'],
  ['a couple of hundred', '200'], ['nine hundred ninety nine thousand nine hundred ninety nine', '999999'], ['one lakh and fifty thousand', '150000'], ['2 thousand 500', '2500'],
])('%s = %s', (s, want) => expect(value(s)).toBe(want));
test.each(['five hundred two hundred', 'groceries', 'two thousand five thousand', 'and', ''])('"%s" is not one number', (s) => expect(value(s)).toBeUndefined());

const list = (s: string) => findAmounts(tokenize(s), new Array<boolean>(99).fill(false), 'PKR').map((a) => `${a.micro === null ? '?' : Number(a.micro) / 1e6} ${a.currency ?? '-'}`);
test.each([
  ['$200', ['200 USD']], ['200 dollars', ['200 USD']], ['rs 500', ['500 PKR']], ['500 rupees', ['500 PKR']], ['five hundred bucks', ['500 PKR']], ['Rs. 1,50,000', ['150000 PKR']],
  ['$12.50', ['12.5 USD']], ['12 dollars 50 cents', ['12.5 USD']], ['12 dollars and 50 cents', ['12.5 USD']], ['fifty cents', ['0.5 USD']], ['US$20', ['20 USD']], ['20 Canadian dollars', ['20 CAD']],
  ['500/-', ['500 PKR']], ['PKR 900', ['900 PKR']], ['100 rupees 50 paisa', ['100.5 PKR']], ['2 pounds of chicken', []], ['five hundred and two hundred', ['500 -', '200 -']],
  ['at 5 pm', []], ['at 5', []], ['3 shirts for 4500', ['4500 -']], ['2 kg chicken for 900', ['900 -']], ['10 percent off 500', ['500 -']], ['Block 6', []], ['0300123456', []], ['two of us', []],
])('%s', (s, want) => expect(list(s)).toEqual(want));

test('minor units follow the currency exponent', () => {
  expect(toMinor(BigInt(12_500_000), 'USD')).toEqual({ minor: 1250, exact: true });
  expect(toMinor(BigInt(2_000_000_000), 'JPY')).toEqual({ minor: 2000, exact: true });
  expect(toMinor(BigInt(3_500_000), 'KWD')).toEqual({ minor: 3500, exact: true });
  expect(toMinor(BigInt(12_500_000), 'JPY').exact).toBe(false);
  expect(toMinor(BigInt(0), 'PKR').minor).toBeNull();
  expect(toMinor(BigInt('9'.repeat(30)), 'PKR').minor).toBeNull();
});
test('every currency the parser can return is in src/lib/currency.ts; an unknown one is an error, never two decimals', () => {
  const codes = new Set([...[...ISO].map((c) => c.toUpperCase()), ...Object.values(ADJECTIVES)]);
  const nouns = '$ dollar € euro £ pound quid sterling ¥ yen yuan rmb ₹ ₨ rs rupee riyal rial dirham dinar lira taka ringgit franc rand buck cent paisa pence penny fils halala'.split(' ');
  for (const { code: base } of CURRENCIES) for (const n of nouns) for (const a of findAmounts(tokenize(`500 ${n}`), [false, false], base)) codes.add(a.currency ?? base);
  expect([...codes].filter((c) => !isCurrency(c))).toEqual([]);
  expect(codes.size).toBeGreaterThanOrEqual(30);
  expect(() => toMinor(BigInt(1_000_000), 'ZZZ')).toThrow('[CURRENCY_UNKNOWN]');
  for (const c of CURRENCIES) expect(toMinor(BigInt(5_000_000), c.code)).toEqual({ minor: 5 * 10 ** c.exponent, exact: true });
});
test('decimals are exact, never floats', () => {
  expect(one('Spent 0.29 dollars on chips').amountMinor).toBe(29);
  expect(one('Spent 1.1 lakh on tuition').amountMinor).toBe(11_000_000);
  expect(one('Spent 4.35 dollars on lunch').amountMinor).toBe(435);
});
test('approximate, ranged and colloquial amounts are flagged', () => {
  for (const s of ['Spent about 500 on lunch', 'Spent 500 or 600 on lunch', 'Spent a couple of hundred on lunch', 'Lunch for two fifty', '2 shirts for 1500 each']) expect(one(s).flags).toContain('AMBIGUOUS_AMOUNT');
  expect(one('Spent a few hundred on lunch')).toMatchObject({ amountMinor: null, flags: ['MISSING_AMOUNT', 'AMBIGUOUS_AMOUNT'] });
});
test('zero and absurd amounts are missing, not saved', () => {
  expect(one('Spent 0 rupees on lunch')).toMatchObject({ amountMinor: null });
  expect(one('Spent 99999999999999999 rupees on lunch').flags).toContain('MISSING_AMOUNT');
});

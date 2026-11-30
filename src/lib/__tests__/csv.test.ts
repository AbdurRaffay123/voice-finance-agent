import { minorToDecimal } from '@/lib/money';
import { type CsvCell, toCsv } from '@/lib/csv';

const one = (v: CsvCell) => toCsv(['h'], [[v]]).slice('h\r\n'.length, -2);

test('rows, CRLF, header only, BOM', () => {
  expect(toCsv(['a', 'b'], [[1, 'x'], [null, undefined]])).toBe('a,b\r\n1,x\r\n,\r\n');
  expect(toCsv(['a'], [])).toBe('a\r\n');
  expect(toCsv(['a'], [], { bom: true })).toBe('﻿a\r\n');
});
test.each<[CsvCell, string]>([
  ['plain', 'plain'], ['', ''], ['a,b', '"a,b"'], ['a;b', '"a;b"'], ['say "hi"', '"say ""hi"""'], ['l1\nl2', '"l1\nl2"'], ['l1\r\nl2', '"l1\r\nl2"'],
  [' pad ', '" pad "'], ['a\tb', '"a\tb"'], ['چائے', 'چائے'], ['a-b=c+d@e', 'a-b=c+d@e'], [0, '0'], [-5, '-5'], [true, 'true'], [9223372036854775807n, '9223372036854775807'],
])('%p quotes to %p', (v, out) => expect(one(v)).toBe(out));
test.each([
  ['=1+1', `"'=1+1"`], ['+92300', `"'+92300"`], ['-5+1', `"'-5+1"`], ['-5.', `"'-5."`], ['-.5', `"'-.5"`], ['--5', `"'--5"`], ['-5\n', `"'-5\n"`], [' -5', `"' -5"`], ['+5', `"'+5"`], ['@SUM(A1)', `"'@SUM(A1)"`], ['\tx', `"'\tx"`], ['\rx', `"'\rx"`], ['\nx', `"'\nx"`],
  ['  =1', `"'  =1"`], ['＝1', `"'＝1"`], ['=HYPERLINK("http://x","y")', `"'=HYPERLINK(""http://x"",""y"")"`], ['-', `"'-"`],
])('%p is escaped to %p', (v, out) => expect(one(v)).toBe(out));
test('a negative amount as decimal text stays a number', () => {
  expect([one(minorToDecimal(-500, 'PKR')), one(minorToDecimal(-5, 'JPY')), one(minorToDecimal(500, 'PKR'))]).toEqual(['-5.00', '-5', '5.00']);
});
test('headers are escaped too', () => expect(toCsv(['=a', 'b,c'], [])).toBe(`"'=a","b,c"\r\n`));
test('errors', () => {
  expect(() => toCsv(['a', 'b'], [['x']])).toThrow('[CSV_ROW_LENGTH] Row 1 has 1 cells, expected 2.');
  for (const v of [NaN, Infinity]) expect(() => one(v)).toThrow('[CSV_NUMBER]');
});

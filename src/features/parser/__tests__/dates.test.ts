import { addDays, addMonths } from '@/lib/dates';
import { findDates, makeDate } from '../dates';
import { tokenize } from '../tokenize';
import { one } from './helpers';

const TODAY = '2026-11-18'; // Wednesday
const d = (s: string, today = TODAY) => findDates(tokenize(s), today).map((x) => x.iso + (x.ambiguous ? '?' : '') + (x.due ? ' due' : ''));
test.each([
  ['today', '2026-11-18'], ['yesterday', '2026-11-17'], ['last night', '2026-11-17'], ['the day before yesterday', '2026-11-16'], ['tomorrow', '2026-11-19'], ['on Monday', '2026-11-16'],
  ['on Wednesday', '2026-11-11?'], ['last Friday', '2026-11-13'], ['last Monday', '2026-11-16?'], ['next Friday', '2026-11-20'], ['Friday last week', '2026-11-13'], ['last week on Friday', '2026-11-13'],
  ['last week', '2026-11-11?'], ['last month', '2026-10-18?'], ['3 days ago', '2026-11-15'], ['two weeks ago', '2026-11-04'], ['a week ago', '2026-11-11'], ['2nd November', '2026-11-02'],
  ['November 2nd', '2026-11-02'], ['the 2nd of November', '2026-11-02'], ['second of November', '2026-11-02'], ['2nd December', '2026-12-02?'], ['28 December', '2025-12-28?'],
  ['10 October 2026', '2026-10-10'], ['October 10, 2025', '2025-10-10'], ['on the 5th', '2026-11-05'], ['on the 25th', '2026-10-25?'], ['5th of last month', '2026-10-05'], ['2026-11-09', '2026-11-09'],
  ['31/10/2026', '2026-10-31'], ['02/11/2026', '2026-11-02?'], ['the other day', '2026-11-18?'], ['31 February 2026', '2026-11-18?'],
])('%s = %s', (s, want) => expect(d(s)).toEqual([want]));
test.each(['paid may 500', 'march on', 'one second please', 'the second shirt', 'per month'])('"%s" has no date', (s) => expect(d(s)).toEqual([]));
test('due dates are not the entry date', () => {
  expect(d('by Friday')).toEqual(['2026-11-13 due']);
  expect(one('Lent Ali 500 until Friday').date).toBe(TODAY);
  expect(one('Lent Ali 5000 he will return it next month').date).toBe(TODAY);
});
test('year and month borders', () => {
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
  expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
  expect(makeDate(2026, 2, 29)).toBeUndefined();
  expect(d('yesterday', '2026-01-01')).toEqual(['2025-12-31']);
  expect(d('28 December', '2027-01-10')).toEqual(['2026-12-28']);
});
test('default date has confidence 1 only without any date word', () => {
  expect(one('Spent 500 on lunch').confidence.date).toBe(1);
  expect(one('Spent 500 on lunch yesterday').confidence.date).toBeLessThan(1);
  expect(one('Spent 500 on lunch the other day')).toMatchObject({ date: TODAY, flags: ['AMBIGUOUS_DATE'] });
});
test('future dates are flagged', () => expect(one('Paid 500 for lunch tomorrow').flags).toContain('FUTURE_DATE'));
test('an impossible year is flagged and stays a date the ledger accepts', () => expect([d('0000-01-01'), d('01/01/0000')]).toEqual([['2026-11-18?'], ['2026-11-18?']]));

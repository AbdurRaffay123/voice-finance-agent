import type { TxListRow } from '@/db/queries/transactions';
import { formatMoney } from '@/lib/money';
import type { Totals } from '../aggregate';
import * as s from '../sentences';

const M = (n: number, c = 'PKR') => formatMoney(n, c);
const W = { when: 'this month', spending: "this month's spending", income: "this month's income" };
const C = { from: 'the same days last month', at: 'in the same days last month' };
const tot = (incomeMinor: number, expenseMinor: number, approx = false): Totals => ({ incomeMinor, expenseMinor, netMinor: incomeMinor - expenseMinor, incomeCount: incomeMinor ? 1 : 0, expenseCount: expenseMinor ? 1 : 0, approx });
const up = { kind: 'up', percent: 12, times: 1 } as const;

test('totals in one sentence', () => {
  expect(s.totalsSentence(tot(0, 0), 'PKR', W, false)).toBe('There is no spending or income this month.');
  expect(s.totalsSentence(tot(0, 500), 'PKR', W, false)).toBe(`You spent ${M(500)} this month. Nothing came in.`);
  expect(s.totalsSentence(tot(500, 0), 'PKR', W, false)).toBe(`You received ${M(500)} this month and spent nothing.`);
  expect(s.totalsSentence(tot(900, 500), 'PKR', W, false)).toBe(`You received ${M(900)} and spent ${M(500)} this month, so ${M(400)} is left.`);
  expect(s.totalsSentence(tot(500, 900, true), 'PKR', W, false)).toBe(`You received about ${M(500)} and spent about ${M(900)} this month: about ${M(400)} more than came in.`);
  expect(s.totalsSentence(tot(500, 500), 'PKR', W, false)).toContain('Nothing is left.');
});
test('amounts without a rate are never called nothing', () => {
  for (const t of [tot(0, 0), tot(0, 5), tot(5, 0)]) expect(s.totalsSentence(t, 'PKR', W, true)).not.toMatch(/nothing came|spent nothing|no spending/i);
  expect(s.savingsText(40, true).value).toBe('Not known');
  expect(s.categorySentence(undefined, 'expense', W, { kind: 'none' }, C, true)).toBe(s.NOTHING_COUNTED);
  expect(s.biggestSentence(undefined, 'PKR', tot(0, 0), W, true)).toBe(s.NOTHING_COUNTED);
  const day = { date: '2026-11-03', expenseMinor: 0, count: 0, level: 0, missingCount: 1 };
  expect(s.daySentence(day, 'PKR', false, '2026-11-05')).toBe('Tuesday, 3 November 2026: 1 entry without an exchange rate is not counted.');
  expect(s.heatSentence([day], 'PKR', false, '2026-11-05')).toBe(s.NOTHING_COUNTED);
  expect(s.trendSentence([{ from: '', to: '', label: '', name: 'A', incomeMinor: 0, expenseMinor: 0, future: false, missingCount: 2 }], 'PKR', false, 'week')).toBe(s.NOTHING_COUNTED);
});
test('savings rate', () => {
  expect(s.savingsText(null, false)).toEqual({ value: 'Not known', note: 'No money came in, so there is no savings rate.' });
  expect(s.savingsText(32, false)).toEqual({ value: '32%', note: 'You kept 32% of what came in.' });
  expect(s.savingsText(-5, false).note).toBe('You spent more than came in.');
});
test('the sentence from the brief', () => {
  const food = { id: 'f', name: 'Food', icon: null, totalMinor: 32, count: 1, percent: 32, parts: [] };
  expect(s.categorySentence(food, 'expense', W, up, { from: 'last month', at: 'last month' }, false)).toBe("Food is your biggest expense: 32% of this month's spending, up 12% from last month.");
  expect(s.categorySentence({ ...food, percent: 100 }, 'income', W, { kind: 'none' }, C, false)).toBe("Food is your biggest source of income: all of this month's income.");
  expect(s.categorySentence({ ...food, id: null }, 'expense', W, { kind: 'unknown' }, C, false)).toBe("Entries with no category are the biggest part: 32% of this month's spending.");
  expect(s.categorySentence(undefined, 'expense', W, { kind: 'none' }, C, false)).toBe('No spending this month.');
});
test('changes in words, sign and number', () => {
  expect(s.changeWords({ kind: 'down', percent: 8, times: 0 }, C)).toBe('down 8% from the same days last month');
  expect(s.changeWords({ kind: 'new' }, C)).toBe('up from nothing in the same days last month');
  expect(s.changeWords({ kind: 'same' }, C)).toBe('about the same as the same days last month');
  expect(s.changeWords({ kind: 'up', percent: 1400, times: 15 }, C)).toBe('about 15 times as much as the same days last month');
  expect(s.changeSentence(up, C, 'Spending')).toBe('Spending is up 12% from the same days last month.');
  expect(s.changeSentence({ kind: 'unknown' }, C, 'Income')).toBe(s.CANNOT_COMPARE);
  expect([up, { kind: 'down', percent: 8, times: 0 } as const, { kind: 'none' } as const].map(s.changeBadge)).toEqual(['▲ 12%', '▼ 8%', null]);
});
test('small parts are not 0%', () => expect([s.percentText(0, 5), s.percentText(0, 0), s.percentText(3, 5)]).toEqual(['less than 1%', '0%', '3%']));
test('trend, heatmap, average', () => {
  const p = (name: string, incomeMinor: number, expenseMinor: number, future = false) => ({ from: '', to: '', label: '', name, incomeMinor, expenseMinor, future, missingCount: 0 });
  expect(s.trendSentence([p('A', 10, 5), p('B', 0, 9), p('C', 0, 0, true)], 'PKR', false, 'week')).toBe(`Most spending: B, ${M(9)}. More came in than went out in 1 of 2 weeks.`);
  expect(s.trendSentence([p('A', 0, 0)], 'PKR', false, 'week')).toBe('No spending or income in this chart.');
  expect(s.trendSentence([p('A', 3, 0)], 'PKR', false, 'day')).toBe('You spent nothing in this chart.');
  expect(s.pointSentence(p('C', 0, 0, true), 'PKR', false)).toBe('C: not started yet.');
  expect(s.pointSentence(p('A', 10, 5), 'PKR', true)).toBe(`A: received about ${M(10)}, spent about ${M(5)}.`);
  const d = (date: string, expenseMinor: number) => ({ date, expenseMinor, count: expenseMinor ? 2 : 0, level: 1, missingCount: 0 });
  const days = [d('2026-11-02', 0), d('2026-11-03', 900), d('2026-11-04', 0)];
  expect(s.heatSentence(days, 'PKR', false, '2026-11-03')).toBe(`Your biggest spending day was Tue 3 Nov: ${M(900)}. You spent nothing on 1 of 2 days.`);
  expect(s.heatSentence(days.slice(2), 'PKR', false, '2026-11-03')).toBe('This month has not started yet.');
  expect(s.daySentence(days[1]!, 'PKR', false, '2026-11-03')).toBe(`Tuesday, 3 November 2026: you spent ${M(900)} in 2 entries.`);
  expect(s.daySentence(days[2]!, 'PKR', false, '2026-11-03')).toContain('not here yet');
  expect(s.averageSentence(300, 10, 'PKR', up, C)).toBe(`You spent about ${M(300)} a day over 10 days, up 12% from the same days last month.`);
});
test('biggest expense names the converted amount', () => {
  const row = { id: 'a', type: 'expense', amountMinor: 1000, currency: 'USD', date: '2026-11-03', categoryName: 'Food', personName: null, sourceName: null, note: null } as unknown as TxListRow;
  expect(s.biggestSentence({ row, baseMinor: 280000 }, 'PKR', tot(0, 560000, true), W, false)).toBe(`Your biggest expense was about ${M(280000)} for Food on 3 Nov, 50% of this month's spending.`);
});
test('loans stay in their own currency', () => {
  expect(s.loansSentence([])).toBe('Nobody owes you, and you owe nobody.');
  expect(s.loansSentence([{ currency: 'PKR', owedToMeMinor: 500, iOweMinor: 0 }, { currency: 'USD', owedToMeMinor: 700, iOweMinor: 20 }])).toBe(`People owe you ${M(500)} and ${M(700, 'USD')}. You owe ${M(20, 'USD')}.`);
  expect(s.loansSentence([{ currency: 'PKR', owedToMeMinor: 0, iOweMinor: 9 }])).toBe(`You owe ${M(9)}. Nobody owes you.`);
  expect(s.loanTotalLines({ currency: 'PKR', lentMinor: 900, repaidToMeMinor: 400, borrowedMinor: 0, repaidByMeMinor: 0 })).toEqual([`You lent ${M(900)} in total. ${M(400)} was paid back to you.`]);
});
test('missing rates and later entries', () => {
  expect(s.missingLine({ type: 'expense', currency: 'USD', count: 3, totalMinor: 12000 })).toBe(`Spent ${M(12000, 'USD')} in 3 entries`);
  expect(s.missingReason([{ type: 'expense', currency: 'USD', count: 1, totalMinor: 1 }, { type: 'income', currency: 'USD', count: 1, totalMinor: 1 }, { type: 'income', currency: 'EUR', count: 1, totalMinor: 1 }], 'PKR')).toContain('from USD and EUR to PKR');
  expect(s.laterSentence(tot(0, 0), 'PKR')).toBeNull();
  expect(s.laterSentence(tot(5, 9), 'PKR')).toBe(`This includes ${M(9)} spent and ${M(5)} received dated after today. Averages and comparisons leave it out.`);
});

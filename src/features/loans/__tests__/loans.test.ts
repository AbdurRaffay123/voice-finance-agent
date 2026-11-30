import * as loans from '@/db/queries/loans';
import type { OpenLoan } from '@/db/queries/loans';
import * as people from '@/db/queries/people';
import * as txq from '@/db/queries/transactions';
import { addPerson, openTest, tx } from '@/db/__tests__/nodeDb';
import { formatMoney } from '@/lib/money';
import { baseFirst, byDue, dueInfo, loanSentence, onlyCurrency, openTotal, overpaidSentence, paidText, reminderChoices, reminderDiff, reminderMillis, reminderText, repayNotes, splitRepayment, totalLines } from '../loanLogic';
import { saveRepayment } from '../saveRepayment';

const m = (v: number) => formatMoney(v, 'PKR');
const loan = (o: Partial<OpenLoan> = {}): OpenLoan => ({ id: 'l1', personId: 'p', personName: 'Ali', direction: 'given', currency: 'PKR', amountMinor: 500000, linkedMinor: 0, fifoMinor: 0, outstandingMinor: 500000, date: '2026-11-01', createdAt: 1, dueDate: null, reminderAt: null, note: null, ...o });
test('sentences', () => {
  expect(loanSentence(loan())).toBe(`Ali owes you ${m(500000)}`);
  expect(loanSentence(loan({ direction: 'taken' }))).toBe(`You owe Ali ${m(500000)}`);
  expect(loanSentence(loan({ outstandingMinor: 0 }))).toBe(`Ali paid back ${m(500000)}`);
  expect(loanSentence(loan({ outstandingMinor: 0, direction: 'taken' }))).toBe(`You paid Ali back ${m(500000)}`);
  expect(paidText(loan())).toBeNull();
  expect(paidText(loan({ outstandingMinor: 200000 }))).toBe(`${m(300000)} of ${m(500000)} paid back`);
  expect(overpaidSentence({ personId: 'p', personName: 'Ali', currency: 'PKR', direction: 'given', overpaidMinor: 100 })).toBe(`Ali paid you ${m(100)} more than you lent`);
  expect(totalLines({ currency: 'PKR', lentMinor: 100, repaidToMeMinor: 0, borrowedMinor: 0, repaidByMeMinor: 5 })).toEqual([`You lent ${m(100)}`, `You paid back ${m(5)}`]);
});
test.each([['2026-11-30', 'overdue', 'Overdue by 1 day'], ['2026-11-20', 'overdue', 'Overdue by 11 days'], ['2026-12-01', 'today', 'Due today'], ['2026-12-02', 'soon', 'Due tomorrow'], ['2026-12-08', 'soon', 'Due in 7 days'], ['2026-12-09', 'later', 'Due 9 Dec 2026']])('due %s', (d, kind, text) => {
  expect(dueInfo(d, '2026-12-01')).toEqual({ kind, text });
});
test('orders', () => {
  expect([loan({ id: 'b' }), loan({ id: 'a', dueDate: '2026-12-05' }), loan({ id: 'c', dueDate: '2026-12-01' })].sort(byDue).map((l) => l.id)).toEqual(['c', 'a', 'b']);
  expect(baseFirst([{ currency: 'USD' }, { currency: 'AED' }, { currency: 'PKR' }], 'PKR').map((r) => r.currency)).toEqual(['PKR', 'AED', 'USD']);
});
test('currency is taken only when there is no choice', () => {
  expect(onlyCurrency([])).toBeNull();
  expect(onlyCurrency([loan(), loan()])).toBe('PKR');
  expect(onlyCurrency([loan(), loan({ currency: 'USD' })])).toBeNull();
  expect(openTotal([loan(), loan({ currency: 'USD' }), loan({ outstandingMinor: 1 })], 'PKR')).toBe(500001);
});
test('repayment notes', () => {
  const base = { currency: 'PKR', direction: 'given' as const, personName: 'Ali', openMinor: 500000, loanOutstanding: null };
  expect(splitRepayment(500, 300)).toEqual({ linked: 300, rest: 200 });
  expect(repayNotes({ ...base, amountMinor: 200000 })).toEqual({ effect: `Ali will still owe you ${m(300000)}.`, warning: null });
  expect(repayNotes({ ...base, amountMinor: 500000 }).effect).toBe('Ali will owe you nothing.');
  expect(repayNotes({ ...base, amountMinor: 600000 })).toEqual({ effect: '', warning: `This is ${m(100000)} more than is owed. The extra will show as paid too much.` });
  expect(repayNotes({ ...base, openMinor: 0, amountMinor: 600000 }).warning).toContain('no open loan');
  expect(repayNotes({ ...base, amountMinor: 300000, loanOutstanding: 100000 }).effect).toBe(`${m(100000)} goes to this loan. The other ${m(200000)} pays the oldest loans first. Ali will still owe you ${m(200000)}.`);
});
test('reminders are offered only while still ahead, at 9 in the morning', () => {
  const now = new Date(2026, 11, 1, 12, 0).getTime();
  expect(reminderChoices('2026-12-01', now)).toEqual([]);
  expect(reminderChoices('2026-12-03', now).map((c) => c.key)).toEqual(['day', '1']);
  expect(reminderChoices('2026-12-30', now).map((c) => c.key)).toEqual(['day', '1', '3', '7']);
  expect(new Date(reminderMillis('2026-12-30')).getHours()).toBe(9);
  expect(reminderText(reminderMillis('2026-12-02'), '2026-12-01')).toBe('Tomorrow, about 9:00 am');
  expect(reminderText(new Date(2026, 11, 20, 0, 5).getTime(), '2026-12-01')).toBe('20 Dec 2026, about 12:05 am');
});
test('reminder sync sets, moves and cancels only loan reminders', () => {
  const d = reminderDiff([{ id: 'loan:a', at: 100 }, { id: 'loan:b', at: 300 }, { id: 'loan:c', at: 5 }], [{ id: 'loan:a', at: 100 }, { id: 'loan:b', at: 200 }, { id: 'loan:x', at: 400 }, { id: 'budget:1', at: 1 }], 50);
  expect(d).toEqual({ set: [{ id: 'loan:b', at: 300 }], cancel: ['loan:x'] });
});
describe('saveRepayment', () => {
  async function ledger() {
    const { db } = await openTest();
    await addPerson(db, 'p', 'Ali');
    await txq.insertMany(db, [tx('old', { type: 'loan_given', amountMinor: 1000, personId: 'p', date: '2026-01-01' }), tx('new', { type: 'loan_given', amountMinor: 500, personId: 'p', date: '2026-02-01' })], 1);
    const open = async () => Object.fromEntries((await loans.list(db, { includeClosed: true }, null, 10)).rows.map((l) => [l.id, l.outstandingMinor]));
    return { db, open };
  }
  const rep = (amountMinor: number) => tx('rep', { type: 'repayment_in', amountMinor, personId: 'p', date: '2026-03-01' });
  test('linked: the extra pays the oldest loan; a second tap changes nothing; Undo brings all back', async () => {
    const { db, open } = await ledger();
    const link = { id: 'a1', loanId: 'new', outstandingMinor: 500 };
    await saveRepayment(db, rep(700), link, 5);
    await saveRepayment(db, rep(700), link, 5);
    expect(await open()).toEqual({ old: 800, new: 0 });
    expect((await people.balances(db, { includeSettled: true }))[0]?.balanceMinor).toBe(800);
    await txq.softDelete(db, ['rep'], 6);
    expect(await open()).toEqual({ old: 1000, new: 500 });
  });
  test('without a link the oldest loan is paid first', async () => {
    const { db, open } = await ledger();
    await saveRepayment(db, rep(1200), null, 5);
    expect(await open()).toEqual({ old: 0, new: 300 });
  });
  test('a refused link saves nothing at all', async () => {
    const { db } = await ledger();
    await txq.insertMany(db, [tx('mine', { type: 'loan_taken', amountMinor: 500, personId: 'p' })], 1);
    await expect(saveRepayment(db, rep(100), { id: 'a1', loanId: 'mine', outstandingMinor: 500 }, 5)).rejects.toThrow('[ALLOC_MISMATCH]');
    expect(await txq.get(db, 'rep')).toBeUndefined();
  });
});

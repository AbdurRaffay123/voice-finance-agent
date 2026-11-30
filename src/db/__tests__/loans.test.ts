import * as loans from '../queries/loans';
import * as people from '../queries/people';
import * as q from '../queries/transactions';
import { allPages, type SqlDb } from '../sqldb';
import type { NewTx } from '../validate';
import { addPerson, day, openTest, rng, tx } from './nodeDb';

const LOAN_TYPES = ['loan_given', 'loan_taken', 'repayment_in', 'repayment_out'] as const;
const sign = { loan_given: 1, repayment_out: 1, loan_taken: -1, repayment_in: -1, expense: 0, income: 0 };
async function randomLedger(db: SqlDb, seed: number, n: number) {
  const r = rng(seed), who = ['p1', 'p2', 'p3', 'p4'];
  for (const p of who) await addPerson(db, p, p.toUpperCase());
  const rows: NewTx[] = Array.from({ length: n }, (_, i) => tx(`t${String(i).padStart(4, '0')}`, { type: r.chance(0.1) ? 'expense' : r.pick(LOAN_TYPES), amountMinor: r.int(1, 99999), personId: r.pick(who), currency: r.pick(['PKR', 'USD']), date: day(r.int(0, 40)) }));
  await q.insertMany(db, rows, 1);
  const gone = rows.filter(() => r.chance(0.08)).map((x) => x.id);
  await q.softDelete(db, gone, 99999);
  return { r, live: rows.filter((x) => !gone.includes(x.id)) };
}
const bal = (rows: NewTx[]) => rows.reduce((m, t) => m.set(`${t.personId} ${t.currency}`, (m.get(`${t.personId} ${t.currency}`) ?? 0) + sign[t.type] * t.amountMinor), new Map<string, number>());

describe('balances', () => {
  test.each([1, 2, 3])('equal brute force on random data (seed %i)', async (seed) => {
    const { db } = await openTest(), { live } = await randomLedger(db, seed, 400), want = bal(live);
    const got = await people.balances(db, { includeSettled: true });
    expect(got.length).toBe(want.size);
    for (const g of got) expect(g.balanceMinor).toBe(want.get(`${g.personId} ${g.currency}`));
    for (const t of await people.balanceTotals(db)) {
      const of = [...want].filter(([k]) => k.endsWith(t.currency)).map(([, v]) => v);
      expect(t.owedToMeMinor).toBe(of.filter((v) => v > 0).reduce((a, b) => a + b, 0));
      expect(t.iOweMinor).toBe(-of.filter((v) => v < 0).reduce((a, b) => a + b, 0));
    }
    const hist = await allPages((a: q.TxCursor | null) => people.history(db, 'p1', a, 23));
    const mine = live.filter((t) => t.personId === 'p1').sort((a, b) => (a.date + a.id < b.date + b.id ? -1 : 1));
    const run = new Map<string, number>();
    const wantHist = mine.map((t) => { const v = (run.get(t.currency) ?? 0) + sign[t.type] * t.amountMinor; run.set(t.currency, v); return [t.id, v]; }).reverse();
    expect(hist.map((h) => [h.id, h.runningMinor])).toEqual(wantHist);
  });
  test('signs: positive means they owe me; settled people drop out', async () => {
    const { db } = await openTest();
    await addPerson(db, 'p1'); await addPerson(db, 'p2');
    await q.insertMany(db, [tx('a', { type: 'loan_given', personId: 'p1', amountMinor: 500 }), tx('b', { type: 'repayment_in', personId: 'p1', amountMinor: 200 }),
      tx('c', { type: 'loan_taken', personId: 'p2', amountMinor: 900 }), tx('d', { type: 'repayment_out', personId: 'p2', amountMinor: 900 }), tx('e', { type: 'loan_taken', personId: 'p1', amountMinor: 50, currency: 'USD' })], 1);
    expect((await people.balances(db, { includeSettled: false })).map((b) => [b.personId, b.currency, b.balanceMinor])).toEqual([['p1', 'PKR', 300], ['p1', 'USD', -50]]);
    expect(await people.balances(db, { includeSettled: true, personId: 'p2' })).toMatchObject([{ balanceMinor: 0 }]);
    expect(await loans.totals(db)).toEqual([{ currency: 'PKR', lentMinor: 500, repaidToMeMinor: 200, borrowedMinor: 900, repaidByMeMinor: 900 }, { currency: 'USD', lentMinor: 0, repaidToMeMinor: 0, borrowedMinor: 50, repaidByMeMinor: 0 }]);
  });
});

describe('loans, oldest first', () => {
  const open = async (db: SqlDb, o = {}) => (await loans.openLoans(db, o, null, 100)).rows.map((l) => [l.id, l.linkedMinor, l.fifoMinor, l.outstandingMinor]);
  async function ali(repay: number) {
    const { db } = await openTest();
    await addPerson(db, 'ali');
    const l = (id: string, amountMinor: number, date: string, o = {}) => tx(id, { type: 'loan_given', personId: 'ali', amountMinor, date, ...o });
    await q.insertMany(db, [l('L2', 200, '2026-02-01'), l('L1', 100, '2026-01-01'), l('L3', 300, '2026-03-01', { dueDate: '2026-12-01', reminderAt: 77 }),
      ...(repay ? [tx('R', { type: 'repayment_in', personId: 'ali', amountMinor: repay, date: '2026-04-01' })] : [])], 1);
    return db;
  }
  test('an unlinked repayment closes the oldest loans', async () => {
    const db = await ali(250);
    expect(await open(db)).toEqual([['L2', 0, 150, 50], ['L3', 0, 0, 300]]);
    expect((await loans.list(db, { includeClosed: true }, null, 10)).rows.map((x) => [x.id, x.outstandingMinor])).toEqual([['L1', 0], ['L2', 50], ['L3', 300]]);
    expect(await loans.overpayments(db, {})).toEqual([]);
  });
  test('an explicit link is used first, the rest goes oldest first', async () => {
    const db = await ali(250);
    expect(await loans.allocate(db, { id: 'A', repaymentId: 'R', loanId: 'L3', amountMinor: 100 }, 5)).toBe(true);
    expect(await loans.allocate(db, { id: 'A', repaymentId: 'R', loanId: 'L3', amountMinor: 100 }, 5)).toBe(false);
    expect(await open(db)).toEqual([['L2', 0, 50, 150], ['L3', 100, 0, 200]]);
    await q.softDelete(db, ['L3'], 6); // the linked money returns to the pool
    expect(await open(db)).toEqual([['L2', 0, 150, 50]]);
    await q.restore(db, ['L3'], 7);
    expect(await open(db)).toEqual([['L2', 0, 50, 150], ['L3', 100, 0, 200]]);
    expect((await loans.listAllocations(db, 'R', null, 10)).rows).toEqual([{ id: 'A', repaymentId: 'R', loanId: 'L3', amountMinor: 100, createdAt: 5 }]);
    await expect(q.update(db, 'R', { amountMinor: 99 }, 8)).rejects.toThrow('[TX_BELOW_LINKED]');
    await expect(q.update(db, 'L3', { currency: 'USD' }, 8)).rejects.toThrow('[TX_HAS_LINKS]');
    expect(await loans.removeAllocation(db, 'A')).toBe(true);
    expect(await open(db)).toEqual([['L2', 0, 150, 50], ['L3', 0, 0, 300]]);
  });
  test('overpayment is reported, per currency and direction', async () => {
    const db = await ali(650);
    await q.insertMany(db, [tx('X', { type: 'loan_given', personId: 'ali', amountMinor: 10, currency: 'USD' }), tx('Y', { type: 'loan_taken', personId: 'ali', amountMinor: 20 })], 1);
    expect(await open(db)).toEqual([['X', 0, 0, 10], ['Y', 0, 0, 20]]);
    expect(await loans.overpayments(db, {})).toEqual([{ personId: 'ali', personName: 'ali', currency: 'PKR', direction: 'given', overpaidMinor: 50 }]);
  });
  test('filters and paging', async () => {
    const db = await ali(0);
    expect(await open(db, { dueOnOrBefore: '2026-12-01' })).toEqual([['L3', 0, 0, 300]]);
    expect(await open(db, { dueOnOrBefore: '2026-11-30' })).toEqual([]);
    expect(await open(db, { hasReminder: true })).toEqual([['L3', 0, 0, 300]]);
    expect(await open(db, { direction: 'taken' })).toEqual([]);
    expect(await open(db, { loanId: 'L2' })).toEqual([['L2', 0, 0, 200]]);
    expect((await allPages((a: loans.LoanCursor | null) => loans.openLoans(db, {}, a, 1))).map((l) => l.id)).toEqual(['L1', 'L2', 'L3']);
  });
  test('bad links are refused', async () => {
    const db = await ali(250);
    await addPerson(db, 'sara');
    await q.insertMany(db, [tx('S', { type: 'loan_given', personId: 'sara', amountMinor: 900 }), tx('U', { type: 'loan_given', personId: 'ali', amountMinor: 900, currency: 'USD' }), tx('T', { type: 'loan_taken', personId: 'ali', amountMinor: 900 })], 1);
    const a = (loanId: string, amountMinor: number, id = 'n') => loans.allocate(db, { id, repaymentId: 'R', loanId, amountMinor }, 1);
    for (const id of ['S', 'U', 'T', 'R']) await expect(a(id, 1)).rejects.toThrow('[ALLOC_MISMATCH]');
    await expect(a('L3', 251)).rejects.toThrow('[ALLOC_EXCEEDS_REPAYMENT]');
    await expect(a('L1', 101)).rejects.toThrow('[ALLOC_EXCEEDS_LOAN]');
    await expect(a('gone', 1)).rejects.toThrow('[ALLOC_NOT_FOUND]');
    await expect(a('L1', 0)).rejects.toThrow('[DB_INVALID]');
    await a('L1', 100, 'one');
    await expect(a('L1', 1, 'two')).rejects.toThrow('[ALLOC_EXCEEDS_LOAN]');
    await expect(a('L2', 5, 'one')).rejects.toThrow('[ALLOC_ID_CONFLICT]');
    await a('L2', 5, 'three');
    await expect(a('L2', 5, 'four')).rejects.toThrow('[ALLOC_EXISTS]');
  });
  test('a link to a trashed repayment blocks the edit and says so', async () => {
    const db = await ali(250);
    await loans.allocate(db, { id: 'A', repaymentId: 'R', loanId: 'L3', amountMinor: 100 }, 5);
    await expect(q.update(db, 'L3', { amountMinor: 5 }, 6)).rejects.toThrow(/^\[TX_BELOW_LINKED\] (?!.*Trash)/);
    await q.softDelete(db, ['R'], 7);
    await expect(q.update(db, 'L3', { amountMinor: 5 }, 8)).rejects.toThrow(/^\[TX_BELOW_LINKED\].*Trash/);
    await expect(q.update(db, 'L3', { currency: 'USD' }, 8)).rejects.toThrow(/^\[TX_HAS_LINKS\].*Trash/);
    await q.purge(db, ['R']);
    await q.update(db, 'L3', { amountMinor: 5 }, 9);
  });
  test('a due date before the loan date is refused', async () => {
    const db = await ali(0);
    await expect(q.insertMany(db, [tx('N', { type: 'loan_given', personId: 'ali', dueDate: '2026-11-14' })], 1)).rejects.toThrow('[DB_INVALID] Entry 1: value the due date is before the loan date');
    await q.insertMany(db, [tx('N', { type: 'loan_given', personId: 'ali', dueDate: '2026-11-15' })], 1); // the same day is fine
    await expect(q.update(db, 'N', { date: '2026-11-16' }, 2)).rejects.toThrow('[DB_INVALID]');
  });
  test.each([11, 12, 13, 14])('random ledger with links equals a plain simulation (seed %i)', async (seed) => {
    const { db } = await openTest(), { r, live } = await randomLedger(db, seed, 300);
    const links: { rep: string; loan: string; m: number }[] = [];
    for (let i = 0; i < 400; i += 1) {
      const rep = r.pick(live.filter((t) => t.type.startsWith('rep'))), m = r.int(1, 40000);
      const loan = r.pick(live.filter((t) => t.personId === rep.personId && t.currency === rep.currency && t.type === (rep.type === 'repayment_in' ? 'loan_given' : 'loan_taken')));
      try { if (await loans.allocate(db, { id: `A${i}`, repaymentId: rep.id, loanId: loan.id, amountMinor: m }, 1)) links.push({ rep: rep.id, loan: loan.id, m }); } catch (e) { expect(String(e)).toMatch(/\[ALLOC_(EXCEEDS_LOAN|EXCEEDS_REPAYMENT|EXISTS)\]/); }
    }
    expect(links.length).toBeGreaterThan(50);
    const gone = new Set(live.filter(() => r.chance(0.1)).map((t) => t.id));
    await q.softDelete(db, [...gone], 5);
    const now = live.filter((t) => !gone.has(t.id)), ok = links.filter((l) => !gone.has(l.rep) && !gone.has(l.loan));
    const out = new Map<string, number>(), over = new Map<string, number>();
    for (const [dir, lt, rt] of [['given', 'loan_given', 'repayment_in'], ['taken', 'loan_taken', 'repayment_out']] as const) {
      for (const p of ['p1', 'p2', 'p3', 'p4']) for (const c of ['PKR', 'USD']) {
        const mine = now.filter((t) => t.personId === p && t.currency === c);
        let pool = mine.filter((t) => t.type === rt).reduce((s, t) => s + t.amountMinor - ok.filter((l) => l.rep === t.id).reduce((x, l) => x + l.m, 0), 0);
        for (const t of mine.filter((x) => x.type === lt).sort((a, b) => (a.date + a.id < b.date + b.id ? -1 : 1))) {
          const rem = t.amountMinor - ok.filter((l) => l.loan === t.id).reduce((x, l) => x + l.m, 0), pay = Math.min(rem, pool);
          pool -= pay; if (rem - pay > 0) out.set(t.id, rem - pay);
        }
        if (pool > 0) over.set(`${p} ${c} ${dir}`, pool);
      }
    }
    const got = await allPages((a: loans.LoanCursor | null) => loans.openLoans(db, {}, a, 17));
    expect(new Map(got.map((l) => [l.id, l.outstandingMinor]))).toEqual(out);
    const gotOver = await loans.overpayments(db, {});
    expect(new Map(gotOver.map((o) => [`${o.personId} ${o.currency} ${o.direction}`, o.overpaidMinor]))).toEqual(over);
    // Invariant: outstanding minus overpaid = balance.
    for (const b of await people.balances(db, { includeSettled: true })) {
      const s = (d: string) => got.filter((l) => l.personId === b.personId && l.currency === b.currency && l.direction === d).reduce((x, l) => x + l.outstandingMinor, 0) - (over.get(`${b.personId} ${b.currency} ${d}`) ?? 0);
      expect(s('given') - s('taken')).toBe(b.balanceMinor);
    }
  });
});

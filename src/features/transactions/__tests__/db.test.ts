import { addCat, addPerson, day, openTest, rng, tx } from '@/db/__tests__/nodeDb';
import * as attachments from '@/db/queries/attachments';
import * as people from '@/db/queries/people';
import * as rates from '@/db/queries/rates';
import * as trash from '@/db/queries/trash';
import * as q from '@/db/queries/transactions';
import { patchOf } from '../entryModel';
import { loadHomeMoney, loadHomeOwed, loadRecent } from '../homeData';
import { groupByDay, loadEntries, loadFilterTotals } from '../listItems';
import { DuplicateEntry, saveEdit, saveNew, undoEdit, usedCurrencies } from '../saveEntry';
import { totalPerCurrency } from '../totals';
import { emptyTrash, purgeOne, trashWords } from '../trashData';

const photo = (id: string) => ({ id, filePath: `${id}.jpg`, thumbPath: `${id}.t.jpg`, mime: 'image/jpeg', sizeBytes: 9, sha256: 'a'.repeat(64) });
const none = async () => undefined;
const NEW = { id: 'p1', name: 'Ali', isNew: true };

describe('saving', () => {
  test('new person, entry and photo together; a repeated save adds nothing', async () => {
    const { db } = await openTest();
    const e = { row: tx('t1', { type: 'loan_given', personId: 'p1' }), person: NEW, allowDuplicate: false, attach: (t: typeof db, id: string) => attachments.addMany(t, [photo('f1')], { transactionId: id }, 1) };
    await saveNew(db, e, 10);
    await saveNew(db, e, 20);
    expect((await q.list(db, {}, null, 10)).rows.map((r) => [r.id, r.personName, r.receiptCount])).toEqual([['t1', 'Ali', 1]]);
  });
  test('a failed photo rolls back the entry and the person', async () => {
    const { db } = await openTest();
    const e = { row: tx('t1', { type: 'loan_given', personId: 'p1' }), person: NEW, allowDuplicate: false, attach: () => Promise.reject(new Error('disk')) };
    await expect(saveNew(db, e, 10)).rejects.toThrow('disk');
    expect((await q.list(db, {}, null, 10)).rows).toEqual([]);
    expect(await people.get(db, 'p1')).toBeUndefined();
    await saveNew(db, { ...e, attach: none }, 11);
    expect((await q.list(db, {}, null, 10)).rows).toHaveLength(1);
  });
  test('the same entry again needs a yes; other days, people and trashed entries do not count', async () => {
    const { db } = await openTest();
    await addCat(db, 'food'); await addPerson(db, 'ali'); await addPerson(db, 'sara');
    const put = (id: string, o: object, allowDuplicate = false) => saveNew(db, { row: tx(id, { categoryId: 'food', ...o }), person: null, allowDuplicate, attach: none }, 10);
    await put('a', {});
    const err = await put('b', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DuplicateEntry);
    expect((err as DuplicateEntry).matches.map((m) => m.id)).toEqual(['a']);
    expect(await q.get(db, 'b')).toBeUndefined();
    await put('b', {}, true);
    await put('c', { date: '2026-11-16' });
    await put('d', { type: 'loan_given', categoryId: null, personId: 'ali' });
    await put('e', { type: 'loan_given', categoryId: null, personId: 'sara' });
    await q.softDelete(db, ['a', 'b'], 20);
    await put('f', {});
  });
  test('edit, then undo brings back every value', async () => {
    const { db } = await openTest();
    await addCat(db, 'food'); await addPerson(db, 'ali');
    await q.insertMany(db, [tx('t', { categoryId: 'food', note: 'lunch' })], 1);
    const old = (await q.get(db, 't'))!;
    const before = await saveEdit(db, 't', { type: 'loan_given', categoryId: null, personId: 'p1', dueDate: '2026-11-20', amountMinor: 5, note: null }, NEW, 5);
    expect(before).toEqual(old);
    expect(await q.get(db, 't')).toMatchObject({ type: 'loan_given', personId: 'p1', amountMinor: 5, dueDate: '2026-11-20' });
    await undoEdit(db, before, 6);
    expect(patchOf((await q.get(db, 't'))!)).toEqual(patchOf(old));
  });
  test('editing an entry that is gone or in Trash fails with its code and adds no person', async () => {
    const { db } = await openTest();
    await q.insertMany(db, [tx('t')], 1);
    await q.softDelete(db, ['t'], 2);
    await expect(saveEdit(db, 't', { note: 'x', personId: 'p1' }, NEW, 5)).rejects.toThrow('[TX_NOT_FOUND]');
    await expect(saveEdit(db, 'zz', { note: 'x' }, null, 5)).rejects.toThrow('[TX_NOT_FOUND]');
    expect(await people.get(db, 'p1')).toBeUndefined();
  });
  test('currencies that were used, main one first', async () => {
    const { db } = await openTest();
    await addPerson(db, 'ali');
    await q.insertMany(db, [tx('1', { currency: 'EUR' }), tx('2', { currency: 'USD' }), tx('3', { currency: 'USD' }), tx('4', { currency: 'AED', type: 'loan_given', personId: 'ali' })], 1);
    expect(await usedCurrencies(db, 'PKR')).toEqual(['PKR', 'USD', 'EUR', 'AED']);
  });
});

test('paged list: every entry once, and each header equals the whole day even when a page cuts it', async () => {
  const { db } = await openTest(), r = rng(7);
  const rows = Array.from({ length: 400 }, (_, i) => tx(`i${i}`, { date: day(r.int(0, 12)), type: r.pick(['expense', 'income'] as const), currency: r.pick(['PKR', 'USD']), amountMinor: r.int(1, 9999), note: r.pick(['milk', 'bread']) }));
  await q.insertMany(db, rows, 1);
  await q.softDelete(db, rows.slice(0, 20).map((x) => x.id), 2);
  for (const filter of [{}, { search: 'milk' }, { from: day(3), to: day(8) }]) {
    const want = rows.slice(20).filter((x) => (!filter.search || x.note === filter.search) && (!filter.from || (x.date >= filter.from && x.date <= filter.to!)));
    const all: Awaited<ReturnType<typeof loadEntries>>['rows'] = [];
    for (let after: q.TxCursor | null = null; ;) {
      const p: Awaited<ReturnType<typeof loadEntries>> = await loadEntries(db, filter, after, 17);
      for (const e of p.rows) {
        const sum = (type: string, cur: string) => want.filter((x) => x.date === e.row.date && x.type === type && x.currency === cur).reduce((s, x) => s + x.amountMinor, 0);
        for (const t of e.day) expect([t.expenseMinor, t.incomeMinor]).toEqual([sum('expense', t.currency), sum('income', t.currency)]);
      }
      all.push(...p.rows);
      if (!p.next) break;
      after = p.next;
    }
    expect(all.map((e) => e.row.id).sort()).toEqual(want.map((x) => x.id).sort());
    const items = groupByDay(all);
    expect(items.filter((i) => i.kind === 'day')).toHaveLength(new Set(want.map((x) => x.date)).size);
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
    expect(totalPerCurrency(await loadFilterTotals(db, filter)).reduce((s, t) => s + t.count, 0)).toBe(want.length);
  }
  expect(await loadEntries(db, { search: 'nothing here' }, null)).toEqual({ rows: [], next: null });
});

describe('trash', () => {
  async function setup(n: number) {
    const { db } = await openTest();
    const ids = Array.from({ length: n }, (_, i) => `e${i}`);
    for (let i = 0; i < n; i += 500) await q.insertMany(db, ids.slice(i, i + 500).map((id, k) => tx(id, { amountMinor: 100 + i + k })), 1);
    await attachments.addMany(db, [photo('a'), photo('b')], { transactionId: 'e0' }, 2);
    await attachments.addMany(db, [photo('lone')], 'standalone', 2);
    return { db, ids };
  }
  test('emptying removes every page with its files; later deletions and live entries stay', async () => {
    const { db, ids } = await setup(450);
    await q.softDelete(db, ids.slice(0, 440), 100);
    await attachments.softDelete(db, ['lone'], 100);
    await q.softDelete(db, ['e445'], 200);
    const files: string[] = [];
    let steps = 0;
    const r = await emptyTrash(db, 100, (f) => { files.push(...f); return f.filter((x) => x === 'b.jpg'); }, () => { steps += 1; });
    expect(r).toEqual({ transactions: 440, attachments: 1, leftFiles: 1 });
    expect(steps).toBe(3);
    expect(files.sort()).toEqual(['a.jpg', 'a.t.jpg', 'b.jpg', 'b.t.jpg', 'lone.jpg', 'lone.t.jpg']);
    expect(await trash.counts(db)).toEqual({ transactions: 1, attachments: 0 });
    expect((await q.list(db, {}, null, 50)).rows).toHaveLength(9);
  });
  test('one entry or one photo; files are touched only after the rows are gone', async () => {
    const { db } = await setup(2);
    const seen: string[] = [];
    const rm = (f: readonly string[]) => { seen.push(...f); return []; };
    expect(await purgeOne(db, 'entries', 'e0', rm)).toEqual({ purged: 0, leftFiles: 0 }); // not in Trash
    expect(seen).toEqual([]);
    await q.softDelete(db, ['e0'], 5);
    await attachments.softDelete(db, ['lone'], 5);
    expect(await purgeOne(db, 'entries', 'e0', rm)).toEqual({ purged: 1, leftFiles: 0 });
    expect(await purgeOne(db, 'photos', 'lone', rm)).toEqual({ purged: 1, leftFiles: 0 });
    expect(seen.sort()).toEqual(['a.jpg', 'a.t.jpg', 'b.jpg', 'b.t.jpg', 'lone.jpg', 'lone.t.jpg']);
  });
  test('wording', () => {
    expect([trashWords({ transactions: 1, attachments: 0 }), trashWords({ transactions: 3, attachments: 1 }), trashWords({ transactions: 0, attachments: 2 }), trashWords({ transactions: 0, attachments: 0 })])
      .toEqual(['1 entry', '3 entries and 1 photo', '2 photos', 'nothing']);
  });
});

test('home: totals, balances and latest entries', async () => {
  const { db } = await openTest();
  await addPerson(db, 'ali', 'Ali');
  expect(await loadRecent(db)).toEqual([]);
  await q.insertMany(db, [tx('1', { date: '2026-11-30', amountMinor: 100 }), tx('2', { date: '2026-12-01', amountMinor: 250 }), tx('3', { date: '2026-12-01', type: 'income', amountMinor: 9000 }),
    tx('4', { date: '2026-12-01', currency: 'USD', amountMinor: 500 }), tx('5', { date: '2026-12-01', type: 'loan_taken', personId: 'ali', amountMinor: 500000 }), tx('6', { date: '2026-11-01', amountMinor: 7 })], 1);
  const m = await loadHomeMoney(db, '2026-12-01', 1, 'PKR');
  expect([m.sums.spentToday, m.sums.spentWeek.minor, m.sums.leftMonth.minor, m.sums.missing]).toEqual([{ minor: 250, has: true, approx: false, missing: [{ currency: 'USD', minor: 500 }] }, 350, 8750, true]);
  await rates.set(db, { id: 'r', fromCurrency: 'USD', toCurrency: 'PKR', rateDecimal: '280', effectiveFrom: '2026-01-01' }, 1);
  expect((await loadHomeMoney(db, '2026-12-01', 1, 'PKR')).sums.spentToday).toEqual({ minor: 250 + 140000, has: true, approx: true, missing: [] });
  const owed = await loadHomeOwed(db, 'PKR');
  expect([owed.owedToMe.totals, owed.iOwe.totals]).toEqual([[], [{ currency: 'PKR', minor: 500000 }]]);
  expect((await loadRecent(db)).map((r) => r.id)).toEqual(['5', '4', '3', '2', '1']);
});

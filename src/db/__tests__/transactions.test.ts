import { ENTRY_TYPES, type EntryType } from '@/types/parser';
import * as attachments from '../queries/attachments';
import * as batches from '../queries/batches';
import * as people from '../queries/people';
import * as q from '../queries/transactions';
import type { SqlDb } from '../sqldb';
import type { NewTx } from '../validate';
import { addCat, addPerson, day, openTest, rng, tx } from './nodeDb';

const photo = (id: string, o = {}) => ({ id, filePath: `${id}.jpg`, thumbPath: `${id}.t.jpg`, mime: 'image/jpeg', sizeBytes: 9, sha256: 'a'.repeat(64), ...o });
async function drain(db: SqlDb, f: q.TxFilter, limit: number): Promise<q.TxListRow[]> {
  const out: q.TxListRow[] = [];
  for (let after: q.TxCursor | null = null; ;) {
    const p: Awaited<ReturnType<typeof q.list>> = await q.list(db, f, after, limit);
    expect(p.rows.length).toBeLessThanOrEqual(limit);
    out.push(...p.rows);
    if (!p.next) return out;
    after = p.next;
  }
}
const WORDS = ['lunch 50%', 'a_b', 'back\\slash', 'milk', null, 'MILK run', "it's"];
/** 5,000 rows, few dates and created_at values, so ties are everywhere. */
async function seeded() {
  const o = await openTest(), { db } = o, r = rng(42);
  for (const c of ['food', 'fun']) await addCat(db, c);
  for (const c of ['food1', 'food2']) await addCat(db, c, { parentId: 'food' });
  await addCat(db, 'pay', { kind: 'income' });
  await addPerson(db, 'ali', 'Ali', ['Alu']); await addPerson(db, 'sara', 'Sara');
  const rows: NewTx[] = Array.from({ length: 5000 }, (_, i) => {
    const type = r.pick(ENTRY_TYPES), loan = type !== 'expense' && type !== 'income';
    return tx(`id${String(r.int(0, 1e9))}-${i}`, { type, amountMinor: r.int(1, 500000), currency: r.pick(['PKR', 'USD']), date: day(r.int(0, 60)), note: r.pick(WORDS),
      categoryId: loan ? null : type === 'income' ? r.pick(['pay', null]) : r.pick(['food', 'food1', 'food2', 'fun', null]), personId: loan || r.chance(0.1) ? r.pick(['ali', 'sara']) : null, sourceName: r.chance(0.1) ? 'Client Milk' : null });
  });
  for (let i = 0; i < rows.length; i += 500) await q.insertMany(db, rows.slice(i, i + 500), 1000); // created_at repeats per chunk
  await q.softDelete(db, rows.filter((_, i) => i % 50 === 0).map((x) => x.id), 9000);
  const withPhoto = rows.filter((_, i) => i % 17 === 1 && i % 50 !== 0);
  for (const x of withPhoto) await attachments.addMany(db, [photo(`p-${x.id}`)], { transactionId: x.id }, 1);
  const live = rows.map((x, i) => ({ ...x, createdAt: 1000 + (i % 500), i })).filter((x) => x.i % 50 !== 0)
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt !== b.createdAt ? b.createdAt - a.createdAt : a.id < b.id ? 1 : -1));
  return { ...o, live, photoIds: new Set(withPhoto.map((x) => x.id)) };
}

describe('5,000 rows', () => {
  let s: Awaited<ReturnType<typeof seeded>>;
  beforeAll(async () => { s = await seeded(); }, 60000);
  const same = async (f: q.TxFilter, keep: (t: (typeof s.live)[number]) => boolean) => {
    const want = s.live.filter(keep).map((t) => t.id);
    expect((await drain(s.db, f, 200)).map((t) => t.id)).toEqual(want);
    return want.length;
  };
  test.each([7, 50, 200])('paging by %i: no duplicate, no gap, right order', async (limit) => {
    const ids = (await drain(s.db, {}, limit)).map((t) => t.id);
    expect(ids).toEqual(s.live.map((t) => t.id));
    expect(new Set(ids).size).toBe(4900);
  }, 60000);
  test('a row added on top while paging does not shift later pages', async () => {
    const first = await q.list(s.db, {}, null, 50);
    await q.insertMany(s.db, [tx('zzz-new', { date: '2027-01-01' })], 5);
    const second = await q.list(s.db, {}, first.next, 50);
    expect([...first.rows, ...second.rows].map((t) => t.id)).toEqual(s.live.slice(0, 100).map((t) => t.id));
    await q.softDelete(s.db, ['zzz-new'], 1); await q.purge(s.db, ['zzz-new']);
  });
  test('every filter equals brute force', async () => {
    const cases: [q.TxFilter, (t: (typeof s.live)[number]) => boolean][] = [
      [{ types: ['expense'] }, (t) => t.type === 'expense'], [{ types: ['loan_given', 'income'] }, (t) => t.type === 'loan_given' || t.type === 'income'], [{ types: [] }, () => false],
      [{ categoryIds: ['food'] }, (t) => t.categoryId?.startsWith('food') ?? false], [{ categoryIds: ['food1', 'fun'] }, (t) => t.categoryId === 'food1' || t.categoryId === 'fun'],
      [{ uncategorised: true }, (t) => t.categoryId === null], [{ personId: 'ali' }, (t) => t.personId === 'ali'], [{ currency: 'USD' }, (t) => t.currency === 'USD'],
      [{ amount: { currency: 'PKR', min: 1000, max: 90000 } }, (t) => t.currency === 'PKR' && t.amountMinor >= 1000 && t.amountMinor <= 90000],
      [{ amount: { currency: 'USD', min: 400000 } }, (t) => t.currency === 'USD' && t.amountMinor >= 400000],
      [{ hasReceipt: true }, (t) => s.photoIds.has(t.id)], [{ hasReceipt: false, types: ['income'] }, (t) => !s.photoIds.has(t.id) && t.type === 'income'],
      [{ from: day(10), to: day(20) }, (t) => t.date >= day(10) && t.date <= day(20)],
      [{ types: ['expense'], categoryIds: ['food'], from: day(5), currency: 'PKR', hasReceipt: false }, (t) => t.type === 'expense' && !!t.categoryId?.startsWith('food') && t.date >= day(5) && t.currency === 'PKR' && !s.photoIds.has(t.id)],
      [{ search: '50%' }, (t) => t.note === 'lunch 50%'], [{ search: '_' }, (t) => t.note === 'a_b'], [{ search: '\\' }, (t) => t.note === 'back\\slash'], [{ search: "it's" }, (t) => t.note === "it's"],
      [{ search: ' milk ' }, (t) => !!t.note?.toLowerCase().includes('milk') || t.sourceName !== null], [{ search: 'alu' }, (t) => t.personId === 'ali'], [{ search: 'FUN' }, (t) => t.categoryId === 'fun'],
      [{ search: '' }, () => true],
    ];
    let nonEmpty = 0;
    for (const [f, keep] of cases) if (await same(f, keep) > 0) nonEmpty += 1;
    expect(nonEmpty).toBe(cases.length - 1); // all but types: []
  }, 120000);
  test('day totals equal brute force and follow the filter', async () => {
    const f = { from: day(3), to: day(40), categoryIds: ['food', 'pay'] };
    const got = await q.dayTotals(s.db, f), want = new Map<string, [number, number, number]>();
    for (const t of s.live.filter((x) => x.date >= f.from && x.date <= f.to && /^(food|pay)/.test(x.categoryId ?? ''))) {
      const w = want.get(`${t.date} ${t.currency}`) ?? [0, 0, 0];
      if (t.type === 'expense') w[0] += t.amountMinor;
      if (t.type === 'income') w[1] += t.amountMinor;
      w[2] += 1; want.set(`${t.date} ${t.currency}`, w);
    }
    expect(got.length).toBe(want.size);
    for (const g of got) expect([g.expenseMinor, g.incomeMinor, g.count]).toEqual(want.get(`${g.date} ${g.currency}`));
    await expect(q.dayTotals(s.db, { from: day(5), to: day(1) })).rejects.toThrow('[DB_INVALID]');
  });
  test('row details: names, colors, receipt count', async () => {
    const [r] = await drain(s.db, { hasReceipt: true, categoryIds: ['fun'] }, 200);
    expect(r).toMatchObject({ categoryName: 'fun', categoryIcon: 'tag', categoryColor: '#112233', receiptCount: 1, deletedAt: null });
  });
});

describe('writes', () => {
  test('insertMany with a batch: all or none, and the same submit twice saves once', async () => {
    const { db } = await openTest();
    const batch = { id: 'b1', transcript: 'lunch 500', audioPath: null, audioExpiresAt: null, parserVersion: '1' };
    const rows = [tx('t1', { batchId: 'b1' }), tx('t2', { batchId: 'b1' })];
    await expect(q.insertMany(db, [...rows, tx('t3', { batchId: 'b1', categoryId: 'ghost' })], 10, batch)).rejects.toThrow('[DB_FOREIGN_KEY]');
    expect(await db.all('select 1 from transactions union all select 1 from voice_batches', [])).toEqual([]);
    expect(await q.insertMany(db, rows, 10, batch)).toEqual({ inserted: 2, skipped: 0 });
    expect(await q.insertMany(db, rows, 99, batch)).toEqual({ inserted: 0, skipped: 2 });
    const both = await Promise.all([q.insertMany(db, [tx('t9')], 1), q.insertMany(db, [tx('t9')], 1)]);
    expect(both.map((b) => b.inserted).sort()).toEqual([0, 1]);
    await expect(q.insertMany(db, [tx('t1', { batchId: 'b1', amountMinor: 5 })], 10)).rejects.toThrow('[TX_ID_CONFLICT]');
    await expect(q.insertMany(db, [tx('t4')], 10, batch)).rejects.toThrow('[BATCH_MISMATCH]');
    expect(await q.get(db, 't2')).toMatchObject({ createdAt: 11, updatedAt: 11 });
  });
  test('the same submit after Trash says so and saves nothing', async () => {
    const { db } = await openTest();
    await q.insertMany(db, [tx('a')], 1); await q.softDelete(db, ['a'], 2);
    await expect(q.insertMany(db, [tx('new'), tx('a')], 3)).rejects.toThrow('[TX_IN_TRASH] Entry 2');
    await expect(q.insertMany(db, [tx('a', { amountMinor: 9 })], 3)).rejects.toThrow('[TX_ID_CONFLICT]');
    expect((await q.list(db, {}, null, 10)).rows).toEqual([]);
    await q.restore(db, ['a'], 4);
    expect(await q.insertMany(db, [tx('a')], 5)).toEqual({ inserted: 0, skipped: 1 });
  });
  test('rows only join saved batches; an empty batch is refused; a batch id is one recording', async () => {
    const { db } = await openTest(), b = (id: string) => ({ id, transcript: 't', audioPath: null, audioExpiresAt: null, parserVersion: '1' });
    await expect(q.insertMany(db, [], 1, b('B'))).rejects.toThrow('[BATCH_EMPTY]');
    expect(await batches.get(db, 'B')).toBeUndefined();
    expect(await q.insertMany(db, [], 1)).toEqual({ inserted: 0, skipped: 0 });
    await batches.createDraft(db, { ...b('D'), draftJson: null }, 1);
    await expect(q.insertMany(db, [tx('a', { batchId: 'D' })], 2)).rejects.toThrow('[BATCH_NOT_SAVED]');
    await expect(q.insertMany(db, [tx('a', { batchId: 'D' })], 2, b('D'))).rejects.toThrow('[BATCH_NOT_SAVED]');
    expect(await batches.discardDraft(db, 'D', 'keep')).toEqual({ files: [] });
    await expect(q.insertMany(db, [tx('a', { batchId: 'ghost' })], 2)).rejects.toThrow('[BATCH_NOT_FOUND]');
    await q.insertMany(db, [tx('a', { batchId: 'B' })], 3, b('B'));
    expect(await q.insertMany(db, [tx('c', { batchId: 'B' })], 4)).toEqual({ inserted: 1, skipped: 0 });
    await expect(q.insertMany(db, [tx('d', { batchId: 'B' })], 4, { ...b('B'), transcript: 'other' })).rejects.toThrow('[BATCH_ID_CONFLICT]');
    expect(await batches.undoBatch(db, 'B', 5)).toBe(2);
    await expect(q.insertMany(db, [tx('z', { batchId: 'B' })], 6)).rejects.toThrow('[BATCH_NOT_SAVED]');
  });
  test('the category kind must match income and expense, on insert and on edit', async () => {
    const { db } = await openTest();
    await addCat(db, 'food'); await addCat(db, 'sal', { kind: 'income' }); await addPerson(db, 'ali');
    await expect(q.insertMany(db, [tx('ok', { categoryId: 'food' }), tx('a', { categoryId: 'sal' })], 1)).rejects.toThrow('[TX_CATEGORY_KIND] Entry 2');
    await expect(q.insertMany(db, [tx('a', { type: 'income', categoryId: 'food' })], 1)).rejects.toThrow('[TX_CATEGORY_KIND]');
    expect(await q.insertMany(db, [tx('a', { categoryId: 'food' }), tx('b', { type: 'income', categoryId: 'sal' }), tx('c', { type: 'loan_given', personId: 'ali', categoryId: 'food' })], 1)).toEqual({ inserted: 3, skipped: 0 });
    await expect(q.update(db, 'a', { type: 'income' }, 2)).rejects.toThrow('[TX_CATEGORY_KIND]');
    await expect(q.update(db, 'a', { categoryId: 'sal' }, 2)).rejects.toThrow('[TX_CATEGORY_KIND]');
    await q.update(db, 'a', { type: 'income', categoryId: 'sal' }, 3);
    await q.update(db, 'b', { type: 'expense', categoryId: null }, 3);
    expect([await q.get(db, 'a'), await q.get(db, 'b')]).toMatchObject([{ type: 'income', categoryId: 'sal' }, { type: 'expense', categoryId: null }]);
  });
  test('search ignores case beyond A-Z, and special characters stay plain text', async () => {
    const { db } = await openTest();
    await addCat(db, 'e', { name: 'Épicerie' }); await addPerson(db, 'zoe', 'Zoë', ['ÖZGE']);
    await q.insertMany(db, [tx('1', { note: 'école [a-b] 50*?' }), tx('2', { note: 'ÉCOLE PRIVÉE' }), tx('3', { note: 'ecole' }), tx('4', { categoryId: 'e' }), tx('5', { type: 'income', personId: 'zoe' }),
      tx('6', { note: 'دودھ' }), tx('7', { sourceName: 'Ñandú ^x' }), tx('8', { note: 'ПРИВЕТ' }), tx('9', { note: 'é^' })], 1);
    const s = async (search: string) => (await q.list(db, { search }, null, 10)).rows.map((r) => r.id).sort();
    expect([await s('École'), await s('ÉCOLE'), await s('privée'), await s('ECOLE')]).toEqual([['1', '2'], ['1', '2'], ['2'], ['3']]);
    expect([await s('ÉPICERIE'), await s('ZOË'), await s('özge'), await s('دودھ'), await s('ñANDÚ ^X'), await s('привет')]).toEqual([['4'], ['5'], ['5'], ['6'], ['7'], ['8']]);
    expect([await s('ÉCOLE [A-B] 50*?'), await s('É*'), await s('É?OLE'), await s('É]'), await s('é^')]).toEqual([['1'], [], [], [], ['9']]);
    expect((await people.list(db, { includeArchived: true, search: 'ZOË' }, null, 10)).rows.map((p) => p.id)).toEqual(['zoe']);
    expect((await people.list(db, { includeArchived: true, search: 'özGE' }, null, 10)).rows.map((p) => p.id)).toEqual(['zoe']);
  });
  test('update keeps the other fields, checks the result, and refuses missing or trashed rows', async () => {
    const { db } = await openTest();
    await addPerson(db, 'ali');
    await q.insertMany(db, [tx('t1', { note: 'keep' })], 10);
    await q.update(db, 't1', { amountMinor: 7 }, 20);
    expect(await q.get(db, 't1')).toMatchObject({ amountMinor: 7, note: 'keep', createdAt: 10, updatedAt: 20 });
    await expect(q.update(db, 't1', { type: 'loan_given' }, 20)).rejects.toThrow('[DB_INVALID]');
    await q.update(db, 't1', { type: 'loan_given', personId: 'ali', dueDate: '2026-12-31' }, 21);
    await expect(q.update(db, 'nope', {}, 20)).rejects.toThrow('[TX_NOT_FOUND]');
    await q.softDelete(db, ['t1'], 30);
    await expect(q.update(db, 't1', { amountMinor: 1 }, 40)).rejects.toThrow('[TX_NOT_FOUND]');
  });
  test('soft delete, restore and purge; purge only from Trash and returns the files nobody else uses', async () => {
    const { db } = await openTest();
    await q.insertMany(db, [tx('t1'), tx('t2')], 10);
    await attachments.addMany(db, [photo('p1'), photo('p2', { filePath: 'shared.jpg' })], { transactionId: 't1' }, 1);
    await attachments.addMany(db, [photo('p3', { filePath: 'shared.jpg' })], { transactionId: 't2' }, 1);
    expect(await q.purge(db, ['t1'])).toEqual({ purged: 0, files: [] });
    expect([await q.softDelete(db, ['t1'], 20), await q.softDelete(db, ['t1'], 21)]).toEqual([1, 0]);
    expect((await q.list(db, {}, null, 10)).rows.map((r) => r.id)).toEqual(['t2']);
    expect([await q.restore(db, ['t1'], 22), await q.restore(db, ['t1'], 23)]).toEqual([1, 0]);
    expect((await q.list(db, {}, null, 10)).rows).toHaveLength(2);
    await q.softDelete(db, ['t1'], 24);
    const out = await q.purge(db, ['t1', 't2']);
    expect(out.purged).toBe(1);
    expect(out.files.sort()).toEqual(['p1.jpg', 'p1.t.jpg', 'p2.t.jpg']);
    expect(await db.all('select id from attachments', [])).toEqual([{ id: 'p3' }]);
  });
  test('duplicates: same amount, currency, category and date, live only', async () => {
    const { db } = await openTest();
    await addCat(db, 'food'); await addPerson(db, 'ali'); await addPerson(db, 'sara');
    const base = { amountMinor: 500, categoryId: 'food' };
    const loan = { type: 'loan_given' as EntryType, amountMinor: 900 };
    await q.insertMany(db, [tx('a', base), tx('b', base), tx('c', { ...base, currency: 'USD' }), tx('d', { ...base, date: '2026-11-16' }), tx('e', { ...base, categoryId: null }), tx('f', { ...base, amountMinor: 501 }),
      tx('g', { ...loan, personId: 'ali' }), tx('h', { ...loan, personId: 'sara' })], 1);
    const key = { amountMinor: 500, currency: 'PKR', categoryId: 'food', date: '2026-11-15', excludeIds: [] as string[] };
    const ids = async (o: Partial<q.DuplicateKey>) => (await q.findDuplicates(db, { ...key, ...o })).map((t) => t.id);
    expect(await ids({})).toEqual(['b', 'a']);
    expect(await ids({ excludeIds: ['b'] })).toEqual(['a']);
    expect(await ids({ categoryId: null })).toEqual(['e']);
    expect(await ids({ categoryId: null, amountMinor: 900 })).toEqual(['h', 'g']);
    expect(await ids({ categoryId: null, amountMinor: 900, personId: 'ali', type: 'loan_given' })).toEqual(['g']);
    await q.softDelete(db, ['a', 'b'], 2);
    expect(await ids({})).toEqual([]);
  });
});

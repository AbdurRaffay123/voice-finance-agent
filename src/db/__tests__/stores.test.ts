import { LIMITS } from '@/lib/limits';
import { pickRate } from '@/lib/rates';
import { DEFAULT_CATEGORIES } from '@/features/parser/defaults';
import type { CategoryRef } from '@/types/parser';
import * as attachments from '../queries/attachments';
import * as batches from '../queries/batches';
import * as categories from '../queries/categories';
import * as learned from '../queries/learned';
import * as people from '../queries/people';
import * as rates from '../queries/rates';
import * as settings from '../queries/settings';
import * as q from '../queries/transactions';
import * as trash from '../queries/trash';
import { seedDefaults, STYLES } from '../seed';
import { allPages, type SqlDb } from '../sqldb';
import { addCat, addPerson, cat, openTest, tx } from './nodeDb';

const photo = (id: string) => ({ id, filePath: `${id}.jpg`, thumbPath: `${id}.t.jpg`, mime: 'image/jpeg', sizeBytes: 9, sha256: 'a'.repeat(64) });
const draft = (id: string, o = {}) => ({ id, transcript: 'lunch 500', audioPath: `${id}.wav`, audioExpiresAt: 700, parserVersion: '1', draftJson: '{}', ...o });
const liveIds = async (db: SqlDb) => (await q.list(db, {}, null, 200)).rows.map((r) => r.id).sort();

describe('batches', () => {
  test('draft, save with a new person, photos and a learned word; second tap saves nothing', async () => {
    const { db } = await openTest();
    expect([await batches.createDraft(db, draft('b1'), 10), await batches.createDraft(db, draft('b1'), 11)]).toEqual([true, false]);
    await batches.updateDraft(db, 'b1', { transcript: 'lent ali 500', draftJson: '{"x":1}' }, 12);
    expect(await batches.get(db, 'b1')).toMatchObject({ transcript: 'lent ali 500', draftJson: '{"x":1}', audioPath: 'b1.wav', status: 'draft' });
    await attachments.addMany(db, [photo('p1'), photo('p2')], { draftBatchId: 'b1', draftEntryId: 'e1' }, 13);
    await attachments.addMany(db, [photo('p3')], { draftBatchId: 'b1', draftEntryId: 'dropped' }, 13);
    const save = { batchId: 'b1', entries: [{ tx: tx('t1', { type: 'loan_given', personId: 'ali', batchId: 'b1', origin: 'voice' }), draftEntryId: 'e1' }],
      people: [{ id: 'ali', name: 'Ali', aliases: [], phone: null, notes: null }], learned: [{ id: 'w1', term: ' Aloo  Bhai ', kind: 'person' as const, targetId: 'ali' }] };
    await expect(batches.saveBatch(db, { ...save, learned: [{ id: 'w', term: 'x', kind: 'category', targetId: 'ghost' }] }, 20)).rejects.toThrow('[DB_FOREIGN_KEY]');
    expect([await liveIds(db), (await batches.get(db, 'b1'))?.status, await people.get(db, 'ali')]).toEqual([[], 'draft', undefined]); // nothing half-saved
    const taps = await Promise.all([batches.saveBatch(db, save, 20), batches.saveBatch(db, save, 20)]);
    expect(taps).toEqual([{ inserted: 1, alreadySaved: false, unlinkedPhotos: 1 }, { inserted: 0, alreadySaved: true, unlinkedPhotos: 1 }]);
    expect((await attachments.forTransaction(db, 't1')).map((a) => a.id)).toEqual(['p1', 'p2']);
    expect((await attachments.listStandalone(db, null, 10)).rows.map((a) => a.id)).toEqual(['p3']); // still visible
    expect(await learned.refs(db)).toEqual([{ term: 'aloo bhai', kind: 'person', targetId: 'ali' }]);
    expect(await batches.get(db, 'b1')).toMatchObject({ status: 'saved', draftJson: null, transcript: 'lent ali 500' });
    await expect(batches.updateDraft(db, 'b1', { transcript: 'x' }, 30)).rejects.toThrow('[BATCH_NOT_DRAFT]');
    await expect(batches.discardDraft(db, 'b1', 'keep')).rejects.toThrow('[BATCH_NOT_DRAFT]');
  });
  test('undo trashes the batch; redo brings back exactly what undo took', async () => {
    const { db } = await openTest();
    await batches.createDraft(db, draft('b1'), 10);
    await expect(batches.undoBatch(db, 'b1', 11)).rejects.toThrow('[BATCH_NOT_SAVED]');
    await batches.saveBatch(db, { batchId: 'b1', people: [], learned: [], entries: ['t1', 't2', 't3'].map((id) => ({ tx: tx(id, { batchId: 'b1' }), draftEntryId: null })) }, 20);
    await q.softDelete(db, ['t3'], 30);
    expect([await batches.undoBatch(db, 'b1', 30), await batches.undoBatch(db, 'b1', 31)]).toEqual([2, 0]); // same clock value as the delete
    expect(await liveIds(db)).toEqual([]);
    await expect(batches.saveBatch(db, { batchId: 'b1', people: [], learned: [], entries: [] }, 35)).rejects.toThrow('[BATCH_UNDONE]');
    expect(await batches.markAudioDeleted(db, ['b1'], 36)).toBe(1); // must not break redo
    expect(await batches.redoBatch(db, 'b1', 40)).toBe(2);
    expect(await liveIds(db)).toEqual(['t1', 't2']);
    await expect(batches.redoBatch(db, 'b1', 41)).rejects.toThrow('[BATCH_NOT_UNDONE]');
  });
  test('restoring one entry from Trash makes an undone batch undoable again', async () => {
    const { db } = await openTest();
    for (const id of ['b1', 'b2']) {
      await batches.createDraft(db, draft(id), 10);
      await batches.saveBatch(db, { batchId: id, people: [], learned: [], entries: ['x', 'y'].map((e) => ({ tx: tx(`${id}${e}`, { batchId: id }), draftEntryId: null })) }, 20);
      await batches.undoBatch(db, id, 30);
    }
    expect(await q.restore(db, ['b1x', 'nope'], 40)).toBe(1);
    expect([(await batches.get(db, 'b1'))?.status, (await batches.get(db, 'b2'))?.status]).toEqual(['saved', 'undone']);
    await expect(batches.redoBatch(db, 'b1', 45)).rejects.toThrow('[BATCH_NOT_UNDONE]');
    expect(await batches.undoBatch(db, 'b1', 50)).toBe(1);
    expect(await liveIds(db)).toEqual([]);
    expect(await batches.redoBatch(db, 'b1', 60)).toBe(1); // only what the last undo took
    expect(await liveIds(db)).toEqual(['b1x']);
    expect(await batches.redoBatch(db, 'b2', 60)).toBe(2);
  });
  test('an id that already belongs to something else is an error, not a silent skip', async () => {
    const { db } = await openTest();
    await addPerson(db, 'p', 'Ali'); await batches.createDraft(db, draft('b1'), 10);
    const sara = { id: 'p', name: 'Sara', aliases: [], phone: null, notes: null };
    await expect(batches.saveBatch(db, { batchId: 'b1', entries: [{ tx: tx('t', { type: 'loan_given', personId: 'p', batchId: 'b1' }), draftEntryId: null }], people: [sara], learned: [] }, 20)).rejects.toThrow('[PERSON_ID_CONFLICT]');
    expect([await liveIds(db), await people.balances(db, { includeSettled: true })]).toEqual([[], []]);
    for (const o of [{ name: 'Ali', aliases: ['x'] }, { name: 'Ali', phone: '1' }, { name: 'Ali', notes: 'n' }]) await expect(people.create(db, { ...sara, ...o }, 1)).rejects.toThrow('[PERSON_ID_CONFLICT]');
    expect(await people.create(db, { ...sara, name: ' Ali ' }, 1)).toBe(false);
    await expect(batches.createDraft(db, draft('b1', { transcript: 'other' }), 11)).rejects.toThrow('[BATCH_ID_CONFLICT]');
    await expect(batches.createDraft(db, draft('b1', { audioPath: 'other.wav' }), 11)).rejects.toThrow('[BATCH_ID_CONFLICT]');
    await batches.updateDraft(db, 'b1', { transcript: 'edited' }, 12);
    expect(await batches.createDraft(db, draft('b1'), 13)).toBe(false); // a late retry after an edit
    await expect(batches.createDraft(db, draft('b1', { audioPath: 'other.wav' }), 13)).rejects.toThrow('[BATCH_ID_CONFLICT]');
    await batches.markAudioDeleted(db, ['b1'], 14);
    expect(await batches.createDraft(db, draft('b1'), 15)).toBe(false);
  });
  test('empty, foreign and missing batches are refused', async () => {
    const { db } = await openTest();
    await batches.createDraft(db, draft('b1'), 10);
    const s = { people: [], learned: [] };
    await expect(batches.saveBatch(db, { ...s, batchId: 'b1', entries: [] }, 1)).rejects.toThrow('[BATCH_EMPTY]');
    await expect(batches.saveBatch(db, { ...s, batchId: 'b1', entries: [{ tx: tx('t'), draftEntryId: null }] }, 1)).rejects.toThrow('[BATCH_MISMATCH]');
    await expect(batches.saveBatch(db, { ...s, batchId: 'no', entries: [] }, 1)).rejects.toThrow('[BATCH_NOT_FOUND]');
  });
  test('discard: photos go or stay by choice', async () => {
    const { db } = await openTest();
    for (const id of ['b1', 'b2']) { await batches.createDraft(db, draft(id), 10); await attachments.addMany(db, [photo(`p${id}`)], { draftBatchId: id, draftEntryId: 'e' }, 1); }
    expect((await attachments.forDraft(db, 'b1', null, 10)).rows).toHaveLength(1);
    expect((await attachments.listStandalone(db, null, 10)).rows).toEqual([]); // drafts keep their photos to themselves
    expect((await batches.discardDraft(db, 'b1', 'delete')).files.sort()).toEqual(['b1.wav', 'pb1.jpg', 'pb1.t.jpg']);
    expect(await batches.discardDraft(db, 'b2', 'keep')).toEqual({ files: ['b2.wav'] });
    expect((await attachments.listStandalone(db, null, 10)).rows.map((a) => a.id)).toEqual(['pb2']);
  });
  test('expired audio: due only, transcript kept; list pages', async () => {
    const { db } = await openTest();
    for (const [id, at] of [['a', 100], ['b', 200], ['c', null]] as const) await batches.createDraft(db, draft(id, { audioExpiresAt: at }), 1);
    expect(await batches.expiredAudio(db, 150, 10)).toEqual([{ id: 'a', audioPath: 'a.wav' }]);
    await batches.markAudioDeleted(db, ['a'], 151);
    expect(await batches.expiredAudio(db, 150, 10)).toEqual([]);
    expect(await batches.get(db, 'a')).toMatchObject({ audioPath: null, audioDeletedAt: 151, transcript: 'lunch 500' });
    expect((await allPages((x: batches.BatchCursor | null) => batches.list(db, 'draft', x, 1))).map((b) => b.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('attachments', () => {
  test('limit per entry holds for add, link and restore', async () => {
    const { db } = await openTest(), N = LIMITS.attachmentsPerEntry;
    await q.insertMany(db, [tx('t1'), tx('t2')], 1);
    const many = Array.from({ length: N }, (_, i) => photo(`p${i}`));
    expect(await attachments.addMany(db, many, { transactionId: 't1' }, 1)).toBe(N);
    expect(await attachments.addMany(db, many, { transactionId: 't1' }, 1)).toBe(0); // same submit
    await expect(attachments.addMany(db, [photo('p0')], { transactionId: 't2' }, 1)).rejects.toThrow('[ATTACH_ID_CONFLICT]');
    await expect(attachments.addMany(db, [photo('x')], { transactionId: 't1' }, 1)).rejects.toThrow('[ATTACH_LIMIT]');
    await attachments.addMany(db, [photo('free')], 'standalone', 1);
    await expect(attachments.link(db, ['free'], 't1')).rejects.toThrow('[ATTACH_LIMIT]');
    await attachments.softDelete(db, ['p0'], 2);
    expect(await attachments.link(db, ['free'], 't1')).toBe(1);
    await expect(attachments.restore(db, ['p0'])).rejects.toThrow('[ATTACH_LIMIT]');
    await expect(attachments.link(db, ['p1'], 't2')).rejects.toThrow('[ATTACH_NOT_FREE]');
    await expect(attachments.addMany(db, [photo('y')], { transactionId: 'gone' }, 1)).rejects.toThrow('[TX_NOT_FOUND]');
    expect(await attachments.purge(db, ['p0', 'p1'])).toEqual({ purged: 1, files: ['p0.jpg', 'p0.t.jpg'] });
    expect(await allPages((x: string | null) => attachments.listAll(db, x, 7))).toHaveLength(N);
  });
});

describe('draft photos', () => {
  test('restore keeps the limit of each draft entry, so the batch can still be saved', async () => {
    const { db } = await openTest(), N = LIMITS.attachmentsPerEntry, to = (e: string) => ({ draftBatchId: 'b1', draftEntryId: e });
    await batches.createDraft(db, draft('b1'), 1);
    await attachments.addMany(db, Array.from({ length: N }, (_, i) => photo(`p${i}`)), to('e1'), 1);
    await attachments.addMany(db, [photo('other')], to('e2'), 1); // another entry does not count
    await attachments.softDelete(db, ['p0', 'other'], 2);
    await attachments.addMany(db, [photo('n')], to('e1'), 3);
    await expect(attachments.restore(db, ['p0', 'other'])).rejects.toThrow('[ATTACH_LIMIT]');
    expect((await attachments.forDraft(db, 'b1', null, 200)).rows).toHaveLength(N); // all or none
    expect(await attachments.restore(db, ['other'])).toBe(1);
    await attachments.softDelete(db, ['n'], 4);
    expect(await attachments.restore(db, ['p0'])).toBe(1);
    expect(await batches.saveBatch(db, { batchId: 'b1', entries: [{ tx: tx('a', { batchId: 'b1' }), draftEntryId: 'e1' }], people: [], learned: [] }, 5)).toMatchObject({ inserted: 1 });
    expect(await attachments.forTransaction(db, 'a')).toHaveLength(N);
    expect(await attachments.restore(db, ['n']).catch((e: Error) => e.message)).toContain('[ATTACH_LIMIT]'); // it moved with its entry
  });
  test('a resent photo that is in Trash, or on another draft entry, is an error', async () => {
    const { db } = await openTest();
    await q.insertMany(db, [tx('a')], 1); await batches.createDraft(db, draft('b1'), 1);
    await attachments.addMany(db, [photo('x')], { transactionId: 'a' }, 1); await attachments.softDelete(db, ['x'], 2);
    await expect(attachments.addMany(db, [photo('new'), photo('x')], { transactionId: 'a' }, 3)).rejects.toThrow('[ATTACH_IN_TRASH] Photo 2');
    expect(await attachments.forTransaction(db, 'a')).toEqual([]);
    await attachments.addMany(db, [photo('d')], { draftBatchId: 'b1', draftEntryId: 'e1' }, 1);
    expect(await attachments.addMany(db, [photo('d')], { draftBatchId: 'b1', draftEntryId: 'e1' }, 1)).toBe(0);
    await expect(attachments.addMany(db, [photo('d')], { draftBatchId: 'b1', draftEntryId: 'e2' }, 1)).rejects.toThrow('[ATTACH_ID_CONFLICT]');
    await expect(attachments.addMany(db, [photo('z')], { draftBatchId: 'b1', draftEntryId: '' }, 1)).rejects.toThrow('[DB_INVALID]');
  });
  test('link never takes a photo from an open draft, but takes one left over from a finished draft', async () => {
    const { db } = await openTest();
    await q.insertMany(db, [tx('a')], 1); await batches.createDraft(db, draft('b1'), 1);
    await attachments.addMany(db, [photo('x')], { draftBatchId: 'b1', draftEntryId: 'dropped' }, 1);
    await expect(attachments.link(db, ['x'], 'a')).rejects.toThrow('[ATTACH_NOT_FREE]');
    expect((await attachments.forDraft(db, 'b1', null, 10)).rows).toHaveLength(1);
    await batches.saveBatch(db, { batchId: 'b1', entries: [{ tx: tx('t', { batchId: 'b1' }), draftEntryId: 'e1' }], people: [], learned: [] }, 2);
    expect(await attachments.link(db, ['x'], 'a')).toBe(1);
  });
});

test('trash: list, counts, empty in steps', async () => {
  const { db } = await openTest();
  await q.insertMany(db, ['t1', 't2', 't3', 't4'].map((id) => tx(id)), 1);
  await attachments.addMany(db, [photo('p1')], { transactionId: 't1' }, 1);
  await attachments.addMany(db, [photo('p4')], { transactionId: 't4' }, 1);
  await q.softDelete(db, ['t1', 't2'], 100); await q.softDelete(db, ['t3'], 200); await attachments.softDelete(db, ['p4'], 100);
  expect((await allPages((x: trash.TrashCursor | null) => trash.listTransactions(db, x, 1))).map((r) => r.id)).toEqual(['t3', 't2', 't1']);
  expect((await trash.listAttachments(db, null, 10)).rows.map((r) => r.id)).toEqual(['p4']);
  expect(await trash.counts(db)).toEqual({ transactions: 3, attachments: 1 });
  expect(await trash.empty(db, 150, 1)).toEqual({ transactions: 1, attachments: 1, files: ['p1.jpg', 'p1.t.jpg', 'p4.jpg', 'p4.t.jpg'], more: true });
  expect(await trash.empty(db, 150, 10)).toEqual({ transactions: 1, attachments: 0, files: [], more: false });
  expect(await trash.counts(db)).toEqual({ transactions: 1, attachments: 0 });
  expect(await liveIds(db)).toEqual(['t4']);
});

describe('categories', () => {
  test('two levels, same kind as the parent', async () => {
    const { db } = await openTest();
    await addCat(db, 'a'); await addCat(db, 'b', { parentId: 'a' }); await addCat(db, 'inc', { kind: 'income' });
    const make = (o: object) => categories.create(db, cat('x', o), 1);
    await expect(make({ parentId: 'b' })).rejects.toThrow('[CATEGORY_DEPTH]');
    await expect(make({ parentId: 'inc' })).rejects.toThrow('[CATEGORY_KIND]');
    await expect(make({ parentId: 'no' })).rejects.toThrow('[CATEGORY_PARENT]');
    await addCat(db, 'c');
    await expect(categories.update(db, 'a', { parentId: 'c' }, 2)).rejects.toThrow('[CATEGORY_DEPTH]');
    await expect(categories.update(db, 'c', { parentId: 'c' }, 2)).rejects.toThrow('[CATEGORY_DEPTH]');
    await expect(categories.update(db, 'a', { kind: 'income' }, 2)).rejects.toThrow('[CATEGORY_KIND]');
    await categories.update(db, 'c', { parentId: 'a', keywords: ['k'], name: ' New ' }, 2);
    expect(await categories.get(db, 'c')).toMatchObject({ parentId: 'a', keywords: ['k'], name: 'New', updatedAt: 2, createdAt: 1 });
    expect(await categories.create(db, cat('a'), 9)).toBe(false); // same submit
    await expect(categories.create(db, cat('c'), 9)).rejects.toThrow('[CATEGORY_ID_CONFLICT]'); // id of another category
  });
  test('archive takes children along; unarchive brings back only those; delete needs no use', async () => {
    const { db } = await openTest();
    await addCat(db, 'a'); for (const id of ['b', 'c']) await addCat(db, id, { parentId: 'a' });
    await categories.archive(db, 'b', 5);
    expect(await categories.archive(db, 'a', 6)).toBe(2);
    expect(await categories.refs(db)).toEqual([]);
    await expect(categories.unarchive(db, 'b', 7)).rejects.toThrow('[CATEGORY_PARENT_ARCHIVED]');
    expect(await categories.unarchive(db, 'a', 8)).toBe(2);
    expect((await categories.refs(db)).map((c) => c.id)).toEqual(['a', 'c']);
    await q.insertMany(db, [tx('t', { categoryId: 'c' })], 1); await q.softDelete(db, ['t'], 2);
    await expect(categories.remove(db, 'c')).rejects.toThrow('[CATEGORY_IN_USE]');
    await expect(categories.remove(db, 'a')).rejects.toThrow('[CATEGORY_HAS_CHILDREN]');
    expect(await categories.remove(db, 'b')).toBe(true);
    await expect(categories.update(db, 'c', { kind: 'income', parentId: null }, 3)).rejects.toThrow('[CATEGORY_IN_USE]');
    expect((await allPages((x: categories.CategoryCursor | null) => categories.list(db, { includeArchived: true, parentId: 'a' }, x, 1))).map((c) => c.id)).toEqual(['c']);
    expect((await categories.list(db, { includeArchived: true, parentId: null, kind: 'expense' }, null, 9)).rows.map((c) => c.id)).toEqual(['a']);
  });
});
test('people: edit, search, archive, delete, page without case trouble', async () => {
  const { db } = await openTest();
  for (const [id, n] of [['1', 'bilal'], ['2', 'Ali'], ['3', 'ali'], ['4', 'Zed']] as const) await addPerson(db, id, n, id === '4' ? ['Zee_Bhai'] : []);
  const pages = (o: object = {}) => allPages((x: people.PersonCursor | null) => people.list(db, { includeArchived: false, ...o }, x, 1)).then((r) => r.map((p) => p.id));
  expect(await pages()).toEqual(['2', '3', '1', '4']);
  expect([await pages({ search: 'ALI' }), await pages({ search: 'e_b' }), await pages({ search: '%' })]).toEqual([['2', '3'], ['4'], []]);
  await people.update(db, '1', { phone: '0300', aliases: ['Billu'] }, 5);
  expect(await people.get(db, '1')).toMatchObject({ name: 'bilal', phone: '0300', aliases: ['Billu'], updatedAt: 5 });
  expect([await people.setArchived(db, '1', true, 6), await people.setArchived(db, '1', true, 7)]).toEqual([true, false]);
  expect((await people.refs(db)).map((p) => p.id)).toEqual(['2', '3', '4']);
  expect(await people.setArchived(db, '1', false, 8)).toBe(true);
  await q.insertMany(db, [tx('t', { type: 'loan_given', personId: '2' })], 1);
  await expect(people.remove(db, '2')).rejects.toThrow('[PERSON_IN_USE]');
  expect(await people.remove(db, '4')).toBe(true);
  await expect(people.update(db, '4', {}, 1)).rejects.toThrow('[PERSON_NOT_FOUND]');
});
test('learned words: latest correction wins, removed with its target', async () => {
  const { db } = await openTest();
  await addCat(db, 'clothing'); await addCat(db, 'food'); await addPerson(db, 'ali');
  await learned.upsert(db, { id: '1', term: 'Tailor', kind: 'category', targetId: 'food' }, 1);
  await learned.upsert(db, { id: '2', term: 'tailor ', kind: 'category', targetId: 'clothing' }, 2);
  await learned.upsert(db, { id: '3', term: 'tailor', kind: 'person', targetId: 'ali' }, 3);
  expect(await allPages((x: learned.LearnedCursor | null) => learned.list(db, x, 1))).toMatchObject([{ id: '1', targetId: 'clothing', targetName: 'clothing' }, { id: '3', targetName: 'ali' }]);
  await expect(learned.upsert(db, { id: '4', term: '  ', kind: 'person', targetId: 'ali' }, 1)).rejects.toThrow('[DB_INVALID]');
  await categories.remove(db, 'clothing');
  expect((await learned.refs(db)).map((l) => l.kind)).toEqual(['person']);
  expect(await learned.upsert(db, { id: '9', term: 'TAILOR', kind: 'person', targetId: 'ali' }, 4)).toBe('3'); // the stored id
  expect(await learned.upsert(db, { id: '3', term: 'darzi', kind: 'person', targetId: 'ali' }, 5)).toBe('3'); // edit by id
  expect(await learned.refs(db)).toEqual([{ term: 'darzi', kind: 'person', targetId: 'ali' }]);
  expect(await learned.upsert(db, { id: '5', term: 'tailor', kind: 'person', targetId: 'ali' }, 6)).toBe('5');
  await expect(learned.upsert(db, { id: '5', term: 'darzi', kind: 'person', targetId: 'ali' }, 7)).rejects.toThrow('[LEARNED_TAKEN]');
  expect(await learned.remove(db, '3')).toBe(true);
});
test('rates: latest on or before the date, one direction, canonical decimal text', async () => {
  const { db } = await openTest();
  const set = (id: string, rateDecimal: string, effectiveFrom: string, o = {}) => rates.set(db, { id, fromCurrency: 'USD', toCurrency: 'PKR', rateDecimal, effectiveFrom, ...o }, 1);
  await set('1', '0278.50', '2026-01-01'); await set('2', '280', '2026-06-01'); await set('3', '281', '2026-06-01');
  expect((await rates.on(db, 'USD', 'PKR', '2026-05-31'))?.rateDecimal).toBe('278.5');
  expect((await rates.on(db, 'USD', 'PKR', '2026-06-01'))?.rateDecimal).toBe('281');
  expect([await rates.on(db, 'USD', 'PKR', '2025-12-31'), await rates.on(db, 'PKR', 'USD', '2026-12-31')]).toEqual([undefined, undefined]);
  expect((await allPages((x: rates.RateCursor | null) => rates.list(db, x, 1))).map((r) => r.id)).toEqual(['1', '2']);
  await expect(set('4', '0', '2026-01-02')).rejects.toThrow('[RATE_INVALID]');
  await expect(set('4', '1', '2026-01-02', { toCurrency: 'USD' })).rejects.toThrow('[DB_INVALID]');
  expect(await set('9', '282', '2026-06-01')).toBe('2'); // the stored id
  expect(await set('2', '283', '2026-07-01')).toBe('2'); // edit the date by id
  expect((await rates.list(db, null, 10)).rows.map((r) => [r.id, r.rateDecimal, r.effectiveFrom])).toEqual([['1', '278.5', '2026-01-01'], ['2', '283', '2026-07-01']]);
  await expect(set('2', '1', '2026-01-01')).rejects.toThrow('[RATE_TAKEN]');
  expect(await set('5', '۲۷۸٫۵۰', '2026-08-01')).toBe('5');
  expect((await rates.on(db, 'USD', 'PKR', '2026-08-01'))?.rateDecimal).toBe('278.5');
  expect(await rates.remove(db, '1')).toBe(true);
});
test('rates.on and pickRate give the same answers', async () => {
  const { db } = await openTest();
  for (const [i, f, t, d] of [['1', 'USD', 'PKR', '2026-01-01'], ['2', 'USD', 'PKR', '2026-06-01'], ['3', 'EUR', 'USD', '2026-03-01']] as const) await rates.set(db, { id: i, fromCurrency: f, toCurrency: t, rateDecimal: `${i}.5`, effectiveFrom: d }, 1);
  const { rows } = await rates.list(db, null, 10), codes = ['USD', 'PKR', 'EUR', 'XXX'];
  for (const f of codes) for (const t of codes) for (const d of ['2025-12-31', '2026-01-01', '2026-05-31', '2026-06-01', 'bad']) {
    const sql = await rates.on(db, f, t, d).then((r) => r?.rateDecimal ?? null, () => 'error');
    let lib: string | null; try { lib = pickRate(rows, f, t, d); } catch { lib = 'error'; }
    expect([f, t, d, sql]).toEqual([f, t, d, lib]);
  }
  await expect(rates.on(db, 'XXX', 'PKR', '2026-01-01')).rejects.toThrow('[CURRENCY_UNKNOWN]');
  expect((await rates.list(db, null, 10)).rows).toHaveLength(3); // a same-currency answer is never stored
});
test('settings: typed, missing is undefined, damaged is an error', async () => {
  const { db } = await openTest();
  expect([await settings.get(db, 'baseCurrency'), await settings.getAll(db)]).toEqual([undefined, {}]);
  await settings.set(db, 'baseCurrency', 'PKR'); await settings.set(db, 'appLockEnabled', false); await settings.set(db, 'audioRetentionDays', 0);
  expect(await settings.getAll(db)).toEqual({ baseCurrency: 'PKR', appLockEnabled: false, audioRetentionDays: 0 });
  await expect(settings.set(db, 'baseCurrency', 'ZZZ')).rejects.toThrow('[DB_INVALID]');
  await expect(settings.set(db, 'nope' as never, 1 as never)).rejects.toThrow('[SETTING_UNKNOWN]');
  await db.run("update settings set value = '\"blue\"' where key = 'baseCurrency'", []);
  await expect(settings.get(db, 'baseCurrency')).rejects.toThrow('[SETTING_INVALID]');
  await settings.unset(db, 'baseCurrency');
  expect(await settings.get(db, 'baseCurrency')).toBeUndefined();
});
test('seedDefaults: children after parents in any order, idempotent, keeps user edits', async () => {
  const { db } = await openTest();
  const list: CategoryRef[] = [{ id: 'paint', name: 'Paint', parentId: 'home', kind: 'expense', keywords: ['paint'] }, { id: 'home', name: 'Home Renovation', kind: 'expense', keywords: [] },
    { id: 'x', name: 'Cement', parentId: 'home', kind: 'expense', keywords: [] }, { id: 'pay', name: 'Salary', kind: 'income', keywords: ['salary'] }, { id: 'odd', name: 'Odd', kind: 'expense', keywords: [] }];
  expect(await seedDefaults(db, list, 1)).toEqual({ inserted: 5, unstyled: ['Odd'], skipped: [] });
  expect(await categories.get(db, 'x')).toMatchObject({ icon: 'hammer', color: '#B45309', sortOrder: 2 });
  await categories.update(db, 'pay', { name: 'My pay', color: '#000000' }, 2);
  await categories.archive(db, 'home', 3);
  const more = [...list, { id: 'tiles', name: 'Tiles', parentId: 'home', kind: 'expense' as const, keywords: [] }, { id: 'food', name: 'Food', kind: 'expense' as const, keywords: [] }];
  expect(await seedDefaults(db, more, 4)).toEqual({ inserted: 1, unstyled: ['Odd'], skipped: ['Tiles'] });
  expect(await categories.get(db, 'pay')).toMatchObject({ name: 'My pay', color: '#000000' });
  await expect(seedDefaults(db, [...list, list[0]!], 1)).rejects.toThrow('[SEED_DUPLICATE_ID]');
  await expect(seedDefaults(db, [{ id: 'z', name: 'Z', parentId: 'nope', kind: 'expense', keywords: [] }], 1)).rejects.toThrow('[SEED_PARENT]');
});
test('the real default list seeds fully and every default has its own look', async () => {
  const { db } = await openTest();
  expect(await seedDefaults(db, DEFAULT_CATEGORIES, 1)).toEqual({ inserted: DEFAULT_CATEGORIES.length, unstyled: [], skipped: [] });
  expect(await seedDefaults(db, DEFAULT_CATEGORIES, 2)).toMatchObject({ inserted: 0 });
  const byId = (xs: CategoryRef[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : 1));
  expect(byId(await categories.refs(db))).toEqual(byId(DEFAULT_CATEGORIES));
  expect(Object.keys(STYLES).sort()).toEqual(DEFAULT_CATEGORIES.map((c) => c.name.toLowerCase()).sort());
});

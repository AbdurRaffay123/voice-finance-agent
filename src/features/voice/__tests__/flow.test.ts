import { randomBytes } from 'node:crypto';
import * as crypto from 'node:crypto';
import { addCat, addPerson, openTest, tx } from '@/db/__tests__/nodeDb';
import * as attachments from '@/db/queries/attachments';
import * as batches from '@/db/queries/batches';
import * as learned from '@/db/queries/learned';
import * as people from '@/db/queries/people';
import * as transactions from '@/db/queries/transactions';
import type { SqlDb } from '@/db/sqldb';
import { parse } from '@/features/parser';
import { makeAead } from '../aead';
import { autosave, beginDraft, cleanUp, confirmSave, discardDraft, findRepeats, listDrafts, loadKnown, loadPrompt, needDraft, photoCounts, skipText, toText, usage, type CleanOps, type TextOps } from '../flow';
import { applyParse, confirmPerson, editCard, EMPTY_REVIEW, type Review } from '../review';
import { MAGIC, openAll, sealFrame } from '../sealed';

let db: SqlDb, n = 0;
const makeId = () => `new${++n}`, DAY = 86_400_000, TODAY = '2026-11-18', noOps = { deleteAudio: () => true, deletePhotos: () => [] };
beforeEach(async () => {
  ({ db } = await openTest());
  await addCat(db, 'food', { name: 'Food', keywords: ['lunch'] });
  await addCat(db, 'cloth', { name: 'Clothing' });
  await addPerson(db, 'ali', 'Ali');
});
const ops = (text: string, o: Partial<TextOps> = {}): TextOps => ({ readAudio: async () => new Int16Array(16000), transcribe: async () => [text], now: () => 5000, retentionDays: 7, baseCurrency: 'PKR', ...o });
async function reviewOf(id: string, text: string): Promise<{ r: Review; look: Awaited<ReturnType<typeof loadKnown>>['look'] }> {
  await beginDraft(db, id, 1000);
  await toText(db, id, ops(text), () => undefined);
  const known = await loadKnown(db, TODAY, 'PKR');
  return { r: applyParse(EMPTY_REVIEW, text, parse(text, known.ctx), makeId, () => false), look: known.look };
}
const photo = (id: string) => ({ id, filePath: `receipts/${id}.jpg`, thumbPath: `receipts/${id}_t.jpg`, mime: 'image/jpeg', sizeBytes: 10, sha256: 'a'.repeat(64) });

test('the draft exists before any text, and a kill before or during transcription is recovered', async () => {
  await beginDraft(db, 'b1', 1000);
  expect(await needDraft(db, 'b1')).toMatchObject({ batch: { status: 'draft', transcript: '', audioPath: 'recordings/b1.vla', audioExpiresAt: null }, draft: { stage: 'audio' } });
  await expect(toText(db, 'b1', ops('', { transcribe: async () => { throw new Error('[TRANSCRIBE_CANCELLED] x'); } }), () => undefined)).rejects.toThrow('CANCELLED');
  expect((await listDrafts(db, null)).drafts.map((b) => b.id)).toEqual(['b1']);
  expect((await listDrafts(db, 'b1')).drafts).toEqual([]);
  expect(await toText(db, 'b1', ops(' I spent 500 on lunch. [BLANK_AUDIO]'), () => undefined)).toBe('I spent 500 on lunch.');
  expect((await batches.get(db, 'b1'))).toMatchObject({ transcript: 'I spent 500 on lunch.', audioExpiresAt: 5000 + 7 * DAY });
  // already text: the model does not run again
  expect(await toText(db, 'b1', ops('', { transcribe: async () => { throw new Error('must not run'); } }), () => undefined)).toBe('I spent 500 on lunch.');
});
test('no words heard, and typing instead', async () => {
  await beginDraft(db, 'b1', 1);
  expect(await toText(db, 'b1', ops('[BLANK_AUDIO]'), () => undefined)).toBe('');
  expect((await needDraft(db, 'b1')).draft.stage).toBe('text');
  await beginDraft(db, 'b2', 2);
  await skipText(db, 'b2', 10, 1);
  expect((await needDraft(db, 'b2'))).toMatchObject({ draft: { stage: 'text' }, batch: { audioExpiresAt: 10 + DAY } });
});
test('the prompt has this user\'s words', async () => {
  await transactions.insertMany(db, [tx('t1', { categoryId: 'cloth', currency: 'USD' }), tx('t2', { type: 'loan_given', personId: 'ali' })], 5);
  const p = await loadPrompt(db, 'PKR');
  for (const w of ['Ali', 'Food', 'Clothing', 'dollars', 'rupees']) expect(p).toContain(w);
  expect(p.indexOf('Clothing')).toBeLessThan(p.indexOf('Food'));
  expect(usage({ 'a:PKR': { count: 1, meanMinor: 1, maxMinor: 1 }, 'b:USD': { count: 3, meanMinor: 1, maxMinor: 1 } }, 'PKR')).toEqual({ categories: ['b', 'a'], currencies: ['USD'] });
});
test('save: entries, person, learned word and photos in one go; a second tap saves nothing; undo', async () => {
  const { look, ...x } = await reviewOf('b1', 'I spent 500 on lunch. I paid 900 to the zorper. I lent Hamza 300.');
  let r = confirmPerson(x.r, 'Hamza');
  r = editCard(r, r.cards[1]!.id, { categoryId: 'cloth' });
  await attachments.addMany(db, [photo('ph1')], { draftBatchId: 'b1', draftEntryId: r.cards[0]!.id }, 5);
  await attachments.addMany(db, [photo('ph2')], { draftBatchId: 'b1', draftEntryId: 'deleted-card' }, 6);
  expect(await photoCounts(db, 'b1')).toEqual(new Map([[r.cards[0]!.id, 1], ['deleted-card', 1]]));
  const first = await confirmSave(db, 'b1', r, look, false, makeId, 9000);
  expect(first).toEqual({ saved: 3, unlinkedPhotos: 1 });
  expect(await confirmSave(db, 'b1', r, look, false, makeId, 9001)).toEqual({ saved: 3, unlinkedPhotos: 1 });
  const rows = (await transactions.list(db, { batchId: 'b1' }, null, 50)).rows;
  expect(rows.map((t) => [t.amountMinor, t.categoryName, t.personName, t.receiptCount, t.origin]).sort()).toEqual([[30000, null, 'Hamza', 0, 'voice'], [50000, 'Food', null, 1, 'voice'], [90000, 'Clothing', null, 0, 'voice']].sort());
  expect((await people.refs(db)).filter((p) => p.name === 'Hamza')).toHaveLength(1);
  expect(await learned.refs(db)).toEqual([{ term: 'zorper', kind: 'category', targetId: 'cloth' }]);
  expect(await batches.get(db, 'b1')).toMatchObject({ status: 'saved', draftJson: null });
  expect(await batches.undoBatch(db, 'b1', 9500)).toBe(3);
  expect((await transactions.list(db, { batchId: 'b1' }, null, 50)).rows).toEqual([]);
});
test('an unfinished review writes nothing', async () => {
  const { r, look } = await reviewOf('b1', 'I lent Hamza 300.');
  await expect(confirmSave(db, 'b1', r, look, false, makeId, 9)).rejects.toThrow('[REVIEW_INCOMPLETE]');
  expect((await batches.get(db, 'b1'))!.status).toBe('draft');
  expect((await people.refs(db))).toHaveLength(1);
});
test('a database error rolls everything back and the draft is still there', async () => {
  const { r, look } = await reviewOf('b1', 'I spent 500 on lunch. I lent Hamza 300.');
  const bad = editCard(confirmPerson(r, 'Hamza'), r.cards[0]!.id, { date: '2026-02-30' });
  await expect(confirmSave(db, 'b1', bad, look, false, makeId, 9)).rejects.toThrow('[DB_INVALID]');
  expect(await people.refs(db)).toHaveLength(1);
  expect((await batches.get(db, 'b1'))!.status).toBe('draft');
});
test('autosaved edits come back', async () => {
  const { r } = await reviewOf('b1', 'I spent 500 on lunch.');
  await autosave(db, 'b1', editCard({ ...r }, r.cards[0]!.id, { note: 'mine' }), true, 7000);
  expect((await needDraft(db, 'b1')).draft).toMatchObject({ stage: 'text', cut: true, review: { cards: [{ edits: { note: 'mine' } }] } });
});
test('repeats in the ledger are found, also with the same kind and person only', async () => {
  const { r, look } = await reviewOf('b1', 'I spent 500 on lunch. I lent Ali 300.');
  await transactions.insertMany(db, [tx('old', { amountMinor: 50000, categoryId: 'food', date: TODAY }), tx('in', { amountMinor: 30000, date: TODAY })], 1);
  const hits = await findRepeats(db, r, look);
  expect([...hits].map(([id, t]) => [id, t.id])).toEqual([[r.cards[0]!.id, 'old']]);
});
test('discard removes row, sound and photos; or keeps the photos; twice is fine', async () => {
  const gone: string[] = [], o = { deleteAudio: (p: string) => { gone.push(p); return true; }, deletePhotos: (p: readonly string[]) => { gone.push(...p); return []; } };
  await beginDraft(db, 'b1', 1);
  await attachments.addMany(db, [photo('ph1')], { draftBatchId: 'b1', draftEntryId: 'c' }, 5);
  await discardDraft(db, 'b1', 'delete', o);
  expect(gone.sort()).toEqual(['receipts/ph1.jpg', 'receipts/ph1_t.jpg', 'recordings/b1.vla']);
  await discardDraft(db, 'b1', 'delete', o);
  await beginDraft(db, 'b2', 1);
  await attachments.addMany(db, [photo('ph2')], { draftBatchId: 'b2', draftEntryId: 'c' }, 5);
  await discardDraft(db, 'b2', 'keep', o);
  expect((await attachments.listStandalone(db, null, 10)).rows.map((a) => a.id)).toEqual(['ph2']);
});
describe('clean-up', () => {
  const clean = (o: Partial<CleanOps>): CleanOps => ({ ...noOps, audioSize: () => 9999, listAudio: () => [], dropReplays: () => undefined, now: () => 100 * DAY, activeId: () => null, ...o });
  test('expired sound goes, the text stays; a file that cannot be deleted is tried next time and never loops', async () => {
    await reviewOf('b1', 'I spent 500 on lunch.');
    await reviewOf('b2', 'I spent 600 on lunch.');
    expect(await cleanUp(db, clean({ deleteAudio: (p) => p.includes('b1') }))).toMatchObject({ expired: 1 });
    expect(await batches.get(db, 'b1')).toMatchObject({ audioPath: null, transcript: 'I spent 500 on lunch.' });
    expect((await batches.get(db, 'b2'))!.audioPath).not.toBeNull();
    expect(await cleanUp(db, clean({}))).toMatchObject({ expired: 1 });
    expect(await cleanUp(db, clean({ now: () => 0 }))).toMatchObject({ expired: 0 });
  });
  test('a recording that is not text yet never expires; one without any sound goes, unless it is being recorded now', async () => {
    await beginDraft(db, 'full', 1); await beginDraft(db, 'empty', 2); await beginDraft(db, 'none', 3); await beginDraft(db, 'active', 4);
    const r = await cleanUp(db, clean({ audioSize: (p) => (p.includes('full') ? 9999 : p.includes('none') ? null : 4), activeId: () => 'active' }));
    expect(r).toEqual({ expired: 0, empty: 2, orphans: 0 });
    expect((await listDrafts(db, null)).drafts.map((b) => b.id)).toEqual(['active', 'full']);
  });
  test('files no row uses go after a day', async () => {
    await beginDraft(db, 'b1', 1);
    const deleted: string[] = [], now = 100 * DAY;
    const r = await cleanUp(db, clean({ deleteAudio: (p) => { deleted.push(p); return true; }, listAudio: () => [
      { path: 'recordings/b1.vla', modifiedAt: 0 }, { path: 'recordings/x.vla', modifiedAt: 0 }, { path: 'recordings/y.vla', modifiedAt: now - 1000 }, { path: 'recordings/z.vla', modifiedAt: null }] }));
    expect(r.orphans).toBe(1);
    expect(deleted).toEqual(['recordings/x.vla']);
  });
});
test('AES-GCM wrapper: round trip, and any change is refused', async () => {
  const aead = makeAead(crypto as never, randomBytes(32)), plain = randomBytes(70000);
  const file = Uint8Array.from(Buffer.concat([MAGIC, sealFrame(aead, 'a', 0, randomBytes(12), plain)]));
  expect((await openAll(aead, 'a', file)).plain).toEqual(Uint8Array.from(plain));
  file[file.length - 1]! ^= 1;
  await expect(openAll(aead, 'a', file)).rejects.toThrow('[AUDIO_KEY]');
});

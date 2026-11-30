import * as batches from '@/db/queries/batches';
import * as attachments from '@/db/queries/attachments';
import * as categories from '@/db/queries/categories';
import { amountStats } from '@/db/queries/insights';
import * as learned from '@/db/queries/learned';
import * as people from '@/db/queries/people';
import * as tx from '@/db/queries/transactions';
import { allPages, type SqlDb } from '@/db/sqldb';
import { PARSER_VERSION } from '@/features/parser';
import { LibError } from '@/lib/currency';
import type { AmountStats, ParserContext } from '@/types/parser';
import { buildPrompt } from './prompt';
import { buildSave, duplicateKeys, packDraft, unpackDraft, type Draft, type Look, type Review } from './review';
import { audioPathFor, isEmptyRecording } from './sealed';
import { cleanTranscript } from './transcript';

/** Database side of a recording. Phone services come in as functions, so all of this runs in tests. */
const DAY = 86_400_000;

export async function beginDraft(db: SqlDb, id: string, now: number): Promise<void> {
  // No expiry yet: until it is text, the sound is the only copy.
  await batches.createDraft(db, { id, transcript: '', audioPath: audioPathFor(id), audioExpiresAt: null, parserVersion: PARSER_VERSION, draftJson: packDraft({ stage: 'audio', cut: false, review: null }) }, now);
}
export interface FileOps { deleteAudio(path: string): boolean; /** Returns what could not be deleted. */ deletePhotos(paths: readonly string[]): string[] }
/** Row first, files after: a file left behind is removed by the next clean-up, a row without its file would be broken. */
export async function discardDraft(db: SqlDb, id: string, photos: 'delete' | 'keep', ops: FileOps): Promise<void> {
  const b = await batches.get(db, id);
  if (!b) return; // already gone
  const { files } = await batches.discardDraft(db, id, photos);
  if (b.audioPath !== null) ops.deleteAudio(b.audioPath);
  ops.deletePhotos(files.filter((f) => f !== b.audioPath));
}
export async function needDraft(db: SqlDb, id: string): Promise<{ batch: batches.Batch; draft: Draft & { unreadable: boolean } }> {
  const batch = await batches.get(db, id);
  if (!batch) throw new LibError('BATCH_NOT_FOUND', 'This recording no longer exists.');
  if (batch.status !== 'draft') throw new LibError('BATCH_NOT_DRAFT', `This recording is already ${batch.status}.`);
  return { batch, draft: unpackDraft(batch.draftJson, batch.transcript) };
}

// ---------- What the parser and Whisper need to know ----------

export interface Known { ctx: ParserContext; look: Look; categories: categories.Category[] }
export async function loadKnown(db: SqlDb, today: string, baseCurrency: string): Promise<Known> {
  const [cats, refs, persons, terms, stats] = await Promise.all([
    allPages((after: categories.CategoryCursor | null) => categories.list(db, { includeArchived: false }, after, 200)), categories.refs(db), people.refs(db), learned.refs(db), amountStats(db),
  ]);
  return {
    ctx: { today, baseCurrency, categories: refs, people: persons, learned: terms, amountStats: stats }, categories: cats,
    look: { categories: new Map(refs.map((c) => [c.id, c])), people: new Map(persons.map((p) => [p.id, p])) },
  };
}
/** Used most first; other currencies from what was saved before. */
export function usage(stats: Readonly<Record<string, AmountStats>>, base: string): { categories: string[]; currencies: string[] } {
  const cat = new Map<string, number>(), cur = new Map<string, number>();
  for (const [key, s] of Object.entries(stats)) {
    const at = key.lastIndexOf(':'), c = key.slice(0, at), m = key.slice(at + 1);
    cat.set(c, (cat.get(c) ?? 0) + s.count);
    if (m !== base) cur.set(m, (cur.get(m) ?? 0) + s.count);
  }
  const top = (x: Map<string, number>) => [...x].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k);
  return { categories: top(cat), currencies: top(cur) };
}
export async function loadPrompt(db: SqlDb, baseCurrency: string): Promise<string> {
  const { ctx } = await loadKnown(db, '2000-01-01', baseCurrency), use = usage(ctx.amountStats, baseCurrency);
  const recent = await tx.list(db, { types: ['loan_given', 'loan_taken', 'repayment_in', 'repayment_out'] }, null, 200);
  const byId = new Map(ctx.categories.map((c) => [c.id, c.name]));
  return buildPrompt({
    baseCurrency, otherCurrencies: use.currencies,
    categories: [...use.categories.flatMap((id) => byId.get(id) ?? []), ...ctx.categories.map((c) => c.name)],
    people: [...recent.rows.flatMap((r) => r.personName ?? []), ...ctx.people.map((p) => p.name)],
  });
}

// ---------- Sound to text ----------

export interface TextOps { readAudio(path: string): Promise<Int16Array>; transcribe(key: string, pcm: Int16Array, prompt: string, onProgress: (p: number) => void): Promise<string[]>; now(): number; retentionDays: number; baseCurrency: string }
/** The text is in the database before this resolves. Doing it again after a kill is safe. Returns the text; '' = no words heard. */
export async function toText(db: SqlDb, id: string, ops: TextOps, onProgress: (p: number) => void): Promise<string> {
  const { batch, draft } = await needDraft(db, id);
  if (draft.stage === 'text') return batch.transcript;
  if (batch.audioPath === null) throw new LibError('AUDIO_GONE', 'The sound of this recording is no longer on this phone.');
  const prompt = await loadPrompt(db, ops.baseCurrency);
  const { text, cut } = cleanTranscript(await ops.transcribe(id, await ops.readAudio(batch.audioPath), prompt, onProgress));
  const now = ops.now();
  await batches.updateDraft(db, id, { transcript: text, audioExpiresAt: now + ops.retentionDays * DAY, parserVersion: PARSER_VERSION, draftJson: packDraft({ stage: 'text', cut, review: null }) }, now);
  return text;
}
/** "I will type it": the sound stays, the text starts empty. */
export async function skipText(db: SqlDb, id: string, now: number, retentionDays: number): Promise<void> {
  const { batch, draft } = await needDraft(db, id);
  if (draft.stage === 'text') return;
  await batches.updateDraft(db, id, { transcript: '', ...(batch.audioPath === null ? {} : { audioExpiresAt: now + retentionDays * DAY }), draftJson: packDraft({ stage: 'text', cut: false, review: null }) }, now);
}

// ---------- Review ----------

export const autosave = (db: SqlDb, id: string, r: Review, cut: boolean, now: number): Promise<void> =>
  batches.updateDraft(db, id, { transcript: r.transcript, parserVersion: PARSER_VERSION, draftJson: packDraft({ stage: 'text', cut, review: r }) }, now);

export type Repeat = tx.Tx;
/** Cards that look like an entry already in the ledger. */
export async function findRepeats(db: SqlDb, r: Review, look: Look): Promise<Map<string, Repeat>> {
  const out = new Map<string, Repeat>();
  for (const { id, key } of duplicateKeys(r, look)) {
    const [hit] = await tx.findDuplicates(db, key);
    if (hit) out.set(id, hit);
  }
  return out;
}
export async function photoCounts(db: SqlDb, batchId: string): Promise<Map<string, number>> {
  const rows = await allPages((after: attachments.AttachmentCursor | null) => attachments.forDraft(db, batchId, after, 200)), out = new Map<string, number>();
  for (const a of rows) if (a.draftEntryId !== null) out.set(a.draftEntryId, (out.get(a.draftEntryId) ?? 0) + 1);
  return out;
}
/** One transaction in the database. Tapping twice, or again after a lost answer, saves nothing twice. */
export async function confirmSave(db: SqlDb, id: string, r: Review, look: Look, cut: boolean, makeId: () => string, now: number): Promise<{ saved: number; unlinkedPhotos: number }> {
  const save = buildSave(id, r, look, makeId), b = await batches.get(db, id);
  if (b?.status === 'draft') await autosave(db, id, r, cut, now);
  const { inserted, alreadySaved, unlinkedPhotos } = await batches.saveBatch(db, save, now);
  return { saved: alreadySaved ? save.entries.length : inserted, unlinkedPhotos };
}

// ---------- Home card and clean-up ----------

export async function listDrafts(db: SqlDb, activeId: string | null): Promise<{ drafts: batches.Batch[]; more: boolean }> {
  const page = await batches.list(db, 'draft', null, 6);
  const drafts = page.rows.filter((b) => b.id !== activeId);
  return { drafts: drafts.slice(0, 5), more: drafts.length > 5 || page.next !== null };
}
export interface CleanOps extends FileOps { audioSize(path: string): number | null; listAudio(): { path: string; modifiedAt: number | null }[]; dropReplays(): void; now(): number; activeId(): string | null }
/**
 * Once per launch: expired sound goes (the text stays), recordings killed before any sound was stored go, and files no row uses
 * (older than a day) go. One bad file never stops the rest. Returns whether anything in the database changed.
 */
export async function cleanUp(db: SqlDb, ops: CleanOps): Promise<{ expired: number; empty: number; orphans: number }> {
  const done = { expired: 0, empty: 0, orphans: 0 };
  ops.dropReplays();
  for (;;) {
    const due = await batches.expiredAudio(db, ops.now(), 100), gone = due.filter((d) => ops.deleteAudio(d.audioPath)).map((d) => d.id);
    if (gone.length === 0) break;
    done.expired += await batches.markAudioDeleted(db, gone, ops.now());
    if (gone.length < due.length) break; // the rest is tried at the next launch
  }
  const drafts = await allPages((after: batches.BatchCursor | null) => batches.list(db, 'draft', after, 200));
  for (const b of drafts) {
    if (b.id === ops.activeId() || b.audioPath === null || unpackDraft(b.draftJson, b.transcript).stage !== 'audio') continue;
    const size = ops.audioSize(b.audioPath);
    if (size !== null && !isEmptyRecording(size)) continue;
    await discardDraft(db, b.id, 'keep', ops);
    done.empty++;
  }
  for (const f of ops.listAudio()) {
    if (f.modifiedAt === null || ops.now() - f.modifiedAt < DAY) continue;
    const id = /([^/]+)\.vla$/.exec(f.path)?.[1];
    const row = id === undefined ? undefined : await batches.get(db, id);
    if (id !== ops.activeId() && (row === undefined || row.audioPath !== f.path) && ops.deleteAudio(f.path)) done.orphans++;
  }
  return done;
}

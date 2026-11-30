import { LibError } from '@/lib/currency';
import type { voiceBatches } from '../schema';
import { idList, pageLimit, toPage, type Page, type SqlDb } from '../sqldb';
import { type NewBatch, type NewLearned, type NewPerson, type NewTx, valid, zBatch, zStamp } from '../validate';
import { linkDraft } from './attachments';
import { upsert as learn } from './learned';
import { create as createPerson } from './people';
import { checkSameBatch, insertRows, unusedFiles } from './transactions';

export type Batch = typeof voiceBatches.$inferSelect;
export type BatchStatus = Batch['status'];
export interface BatchCursor { createdAt: number; id: string }
const COLS = `id, transcript, audio_path as audioPath, audio_expires_at as audioExpiresAt, audio_deleted_at as audioDeletedAt,
  parser_version as parserVersion, status, draft_json as draftJson, created_at as createdAt, updated_at as updatedAt`;

export async function get(db: SqlDb, id: string): Promise<Batch | undefined> {
  return (await db.all<Batch>(`select ${COLS} from voice_batches where id = ?`, [id]))[0];
}
async function need(t: SqlDb, id: string): Promise<Batch> {
  const b = await get(t, id);
  if (!b) throw new LibError('BATCH_NOT_FOUND', 'This recording no longer exists.');
  return b;
}
/** Newest first. */
export async function list(db: SqlDb, status: BatchStatus, after: BatchCursor | null, limit: number): Promise<Page<Batch, BatchCursor>> {
  const rows = await db.all<Batch>(`select ${COLS} from voice_batches where status = ? and (? = 0 or (created_at, id) < (?, ?)) order by created_at desc, id desc limit ?`,
    [status, after ? 1 : 0, after?.createdAt ?? null, after?.id ?? null, pageLimit(limit) + 1]);
  return toPage(rows, limit, (b) => ({ createdAt: b.createdAt, id: b.id }));
}
/** The same recording again changes nothing; returns false then. Its id on a different recording is an error. */
export async function createDraft(db: SqlDb, input: NewBatch & { draftJson: string | null }, now: number): Promise<boolean> {
  const { draftJson, ...rest } = input;
  const b = valid(zBatch, rest, 'Recording');
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const { changes } = await t.run(`insert into voice_batches (id, transcript, audio_path, audio_expires_at, audio_deleted_at, parser_version, status, draft_json, created_at, updated_at)
      values (?,?,?,?,null,?,'draft',?,?,?) on conflict(id) do nothing`, [b.id, b.transcript, b.audioPath, b.audioExpiresAt, b.parserVersion, draftJson, now, now]);
    if (changes === 0) await checkSameBatch(t, b);
    return changes === 1;
  });
}
export async function updateDraft(db: SqlDb, id: string, patch: Partial<Omit<NewBatch, 'id'>> & { draftJson?: string | null }, now: number): Promise<void> {
  valid(zStamp, now, 'now');
  await db.tx(async (t) => {
    const old = await need(t, id);
    if (old.status !== 'draft') throw new LibError('BATCH_NOT_DRAFT', `This recording is already ${old.status}.`);
    const { draftJson = old.draftJson, ...p } = patch;
    const b = valid(zBatch, { id, transcript: old.transcript, audioPath: old.audioPath, audioExpiresAt: old.audioExpiresAt, parserVersion: old.parserVersion, ...p }, 'Recording');
    await t.run('update voice_batches set transcript=?, audio_path=?, audio_expires_at=?, parser_version=?, draft_json=?, updated_at=? where id=?',
      [b.transcript, b.audioPath, b.audioExpiresAt, b.parserVersion, draftJson, now, id]);
  });
}
/** photos: 'delete' removes them, 'keep' turns them into standalone receipts. Delete the returned files after this resolves. */
export async function discardDraft(db: SqlDb, id: string, photos: 'delete' | 'keep'): Promise<{ files: string[] }> {
  return db.tx(async (t) => {
    const b = await need(t, id);
    if (b.status !== 'draft') throw new LibError('BATCH_NOT_DRAFT', `This recording is already ${b.status}.`);
    let paths: string[] = [];
    if (photos === 'delete') {
      const rows = await t.all<{ f: string; th: string }>('select file_path as f, thumb_path as th from attachments where draft_batch_id = ?', [id]);
      await t.run('delete from attachments where draft_batch_id = ?', [id]);
      paths = await unusedFiles(t, rows.flatMap((r) => [r.f, r.th]));
    } else await t.run('update attachments set draft_batch_id = null, draft_entry_id = null where draft_batch_id = ?', [id]);
    await t.run('delete from voice_batches where id = ?', [id]);
    return { files: b.audioPath === null ? paths : [...paths, b.audioPath] };
  });
}

export interface BatchSave { batchId: string; entries: readonly { tx: NewTx; draftEntryId: string | null }[]; people: readonly NewPerson[]; learned: readonly NewLearned[] }
/** Confirm & Save All: people, entries, photo links and learned words in one transaction. A second tap inserts nothing. */
export async function saveBatch(db: SqlDb, s: BatchSave, now: number): Promise<{ inserted: number; alreadySaved: boolean; unlinkedPhotos: number }> {
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const b = await need(t, s.batchId);
    const left = async () => (await t.all<{ n: number }>('select count(*) as n from attachments where draft_batch_id = ? and deleted_at is null', [b.id]))[0]?.n ?? 0;
    if (b.status === 'saved') return { inserted: 0, alreadySaved: true, unlinkedPhotos: await left() };
    if (b.status === 'undone') throw new LibError('BATCH_UNDONE', 'This recording was saved and undone. Use Redo.');
    if (s.entries.length === 0) throw new LibError('BATCH_EMPTY', 'There is nothing to save.');
    if (s.entries.some((e) => e.tx.batchId !== b.id)) throw new LibError('BATCH_MISMATCH', 'Every entry must carry the id of its recording.');
    for (const p of s.people) await createPerson(t, p, now);
    const { inserted } = await insertRows(t, s.entries.map((e) => e.tx), now);
    for (const e of s.entries) if (e.draftEntryId !== null) await linkDraft(t, b.id, e.draftEntryId, e.tx.id);
    for (const l of s.learned) await learn(t, l, now);
    await t.run("update voice_batches set status = 'saved', draft_json = null, updated_at = ? where id = ?", [now, b.id]);
    return { inserted, alreadySaved: false, unlinkedPhotos: await left() };
  });
}
/** Trashes the batch's live entries. The undo time is kept on the batch so redo brings back only these, not ones deleted earlier. */
export async function undoBatch(db: SqlDb, id: string, now: number): Promise<number> {
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const b = await need(t, id);
    if (b.status === 'undone') return 0;
    if (b.status === 'draft') throw new LibError('BATCH_NOT_SAVED', 'This recording was not saved yet.');
    const [last] = await t.all<{ at: number | null }>('select max(deleted_at) as at from transactions where batch_id = ?', [id]);
    const at = Math.max(now, (last?.at ?? -1) + 1); // never equal to an earlier deletion
    const { changes } = await t.run('update transactions set deleted_at = ?, updated_at = ? where batch_id = ? and deleted_at is null', [at, at, id]);
    await t.run("update voice_batches set status = 'undone', updated_at = ? where id = ?", [at, id]);
    return changes;
  });
}
export async function redoBatch(db: SqlDb, id: string, now: number): Promise<number> {
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const b = await need(t, id);
    if (b.status !== 'undone') throw new LibError('BATCH_NOT_UNDONE', `This recording is ${b.status}.`);
    const { changes } = await t.run('update transactions set deleted_at = null, updated_at = ? where batch_id = ? and deleted_at = ?', [now, id, b.updatedAt]);
    await t.run("update voice_batches set status = 'saved', updated_at = ? where id = ?", [now, id]);
    return changes;
  });
}
export interface ExpiredAudio { id: string; audioPath: string }
/** Recordings whose audio is due for deletion; the transcript stays. Call again until empty. */
export async function expiredAudio(db: SqlDb, now: number, limit: number): Promise<ExpiredAudio[]> {
  return db.all<ExpiredAudio>('select id, audio_path as audioPath from voice_batches where audio_path is not null and audio_deleted_at is null and audio_expires_at <= ? order by audio_expires_at, id limit ?',
    [valid(zStamp, now, 'now'), pageLimit(limit)]);
}
/** After the files are gone. Leaves updated_at alone: redo relies on it. */
export async function markAudioDeleted(db: SqlDb, ids: readonly string[], now: number): Promise<number> {
  return (await db.run('update voice_batches set audio_deleted_at = ?, audio_path = null where audio_deleted_at is null and id in (select value from json_each(?))', [valid(zStamp, now, 'now'), idList(ids)])).changes;
}

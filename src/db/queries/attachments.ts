import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import type { attachments } from '../schema';
import { idList, pageLimit, toPage, type Page, type SqlDb } from '../sqldb';
import { type NewAttachment, valid, zAttachment, zId, zStamp } from '../validate';
import { unusedFiles } from './transactions';

export type Attachment = typeof attachments.$inferSelect;
export type AttachmentTarget = { transactionId: string } | { draftBatchId: string; draftEntryId: string } | 'standalone';
export interface AttachmentCursor { createdAt: number; id: string }
const COLS = `a.id, a.transaction_id as transactionId, a.draft_batch_id as draftBatchId, a.draft_entry_id as draftEntryId, a.file_path as filePath,
  a.thumb_path as thumbPath, a.mime, a.size_bytes as sizeBytes, a.sha256, a.deleted_at as deletedAt, a.created_at as createdAt`;
const cursor = (a: Attachment): AttachmentCursor => ({ createdAt: a.createdAt, id: a.id });

/** Call after the change: throwing rolls it back. */
async function checkRoom(t: SqlDb, transactionId: string | null, draft: { batch: string; entry: string } | null): Promise<void> {
  const [c] = transactionId !== null
    ? await t.all<{ n: number }>('select count(*) as n from attachments where transaction_id = ? and deleted_at is null', [transactionId])
    : await t.all<{ n: number }>('select count(*) as n from attachments where draft_batch_id = ? and draft_entry_id = ? and deleted_at is null', [draft?.batch ?? null, draft?.entry ?? null]);
  if ((c?.n ?? 0) > LIMITS.attachmentsPerEntry) throw new LibError('ATTACH_LIMIT', `An entry can have at most ${LIMITS.attachmentsPerEntry} photos.`);
}
async function checkLiveTx(t: SqlDb, id: string): Promise<void> {
  const rows = await t.all('select 1 from transactions where id = ? and deleted_at is null', [id]);
  if (rows.length === 0) throw new LibError('TX_NOT_FOUND', 'This entry no longer exists or is in Trash.');
}
/** All or none. Files must already be written. The same id again changes nothing. */
export async function addMany(db: SqlDb, items: readonly NewAttachment[], target: AttachmentTarget, now: number): Promise<number> {
  const list = items.map((i, n) => valid(zAttachment, i, `Photo ${n + 1}`));
  valid(zStamp, now, 'now');
  const txId = target !== 'standalone' && 'transactionId' in target ? target.transactionId : null;
  const draft = target !== 'standalone' && 'draftBatchId' in target ? { batch: target.draftBatchId, entry: target.draftEntryId } : null;
  if (draft) { valid(zId, draft.batch, 'Recording id'); valid(zId, draft.entry, 'Draft entry id'); }
  return db.tx(async (t) => {
    if (txId !== null) await checkLiveTx(t, txId);
    let added = 0;
    for (const [i, a] of list.entries()) {
      const { changes } = await t.run(`insert into attachments (id, transaction_id, draft_batch_id, draft_entry_id, file_path, thumb_path, mime, size_bytes, sha256, deleted_at, created_at)
        values (?,?,?,?,?,?,?,?,?,null,?) on conflict(id) do nothing`,
      [a.id, txId, draft?.batch ?? null, draft?.entry ?? null, a.filePath, a.thumbPath, a.mime, a.sizeBytes, a.sha256, now + i]);
      if (changes === 0) {
        const [old] = await t.all<{ at: number | null }>('select deleted_at as at from attachments where id = ? and sha256 = ? and transaction_id is ? and draft_batch_id is ? and draft_entry_id is ?',
          [a.id, a.sha256, txId, draft?.batch ?? null, draft?.entry ?? null]);
        if (!old) throw new LibError('ATTACH_ID_CONFLICT', `Photo ${i + 1} was already saved somewhere else.`);
        if (old.at !== null) throw new LibError('ATTACH_IN_TRASH', `Photo ${i + 1} was already saved and is now in Trash. Restore it there.`);
      }
      added += changes;
    }
    if (txId !== null || draft) await checkRoom(t, txId, draft);
    return added;
  });
}
/** Links standalone receipts (or photos left over from a finished draft) to an entry. Already linked ones and photos of an open draft are refused. */
export async function link(db: SqlDb, ids: readonly string[], transactionId: string): Promise<number> {
  const unique = [...new Set(ids)];
  return db.tx(async (t) => {
    await checkLiveTx(t, transactionId);
    const { changes } = await t.run(`update attachments set transaction_id = ?, draft_batch_id = null, draft_entry_id = null
      where deleted_at is null and (transaction_id is null or transaction_id = ?)
      and not exists (select 1 from voice_batches b where b.id = attachments.draft_batch_id and b.status = 'draft') and id in (select value from json_each(?))`, [transactionId, transactionId, idList(unique)]);
    if (changes !== unique.length) throw new LibError('ATTACH_NOT_FREE', 'A photo is missing, in Trash, part of an unsaved recording or already linked to another entry.');
    await checkRoom(t, transactionId, null);
    return changes;
  });
}
/** Runs inside the batch save: photos of one draft entry become photos of the saved entry. */
export async function linkDraft(t: SqlDb, draftBatchId: string, draftEntryId: string, transactionId: string): Promise<number> {
  const { changes } = await t.run('update attachments set transaction_id = ?, draft_batch_id = null, draft_entry_id = null where draft_batch_id = ? and draft_entry_id = ?',
    [transactionId, draftBatchId, draftEntryId]);
  if (changes > 0) await checkRoom(t, transactionId, null);
  return changes;
}
export async function forTransaction(db: SqlDb, transactionId: string): Promise<Attachment[]> {
  return db.all<Attachment>(`select ${COLS} from attachments a where a.transaction_id = ? and a.deleted_at is null order by a.created_at, a.id limit ?`, [transactionId, LIMITS.attachmentsPerEntry]);
}
export async function forDraft(db: SqlDb, batchId: string, after: AttachmentCursor | null, limit: number): Promise<Page<Attachment, AttachmentCursor>> {
  const rows = await db.all<Attachment>(`select ${COLS} from attachments a where a.draft_batch_id = ? and a.deleted_at is null and (? = 0 or (a.created_at, a.id) > (?, ?))
    order by a.created_at, a.id limit ?`, [batchId, after ? 1 : 0, after?.createdAt ?? null, after?.id ?? null, pageLimit(limit) + 1]);
  return toPage(rows, limit, cursor);
}
/** Receipts without an entry, newest first. Includes photos whose draft is finished, so none is ever lost from view. */
export async function listStandalone(db: SqlDb, after: AttachmentCursor | null, limit: number): Promise<Page<Attachment, AttachmentCursor>> {
  const rows = await db.all<Attachment>(`select ${COLS} from attachments a left join voice_batches b on b.id = a.draft_batch_id
    where a.transaction_id is null and +a.deleted_at is null and (b.id is null or b.status <> 'draft') and (? = 0 or (a.created_at, a.id) < (?, ?))
    order by a.created_at desc, a.id desc limit ?`, [after ? 1 : 0, after?.createdAt ?? null, after?.id ?? null, pageLimit(limit) + 1]);
  return toPage(rows, limit, cursor);
}
export async function softDelete(db: SqlDb, ids: readonly string[], now: number): Promise<number> {
  valid(zStamp, now, 'now');
  return (await db.run('update attachments set deleted_at = ? where deleted_at is null and id in (select value from json_each(?))', [now, idList(ids)])).changes;
}
export async function restore(db: SqlDb, ids: readonly string[]): Promise<number> {
  return db.tx(async (t) => {
    const { changes } = await t.run('update attachments set deleted_at = null where deleted_at is not null and id in (select value from json_each(?))', [idList(ids)]);
    const targets = await t.all<{ tx: string | null; batch: string | null; entry: string | null }>(`select distinct transaction_id as tx, draft_batch_id as batch, draft_entry_id as entry
      from attachments where (transaction_id is not null or draft_batch_id is not null) and id in (select value from json_each(?))`, [idList(ids)]);
    for (const { tx, batch, entry } of targets) await checkRoom(t, tx, batch !== null && entry !== null ? { batch, entry } : null);
    return changes;
  });
}
/** Permanent, only from Trash. Delete the returned files after this resolves. */
export async function purge(db: SqlDb, ids: readonly string[]): Promise<{ purged: number; files: string[] }> {
  return db.tx(async (t) => {
    const rows = await t.all<{ f: string; th: string }>('select file_path as f, thumb_path as th from attachments where deleted_at is not null and id in (select value from json_each(?))', [idList(ids)]);
    const { changes } = await t.run('delete from attachments where deleted_at is not null and id in (select value from json_each(?))', [idList(ids)]);
    return { purged: changes, files: await unusedFiles(t, rows.flatMap((r) => [r.f, r.th])) };
  });
}
/** Every stored row (Trash included) by id: for backup and for finding files no row uses. */
export async function listAll(db: SqlDb, afterId: string | null, limit: number): Promise<Page<Attachment, string>> {
  const rows = await db.all<Attachment>(`select ${COLS} from attachments a where (? is null or a.id > ?) order by a.id limit ?`, [afterId, afterId, pageLimit(limit) + 1]);
  return toPage(rows, limit, (r) => r.id);
}

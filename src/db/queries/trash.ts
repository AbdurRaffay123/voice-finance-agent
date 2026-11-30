import { pageLimit, toPage, type Page, type SqlDb } from '../sqldb';
import { valid, zStamp } from '../validate';
import { type Attachment, purge as purgeAttachments } from './attachments';
import { purge as purgeTx, TX_JOINS, TX_VIEW, type TxListRow } from './transactions';

export interface TrashCursor { deletedAt: number; id: string }
type Trashed<T> = T & { deletedAt: number };
const cursor = (r: { deletedAt: number; id: string }): TrashCursor => ({ deletedAt: r.deletedAt, id: r.id });
const args = (after: TrashCursor | null, limit: number) => [after ? 1 : 0, after?.deletedAt ?? null, after?.id ?? null, pageLimit(limit) + 1];

/** Newest deletion first. Restore with transactions.restore. */
export async function listTransactions(db: SqlDb, after: TrashCursor | null, limit: number): Promise<Page<Trashed<TxListRow>, TrashCursor>> {
  const rows = await db.all<Trashed<TxListRow>>(`select ${TX_VIEW} from (select * from transactions t where t.deleted_at is not null and (? = 0 or (t.deleted_at, t.id) < (?, ?))
    order by t.deleted_at desc, t.id desc limit ?) t ${TX_JOINS} order by t.deleted_at desc, t.id desc`, args(after, limit));
  return toPage(rows, limit, cursor);
}
/** Photos deleted on their own; photos of a trashed entry are listed with that entry. */
export async function listAttachments(db: SqlDb, after: TrashCursor | null, limit: number): Promise<Page<Trashed<Attachment>, TrashCursor>> {
  const rows = await db.all<Trashed<Attachment>>(`select id, transaction_id as transactionId, draft_batch_id as draftBatchId, draft_entry_id as draftEntryId, file_path as filePath,
      thumb_path as thumbPath, mime, size_bytes as sizeBytes, sha256, deleted_at as deletedAt, created_at as createdAt
    from attachments where deleted_at is not null and (? = 0 or (deleted_at, id) < (?, ?)) order by deleted_at desc, id desc limit ?`, args(after, limit));
  return toPage(rows, limit, cursor);
}
export async function counts(db: SqlDb): Promise<{ transactions: number; attachments: number }> {
  const [c] = await db.all<{ transactions: number; attachments: number }>(`select (select count(*) from transactions where deleted_at is not null) as transactions,
    (select count(*) from attachments where deleted_at is not null) as attachments`, []);
  return c!;
}
/** Permanently removes up to `limit` of each kind deleted at or before the given time. Repeat while `more` is true; delete the files after each call. */
export async function empty(db: SqlDb, deletedAtOrBefore: number, limit: number): Promise<{ transactions: number; attachments: number; files: string[]; more: boolean }> {
  const before = valid(zStamp, deletedAtOrBefore, 'Trash time'), n = pageLimit(limit);
  return db.tx(async (t) => {
    const ids = async (sql: string) => (await t.all<{ id: string }>(sql, [before, n])).map((r) => r.id);
    const txIds = await ids('select id from transactions where deleted_at <= ? order by deleted_at, id limit ?');
    const a = await purgeTx(t, txIds);
    const attIds = await ids('select id from attachments where deleted_at <= ? order by deleted_at, id limit ?');
    const b = await purgeAttachments(t, attIds);
    const files = [...new Set([...a.files, ...b.files])];
    return { transactions: a.purged, attachments: b.purged, files, more: txIds.length === n || attIds.length === n };
  });
}

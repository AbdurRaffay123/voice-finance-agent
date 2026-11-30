import * as attachments from '@/db/queries/attachments';
import * as trash from '@/db/queries/trash';
import * as tx from '@/db/queries/transactions';
import { PAGE_MAX, type SqlDb } from '@/db/sqldb';
import { entryCount } from './totals';

export type TrashKind = 'entries' | 'photos';
export const photoCount = (n: number): string => `${n} ${n === 1 ? 'photo' : 'photos'}`;
/** Removes the rows for good, then their files. `removeFiles` returns files that are still on the phone; they are tried again later. */
export async function purgeOne(db: SqlDb, kind: TrashKind, id: string, removeFiles: (paths: readonly string[]) => readonly string[]): Promise<{ purged: number; leftFiles: number }> {
  const r = await (kind === 'entries' ? tx.purge(db, [id]) : attachments.purge(db, [id]));
  return { purged: r.purged, leftFiles: removeFiles(r.files).length };
}
export interface Emptied { transactions: number; attachments: number; leftFiles: number }
/** Everything that was in Trash at `before`, in small steps, so a long run never blocks the app. Anything deleted later stays. */
export async function emptyTrash(db: SqlDb, before: number, removeFiles: (paths: readonly string[]) => readonly string[], onStep: () => void = () => undefined): Promise<Emptied> {
  const out: Emptied = { transactions: 0, attachments: 0, leftFiles: 0 };
  for (;;) {
    const r = await trash.empty(db, before, PAGE_MAX);
    out.transactions += r.transactions;
    out.attachments += r.attachments;
    out.leftFiles += removeFiles(r.files).length;
    onStep();
    if (!r.more) return out;
  }
}
/** "3 entries and 1 photo" */
export function trashWords(c: { transactions: number; attachments: number }): string {
  const parts = [c.transactions > 0 ? entryCount(c.transactions) : null, c.attachments > 0 ? photoCount(c.attachments) : null].filter(Boolean);
  return parts.length === 0 ? 'nothing' : parts.join(' and ');
}

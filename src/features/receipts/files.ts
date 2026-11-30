import { Directory, File, Paths } from 'expo-file-system';
import * as attachments from '@/db/queries/attachments';
import { allPages, type SqlDb } from '@/db/sqldb';
import { LibError } from '@/lib/currency';
import { isReceiptPath, orphans, RECEIPTS_DIR } from './paths';

export const receiptsDir = (): Directory => new Directory(Paths.document, RECEIPTS_DIR);
export function ensureReceiptsDir(): void {
  const dir = receiptsDir();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
}
/** The stored file. Throws for a path that is not a receipt. */
export function receiptFile(path: string): File {
  if (!isReceiptPath(path)) throw new LibError('RECEIPT_PATH', 'This photo has a path the app does not accept.');
  return new File(Paths.document, ...path.split('/'));
}
/** Address for <Image>. */
export const receiptUri = (path: string): string => receiptFile(path).uri;

/** The same, or null for a path the app does not accept. */
export function safeUri(path: string): string | null { try { return receiptUri(path); } catch { return null; } }

/** Call only after the DB has dropped the rows. Returns the paths that are still on disk; sweepOrphanFiles tries those again. */
export function deleteFiles(paths: readonly string[]): string[] {
  return paths.filter((p) => {
    try {
      const f = receiptFile(p);
      if (f.exists) f.delete();
      return f.exists;
    } catch { return true; }
  });
}
/** Removes files no row uses (a crash while adding, a delete that failed). Trash rows still count as used. Housekeeping: call it without awaiting a user action. */
export async function sweepOrphanFiles(db: SqlDb): Promise<number> {
  const dir = receiptsDir();
  if (!dir.exists) return 0;
  const files = dir.list().filter((f): f is File => f instanceof File).map((f) => ({ path: `${RECEIPTS_DIR}/${f.name}`, modifiedAt: f.lastModified ?? null }));
  if (files.length === 0) return 0;
  const rows = await allPages((after: string | null) => attachments.listAll(db, after, 200));
  const gone = orphans(files, new Set(rows.flatMap((r) => [r.filePath, r.thumbPath])), Date.now());
  return gone.length - deleteFiles(gone).length;
}
/** A copy the camera, gallery or resizer left in the cache. Never touches anything outside the cache. */
export function dropCacheFile(uri: string): void {
  try {
    if (!uri.startsWith(Paths.cache.uri)) return;
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch { /* the system clears the cache by itself */ }
}

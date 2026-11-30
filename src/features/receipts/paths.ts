import { LIMITS } from '@/lib/limits';

/** Folder under Paths.document. Rows store paths relative to Paths.document, so a restore or a new phone keeps them valid. */
export const RECEIPTS_DIR = 'receipts';
/** Longest side of the stored photo and of the grid thumbnail, in pixels. */
export const PHOTO_MAX = 2000;
export const THUMB_MAX = 360;
export const PHOTO_QUALITY = 0.8;
/** A file without a row is only removed after this long: photos being added now have no row yet. */
export const ORPHAN_AGE_MS = 24 * 3_600_000;

export const photoPath = (id: string): string => `${RECEIPTS_DIR}/${id}.jpg`;
export const thumbPath = (id: string): string => `${RECEIPTS_DIR}/${id}-thumb.jpg`;
/** Only plain file names directly inside the receipts folder. A damaged or foreign path must never reach delete(). */
export const isReceiptPath = (path: string): boolean => /^receipts\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(path) && !path.includes('..');

/** Files in the folder that no row uses and that are old enough. A file with an unknown age is kept. */
export function orphans(files: readonly { path: string; modifiedAt: number | null }[], used: ReadonlySet<string>, now: number): string[] {
  return files.filter((f) => isReceiptPath(f.path) && !used.has(f.path) && f.modifiedAt !== null && now - f.modifiedAt > ORPHAN_AGE_MS).map((f) => f.path);
}

/** How many more photos fit. */
export const roomFor = (existing: number): number => Math.max(0, LIMITS.attachmentsPerEntry - existing);

const photos = (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'}`;
export interface AddOutcome { added: number; failures: readonly string[]; /** Photos not taken because the entry is full. */ full: boolean }
/** What to tell the user, or null when nothing happened (they cancelled). */
export function addMessage(o: AddOutcome): { tone: 'success' | 'error' | 'info'; message: string } | null {
  const full = o.full ? ` An entry can have at most ${LIMITS.attachmentsPerEntry} photos.` : '';
  const [first] = o.failures;
  if (first !== undefined) {
    const lost = o.added > 0 ? `${photos(o.added)} added, ${o.failures.length} not added.` : `${photos(o.failures.length)} not added.`;
    return { tone: 'error', message: `${lost} ${first}${full}` };
  }
  if (o.added > 0) return { tone: 'success', message: `${photos(o.added)} added.${full}` };
  return o.full ? { tone: 'info', message: full.trim() } : null;
}
export const photoCount = photos;

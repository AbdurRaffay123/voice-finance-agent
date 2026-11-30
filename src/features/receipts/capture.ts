import * as DocumentPicker from 'expo-document-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { errorLine } from '@/components/errorInfo';
import * as attachments from '@/db/queries/attachments';
import { allPages, type SqlDb } from '@/db/sqldb';
import type { NewAttachment } from '@/db/validate';
import { makeId } from '@/features/app/ids';
import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import { notifyChanged } from '@/store/events';
import { deleteFiles, dropCacheFile, ensureReceiptsDir, receiptFile } from './files';
import { photoPath, PHOTO_MAX, PHOTO_QUALITY, roomFor, THUMB_MAX, thumbPath, type AddOutcome } from './paths';

/** camera: opens again after each photo until Back. gallery and files: pick several at once. */
export type PhotoSource = 'camera' | 'gallery' | 'files';
/** Photos on disk with no DB row yet. */
export interface PreparedPhotos extends AddOutcome { items: NewAttachment[] }
export interface AddPhotosResult extends AddOutcome { ids: string[] }

let busy = false;
/** The phone shows one camera or picker at a time; a second tap must not start another session. */
async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (busy) throw new LibError('PHOTO_BUSY', 'Photos are already being added. Finish that first.');
  busy = true;
  try { return await work(); } finally { busy = false; }
}

/** Smaller copy + thumbnail, both re-encoded (so location and camera data in the original are dropped), moved into the private folder. */
async function store(uri: string): Promise<NewAttachment> {
  const id = makeId(), full = photoPath(id), thumb = thumbPath(id);
  const temp: string[] = [];
  const release: { release: () => void }[] = [];
  const shrink = async (max: number): Promise<string> => {
    const ctx = ImageManipulator.manipulate(uri, { maxWidth: max, maxHeight: max });
    release.push(ctx);
    const image = await ctx.renderAsync();
    release.push(image);
    const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY });
    temp.push(out.uri);
    return out.uri;
  };
  try {
    ensureReceiptsDir();
    const big = await shrink(PHOTO_MAX), small = await shrink(THUMB_MAX);
    await new File(big).move(receiptFile(full));
    await new File(small).move(receiptFile(thumb));
    const saved = receiptFile(full);
    const sizeBytes = saved.size;
    if (!saved.exists || sizeBytes <= 0 || !receiptFile(thumb).exists) throw new LibError('PHOTO_EMPTY', 'The photo could not be stored. Check the free space on this phone.');
    return { id, filePath: full, thumbPath: thumb, mime: 'image/jpeg', sizeBytes, sha256: (await saved.digest('SHA-256')).toLowerCase() };
  } catch (e) {
    deleteFiles([full, thumb]);
    throw e;
  } finally {
    for (const r of release) { try { r.release(); } catch { /* already freed */ } }
    temp.forEach(dropCacheFile);
  }
}

async function ensureCamera(): Promise<void> {
  const p = await ImagePicker.requestCameraPermissionsAsync();
  if (p.granted) return;
  throw new LibError('CAMERA_DENIED', p.canAskAgain ? 'The camera is not allowed. Tap Take photos again and choose Allow.' : 'The camera is not allowed. Open the phone settings for VoiceLedger, Permissions, and allow Camera.');
}
async function pick(source: 'gallery' | 'files', max: number): Promise<string[]> {
  if (source === 'files') {
    const r = await DocumentPicker.getDocumentAsync({ type: 'image/*', multiple: true, copyToCacheDirectory: true });
    return r.canceled ? [] : r.assets.map((a) => a.uri);
  }
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: max, orderedSelection: true, quality: 1, exif: false });
  return r.canceled ? [] : r.assets.map((a) => a.uri);
}

/** keep is called for each finished photo, so a photo is safe even if the phone closes the app during the next shot. */
async function session(source: PhotoSource, room: number, keep: (p: NewAttachment) => Promise<void>): Promise<AddOutcome> {
  if (room < 1) return { added: 0, failures: [], full: true };
  let added = 0;
  const failures: string[] = [];
  const one = async (uri: string) => {
    try {
      const p = await store(uri);
      try { await keep(p); } catch (e) { deleteFiles([p.filePath, p.thumbPath]); throw e; }
      added++;
    } catch (e) { failures.push(errorLine(e)); } finally { dropCacheFile(uri); }
  };
  if (source === 'camera') {
    await ensureCamera();
    while (added < room) {
      let shot: ImagePicker.ImagePickerResult;
      try { shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false }); }
      catch (e) { failures.push(errorLine(e)); break; }
      if (shot.canceled) break;
      for (const a of shot.assets) await one(a.uri);
      if (failures.length > 0) break;
    }
    return { added, failures, full: added >= room };
  }
  const uris = await pick(source, room);
  for (const uri of uris.slice(0, room)) await one(uri);
  uris.slice(room).forEach(dropCacheFile);
  return { added, failures, full: uris.length > room };
}

async function existing(db: SqlDb, target: attachments.AttachmentTarget): Promise<number> {
  if (target === 'standalone') return 0;
  if ('transactionId' in target) return (await attachments.forTransaction(db, target.transactionId)).length;
  const all = await allPages((after: attachments.AttachmentCursor | null) => attachments.forDraft(db, target.draftBatchId, after, 200));
  return all.filter((a) => a.draftEntryId === target.draftEntryId).length;
}

/** Takes or picks photos and saves them for the target, one by one. Never throws for a single bad photo: see failures. Throws only when nothing could start. */
export function addPhotos(db: SqlDb, target: attachments.AttachmentTarget, source: PhotoSource): Promise<AddPhotosResult> {
  return exclusive(async () => {
    const ids: string[] = [];
    try {
      const r = await session(source, roomFor(await existing(db, target)), async (p) => { await attachments.addMany(db, [p], target, Date.now()); ids.push(p.id); });
      return { ...r, ids };
    } finally { if (ids.length > 0) notifyChanged('attachments', 'transactions'); }
  });
}
/** Photos for an entry that is not saved yet. The caller must later call attachPrepared or discardPrepared. */
export function preparePhotos(source: PhotoSource, alreadyHeld: number, onItem?: (p: NewAttachment) => void): Promise<PreparedPhotos> {
  return exclusive(async () => {
    const items: NewAttachment[] = [];
    const r = await session(source, roomFor(alreadyHeld), async (p) => { items.push(p); onItem?.(p); });
    return { ...r, items };
  });
}
/** Same photos again change nothing, so it is safe inside a retried save. The caller notifies after its own save. */
export async function attachPrepared(db: SqlDb, items: readonly NewAttachment[], transactionId: string): Promise<void> {
  if (items.length > 0) await attachments.addMany(db, items, { transactionId }, Date.now());
}
export const discardPrepared = (items: readonly NewAttachment[]): void => { deleteFiles(items.flatMap((i) => [i.filePath, i.thumbPath])); };
/** Deletes the files of photos that no row holds. */
export async function discardUnsaved(db: SqlDb, items: readonly NewAttachment[]): Promise<void> {
  const saved = new Set((await allPages((after: string | null) => attachments.listAll(db, after, 200))).map((r) => r.id));
  discardPrepared(items.filter((i) => !saved.has(i.id)));
}

/** Android may close the app while the camera is open. The photo it kept is saved as a receipt without an entry. Returns how many came back. */
export async function recoverLostPhotos(db: SqlDb): Promise<number> {
  const r = await ImagePicker.getPendingResultAsync(); // null unless the app was closed under an open camera or gallery
  if (!r || 'code' in r || r.canceled) return 0;
  busy = false; // that session can never finish by itself
  return exclusive(async () => {
    let n = 0;
    try {
      for (const a of r.assets.slice(0, LIMITS.attachmentsPerEntry)) {
        try {
          const p = await store(a.uri);
          try { await attachments.addMany(db, [p], 'standalone', Date.now()); n++; } catch (e) { deleteFiles([p.filePath, p.thumbPath]); throw e; }
        } finally { dropCacheFile(a.uri); }
      }
    } finally { if (n > 0) notifyChanged('attachments'); }
    return n;
  });
}

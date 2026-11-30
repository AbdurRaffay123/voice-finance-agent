import { defaultDatabaseDirectory, openDatabaseAsync } from 'expo-sqlite';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import QuickCrypto from 'react-native-quick-crypto';
import { closeDb, getDb } from '@/db/client';
import { DB_NAME } from '@/db/keys';
import migrations from '@/db/migrations/migrations';
import type { RawDb, SqlDb } from '@/db/sqldb';
import { makeId } from '@/features/app/ids';
import { deleteFiles, RECEIPTS_DIR, receiptUri } from '@/features/receipts';
import { deleteRecording } from '@/features/voice/audioStore';
import { LibError } from '@/lib/currency';
import { toLocalDate } from '@/lib/dates';
import { FileNames } from './fileNames';
import { exportCsv } from './csvExport';
import type { ByteSource } from './container';
import { makeCrypto, type CryptoModule } from './crypto';
import { createBackup, prepareRestore, verifyBackup, type PhotoSource, type Prepared, type Progress, type Summary } from './engine';
import { replaceAll } from './rows';
import { freshShareFile, inUse, quietly, stagingRoot } from './temp';

const crypto = makeCrypto(QuickCrypto as unknown as CryptoModule);
const PIECE = 256 * 1024;
/** Lets the screen draw and answer between pieces of work. */
const pause = () => new Promise<void>((r) => { setTimeout(r, 0); });
function needSpace(bytes: number): void {
  const free = Paths.availableDiskSpace;
  if (Number.isFinite(free) && free >= 0 && free < bytes + 20 * 1024 * 1024) throw new LibError('NO_SPACE', `This phone needs about ${Math.ceil((bytes + 20 * 1024 * 1024 - free) / 1024 / 1024)} MB more free space. Delete something, then try again.`);
}
function sourceOf(f: File): { source: ByteSource; close: () => void } {
  const size = f.size, h = f.open(FileMode.ReadOnly);
  return {
    close: () => quietly(() => h.close()),
    source: { size, read: async (offset, length) => {
      h.offset = offset;
      const out = new Uint8Array(Math.max(0, Math.min(length, size - offset)));
      let at = 0;
      while (at < out.length) {
        const b = await h.readBytes(out.length - at);
        if (b.length === 0) break;
        out.set(b, at);
        at += b.length;
      }
      return at === out.length ? out : out.subarray(0, at);
    } },
  };
}
const photoSource: PhotoSource = {
  size: (path) => { const f = new File(receiptUri(path)); return f.exists ? f.size : null; },
  open: (path) => {
    const h = new File(receiptUri(path)).open(FileMode.ReadOnly);
    return { next: async () => { const b = await h.readBytes(PIECE); return b.length === 0 ? null : b; }, close: () => quietly(() => h.close()) };
  },
};

export interface MadeFile { uri: string; name: string; mime: string }
export interface MadeBackup extends MadeFile { summary: Summary; bytes: number }
/** Writes, then reads the whole file back and checks it. Only a file that can be restored is returned. */
export async function makeBackupFile(db: SqlDb, password: string, onProgress: Progress): Promise<MadeBackup> {
  const now = Date.now();
  const [p] = await db.all<{ s: number | null }>('select sum(size_bytes) as s from attachments', []);
  needSpace(Math.ceil(Number(p?.s ?? 0) * 1.2));
  const f = freshShareFile(FileNames.backup(toLocalDate(new Date(now))));
  inUse.add(f.uri);
  try {
    const out = f.open(FileMode.WriteOnly);
    let made: Awaited<ReturnType<typeof createBackup>>;
    try { made = await createBackup({ db, crypto, password, now, photos: photoSource, onProgress, pause, sink: (b) => out.writeBytes(b) }); }
    finally { out.close(); }
    const s = sourceOf(f);
    try { await verifyBackup({ source: s.source, crypto, opened: made.opened, onProgress, pause }); } finally { s.close(); }
    return { uri: f.uri, name: f.name, mime: FileNames.backupMime, summary: made.summary, bytes: f.size };
  } catch (e) {
    quietly(() => f.delete());
    throw e;
  } finally { inUse.delete(f.uri); }
}
/** Plain text. The screen warns first. */
export async function makeCsvFile(db: SqlDb): Promise<MadeFile & { rows: number }> {
  const f = freshShareFile(FileNames.csv(toLocalDate(new Date())));
  inUse.add(f.uri);
  try {
    const out = f.open(FileMode.WriteOnly), enc = new TextEncoder();
    let rows = 0;
    try { rows = await exportCsv(db, (t) => out.writeBytes(enc.encode(t))); } finally { out.close(); }
    return { uri: f.uri, name: f.name, mime: 'text/csv', rows };
  } catch (e) {
    quietly(() => f.delete());
    throw e;
  } finally { inUse.delete(f.uri); }
}
/** Resolves when the share sheet closes. Android does not say whether anything was saved. */
export async function shareFile(m: MadeFile, title: string): Promise<void> {
  if (!new File(m.uri).exists) throw new LibError('SHARE_GONE', 'The file was already removed from this phone. Create it again.');
  if (!(await Sharing.isAvailableAsync())) throw new LibError('SHARE_UNAVAILABLE', 'This phone has no app to share the file with.');
  await Sharing.shareAsync(m.uri, { mimeType: m.mime, dialogTitle: title });
}

export interface PickedBackup { uri: string; name: string; size: number }
/** null = the user closed the picker. */
export async function pickBackup(): Promise<PickedBackup | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  const f = new File(a.uri);
  if (!f.exists || f.size === 0) throw new LibError('BACKUP_EMPTY', 'This file is empty or could not be read. Choose it again.');
  return { uri: a.uri, name: a.name, size: f.size };
}
/** Only the copy the picker left in the cache, never the user's own file. */
export function dropPicked(p: PickedBackup): void {
  quietly(() => { if (p.uri.startsWith(Paths.cache.uri)) { const f = new File(p.uri); if (f.exists) f.delete(); } });
}

async function openStage(): Promise<{ raw: RawDb; close: () => Promise<void> }> {
  const d = await openDatabaseAsync(':memory:', { useNewConnection: true });
  return { close: () => d.closeAsync().catch(() => undefined), raw: {
    all: <T>(sql: string, p: readonly (string | number | null)[]) => d.getAllAsync<T>(sql, [...p]),
    run: async (sql, p) => ({ changes: (await d.runAsync(sql, [...p])).changes }),
    exec: (sql) => d.execAsync(sql),
  } };
}
export interface ReadyRestore { summary: Summary; prepared: Prepared; dir: Directory; discard: () => void }
/** Everything is checked in memory and in a private folder. The ledger is not touched. Call discard when the user changes their mind. */
export async function checkBackup(p: PickedBackup, password: string, onProgress: Progress): Promise<ReadyRestore> {
  const f = new File(p.uri);
  if (!f.exists) throw new LibError('BACKUP_GONE', 'The chosen file is no longer there. Choose it again.');
  needSpace(f.size);
  const dir = new Directory(stagingRoot(), makeId());
  inUse.add(dir.uri);
  let stage: Awaited<ReturnType<typeof openStage>> | null = null;
  const discard = () => { inUse.delete(dir.uri); quietly(() => { if (dir.exists) dir.delete(); }); void stage?.close(); stage = null; };
  const s = sourceOf(f);
  try {
    dir.create({ intermediates: true });
    const prepared = await prepareRestore({
      source: s.source, crypto, password, migrations, onProgress, pause,
      openStage: async () => { stage = await openStage(); return stage.raw; },
      photoSink: async (name) => {
        const out = new File(dir, FileNames.staged(name));
        out.create();
        const h = out.open(FileMode.WriteOnly);
        return { write: (b) => h.writeBytes(b), close: async () => { h.close(); } };
      },
    });
    return { summary: prepared.summary, prepared, dir, discard };
  } catch (e) {
    discard();
    throw e;
  } finally { s.close(); }
}

const SIDE = ['', '-wal', '-shm', '-journal'] as const;
/** For a database that cannot be opened: it is renamed, never deleted, so the new one can be made next to it. */
function moveDbAside(): { undo: () => void } {
  const root = String(defaultDatabaseDirectory).replace(/\/+$/, ''), base = root.startsWith('file:') ? root : `file://${root}`;
  const file = (n: string) => new File(`${base}/${n}`), tail = `.unreadable-${Date.now()}`;
  const moved: string[] = [];
  const undo = () => {
    for (const s of SIDE) { const f = file(DB_NAME + s); if (f.exists) f.delete(); }
    for (const s of moved) file(`${DB_NAME}${tail}${s}`).rename(DB_NAME + s);
  };
  try {
    for (const s of SIDE) { const f = file(DB_NAME + s); if (f.exists) { f.rename(`${DB_NAME}${tail}${s}`); moved.push(s); } }
  } catch (e) { undo(); throw e; }
  return { undo };
}
/** Runs while every screen is down (useDbControl().runClosed). Photos are put in place first; then one transaction swaps all rows. */
export async function applyRestore(r: ReadyRestore, recover: boolean): Promise<Summary> {
  const aside = recover ? moveDbAside() : null;
  const placed: string[] = [];
  let swap: Awaited<ReturnType<typeof replaceAll>>;
  try {
    const live = await getDb();
    const receipts = new Directory(Paths.document, RECEIPTS_DIR);
    if (!receipts.exists) receipts.create({ intermediates: true, idempotent: true });
    const paths = new Map<string, string>();
    const newPath = (name: string): string => {
      const p = paths.get(name) ?? `${RECEIPTS_DIR}/${makeId()}.${name.split('.').pop()}`;
      paths.set(name, p);
      return p;
    };
    for (const name of r.prepared.photos) {
      const to = newPath(name);
      placed.push(to);
      await new File(r.dir, FileNames.staged(name)).move(new File(receiptUri(to)));
    }
    swap = await replaceAll(live, r.prepared.stage, { newPath, now: Date.now() });
  } catch (e) {
    deleteFiles(placed);
    if (aside) { await closeDb().catch(() => undefined); aside.undo(); }
    r.discard();
    throw e;
  }
  // From here on the restore stands. Old files are only housekeeping; the receipts sweep tries again what is left.
  quietly(() => { deleteFiles(swap.oldPhotos); swap.oldAudio.forEach(deleteRecording); });
  r.discard();
  return r.summary;
}

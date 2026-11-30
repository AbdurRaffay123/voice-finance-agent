import type { MigrationSet } from '@/db/migrate';
import type { RawDb, SqlDb } from '@/db/sqldb';
import { LibError } from '@/lib/currency';
import { createArchive, isPhotoName, photoName, readArchive, rowsName, type EntrySink } from './archive';
import { createEncryptor, openChunks, unlock, type ByteSink, type ByteSource, type Encryptor, type Opened } from './container';
import { utf8, type BackupCrypto, type ScryptParams } from './crypto';
import { createStage, exportRows, makeMeta, photoNamesOf, photoPaths, zMeta, type Meta, type Stage } from './rows';

/** Where photo bytes come from. `open` returns pieces and null at the end. */
export interface PhotoSource { size(path: string): number | null; open(path: string): { next(): Promise<Uint8Array | null>; close(): void } }
export interface Progress { (step: 'password' | 'entries' | 'photos' | 'check', done: number, total: number): void }
export interface Summary { createdAt: number; entries: number; photos: number; missingPhotos: number }
const summaryOf = (m: Meta): Summary => ({ createdAt: m.createdAt, entries: m.tables.transactions?.rows ?? 0, photos: m.photos, missingPhotos: m.missing.length });
const ext = (path: string): 'jpg' | 'png' | 'webp' => { const m = /\.(png|webp)$/i.exec(path); return m ? (m[1]!.toLowerCase() as 'png' | 'webp') : 'jpg'; };

export async function createBackup(o: { db: SqlDb; crypto: BackupCrypto; password: string; sink: ByteSink; photos: PhotoSource; now: number; onProgress?: Progress; pause?: () => Promise<void>; kdf?: ScryptParams; chunk?: number }): Promise<{ summary: Summary; opened: Opened }> {
  const progress: Progress = o.onProgress ?? (() => undefined), pause = o.pause ?? (async () => undefined);
  progress('password', 0, 1);
  const enc: Encryptor = await createEncryptor(o.crypto, o.password, o.sink, { ...(o.kdf ? { params: o.kdf } : {}), ...(o.chunk ? { chunk: o.chunk } : {}) });
  const archive = createArchive(o.crypto, enc.write);
  const list: { path: string; name: string; size: number }[] = [];
  // One transaction, so entries, people and photo links are all from the same moment.
  const meta = await o.db.tx(async (t) => {
    const names = new Map<string, string>(), missing: string[] = [];
    for (const [i, path] of (await photoPaths(t)).entries()) {
      const name = photoName(i, ext(path)), size = o.photos.size(path);
      names.set(path, name);
      if (size === null) missing.push(name); else list.push({ path, name, size });
    }
    const m = await makeMeta(t, { createdAt: o.now, photos: list.length, missing });
    await archive.add('meta.json', utf8(JSON.stringify(m)));
    const total = Object.values(m.tables).reduce((n, x) => n + x.rows, 0);
    let pages = 0;
    await exportRows(t, m, names, async (table, page, json) => { await archive.add(rowsName(table, page), utf8(json)); progress('entries', Math.min(total, ++pages * 500), total); await pause(); });
    return m;
  });
  for (const [i, p] of list.entries()) {
    progress('photos', i, list.length);
    const f = o.photos.open(p.path);
    try { await archive.addStream(p.name, p.size, f.next); } finally { f.close(); }
    await pause();
  }
  await archive.finish();
  await enc.end();
  return { summary: summaryOf(meta), opened: enc.opened };
}

/** Reads a finished file back with its own key and checks every hash, so a bad copy is never called a backup. */
export async function verifyBackup(o: { source: ByteSource; crypto: BackupCrypto; opened: Opened; onProgress?: Progress; pause?: () => Promise<void> }): Promise<Summary> {
  let meta: Meta | null = null, photos = 0, rows = 0;
  const chunks = openChunks(o.crypto, o.source, o.opened);
  let at = 0;
  await readArchive(o.crypto, { parts: chunks.parts, next: async () => { o.onProgress?.('check', at++, chunks.parts); await o.pause?.(); return chunks.next(); } }, {
    meta: async (j) => { meta = zMeta.parse(j); },
    rows: async (_n, j) => { rows += Array.isArray(j) ? j.length : 0; },
    photo: async () => { photos += 1; return null; },
  });
  const m = meta as Meta | null;
  if (!m || m.photos !== photos || rows !== Object.values(m.tables).reduce((n, x) => n + x.rows, 0)) throw new LibError('BACKUP_VERIFY', 'The new backup file could not be read back. Create it again.');
  return summaryOf(m);
}

export interface Prepared { summary: Summary; stage: Stage; /** Names of the photos that were written to the staging folder. */ photos: string[] }
/** Everything short of changing live data: password, every part, every hash, every row. Throws a coded error on the first problem. */
export async function prepareRestore(o: { source: ByteSource; crypto: BackupCrypto; password: string; openStage: () => Promise<RawDb>; migrations: MigrationSet; photoSink: (name: string, size: number) => Promise<EntrySink>; onProgress?: Progress; pause?: () => Promise<void> }): Promise<Prepared> {
  o.onProgress?.('password', 0, 1);
  const opened = await unlock(o.crypto, o.source, o.password);
  const chunks = openChunks(o.crypto, o.source, opened);
  let stage: Stage | null = null, at = 0;
  const names: string[] = [];
  const need = (): Stage => { if (!stage) throw new LibError('BACKUP_ORDER', 'The parts of the backup are in the wrong order. Nothing was restored.'); return stage; };
  await readArchive(o.crypto, { parts: chunks.parts, next: async () => { o.onProgress?.('check', at++, chunks.parts); await o.pause?.(); return chunks.next(); } }, {
    meta: async (j) => { stage = await createStage(await o.openStage(), o.migrations, j); },
    rows: async (name, j) => { await need().add(name, j); },
    photo: async (name, size) => {
      if (!isPhotoName(name) || names.length >= need().meta.photos) throw new LibError('BACKUP_COUNT', 'The backup has more photos than it says. Nothing was restored.');
      names.push(name);
      return o.photoSink(name, size);
    },
  });
  const s = need();
  if (names.length !== s.meta.photos) throw new LibError('BACKUP_COUNT', 'Photos are missing from the backup. Nothing was restored.');
  await s.finish(photoNamesOf(s.meta, names));
  return { summary: summaryOf(s.meta), stage: s, photos: names };
}

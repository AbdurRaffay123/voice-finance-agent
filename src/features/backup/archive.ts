import { z } from 'zod';
import { LibError } from '@/lib/currency';
import { concat, fromUtf8, utf8, type BackupCrypto } from './crypto';
import type { ChunkReader } from './container';

/**
 * What is inside the encryption: entries one after another, each as name length (2), name, size (4), bytes. Sizes come first and nothing
 * is compressed, so an entry can never unpack to more than it says. meta.json is first; manifest.json is last and lists the size and
 * SHA-256 of every other entry.
 */
export const ENTRY_LIMITS = { entries: 200_000, name: 60, json: 32 * 1024 * 1024, rowsPage: 24 * 1024 * 1024, photo: 64 * 1024 * 1024, rowsTotal: 512 * 1024 * 1024 } as const;
const META = 'meta.json', MANIFEST = 'manifest.json';
const ROWS = /^rows\/[a-z_]{1,40}\/\d{6}\.json$/, PHOTO = /^files\/\d{6}\.(?:jpg|png|webp)$/;
export const photoName = (n: number, ext: 'jpg' | 'png' | 'webp'): string => `files/${String(n).padStart(6, '0')}.${ext}`;
export const isPhotoName = (n: string): boolean => PHOTO.test(n);
export const rowsName = (table: string, page: number): string => `rows/${table}/${String(page).padStart(6, '0')}.json`;

/** The only names that exist. Anything else (.., slashes, drive letters, unknown folders) is refused before a byte is written. */
export function entryKind(name: string): 'meta' | 'manifest' | 'rows' | 'photo' {
  if (name === META) return 'meta';
  if (name === MANIFEST) return 'manifest';
  if (ROWS.test(name)) return 'rows';
  if (PHOTO.test(name)) return 'photo';
  throw new LibError('BACKUP_ENTRY_NAME', 'The backup contains a file name the app does not accept. Nothing was restored.');
}
const maxSize = (k: ReturnType<typeof entryKind>): number => (k === 'photo' ? ENTRY_LIMITS.photo : k === 'rows' ? ENTRY_LIMITS.rowsPage : ENTRY_LIMITS.json);
function checkEntrySize(kind: ReturnType<typeof entryKind>, size: number): void {
  if (size > maxSize(kind)) throw new LibError('BACKUP_ENTRY_SIZE', `One part of the backup is larger than allowed (${size} bytes, at most ${maxSize(kind)}).`);
}

export interface ManifestEntry { name: string; size: number; sha256: string }
const zManifest = z.strictObject({ entries: z.array(z.strictObject({ name: z.string(), size: z.number().int().nonnegative(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })).max(ENTRY_LIMITS.entries) });

export interface ArchiveWriter { add(name: string, bytes: Uint8Array): Promise<void>; addStream(name: string, size: number, next: () => Promise<Uint8Array | null>): Promise<void>; finish(): Promise<void> }
export function createArchive(c: BackupCrypto, write: (b: Uint8Array) => Promise<void>): ArchiveWriter {
  const entries: ManifestEntry[] = [];
  const head = (name: string, size: number) => {
    const n = utf8(name), h = new Uint8Array(6 + n.length), v = new DataView(h.buffer);
    v.setUint16(0, n.length);
    h.set(n, 2);
    v.setUint32(2 + n.length, size);
    return h;
  };
  const addStream: ArchiveWriter['addStream'] = async (name, size, next) => {
    checkEntrySize(entryKind(name), size);
    if (entries.length >= ENTRY_LIMITS.entries) throw new LibError('BACKUP_TOO_MANY', 'There are too many photos for one backup.');
    await write(head(name, size));
    const h = c.sha256();
    let got = 0;
    for (let b = await next(); b !== null; b = await next()) {
      got += b.length;
      if (got > size) break;
      h.update(b);
      await write(b);
    }
    if (got !== size) throw new LibError('BACKUP_PHOTO_CHANGED', 'A photo changed while the backup was being made. Create the backup again.');
    entries.push({ name, size, sha256: h.hex() });
  };
  const once = (b: Uint8Array) => { let left: Uint8Array | null = b; return async () => { const x = left; left = null; return x; }; };
  return {
    addStream,
    add: (name, bytes) => addStream(name, bytes.length, once(bytes)),
    finish: async () => {
      const bytes = utf8(JSON.stringify({ entries }));
      checkEntrySize('manifest', bytes.length);
      await write(head(MANIFEST, bytes.length));
      await write(bytes);
    },
  };
}

export interface EntrySink { write(b: Uint8Array): Promise<void>; close(): Promise<void> }
export interface ArchiveHandlers { meta(json: unknown): Promise<void>; rows(name: string, json: unknown): Promise<void>; /** null: check only, keep nothing. */ photo(name: string, size: number): Promise<EntrySink | null> }
const parseJson = (b: Uint8Array): unknown => {
  const text = fromUtf8(b);
  try { return JSON.parse(text); } catch { throw new LibError('BACKUP_CONTENT', 'A part of the backup is not valid data.'); }
};

/** Reads to the authenticated end and checks every hash. Handlers must not make anything permanent before this resolves. */
export async function readArchive(c: BackupCrypto, chunks: ChunkReader, on: ArchiveHandlers): Promise<{ entries: number; bytes: number }> {
  let buf: Uint8Array = new Uint8Array(0), done = false, bytes = 0, rowBytes = 0;
  const more = async (): Promise<boolean> => {
    if (done) return false;
    const n = await chunks.next();
    if (n === null) { done = true; return false; }
    buf = buf.length === 0 ? n : concat([buf, n]);
    return true;
  };
  const cut = () => new LibError('BACKUP_CONTENT', 'The backup ends in the middle of a part. Nothing was restored.');
  const take = async (n: number): Promise<Uint8Array> => {
    while (buf.length < n) if (!(await more())) throw cut();
    const out = buf.slice(0, n);
    buf = buf.subarray(n);
    return out;
  };
  /** In pieces, so a photo never has to be in memory twice. */
  const stream = async (n: number, f: (b: Uint8Array) => Promise<void>): Promise<void> => {
    for (let left = n; left > 0;) {
      if (buf.length === 0 && !(await more())) throw cut();
      const piece = buf.slice(0, Math.min(left, buf.length));
      buf = buf.subarray(piece.length);
      left -= piece.length;
      if (piece.length > 0) await f(piece);
    }
  };
  const atEnd = async (): Promise<boolean> => { while (buf.length === 0) if (!(await more())) return true; return false; };
  const u = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const seen = new Map<string, ManifestEntry>();
  let manifest: ManifestEntry[] | null = null;
  while (!(await atEnd())) {
    if (manifest !== null) throw new LibError('BACKUP_EXTRA', 'The backup has extra data after its end. Nothing was restored.');
    const nameLen = u(await take(2)).getUint16(0);
    if (nameLen === 0 || nameLen > ENTRY_LIMITS.name) throw new LibError('BACKUP_ENTRY_NAME', 'The backup contains a file name the app does not accept. Nothing was restored.');
    const name = fromUtf8(await take(nameLen)), kind = entryKind(name), size = u(await take(4)).getUint32(0);
    checkEntrySize(kind, size);
    if (seen.has(name)) throw new LibError('BACKUP_ENTRY_TWICE', 'The backup contains the same part twice. Nothing was restored.');
    if (seen.size >= ENTRY_LIMITS.entries) throw new LibError('BACKUP_TOO_MANY', 'The backup contains too many parts.');
    if ((seen.size === 0) !== (kind === 'meta')) throw new LibError('BACKUP_ORDER', 'The parts of the backup are in the wrong order. Nothing was restored.');
    bytes += size;
    const h = c.sha256();
    if (kind === 'photo') {
      const sink = await on.photo(name, size);
      try { await stream(size, async (b) => { h.update(b); if (sink) await sink.write(b); }); } finally { if (sink) await sink.close(); }
    } else {
      if (kind === 'rows' && (rowBytes += size) > ENTRY_LIMITS.rowsTotal) throw new LibError('BACKUP_TOO_LARGE', 'The backup contains more entries than the app can restore.');
      const parts: Uint8Array[] = [];
      await stream(size, async (b) => { h.update(b); parts.push(b); });
      const json = parseJson(concat(parts));
      if (kind === 'meta') await on.meta(json);
      else if (kind === 'rows') await on.rows(name, json);
      else {
        const r = zManifest.safeParse(json);
        if (!r.success) throw new LibError('BACKUP_MANIFEST', 'The list of parts in the backup is damaged. Nothing was restored.');
        manifest = r.data.entries;
        continue;
      }
    }
    seen.set(name, { name, size, sha256: h.hex() });
  }
  if (manifest === null) throw new LibError('BACKUP_MANIFEST', 'The backup has no list of its parts. Nothing was restored.');
  if (manifest.length !== seen.size || new Set(manifest.map((m) => m.name)).size !== manifest.length) throw new LibError('BACKUP_MANIFEST', 'Parts of the backup are missing. Nothing was restored.');
  for (const m of manifest) {
    const s = seen.get(m.name);
    if (!s || s.size !== m.size || s.sha256 !== m.sha256) throw new LibError('BACKUP_HASH', 'A part of the backup does not match its checksum. Nothing was restored.');
  }
  return { entries: seen.size, bytes };
}

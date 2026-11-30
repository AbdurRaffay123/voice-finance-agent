import { LibError } from '@/lib/currency';
import { migrate, type MigrationSet } from './migrate';
import type { RawDb } from './sqldb';

export const KEY_RE = /^[0-9a-f]{64}$/;
export interface KeyDeps { get(): Promise<string | null>; set(hex: string): Promise<void>; random(n: number): Promise<Uint8Array>; dbExists(): boolean }

/** Calls made while one is running share its result. */
export function singleFlight<T>(fn: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () => (running ??= fn().finally(() => { running = null; }));
}

/** A lost or damaged key must never be replaced while a database exists: that would make the old data unreadable for good. */
export async function resolveKey(d: KeyDeps): Promise<string> {
  const saved = await d.get();
  if (saved !== null && KEY_RE.test(saved)) return saved;
  if (d.dbExists() && saved !== null) throw new LibError('DB_KEY_BAD', 'The stored database key is damaged. Restore a backup to continue.');
  if (d.dbExists()) throw new LibError('DB_KEY_MISSING', 'The database is on this phone but its key is not. Restore a backup to continue.');
  const bytes = await d.random(32);
  if (bytes.length !== 32) throw new LibError('DB_KEY_RANDOM', `Expected 32 random bytes, got ${bytes.length}.`);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  await d.set(hex);
  if ((await d.get()) !== hex) throw new LibError('DB_KEY_STORE', 'The database key could not be saved on this phone.');
  return hex;
}

/** The key is the first statement; encryption is proven before anything can be written to the file. */
export async function prepare(raw: RawDb, hexKey: string, set: MigrationSet): Promise<void> {
  if (!KEY_RE.test(hexKey)) throw new LibError('DB_KEY_BAD', 'The database key must be 64 hex characters.');
  await raw.exec(`PRAGMA key = "x'${hexKey}'"`);
  const [c] = await raw.all<{ cipher_version?: string | null }>('PRAGMA cipher_version', []);
  if (!c?.cipher_version) throw new LibError('DB_NOT_ENCRYPTED', 'This build has no SQLCipher, so the database was not opened.');
  try { await raw.all('select count(*) as n from sqlite_master', []); }
  catch (e) { throw new LibError('DB_KEY_WRONG', `The database cannot be read with the stored key: ${e instanceof Error ? e.message : String(e)}`); }
  await raw.exec('PRAGMA foreign_keys=ON');
  const [j] = await raw.all<{ journal_mode: string }>('PRAGMA journal_mode=WAL', []);
  if (j?.journal_mode !== 'wal') throw new LibError('DB_WAL', `Journal mode is ${j?.journal_mode}, expected wal.`);
  await migrate(raw, set);
  const [f] = await raw.all<{ foreign_keys: number }>('PRAGMA foreign_keys', []);
  if (f?.foreign_keys !== 1) throw new LibError('DB_FK_OFF', 'Foreign keys could not be turned on.');
}

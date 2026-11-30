import { type KeyDeps, prepare, resolveKey, singleFlight } from '../connect';
import type { RawDb } from '../sqldb';
import { migrations, openRaw } from './nodeDb';

const deps = (o: Partial<KeyDeps> & { stored?: string } = {}): KeyDeps & { saved: () => string | null } => {
  let v: string | null = o.stored ?? null;
  return { get: async () => v, set: async (h) => { v = h; }, random: async (n) => new Uint8Array(n).fill(171), dbExists: () => false, saved: () => v, ...o };
};
const KEY = 'ab'.repeat(32);
describe('key', () => {
  test('first start makes a 32-byte key, stores it, then reuses it', async () => {
    const d = deps();
    expect(await resolveKey(d)).toBe(KEY);
    expect(d.saved()).toBe(KEY);
    d.random = async () => { throw new Error('must not run'); };
    expect(await resolveKey(d)).toBe(KEY);
  });
  test('never replaces a lost key while a database exists', async () => {
    const d = deps({ dbExists: () => true });
    await expect(resolveKey(d)).rejects.toThrow('[DB_KEY_MISSING]');
    expect(d.saved()).toBeNull();
  });
  test('a damaged key with no database is replaced: there is nothing to protect', async () => {
    for (const stored of ['', 'zz', KEY.slice(0, 10)]) {
      const d = deps({ stored });
      expect(await resolveKey(d)).toBe(KEY);
      expect(d.saved()).toBe(KEY);
    }
  });
  test('first start at the same time twice makes one key', async () => {
    let n = 1; const d = deps();
    d.random = async (k) => { const b = n++; await new Promise((r) => setTimeout(r, 5 * b)); return new Uint8Array(k).fill(b); };
    const key = singleFlight(() => resolveKey(d)), [a, b] = await Promise.all([key(), key()]);
    expect([a, b, await key()]).toEqual([d.saved(), d.saved(), d.saved()]);
    let calls = 0; const flaky = singleFlight(async () => { calls += 1; if (calls === 1) throw new Error('once'); return calls; });
    await expect(flaky()).rejects.toThrow('once'); // a failure is not kept
    expect(await flaky()).toBe(2);
  });
  test('damaged key, unsaved key and short random are errors', async () => {
    await expect(resolveKey(deps({ stored: 'zz', dbExists: () => true }))).rejects.toThrow('[DB_KEY_BAD]');
    await expect(resolveKey(deps({ stored: '', dbExists: () => true }))).rejects.toThrow('[DB_KEY_BAD]');
    await expect(resolveKey(deps({ set: async () => undefined }))).rejects.toThrow('[DB_KEY_STORE]');
    await expect(resolveKey(deps({ random: async () => new Uint8Array(16) }))).rejects.toThrow('[DB_KEY_RANDOM]');
  });
});
describe('open', () => {
  /** node:sqlite has no SQLCipher and no WAL in memory, so those two answers are simulated. */
  const fake = (o: { cipher?: string; readError?: boolean; wal?: string } = {}) => {
    const { raw } = openRaw(), log: string[] = [];
    const db: RawDb = {
      exec: (s) => { log.push(s); return raw.exec(s); }, run: raw.run,
      all: async <T>(s: string, p: readonly (string | number | null)[]) => {
        log.push(s);
        if (s === 'PRAGMA cipher_version') return (o.cipher === undefined ? [] : [{ cipher_version: o.cipher }]) as T[];
        if (s === 'PRAGMA journal_mode=WAL') return [{ journal_mode: o.wal ?? 'wal' }] as T[];
        if (o.readError && s.includes('sqlite_master')) throw new Error('file is not a database');
        return raw.all<T>(s, p);
      },
    };
    return { db, log, raw };
  };
  test('the key is first, the cipher check comes before any write, then migrations run', async () => {
    const f = fake({ cipher: '4.6.1 community' });
    await prepare(f.db, KEY, migrations);
    expect(f.log.slice(0, 5)).toEqual([`PRAGMA key = "x'${KEY}'"`, 'PRAGMA cipher_version', 'select count(*) as n from sqlite_master', 'PRAGMA foreign_keys=ON', 'PRAGMA journal_mode=WAL']);
    expect(await f.raw.all("select name from sqlite_master where name = 'transactions'", [])).toHaveLength(1);
    expect(await f.raw.all('PRAGMA foreign_keys', [])).toEqual([{ foreign_keys: 1 }]);
  });
  test('refuses plain SQLite before writing, a wrong key, no WAL, and a bad key', async () => {
    const plain = fake();
    await expect(prepare(plain.db, KEY, migrations)).rejects.toThrow('[DB_NOT_ENCRYPTED]');
    expect(await plain.raw.all('select name from sqlite_master', [])).toEqual([]);
    await expect(prepare(fake({ cipher: '' }).db, KEY, migrations)).rejects.toThrow('[DB_NOT_ENCRYPTED]');
    await expect(prepare(fake({ cipher: '4', readError: true }).db, KEY, migrations)).rejects.toThrow('[DB_KEY_WRONG]');
    await expect(prepare(fake({ cipher: '4', wal: 'delete' }).db, KEY, migrations)).rejects.toThrow('[DB_WAL]');
    const bad = fake({ cipher: '4' });
    await expect(prepare(bad.db, "x'; drop", migrations)).rejects.toThrow('[DB_KEY_BAD]');
    expect(bad.log).toEqual([]);
  });
});

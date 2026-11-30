import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrate, type MigrationSet } from '../migrate';
import * as people from '../queries/people';
import * as categories from '../queries/categories';
import { makeDb, type RawDb, type SqlDb, type SqlParam } from '../sqldb';
import type { NewTx } from '../validate';

const dir = join(__dirname, '../migrations');
const journal = JSON.parse(readFileSync(join(dir, 'meta/_journal.json'), 'utf8')) as MigrationSet['journal'];
export const migrations: MigrationSet = {
  journal, migrations: Object.fromEntries(journal.entries.map((e) => [`m${String(e.idx).padStart(4, '0')}`, readFileSync(join(dir, `${e.tag}.sql`), 'utf8')])),
};
export function openRaw(): { native: DatabaseSync; raw: RawDb } {
  const native = new DatabaseSync(':memory:');
  return { native, raw: {
    all: async <T>(sql: string, p: readonly SqlParam[]) => native.prepare(sql).all(...p) as T[],
    run: async (sql, p) => ({ changes: Number(native.prepare(sql).run(...p).changes) }),
    exec: async (sql) => native.exec(sql),
  } };
}
export async function openTest(): Promise<{ native: DatabaseSync; raw: RawDb; db: SqlDb }> {
  const o = openRaw();
  await o.raw.exec('PRAGMA foreign_keys=ON');
  await migrate(o.raw, migrations);
  return { ...o, db: makeDb(o.raw) };
}
/** mulberry32: the same seed gives the same data on every run. */
export function rng(seed: number) {
  const next = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)), pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!, chance: (p: number) => next() < p };
}
export const tx = (id: string, o: Partial<NewTx> = {}): NewTx => ({
  id, type: 'expense', amountMinor: 1000, currency: 'PKR', categoryId: null, personId: null, sourceName: null, date: '2026-11-15',
  note: null, batchId: null, origin: 'manual', dueDate: null, reminderAt: null, ...o });
export const cat = (id: string, o: Partial<Parameters<typeof categories.create>[1]> = {}) => ({ id, name: id, parentId: null, icon: 'tag', color: '#112233', kind: 'expense' as const, keywords: [], sortOrder: 0, ...o });
export const addCat = (db: SqlDb, id: string, o: Parameters<typeof cat>[1] = {}) => categories.create(db, cat(id, o), 1);
export const addPerson = (db: SqlDb, id: string, name = id, aliases: string[] = []) => people.create(db, { id, name, aliases, phone: null, notes: null }, 1);
export const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 86400000).toISOString().slice(0, 10);

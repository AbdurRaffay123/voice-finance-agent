import { LibError } from '@/lib/currency';
import type { RawDb } from './sqldb';

export interface MigrationSet { journal: { entries: readonly { idx: number; when: number; tag: string }[] }; migrations: Readonly<Record<string, string>> }

/**
 * Applies drizzle-kit migrations, using drizzle's own bookkeeping table. Not drizzle's migrator: it runs table rebuilds inside a
 * transaction where `PRAGMA foreign_keys=OFF` does nothing, so dropping a rebuilt table would cascade-delete child rows.
 */
export async function migrate(raw: RawDb, set: MigrationSet): Promise<number> {
  const entries = [...set.journal.entries].sort((a, b) => a.idx - b.idx);
  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    if (prev && (e.idx === prev.idx || e.when <= prev.when)) throw new LibError('MIGRATION_ORDER', `${e.tag} is not newer than ${prev.tag}, so it would be skipped.`);
  });
  await raw.exec('CREATE TABLE IF NOT EXISTS __drizzle_migrations (id INTEGER PRIMARY KEY, hash text NOT NULL, created_at numeric)');
  const [last] = await raw.all<{ at: number | null }>('select max(created_at) as at from __drizzle_migrations', []);
  const done = last?.at ?? -1, newest = entries.at(-1)?.when ?? -1;
  if (done > newest) throw new LibError('DB_NEWER', 'This data was saved by a newer version of the app. Update the app.');
  const todo = entries.filter((e) => e.when > done);
  if (todo.length === 0) return 0;
  await raw.exec('PRAGMA foreign_keys=OFF');
  try {
    for (const e of todo) {
      const sql = set.migrations[`m${String(e.idx).padStart(4, '0')}`];
      if (!sql) throw new LibError('MIGRATION_MISSING', `Migration ${e.tag} is not in this build.`);
      await raw.exec('BEGIN IMMEDIATE');
      try {
        for (const part of sql.split('--> statement-breakpoint')) if (part.trim()) await raw.exec(part);
        const broken = await raw.all<{ table: string }>('PRAGMA foreign_key_check', []);
        if (broken.length > 0) throw new LibError('MIGRATION_FK', `${e.tag} leaves ${broken.length} broken links in ${broken[0]?.table}.`);
        await raw.run('insert into __drizzle_migrations (hash, created_at) values (?, ?)', [e.tag, e.when]);
        await raw.exec('COMMIT');
      } catch (err) {
        const why = (x: unknown) => (x instanceof Error ? x.message : String(x));
        const undo = await raw.exec('ROLLBACK').then(() => null, why);
        // The connection may still hold an open transaction: the caller must close it.
        if (undo !== null) throw new LibError('MIGRATION_ROLLBACK', `${e.tag}: ${why(err)}; the rollback also failed: ${undo}`);
        throw err instanceof LibError ? err : new LibError('MIGRATION_FAILED', `${e.tag}: ${why(err)}`);
      }
    }
  } finally { await raw.exec('PRAGMA foreign_keys=ON'); }
  return todo.length;
}

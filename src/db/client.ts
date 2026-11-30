import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { prepare } from './connect';
import { DB_NAME, getDbKey } from './keys';
import migrations from './migrations/migrations';
import { makeDb, type RawDb, type SqlDb } from './sqldb';

const toRaw = (d: SQLiteDatabase): RawDb => ({
  all: <T>(sql: string, params: readonly (string | number | null)[]) => d.getAllAsync<T>(sql, [...params]),
  run: async (sql, params) => ({ changes: (await d.runAsync(sql, [...params])).changes }),
  exec: (sql) => d.execAsync(sql),
});

let opened: Promise<{ native: SQLiteDatabase; db: SqlDb }> | null = null;
/** A broken connection must be gone before the next one opens: expo-sqlite shares it by name and it may hold a lock. */
let closing: Promise<unknown> = Promise.resolve();
async function open() {
  await closing;
  const key = await getDbKey(); // before opening: opening creates the file
  const native = await openDatabaseAsync(DB_NAME);
  try {
    const raw = toRaw(native);
    await prepare(raw, key, migrations);
    return { native, db: makeDb(raw, () => {
      opened = null; // getDb opens a new connection
      closing = native.closeAsync().catch(() => undefined);
    }) };
  } catch (e) {
    await native.closeAsync().catch(() => undefined); // keep the first error
    throw e;
  }
}
/** One shared connection. A failed open can be tried again. */
export async function getDb(): Promise<SqlDb> {
  opened ??= open().catch((e: unknown) => { opened = null; throw e; });
  return (await opened).db;
}
/** For backup restore. Await every running query first. */
export async function closeDb(): Promise<void> {
  const cur = opened;
  opened = null;
  if (cur) await (await cur).native.closeAsync();
  await closing;
}

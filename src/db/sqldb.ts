import { LibError } from '@/lib/currency';

export type SqlParam = string | number | null;
/** One interface for expo-sqlite (app) and node:sqlite (tests). Inside tx use only the handle passed to fn: the outer one waits for the tx to end. */
export interface SqlDb {
  all<T>(sql: string, params: readonly SqlParam[]): Promise<T[]>;
  run(sql: string, params: readonly SqlParam[]): Promise<{ changes: number }>;
  tx<T>(fn: (t: SqlDb) => Promise<T>): Promise<T>;
}
export interface RawDb {
  all<T>(sql: string, params: readonly SqlParam[]): Promise<T[]>;
  run(sql: string, params: readonly SqlParam[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
}

const RULES: readonly [RegExp, string][] = [
  [/CHECK constraint failed: ([\w.]+)/, 'DB_CHECK'], [/UNIQUE constraint failed: ([\w., ]+)/, 'DB_UNIQUE'],
  [/NOT NULL constraint failed: ([\w.]+)/, 'DB_NOT_NULL'], [/(FOREIGN KEY) constraint failed/, 'DB_FOREIGN_KEY'],
];
/** Keeps coded errors; maps SQLite ones to a code plus the constraint name. Values are never put in the text. */
export function dbError(e: unknown): Error {
  if (e instanceof LibError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  const hit = RULES.map(([re, code]) => ({ m: re.exec(msg), code })).find((r) => r.m);
  const err = hit ? new LibError(hit.code, `${hit.m?.[1]?.trim()}: ${msg}`) : new LibError('DB_ERROR', msg);
  err.cause = e;
  return err;
}

function checkParams(params: readonly SqlParam[]): void {
  params.forEach((p, i) => {
    if (p === null || typeof p === 'string' || (typeof p === 'number' && Number.isSafeInteger(p))) return;
    throw new LibError('DB_PARAM', `SQL parameter ${i + 1} must be text, a safe integer or null (got ${typeof p}).`);
  });
}

/** True when no transaction is open. BEGIN takes no lock, and fails inside a transaction. */
async function idle(raw: RawDb): Promise<boolean> {
  try { await raw.exec('BEGIN'); await raw.exec('ROLLBACK'); return true; } catch { return false; }
}
interface Health { broken: LibError | null; onBroken: () => void }
/** Serialises statements on the one connection, so nothing from outside can slip into an open transaction. Nested tx = savepoint. */
function scope(raw: RawDb, depth: number, health: Health): { db: SqlDb; close: () => Promise<void> } {
  let tail: Promise<unknown> = Promise.resolve();
  let closed = false;
  const alive = () => { if (health.broken) throw health.broken; };
  const lock = <T>(fn: () => Promise<T>): Promise<T> => {
    if (closed) return Promise.reject(new LibError('TX_CLOSED', 'This transaction has already ended.'));
    const p = tail.then(() => { alive(); return fn(); }).catch((e: unknown) => { throw dbError(e); });
    tail = p.catch(() => undefined);
    return p;
  };
  const db: SqlDb = {
    all: (sql, params) => lock(async () => { checkParams(params); return raw.all(sql, params); }),
    run: (sql, params) => lock(async () => { checkParams(params); return raw.run(sql, params); }),
    tx: (fn) => lock(async () => {
      await raw.exec(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT sp${depth}`);
      const inner = scope(raw, depth + 1, health);
      try {
        const out = await fn(inner.db);
        await inner.close();
        alive();
        await raw.exec(depth === 0 ? 'COMMIT' : `RELEASE sp${depth}`);
        return out;
      } catch (e) {
        await inner.close();
        // A failed rollback must not hide the first error, but writes after it would look saved and be lost: refuse them.
        try { await raw.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO sp${depth}; RELEASE sp${depth}`); }
        catch (r) {
          // SQLite may already have rolled the whole transaction back itself; at the top level that is fine.
          if (!(depth === 0 && await idle(raw)) && !health.broken) {
            health.broken = new LibError('DB_BROKEN', `A failed change could not be undone (${r instanceof Error ? r.message : String(r)}). Reopen the app; nothing was saved after it.`);
            health.onBroken();
          }
        }
        throw e;
      }
    }),
  };
  return { db, close: async () => { closed = true; await tail; } };
}
/** onBroken: called once, when the connection can no longer be trusted. Every later call on this handle throws [DB_BROKEN]. */
export const makeDb = (raw: RawDb, onBroken: () => void = () => undefined): SqlDb => scope(raw, 0, { broken: null, onBroken }).db;

/** Sums leave SQLite as text (64-bit safe); a value JS cannot hold exactly is an error, never rounded. */
export function minor(v: string | null | undefined): number {
  const n = v == null ? NaN : Number(v);
  if (!Number.isSafeInteger(n)) throw new LibError('SUM_UNSAFE', `Total ${v} cannot be held exactly.`);
  return n;
}

export interface Page<T, C> { rows: T[]; next: C | null }
export const PAGE_MAX = 200;
export function pageLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_MAX) throw new LibError('PAGE_LIMIT', `Page size must be 1-${PAGE_MAX}, got ${limit}.`);
  return limit;
}
/** rows holds up to limit+1 items; the extra one only proves that another page exists. */
export function toPage<T, C>(rows: T[], limit: number, cursor: (r: T) => C): Page<T, C> {
  const page = rows.slice(0, limit), last = page[page.length - 1];
  return { rows: page, next: rows.length > limit && last !== undefined ? cursor(last) : null };
}
/** Reads every page of a small reference list (categories, people, learned words). */
export async function allPages<T, C>(read: (after: C | null) => Promise<Page<T, C>>): Promise<T[]> {
  const out: T[] = [];
  for (let after: C | null = null; ;) {
    const p: Page<T, C> = await read(after);
    out.push(...p.rows);
    if (p.next === null) return out;
    after = p.next;
  }
}
/** Where an upsert must write: an existing row of this id (edit) or of this unique key (replace), or null for a new row. */
export async function slot(t: SqlDb, table: 'exchange_rates' | 'budgets' | 'learned_terms', id: string, key: Readonly<Record<string, SqlParam>>, taken: () => LibError): Promise<string | null> {
  const find = async (where: string, p: SqlParam[]) => (await t.all<{ id: string }>(`select id from ${table} where ${where}`, p))[0]?.id ?? null;
  const own = await find('id = ?', [id]), holder = await find(Object.keys(key).map((k) => `${k} = ?`).join(' and '), Object.values(key));
  if (own !== null && holder !== null && own !== holder) throw taken();
  return own ?? holder;
}
export const IDS_MAX = 1000;
/** Id lists travel as one JSON parameter for json_each(?). */
export function idList(ids: readonly string[]): string {
  if (ids.length > IDS_MAX) throw new LibError('TOO_MANY_IDS', `At most ${IDS_MAX} ids per call, got ${ids.length}.`);
  return JSON.stringify(ids);
}

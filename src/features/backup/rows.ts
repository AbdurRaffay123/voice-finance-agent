import { z } from 'zod';
import { migrate, type MigrationSet } from '@/db/migrate';
import { SETTINGS, type SettingKey } from '@/db/queries/settings';
import type { RawDb, SqlDb, SqlParam } from '@/db/sqldb';
import { parseStrings, zAttachment, zBatch, zBudget, zCategory, zId, zLearned, zMinor, zPerson, zRate, zTx } from '@/db/validate';
import { parseRateInput } from '@/lib/rates';
import { LibError } from '@/lib/currency';
import { isPhotoName } from './archive';

export type Cell = string | number | null;
type Row = Record<string, Cell>;
/** Belong to this phone: a backup never carries them, and a restore never changes them (it must not switch the app lock on or off). */
export const DEVICE_SETTINGS: readonly SettingKey[] = ['appLockEnabled', 'lockTimeoutSeconds', 'hideInAppSwitcher', 'lastBackupAt'];
const PAGE = 200, PAGE_CHARS = 4_000_000, PAGE_ROWS = 500;
export const zMeta = z.strictObject({
  app: z.literal('VoiceLedger'), schemaWhen: z.number().int().nonnegative(), schemaTag: z.string().min(1).max(100), createdAt: z.number().int().positive(),
  tables: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z.strictObject({ columns: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)).min(1).max(60), rows: z.number().int().nonnegative() })),
  photos: z.number().int().nonnegative(), missing: z.array(z.string().max(60)).max(200_000),
});
export type Meta = z.infer<typeof zMeta>;
interface Reader { all<T>(sql: string, params: readonly SqlParam[]): Promise<T[]> }

/** Names come from SQLite's own catalog, never from a backup file. */
async function tables(db: Reader): Promise<Map<string, { columns: string[]; types: Map<string, string> }>> {
  const names = await db.all<{ name: string }>("select name from sqlite_master where type = 'table' and name not like 'sqlite%' and name not in ('__drizzle_migrations', 'android_metadata') order by name", []);
  const out = new Map<string, { columns: string[]; types: Map<string, string> }>();
  for (const { name } of names) {
    const cols = await db.all<{ name: string; type: string }>(`select name, type from pragma_table_info('${name}') order by cid`, []);
    out.set(name, { columns: cols.map((c) => c.name), types: new Map(cols.map((c) => [c.name, c.type.toLowerCase()])) });
  }
  return out;
}
const count = async (db: Reader, table: string, where = ''): Promise<number> => (await db.all<{ n: number }>(`select count(*) as n from "${table}" ${where}`, []))[0]?.n ?? 0;
async function eachPage(db: Reader, table: string, columns: readonly string[], f: (rows: Row[]) => Promise<void>): Promise<void> {
  for (let after = -1; ;) {
    const rows = await db.all<Row & { r__: number }>(`select rowid as r__, ${columns.map((c) => `"${c}"`).join(', ')} from "${table}" where rowid > ? order by rowid limit ?`, [after, PAGE]);
    const last = rows.at(-1);
    if (!last) return;
    await f(rows);
    if (rows.length < PAGE) return;
    after = last.r__;
  }
}
const deviceKeys = () => JSON.stringify(DEVICE_SETTINGS);
const onlyShared = (table: string) => (table === 'settings' ? `where key not in (select value from json_each('${deviceKeys()}'))` : '');

export interface PhotoRef { path: string; name: string }
/** Call inside one transaction, so every table is from the same moment. Every stored photo path, once. */
export async function photoPaths(t: Reader): Promise<string[]> {
  const set = new Set<string>();
  await eachPage(t, 'attachments', ['file_path', 'thumb_path'], async (rows) => { for (const r of rows) { set.add(String(r.file_path)); set.add(String(r.thumb_path)); } });
  return [...set];
}
export async function makeMeta(t: Reader, o: { createdAt: number; photos: number; missing: string[] }): Promise<Meta> {
  const [m] = await t.all<{ at: number; tag: string }>('select created_at as at, hash as tag from __drizzle_migrations order by created_at desc limit 1', []);
  if (!m) throw new LibError('BACKUP_SCHEMA', 'The database has no version, so it cannot be backed up.');
  const out: Meta['tables'] = {};
  for (const [name, info] of await tables(t)) out[name] = { columns: info.columns, rows: await count(t, name, onlyShared(name)) };
  return { app: 'VoiceLedger', schemaWhen: Number(m.at), schemaTag: m.tag, ...o, tables: out };
}
/** Rows as arrays in column order. Audio stays on this phone, so its path is left out and marked deleted. The database key is not in any table. */
export async function exportRows(t: Reader, meta: Meta, photo: ReadonlyMap<string, string>, emit: (table: string, page: number, json: string) => Promise<void>): Promise<void> {
  const nameOf = (path: Cell): string => {
    const n = photo.get(String(path));
    if (n === undefined) throw new LibError('BACKUP_PHOTO_CHANGED', 'A photo was added while the backup was being made. Create the backup again.');
    return n;
  };
  for (const [table, { columns, rows: expected }] of Object.entries(meta.tables)) {
    let page = 0, held: string[] = [], chars = 0, sent = 0;
    const flush = async () => {
      if (held.length === 0) return;
      await emit(table, page, `[${held.join(',')}]`);
      page += 1; held = []; chars = 0;
    };
    await eachPage(t, table, columns, async (rows) => {
      for (const r of rows) {
        if (table === 'settings' && (DEVICE_SETTINGS as readonly string[]).includes(String(r.key))) continue;
        const row: Row = { ...r };
        if (table === 'attachments') { row.file_path = nameOf(r.file_path ?? null); row.thumb_path = nameOf(r.thumb_path ?? null); }
        if (table === 'voice_batches' && r.audio_path !== null) { row.audio_path = null; row.audio_expires_at = null; row.audio_deleted_at = meta.createdAt; }
        const text = JSON.stringify(columns.map((c) => row[c] ?? null));
        held.push(text); chars += text.length; sent += 1;
        if (held.length >= PAGE_ROWS || chars >= PAGE_CHARS) await flush();
      }
    });
    await flush();
    if (sent !== expected) throw new LibError('BACKUP_COUNT', `${table}: ${sent} rows were read, ${expected} were expected. Create the backup again.`);
  }
}

const bad = (table: string, what: string) => new LibError('BACKUP_ROW_INVALID', `${table}: ${what} Nothing was restored.`);
async function insertRows(run: (sql: string, p: readonly SqlParam[]) => Promise<{ changes: number }>, table: string, columns: readonly string[], rows: readonly (readonly Cell[])[]): Promise<void> {
  if (rows.length === 0) return;
  const { changes } = await run(`insert into "${table}" (${columns.map((c) => `"${c}"`).join(', ')}) select ${columns.map((_, i) => `json_extract(value, '$[${i}]')`).join(', ')} from json_each(?)`, [JSON.stringify(rows)]);
  if (changes !== rows.length) throw bad(table, `${changes} of ${rows.length} rows were accepted.`);
}

/** Rules the columns cannot express, on the newest schema. */
const CHECKS: Readonly<Record<string, (r: Row, i: { photos: ReadonlySet<string> }) => z.ZodError | string | null>> = {
  transactions: (r) => zTx.safeParse({ id: r.id, type: r.type, amountMinor: r.amount_minor, currency: r.currency, categoryId: r.category_id, personId: r.person_id, sourceName: r.source_name, date: r.date, note: r.note,
    batchId: r.batch_id, origin: r.origin, dueDate: r.due_date, reminderAt: r.reminder_at }).error ?? null,
  categories: (r) => zCategory.safeParse({ id: r.id, name: r.name, parentId: r.parent_id, icon: r.icon, color: r.color, kind: r.kind, keywords: parseStrings(String(r.keywords_json), 'Category keywords'), sortOrder: r.sort_order }).error ?? null,
  people: (r) => zPerson.safeParse({ id: r.id, name: r.name, aliases: parseStrings(String(r.aliases_json), 'Person aliases'), phone: r.phone, notes: r.notes }).error ?? null,
  voice_batches: (r) => zBatch.safeParse({ id: r.id, transcript: r.transcript, audioPath: r.audio_path, audioExpiresAt: r.audio_expires_at, parserVersion: r.parser_version }).error ?? (r.audio_path !== null ? 'a recording has an audio path.' : null),
  attachments: (r, { photos }) => (!photos.has(String(r.file_path)) || !photos.has(String(r.thumb_path)) ? 'a photo is not in the backup.'
    : zAttachment.safeParse({ id: r.id, filePath: r.file_path, thumbPath: r.thumb_path, mime: r.mime, sizeBytes: r.size_bytes, sha256: r.sha256 }).error ?? null),
  learned_terms: (r) => zLearned.safeParse({ id: r.id, term: r.term, kind: r.kind, targetId: r.category_id ?? r.person_id }).error ?? null,
  exchange_rates: (r) => zRate.safeParse({ id: r.id, fromCurrency: r.from_currency, toCurrency: r.to_currency, rateDecimal: r.rate_decimal, effectiveFrom: r.effective_from }).error ?? (parseRateInput(String(r.rate_decimal)).ok ? null : 'a rate is not a number.'),
  budgets: (r) => zBudget.safeParse({ id: r.id, categoryId: r.category_id, amountMinor: r.amount_minor, currency: r.currency }).error ?? null,
  loan_allocations: (r) => z.strictObject({ id: zId, amount: zMinor }).safeParse({ id: r.id, amount: r.amount_minor }).error ?? null,
  settings: (r) => { const s = SETTINGS[r.key as SettingKey] as z.ZodType; let v: unknown; try { v = JSON.parse(String(r.value)); } catch { return `setting ${r.key} is not valid.`; } return s.safeParse(v).success ? null : `setting ${r.key} is not valid.`; },
};
/** A test compares this with the schema: a new table must get its own check. */
export const CHECKED_TABLES: readonly string[] = Object.keys(CHECKS);

export interface Stage {
  meta: Meta;
  add(name: string, json: unknown): Promise<void>;
  /** All checks. After it resolves, the stage holds a complete, valid copy on the newest schema. */
  finish(photos: ReadonlySet<string>): Promise<void>;
  raw: RawDb;
}

/** `raw` is an empty in-memory database: nothing decrypted is written to disk, and the live data is not touched. */
export async function createStage(raw: RawDb, set: MigrationSet, metaJson: unknown): Promise<Stage> {
  const p = zMeta.safeParse(metaJson);
  if (!p.success) throw new LibError('BACKUP_META', 'The description inside the backup is damaged. Nothing was restored.');
  const meta = p.data, newest = Math.max(...set.journal.entries.map((e) => e.when));
  if (meta.schemaWhen > newest) throw new LibError('BACKUP_NEWER', 'This backup was made by a newer version of the app. Update the app, then restore again.');
  const until = set.journal.entries.filter((e) => e.when <= meta.schemaWhen);
  if (until.at(-1)?.when !== meta.schemaWhen || until.at(-1)?.tag !== meta.schemaTag) throw new LibError('BACKUP_SCHEMA', 'This backup was made by a version of the app that this one does not know.');
  // The old shape first, then the normal migrations: an old backup follows the same path as an old installation.
  await migrate(raw, { journal: { entries: until }, migrations: set.migrations });
  const shape = await tables(raw);
  if ([...shape.keys()].join() !== Object.keys(meta.tables).sort().join() || [...shape].some(([t, s]) => s.columns.join() !== meta.tables[t]!.columns.join())) {
    throw new LibError('BACKUP_SCHEMA', 'The tables in this backup do not match its version. Nothing was restored.');
  }
  await raw.exec('PRAGMA foreign_keys=OFF'); // rows arrive in any order; all links are checked in finish
  const got = new Map<string, { rows: number; pages: number }>();
  return {
    meta, raw,
    add: async (name, json) => {
      const m = /^rows\/([a-z_]+)\/(\d{6})\.json$/.exec(name), table = m?.[1] ?? '', s = shape.get(table), seen = got.get(table) ?? { rows: 0, pages: 0 };
      if (!s || Number(m?.[2]) !== seen.pages) throw new LibError('BACKUP_ORDER', 'The parts of the backup are in the wrong order. Nothing was restored.');
      if (!Array.isArray(json) || json.length === 0 || json.length > PAGE_ROWS) throw bad(table, 'a page of rows is damaged.');
      const types = s.columns.map((c) => s.types.get(c));
      json.forEach((row: unknown, i) => {
        const at = `row ${seen.rows + i + 1}`;
        if (!Array.isArray(row) || row.length !== types.length) throw bad(table, `${at} has the wrong number of values.`);
        row.forEach((v: unknown, n) => {
          const ok = v === null || (types[n] === 'text' && typeof v === 'string') || (types[n] === 'integer' && typeof v === 'number' && Number.isSafeInteger(v));
          if (!ok) throw bad(table, `${at}, ${s.columns[n]} has the wrong kind of value.`);
        });
      });
      got.set(table, { rows: seen.rows + json.length, pages: seen.pages + 1 });
      if (seen.rows + json.length > meta.tables[table]!.rows) throw new LibError('BACKUP_COUNT', `${table} has more rows than the backup says. Nothing was restored.`);
      const all = json as Cell[][], key = s.columns.indexOf('key');
      const rows = table !== 'settings' ? all : all.filter((r) => String(r[key]) in SETTINGS && !(DEVICE_SETTINGS as readonly string[]).includes(String(r[key])));
      await raw.exec('BEGIN');
      try { await insertRows((q, v) => raw.run(q, v), table, s.columns, rows); await raw.exec('COMMIT'); }
      catch (e) {
        await raw.exec('ROLLBACK');
        if (e instanceof LibError) throw e;
        const c = /(CHECK|UNIQUE|NOT NULL) constraint failed: ([\w., ]+)/.exec(e instanceof Error ? e.message : '');
        throw bad(table, c ? `a row breaks the rule ${c[2]?.trim()}.` : 'a row was not accepted.');
      }
    },
    finish: async (photos) => {
      for (const [t, m] of Object.entries(meta.tables)) {
        if ((got.get(t)?.rows ?? 0) !== m.rows) throw new LibError('BACKUP_COUNT', `${t} has ${got.get(t)?.rows ?? 0} rows, the backup says ${m.rows}. Nothing was restored.`);
      }
      await migrate(raw, set);
      const broken = await raw.all<{ table: string }>('PRAGMA foreign_key_check', []);
      if (broken.length > 0) throw new LibError('BACKUP_LINKS', `${broken.length} entries in ${broken[0]?.table} point at something that is not in the backup. Nothing was restored.`);
      for (const [t, s] of await tables(raw)) {
        const check = CHECKS[t];
        if (!check) throw new LibError('BACKUP_SCHEMA', `The app cannot check ${t}. Nothing was restored.`);
        let n = 0;
        await eachPage(raw, t, s.columns, async (rows) => {
          for (const r of rows) {
            n += 1;
            const e = check(r, { photos });
            if (e !== null) throw bad(t, typeof e === 'string' ? `row ${n}, ${e}` : `row ${n}, ${e.issues.map((i) => i.path.join('.') || i.message).join(', ')} is not valid.`);
          }
        });
      }
    },
  };
}

export interface SwapResult { /** Photo paths the old rows used; delete after this resolves, except ones the new rows use too. */ oldPhotos: string[]; oldAudio: string[] }
/**
 * One transaction: everything is replaced, or nothing is. Counts and links are checked again before the commit, and SQLite re-checks every
 * column rule. The settings of this phone stay.
 */
export async function replaceAll(live: SqlDb, stage: Stage, o: { newPath: (archiveName: string) => string; now: number }): Promise<SwapResult> {
  return live.tx(async (t) => {
    await t.run('PRAGMA defer_foreign_keys=ON', []); // only until this transaction ends
    const oldPhotos = await photoPaths(t);
    const oldAudio = (await t.all<{ p: string }>('select distinct audio_path as p from voice_batches where audio_path is not null', [])).map((r) => r.p);
    const liveShape = await tables(t), stageShape = await tables(stage.raw);
    if ([...liveShape].map(([n, s]) => n + s.columns.join()).join() !== [...stageShape].map(([n, s]) => n + s.columns.join()).join()) {
      throw new LibError('BACKUP_SCHEMA', 'The database on this phone has a different version. Open the app again, then restore.');
    }
    for (const name of liveShape.keys()) await t.run(`delete from "${name}" ${onlyShared(name)}`, []);
    for (const [name, { columns }] of stageShape) {
      const file = columns.indexOf('file_path'), thumb = columns.indexOf('thumb_path');
      await eachPage(stage.raw, name, columns, async (rows) => {
        await insertRows((q, p) => t.run(q, p), name, columns, rows.map((r) => columns.map((c, i) => {
          const v = r[c] ?? null;
          return name === 'attachments' && (i === file || i === thumb) ? o.newPath(String(v)) : v;
        })));
      });
      const want = await count(stage.raw, name), have = await count(t, name, onlyShared(name));
      if (want !== have) throw new LibError('BACKUP_COUNT', `${name}: ${have} rows were written, ${want} were expected. Nothing was restored.`);
    }
    // The data on this phone is now exactly this backup, so its date is the last backup date.
    await t.run("insert into settings (key, value) values ('lastBackupAt', ?) on conflict(key) do update set value = excluded.value", [JSON.stringify(stage.meta.createdAt)]);
    const broken = await t.all('PRAGMA foreign_key_check', []);
    if (broken.length > 0) throw new LibError('BACKUP_LINKS', `${broken.length} links are broken. Nothing was restored.`);
    return { oldPhotos, oldAudio };
  });
}
export const photoNamesOf = (meta: Meta, read: Iterable<string>): Set<string> => {
  const all = new Set<string>(read);
  for (const m of meta.missing) {
    if (!isPhotoName(m) || all.has(m)) throw new LibError('BACKUP_META', 'The description inside the backup is damaged. Nothing was restored.');
    all.add(m);
  }
  return all;
};

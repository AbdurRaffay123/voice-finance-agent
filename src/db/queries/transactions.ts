import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import type { EntryType } from '@/types/parser';
import type { transactions } from '../schema';
import { idList, minor, pageLimit, toPage, type Page, type SqlDb, type SqlParam } from '../sqldb';
import { type NewBatch, type NewTx, valid, zBatch, zRange, zStamp, zTx } from '../validate';

export type Tx = typeof transactions.$inferSelect;
export type TxListRow = Tx & { categoryName: string | null; categoryIcon: string | null; categoryColor: string | null; personName: string | null; receiptCount: number };
export interface TxCursor { date: string; createdAt: number; id: string }
export interface TxFilter {
  types?: readonly EntryType[];
  /** Each id also matches its subcategories. */
  categoryIds?: readonly string[];
  uncategorised?: boolean;
  personId?: string;
  batchId?: string;
  currency?: string;
  /** Amounts only compare within one currency. */
  amount?: { currency: string; min?: number; max?: number };
  hasReceipt?: boolean;
  from?: string;
  to?: string;
  search?: string;
}

export const TX_COLS = `t.id, t.type, t.amount_minor as amountMinor, t.currency, t.category_id as categoryId, t.person_id as personId,
  t.source_name as sourceName, t.date, t.note, t.batch_id as batchId, t.origin, t.due_date as dueDate, t.reminder_at as reminderAt,
  t.deleted_at as deletedAt, t.created_at as createdAt, t.updated_at as updatedAt`;
/** Joins are applied to one page of rows only. */
export const TX_VIEW = `${TX_COLS}, c.name as categoryName, c.icon as categoryIcon, c.color as categoryColor, p.name as personName,
  (select count(*) from attachments a where a.transaction_id = t.id and a.deleted_at is null) as receiptCount`;
export const TX_JOINS = 'left join categories c on c.id = t.category_id left join people p on p.id = t.person_id';

export function likePattern(search: string): string {
  if (search.length > LIMITS.search) throw new LibError('SEARCH_TOO_LONG', `Search can have at most ${LIMITS.search} characters.`);
  return `%${search.replace(/[\\%_]/g, '\\$&')}%`;
}
/** Every one-character case form of c. */
function caseForms(c: string): string[] {
  const forms = [c, c.toLowerCase(), c.toUpperCase(), c.toUpperCase().toLowerCase()];
  return [...new Set(forms)].filter((x) => [...x].length === 1);
}
/** "Contains", ignoring case. SQLite LIKE folds A-Z only, so text with other cased letters becomes GLOB with [xX] classes. */
export function textMatch(search: string): { on: (col: string) => string; param: string } {
  const like = likePattern(search), chars = [...search];
  if (!chars.some((c) => c > '\x7f' && caseForms(c).length > 1)) return { on: (col) => `${col} like ? escape '\\'`, param: like };
  const glob = chars.map((c) => { const f = caseForms(c); return f.length > 1 || /[*?[]/.test(c) ? `[${f.join('')}]` : c; }).join('');
  return { on: (col) => `${col} glob ?`, param: `*${glob}*` };
}

/**
 * Fixed clauses only; every value is bound. `+t.deleted_at` stops SQLite using tx_deleted, where nearly every row is NULL,
 * so the date (or category, person, type) index drives the list.
 */
export function filterSql(f: TxFilter): { where: string; params: SqlParam[] } {
  const where = ['+t.deleted_at is null'], params: SqlParam[] = [];
  const add = (clause: string, ...p: SqlParam[]) => { where.push(clause); params.push(...p); };
  const [only, ...more] = f.types ?? [];
  if (f.types && only === undefined) add('0');
  if (only !== undefined && more.length === 0) add('t.type = ?', only);
  if (f.types && more.length > 0) add('+t.type in (select value from json_each(?))', JSON.stringify(f.types));
  if (f.categoryIds) {
    const ids = idList(f.categoryIds);
    add('t.category_id in (select id from categories where id in (select value from json_each(?)) or parent_id in (select value from json_each(?)))', ids, ids);
  }
  if (f.uncategorised) add('t.category_id is null');
  if (f.personId !== undefined) add('t.person_id = ?', f.personId);
  if (f.batchId !== undefined) add('t.batch_id = ?', f.batchId);
  if (f.currency !== undefined) add('t.currency = ?', f.currency);
  if (f.amount) {
    add('t.currency = ?', f.amount.currency);
    if (f.amount.min !== undefined) add('t.amount_minor >= ?', f.amount.min);
    if (f.amount.max !== undefined) add('t.amount_minor <= ?', f.amount.max);
  }
  if (f.hasReceipt !== undefined) {
    add(`${f.hasReceipt ? '' : 'not '}exists (select 1 from attachments a where a.transaction_id = t.id and a.deleted_at is null)`);
  }
  if (f.from !== undefined) add('t.date >= ?', f.from);
  if (f.to !== undefined) add('t.date <= ?', f.to);
  if (f.search !== undefined && f.search.trim() !== '') {
    const { on, param: p } = textMatch(f.search.trim());
    add(`(${on('t.note')} or ${on('t.source_name')}
      or +t.category_id in (select id from categories where ${on('name')})
      or +t.person_id in (select id from people where ${on('name')}
        or exists (select 1 from json_each(aliases_json) where ${on('value')})))`, p, p, p, p, p);
  }
  return { where: where.join(' and '), params };
}

export function listSql(f: TxFilter, after: TxCursor | null, limit: number): { sql: string; params: SqlParam[] } {
  const { where, params } = filterSql(f);
  const sql = `select ${TX_VIEW} from (
      select * from transactions t where ${where}${after ? ' and (t.date, t.created_at, t.id) < (?, ?, ?)' : ''}
      order by t.date desc, t.created_at desc, t.id desc limit ?
    ) t ${TX_JOINS} order by t.date desc, t.created_at desc, t.id desc`;
  return { sql, params: [...params, ...(after ? [after.date, after.createdAt, after.id] : []), pageLimit(limit) + 1] };
}
export async function list(db: SqlDb, f: TxFilter, after: TxCursor | null, limit: number): Promise<Page<TxListRow, TxCursor>> {
  const { sql, params } = listSql(f, after, limit);
  return toPage(await db.all<TxListRow>(sql, params), limit, (r) => ({ date: r.date, createdAt: r.createdAt, id: r.id }));
}

export interface DayTotal { date: string; currency: string; expenseMinor: number; incomeMinor: number; count: number }
/** Day headers for the rows a filter shows. Loans count in `count` but never as income or expense. */
export async function dayTotals(db: SqlDb, f: TxFilter & { from: string; to: string }): Promise<DayTotal[]> {
  valid(zRange, { from: f.from, to: f.to }, 'Day totals range');
  const { where, params } = filterSql(f);
  const rows = await db.all<{ date: string; currency: string; e: string; i: string; count: number }>(
    `select t.date, t.currency, cast(sum(case when t.type = 'expense' then t.amount_minor else 0 end) as text) as e,
      cast(sum(case when t.type = 'income' then t.amount_minor else 0 end) as text) as i, count(*) as count
     from transactions t where ${where} group by t.date, t.currency order by t.date desc, t.currency`, params);
  return rows.map((r) => ({ date: r.date, currency: r.currency, expenseMinor: minor(r.e), incomeMinor: minor(r.i), count: r.count }));
}

export async function get(db: SqlDb, id: string): Promise<Tx | undefined> {
  return (await db.all<Tx>(`select ${TX_COLS} from transactions t where t.id = ?`, [id]))[0];
}

const values = (t: Omit<NewTx, 'id'>): SqlParam[] => [t.type, t.amountMinor, t.currency, t.categoryId, t.personId, t.sourceName, t.date, t.note, t.batchId, t.origin, t.dueDate, t.reminderAt];

/** An expense needs an expense category and income an income one. Loans and repayments are not limited. */
async function checkKind(t: SqlDb, tx: NewTx, what: string): Promise<void> {
  if (tx.categoryId === null || (tx.type !== 'expense' && tx.type !== 'income')) return;
  const [c] = await t.all<{ kind: string }>('select kind from categories where id = ?', [tx.categoryId]);
  if (c && c.kind !== tx.type) throw new LibError('TX_CATEGORY_KIND', `${what}: this category is for ${c.kind}, but the entry is ${tx.type}. Choose another category.`);
}

/** Runs inside the caller's tx. The same id again is the same submit: skipped if equal, an error if the content differs. */
export async function insertRows(t: SqlDb, rows: readonly NewTx[], now: number): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0;
  for (const [i, row] of rows.entries()) {
    const tx = valid(zTx, row, `Entry ${i + 1}`);
    const old = await get(t, tx.id);
    if (old) {
      const was = values(old);
      if (values(tx).some((v, n) => v !== was[n])) throw new LibError('TX_ID_CONFLICT', `Entry ${i + 1} was already saved with different values.`);
      if (old.deletedAt !== null) throw new LibError('TX_IN_TRASH', `Entry ${i + 1} was already saved and is now in Trash. Restore it there.`);
      continue;
    }
    await checkKind(t, tx, `Entry ${i + 1}`);
    // +i keeps the spoken order inside one save.
    inserted += (await t.run(`insert into transactions (id, type, amount_minor, currency, category_id, person_id, source_name, date, note,
      batch_id, origin, due_date, reminder_at, deleted_at, created_at, updated_at) values (?,?,?,?,?,?,?,?,?,?,?,?,?,null,?,?)`,
    [tx.id, ...values(tx), now + i, now + i])).changes;
  }
  return { inserted, skipped: rows.length - inserted };
}

/** A reused id must be the same recording. Once it was edited, only its audio can tell. */
export async function checkSameBatch(t: SqlDb, b: NewBatch): Promise<void> {
  const [old] = await t.all<{ transcript: string; audio: string | null; version: string; edited: number }>(
    'select transcript, audio_path as audio, parser_version as version, updated_at <> created_at as edited from voice_batches where id = ?', [b.id]);
  if (!old) return;
  const otherAudio = old.audio !== null && b.audioPath !== null && old.audio !== b.audioPath;
  const otherText = !old.edited && (old.transcript !== b.transcript || old.version !== b.parserVersion);
  if (otherAudio || otherText) throw new LibError('BATCH_ID_CONFLICT', 'This recording id already belongs to a different recording.');
}
/** Rows may only join recordings that are saved: undo and discard rely on it. */
async function checkBatchesSaved(t: SqlDb, rows: readonly NewTx[]): Promise<void> {
  const ids = [...new Set(rows.flatMap((r) => (r.batchId === null ? [] : [r.batchId])))];
  for (const id of ids) {
    const [s] = await t.all<{ status: string }>('select status from voice_batches where id = ?', [id]);
    if (!s) throw new LibError('BATCH_NOT_FOUND', 'This recording no longer exists.');
    if (s.status !== 'saved') throw new LibError('BATCH_NOT_SAVED', `This batch already exists as ${s.status}.`);
  }
}

/** Saves all rows or none. `batch` is created as already saved; a stored draft goes through batches.saveBatch instead. */
export async function insertMany(db: SqlDb, rows: readonly NewTx[], now: number, batch?: NewBatch) {
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    if (batch) {
      const b = valid(zBatch, batch, 'Batch');
      if (rows.length === 0) throw new LibError('BATCH_EMPTY', 'There is nothing to save.');
      if (rows.some((r) => r.batchId !== b.id)) throw new LibError('BATCH_MISMATCH', 'Every entry must carry the id of its batch.');
      await t.run(`insert into voice_batches (id, transcript, audio_path, audio_expires_at, audio_deleted_at, parser_version, status, draft_json, created_at, updated_at)
        values (?,?,?,?,null,?,'saved',null,?,?) on conflict(id) do nothing`, [b.id, b.transcript, b.audioPath, b.audioExpiresAt, b.parserVersion, now, now]);
      await checkSameBatch(t, b);
    }
    await checkBatchesSaved(t, rows);
    return insertRows(t, rows, now);
  });
}

export type TxPatch = Partial<Omit<NewTx, 'id' | 'batchId' | 'origin'>>;
export async function update(db: SqlDb, id: string, patch: TxPatch, now: number): Promise<void> {
  valid(zStamp, now, 'now');
  await db.tx(async (t) => {
    const old = await get(t, id);
    if (!old || old.deletedAt !== null) throw new LibError('TX_NOT_FOUND', 'This entry no longer exists or is in Trash.');
    const { deletedAt: _d, createdAt: _c, updatedAt: _u, ...base } = old;
    const tx = valid(zTx, { ...base, ...patch, id, batchId: old.batchId, origin: old.origin }, 'Entry');
    await checkKind(t, tx, 'Entry');
    const [a] = await t.all<{ n: number; s: string }>(
      'select count(*) as n, cast(coalesce(sum(amount_minor), 0) as text) as s from loan_allocations where loan_id = ? or repayment_id = ?', [id, id]);
    if (a && a.n > 0) {
      const trashed = await t.all(`select 1 from loan_allocations x join transactions o on o.id in (x.loan_id, x.repayment_id)
        where (x.loan_id = ? or x.repayment_id = ?) and o.deleted_at is not null limit 1`, [id, id]);
      const hint = trashed.length > 0 ? ' Linked entries in Trash count too: unlink them or delete them permanently first.' : '';
      if (tx.type !== old.type || tx.personId !== old.personId || tx.currency !== old.currency) throw new LibError('TX_HAS_LINKS', `Unlink its loan repayments before changing type, person or currency.${hint}`);
      if (tx.amountMinor < minor(a.s)) throw new LibError('TX_BELOW_LINKED', `The amount is smaller than the ${tx.type.startsWith('repayment') ? 'loan amounts' : 'repayments'} linked to it.${hint}`);
    }
    await t.run(`update transactions set type=?, amount_minor=?, currency=?, category_id=?, person_id=?, source_name=?, date=?, note=?,
      batch_id=?, origin=?, due_date=?, reminder_at=?, updated_at=? where id=?`, [...values(tx), now, id]);
  });
}

const inIds = 'id in (select value from json_each(?))';
/** Returns how many rows changed, so a repeated call reports 0. */
export async function softDelete(db: SqlDb, ids: readonly string[], now: number): Promise<number> {
  valid(zStamp, now, 'now');
  return (await db.run(`update transactions set deleted_at = ?, updated_at = ? where deleted_at is null and ${inIds}`, [now, now, idList(ids)])).changes;
}
/** A live entry makes its undone recording saved again, so it can be undone again. */
export async function restore(db: SqlDb, ids: readonly string[], now: number): Promise<number> {
  valid(zStamp, now, 'now');
  const json = idList(ids);
  return db.tx(async (t) => {
    const { changes } = await t.run(`update transactions set deleted_at = null, updated_at = ? where deleted_at is not null and ${inIds}`, [now, json]);
    if (changes > 0) {
      await t.run(`update voice_batches set status = 'saved', updated_at = ? where status = 'undone'
        and id in (select batch_id from transactions where deleted_at is null and ${inIds})`, [now, json]);
    }
    return changes;
  });
}

/** Of these paths, the ones no attachment row uses any more: safe to delete from storage. */
export async function unusedFiles(t: SqlDb, paths: readonly string[]): Promise<string[]> {
  const rows = await t.all<{ p: string }>(`select distinct value as p from json_each(?)
    where value not in (select file_path from attachments union select thumb_path from attachments)`, [JSON.stringify(paths)]);
  return rows.map((r) => r.p);
}
/** Permanent, and only for rows already in Trash. Delete the returned files after this resolves. */
export async function purge(db: SqlDb, ids: readonly string[]): Promise<{ purged: number; files: string[] }> {
  const json = idList(ids);
  return db.tx(async (t) => {
    const att = await t.all<{ f: string; th: string }>(`select file_path as f, thumb_path as th from attachments where transaction_id in
      (select id from transactions where deleted_at is not null and ${inIds})`, [json]);
    const { changes } = await t.run(`delete from transactions where deleted_at is not null and ${inIds}`, [json]);
    return { purged: changes, files: await unusedFiles(t, att.flatMap((a) => [a.f, a.th])) };
  });
}

export interface DuplicateKey { amountMinor: number; currency: string; categoryId: string | null; date: string; excludeIds: readonly string[]; type?: EntryType; personId?: string | null }
export const DUPLICATES_MAX = 20;
/** Newest matches first, at most DUPLICATES_MAX. type and personId narrow the match when given. */
export async function findDuplicates(db: SqlDb, k: DuplicateKey): Promise<Tx[]> {
  const params: SqlParam[] = [k.date, k.amountMinor, k.currency, k.categoryId, idList(k.excludeIds)];
  if (k.type !== undefined) params.push(k.type);
  if (k.personId !== undefined) params.push(k.personId);
  return db.all<Tx>(`select ${TX_COLS} from transactions t where +t.deleted_at is null and t.date = ? and t.amount_minor = ? and t.currency = ?
    and +t.category_id is ? and t.id not in (select value from json_each(?))
    ${k.type !== undefined ? 'and +t.type = ?' : ''} ${k.personId !== undefined ? 'and +t.person_id is ?' : ''}
    order by t.created_at desc, t.id desc limit ${DUPLICATES_MAX}`, params);
}

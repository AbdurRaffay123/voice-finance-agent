import { LibError } from '@/lib/currency';
import type { PersonRef } from '@/types/parser';
import { allPages, minor, pageLimit, toPage, type Page, type SqlDb } from '../sqldb';
import { type NewPerson, parseStrings, valid, zPerson, zStamp } from '../validate';
import { textMatch, TX_JOINS, TX_VIEW, type TxCursor, type TxListRow } from './transactions';

export type Person = NewPerson & { archivedAt: number | null; createdAt: number; updatedAt: number };
export interface PersonCursor { name: string; id: string }
type Row = Omit<Person, 'aliases'> & { aliases: string };
const COLS = 'id, name, aliases_json as aliases, phone, notes, archived_at as archivedAt, created_at as createdAt, updated_at as updatedAt';
const fromRow = (r: Row): Person => ({ ...r, aliases: parseStrings(r.aliases, 'Person aliases') });

export async function get(db: SqlDb, id: string): Promise<Person | undefined> {
  const [r] = await db.all<Row>(`select ${COLS} from people where id = ?`, [id]);
  return r && fromRow(r);
}
export async function list(db: SqlDb, q: { includeArchived: boolean; search?: string }, after: PersonCursor | null, limit: number): Promise<Page<Person, PersonCursor>> {
  const m = textMatch(q.search?.trim() ?? ''), s = q.search?.trim() ? m.param : null;
  const rows = await db.all<Row>(`select ${COLS} from people where (? = 1 or archived_at is null)
    and (? is null or ${m.on('name')} or exists (select 1 from json_each(aliases_json) where ${m.on('value')}))
    and (? = 0 or name > ? collate nocase or (name = ? collate nocase and id > ?)) order by name collate nocase, id limit ?`,
  [q.includeArchived ? 1 : 0, s, s, s, after ? 1 : 0, after?.name ?? null, after?.name ?? null, after?.id ?? null, pageLimit(limit) + 1]);
  return toPage(rows.map(fromRow), limit, (p) => ({ name: p.name, id: p.id }));
}
/** Active people for the parser. */
export async function refs(db: SqlDb): Promise<PersonRef[]> {
  const all = await allPages((after: PersonCursor | null) => list(db, { includeArchived: false }, after, 200));
  return all.map(({ id, name, aliases }) => ({ id, name, aliases }));
}
/** The same person again changes nothing; returns false then. Its id with other details is an error. */
export async function create(db: SqlDb, input: NewPerson, now: number): Promise<boolean> {
  const p = valid(zPerson, input, 'Person');
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const old = await get(t, p.id);
    if (old) {
      if (old.name !== p.name || old.phone !== p.phone || old.notes !== p.notes || JSON.stringify(old.aliases) !== JSON.stringify(p.aliases)) {
        throw new LibError('PERSON_ID_CONFLICT', 'This person id was already saved with different details.');
      }
      return false;
    }
    return (await t.run('insert into people (id, name, aliases_json, phone, notes, archived_at, created_at, updated_at) values (?,?,?,?,?,null,?,?)',
      [p.id, p.name, JSON.stringify(p.aliases), p.phone, p.notes, now, now])).changes === 1;
  });
}
export async function update(db: SqlDb, id: string, patch: Partial<Omit<NewPerson, 'id'>>, now: number): Promise<void> {
  valid(zStamp, now, 'now');
  await db.tx(async (t) => {
    const old = await get(t, id);
    if (!old) throw new LibError('PERSON_NOT_FOUND', 'This person no longer exists.');
    const { archivedAt: _a, createdAt: _c, updatedAt: _u, ...base } = old;
    const p = valid(zPerson, { ...base, ...patch, id }, 'Person');
    await t.run('update people set name=?, aliases_json=?, phone=?, notes=?, updated_at=? where id=?', [p.name, JSON.stringify(p.aliases), p.phone, p.notes, now, id]);
  });
}
export async function setArchived(db: SqlDb, id: string, archived: boolean, now: number): Promise<boolean> {
  valid(zStamp, now, 'now');
  return (await db.run('update people set archived_at = ?, updated_at = ? where id = ? and (archived_at is null) = ?', [archived ? now : null, now, id, archived ? 1 : 0])).changes === 1;
}
export async function remove(db: SqlDb, id: string): Promise<boolean> {
  return db.tx(async (t) => {
    const [u] = await t.all<{ n: number }>('select count(*) as n from transactions where person_id = ?', [id]);
    if (u && u.n > 0) throw new LibError('PERSON_IN_USE', 'Entries use this person. Archive them instead.');
    return (await t.run('delete from people where id = ?', [id])).changes === 1;
  });
}

/** Positive = they owe me. */
export const OWED = `case t.type when 'loan_given' then t.amount_minor when 'repayment_out' then t.amount_minor
  when 'loan_taken' then -t.amount_minor when 'repayment_in' then -t.amount_minor else 0 end`;
export interface Balance { personId: string; name: string; currency: string; balanceMinor: number }
/** One row per person and currency; currencies are never mixed. */
export async function balances(db: SqlDb, q: { personId?: string; includeSettled: boolean }): Promise<Balance[]> {
  const rows = await db.all<{ personId: string; name: string; currency: string; b: string }>(
    `select t.person_id as personId, p.name, t.currency, cast(sum(${OWED}) as text) as b from transactions t join people p on p.id = t.person_id
     where +t.deleted_at is null and t.type in ('loan_given','loan_taken','repayment_in','repayment_out') and (? is null or t.person_id = ?)
     group by t.person_id, t.currency having ? = 1 or sum(${OWED}) <> 0 order by p.name collate nocase, t.person_id, t.currency`,
    [q.personId ?? null, q.personId ?? null, q.includeSettled ? 1 : 0]);
  return rows.map((r) => ({ personId: r.personId, name: r.name, currency: r.currency, balanceMinor: minor(r.b) }));
}
export interface BalanceTotal { currency: string; owedToMeMinor: number; iOweMinor: number }
export async function balanceTotals(db: SqlDb): Promise<BalanceTotal[]> {
  const rows = await db.all<{ currency: string; a: string; b: string }>(
    `select currency, cast(sum(max(b, 0)) as text) as a, cast(sum(max(-b, 0)) as text) as b from (select t.currency, sum(${OWED}) as b from transactions t
       where +t.deleted_at is null and t.type in ('loan_given','loan_taken','repayment_in','repayment_out') group by t.person_id, t.currency)
     group by currency order by currency`, []);
  return rows.map((r) => ({ currency: r.currency, owedToMeMinor: minor(r.a), iOweMinor: minor(r.b) }));
}
/** Newest first; runningMinor is the balance in that row's currency right after it. */
export async function history(db: SqlDb, personId: string, after: TxCursor | null, limit: number): Promise<Page<TxListRow & { runningMinor: number }, TxCursor>> {
  const rows = await db.all<TxListRow & { running: string }>(
    `select ${TX_VIEW}, cast(t.running as text) as running from (select * from (
        select t.*, sum(${OWED}) over (partition by t.currency order by t.date, t.created_at, t.id rows unbounded preceding) as running
        from transactions t where t.person_id = ? and +t.deleted_at is null
      ) t where (? = 0 or (t.date, t.created_at, t.id) < (?, ?, ?)) order by t.date desc, t.created_at desc, t.id desc limit ?
    ) t ${TX_JOINS} order by t.date desc, t.created_at desc, t.id desc`,
    [personId, after ? 1 : 0, after?.date ?? null, after?.createdAt ?? null, after?.id ?? null, pageLimit(limit) + 1]);
  return toPage(rows.map(({ running, ...r }) => ({ ...r, runningMinor: minor(running) })), limit, (r) => ({ date: r.date, createdAt: r.createdAt, id: r.id }));
}

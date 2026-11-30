import { LibError } from '@/lib/currency';
import { minor, pageLimit, toPage, type Page, type SqlDb } from '../sqldb';
import { valid, zId, zMinor, zStamp } from '../validate';
import { get } from './transactions';

export type LoanDirection = 'given' | 'taken';
export interface OpenLoan {
  id: string; personId: string; personName: string; direction: LoanDirection; currency: string; amountMinor: number;
  /** Closed by explicit links. */ linkedMinor: number; /** Closed oldest-first by unlinked repayments. */ fifoMinor: number; outstandingMinor: number;
  date: string; createdAt: number; dueDate: string | null; reminderAt: number | null; note: string | null;
}
export interface LoanCursor { date: string; createdAt: number; id: string }
type LoanRow = Omit<OpenLoan, 'linkedMinor' | 'fifoMinor' | 'outstandingMinor'> & { linked: string; fifo: string; outstanding: string };

/**
 * Per person + currency + direction: a repayment first pays the loans it is linked to; what is left of all repayments pays loans
 * oldest-first. A link to a trashed loan does not count, so that money goes back to the oldest-first pool.
 * Invariant: sum(outstanding) - overpaid = the balance in that direction.
 */
const LOANS = `with live as (
    select id, person_id, currency, amount_minor, date, created_at, due_date, reminder_at, note, type in ('loan_given','loan_taken') as is_loan,
      case when type in ('loan_given','repayment_in') then 'given' else 'taken' end as dir
    from transactions where type in ('loan_given','loan_taken','repayment_in','repayment_out') and +deleted_at is null and (? is null or +person_id = ?)
  ), link as (
    select a.repayment_id, a.loan_id, a.amount_minor from loan_allocations a join live r on r.id = a.repayment_id and not r.is_loan
      join live l on l.id = a.loan_id and l.is_loan and l.person_id = r.person_id and l.currency = r.currency and l.dir = r.dir
  ), by_rep as (select repayment_id as id, sum(amount_minor) as s from link group by 1
  ), by_loan as (select loan_id as id, sum(amount_minor) as s from link group by 1
  ), pool as (
    select person_id, currency, dir, sum(amount_minor - coalesce(b.s, 0)) as free from live left join by_rep b using (id) where not is_loan group by 1, 2, 3
  ), loan as (
    select live.*, coalesce(b.s, 0) as linked, amount_minor - coalesce(b.s, 0) as rem from live left join by_loan b using (id) where is_loan
  ), seq as (
    select loan.*, coalesce(sum(rem) over (partition by person_id, currency, dir order by date, created_at, id
      rows between unbounded preceding and 1 preceding), 0) as prior from loan
  ), closed as (
    select seq.*, max(0, min(rem, coalesce(pool.free, 0) - prior)) as fifo from seq left join pool using (person_id, currency, dir)
  )`;

export interface LoanQuery { includeClosed: boolean; personId?: string; direction?: LoanDirection; loanId?: string; dueOnOrBefore?: string; hasReminder?: boolean }
/** Oldest first. */
export async function list(db: SqlDb, q: LoanQuery, after: LoanCursor | null, limit: number): Promise<Page<OpenLoan, LoanCursor>> {
  const rows = await db.all<LoanRow>(`${LOANS} select k.id, k.person_id as personId, p.name as personName, k.dir as direction, k.currency,
      k.amount_minor as amountMinor, cast(k.linked as text) as linked, cast(k.fifo as text) as fifo, cast(k.rem - k.fifo as text) as outstanding,
      k.date, k.created_at as createdAt, k.due_date as dueDate, k.reminder_at as reminderAt, k.note
    from closed k join people p on p.id = k.person_id where (? = 1 or k.rem - k.fifo > 0) and (? is null or k.dir = ?) and (? is null or k.id = ?)
      and (? is null or k.due_date <= ?) and (? = 0 or k.reminder_at is not null) and (? = 0 or (k.date, k.created_at, k.id) > (?, ?, ?))
    order by k.date, k.created_at, k.id limit ?`,
  [q.personId ?? null, q.personId ?? null, q.includeClosed ? 1 : 0, q.direction ?? null, q.direction ?? null, q.loanId ?? null, q.loanId ?? null,
    q.dueOnOrBefore ?? null, q.dueOnOrBefore ?? null, q.hasReminder ? 1 : 0, after ? 1 : 0, after?.date ?? null, after?.createdAt ?? null, after?.id ?? null,
    pageLimit(limit) + 1]);
  return toPage(rows.map(({ linked, fifo, outstanding, ...r }) => ({ ...r, linkedMinor: minor(linked), fifoMinor: minor(fifo), outstandingMinor: minor(outstanding) })),
    limit, (r) => ({ date: r.date, createdAt: r.createdAt, id: r.id }));
}
export const openLoans = (db: SqlDb, q: Omit<LoanQuery, 'includeClosed'>, after: LoanCursor | null, limit: number) => list(db, { ...q, includeClosed: false }, after, limit);

export interface Overpayment { personId: string; personName: string; currency: string; direction: LoanDirection; overpaidMinor: number }
/** Repaid more than was lent (or borrowed); shown, never dropped. */
export async function overpayments(db: SqlDb, q: { personId?: string }): Promise<Overpayment[]> {
  const rows = await db.all<Omit<Overpayment, 'overpaidMinor'> & { o: string }>(`${LOANS}, owed as (select person_id, currency, dir, sum(rem) as rem from loan group by 1, 2, 3)
    select o.person_id as personId, p.name as personName, o.currency, o.dir as direction, cast(o.free - coalesce(w.rem, 0) as text) as o
    from pool o left join owed w using (person_id, currency, dir) join people p on p.id = o.person_id
    where o.free > coalesce(w.rem, 0) order by p.name collate nocase, o.person_id, o.currency, o.dir`, [q.personId ?? null, q.personId ?? null]);
  return rows.map(({ o, ...r }) => ({ ...r, overpaidMinor: minor(o) }));
}

export interface LoanTotal { currency: string; lentMinor: number; repaidToMeMinor: number; borrowedMinor: number; repaidByMeMinor: number }
export async function totals(db: SqlDb): Promise<LoanTotal[]> {
  const sum = (type: string) => `cast(sum(case when type = '${type}' then amount_minor else 0 end) as text)`;
  const rows = await db.all<{ currency: string; a: string; b: string; c: string; d: string }>(`select currency, ${sum('loan_given')} as a, ${sum('repayment_in')} as b,
    ${sum('loan_taken')} as c, ${sum('repayment_out')} as d from transactions
    where type in ('loan_given','loan_taken','repayment_in','repayment_out') and +deleted_at is null group by currency order by currency`, []);
  return rows.map((r) => ({ currency: r.currency, lentMinor: minor(r.a), repaidToMeMinor: minor(r.b), borrowedMinor: minor(r.c), repaidByMeMinor: minor(r.d) }));
}

export interface NewAllocation { id: string; repaymentId: string; loanId: string; amountMinor: number }
/** Links part of a repayment to one loan. Trashed links still count against the limits, so restoring can never over-allocate. */
export async function allocate(db: SqlDb, a: NewAllocation, now: number): Promise<boolean> {
  valid(zId, a.id, 'Allocation id'); valid(zMinor, a.amountMinor, 'Allocation amount'); valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const [same] = await t.all<{ r: string; l: string; m: number }>('select repayment_id as r, loan_id as l, amount_minor as m from loan_allocations where id = ?', [a.id]);
    if (same) {
      if (same.r !== a.repaymentId || same.l !== a.loanId || same.m !== a.amountMinor) throw new LibError('ALLOC_ID_CONFLICT', 'This link was already saved with different values.');
      return false;
    }
    const rep = await get(t, a.repaymentId), loan = await get(t, a.loanId);
    if (!rep || !loan || rep.deletedAt !== null || loan.deletedAt !== null) throw new LibError('ALLOC_NOT_FOUND', 'The loan or the repayment no longer exists.');
    const pair = (rep.type === 'repayment_in' && loan.type === 'loan_given') || (rep.type === 'repayment_out' && loan.type === 'loan_taken');
    if (!pair || rep.personId !== loan.personId || rep.currency !== loan.currency) throw new LibError('ALLOC_MISMATCH', 'A repayment can only pay a loan of the same person, currency and direction.');
    const used = async (sql: string, id: string) => minor((await t.all<{ s: string }>(sql, [id]))[0]?.s);
    const onRep = await used('select cast(coalesce(sum(amount_minor), 0) as text) as s from loan_allocations where repayment_id = ?', rep.id);
    const onLoan = await used('select cast(coalesce(sum(amount_minor), 0) as text) as s from loan_allocations where loan_id = ?', loan.id);
    if (onRep + a.amountMinor > rep.amountMinor) throw new LibError('ALLOC_EXCEEDS_REPAYMENT', 'This is more than the repayment has left.');
    if (onLoan + a.amountMinor > loan.amountMinor) throw new LibError('ALLOC_EXCEEDS_LOAN', 'This is more than the loan has left.');
    const linked = await t.all('select 1 from loan_allocations where repayment_id = ? and loan_id = ?', [rep.id, loan.id]);
    if (linked.length > 0) throw new LibError('ALLOC_EXISTS', 'This repayment is already linked to this loan. Remove that link first to change its amount.');
    await t.run('insert into loan_allocations (id, repayment_id, loan_id, amount_minor, created_at) values (?,?,?,?,?)', [a.id, a.repaymentId, a.loanId, a.amountMinor, now]);
    return true;
  });
}
export async function removeAllocation(db: SqlDb, id: string): Promise<boolean> {
  return (await db.run('delete from loan_allocations where id = ?', [id])).changes === 1;
}
export interface Allocation extends NewAllocation { createdAt: number }
export interface AllocationCursor { createdAt: number; id: string }
/** Links of one loan or one repayment. */
export async function listAllocations(db: SqlDb, txId: string, after: AllocationCursor | null, limit: number): Promise<Page<Allocation, AllocationCursor>> {
  const rows = await db.all<Allocation>(`select id, repayment_id as repaymentId, loan_id as loanId, amount_minor as amountMinor, created_at as createdAt
    from loan_allocations where (loan_id = ? or repayment_id = ?) and (? = 0 or (created_at, id) > (?, ?)) order by created_at, id limit ?`,
  [txId, txId, after ? 1 : 0, after?.createdAt ?? null, after?.id ?? null, pageLimit(limit) + 1]);
  return toPage(rows, limit, (r) => ({ createdAt: r.createdAt, id: r.id }));
}

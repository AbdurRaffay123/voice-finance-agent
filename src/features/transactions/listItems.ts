import * as tx from '@/db/queries/transactions';
import type { Page, SqlDb } from '@/db/sqldb';
import type { LocalDate } from '@/lib/dates';
import { formatDate, formatRelative } from '@/lib/dates';

export interface DayLine { date: LocalDate; totals: tx.DayTotal[] }
export interface EntryWithDay { row: tx.TxListRow; day: tx.DayTotal[] }
export type ListItem = { kind: 'day'; key: string; day: DayLine } | { kind: 'entry'; key: string; row: tx.TxListRow };

export const PAGE_SIZE = 50;
/** One page of entries plus the whole-day totals of its days. The totals come from SQL, so a day cut by a page edge still shows its full total. */
export async function loadEntries(db: SqlDb, f: tx.TxFilter, after: tx.TxCursor | null, limit = PAGE_SIZE): Promise<Page<EntryWithDay, tx.TxCursor>> {
  const page = await tx.list(db, f, after, limit);
  const first = page.rows[0], last = page.rows[page.rows.length - 1];
  if (!first || !last) return { rows: [], next: page.next };
  const byDay = new Map<string, tx.DayTotal[]>();
  for (const t of await tx.dayTotals(db, { ...f, from: last.date, to: first.date })) byDay.set(t.date, [...(byDay.get(t.date) ?? []), t]);
  return { rows: page.rows.map((row) => ({ row, day: byDay.get(row.date) ?? [] })), next: page.next };
}
/** Rows are newest first; a header goes before the first row of each day. */
export function groupByDay(rows: readonly EntryWithDay[]): ListItem[] {
  const out: ListItem[] = [];
  let date = '';
  for (const { row, day } of rows) {
    if (row.date !== date) { date = row.date; out.push({ kind: 'day', key: `day-${date}`, day: { date, totals: day } }); }
    out.push({ kind: 'entry', key: row.id, row });
  }
  return out;
}
/** "Today", "Yesterday", "Tue, 24 Nov 2026". */
export function dayTitle(date: LocalDate, today: LocalDate): string {
  const r = formatRelative(date, today), full = formatDate(date, 'medium');
  return r === full ? `${formatDate(date, 'weekday')}, ${full}` : r;
}
const WIDE = { from: '0001-01-01', to: '9999-12-31' } as const;
/** Every day total of a filter, for "23 entries, spent ...". */
export const loadFilterTotals = (db: SqlDb, f: tx.TxFilter): Promise<tx.DayTotal[]> => tx.dayTotals(db, { ...f, from: f.from ?? WIDE.from, to: f.to ?? WIDE.to });

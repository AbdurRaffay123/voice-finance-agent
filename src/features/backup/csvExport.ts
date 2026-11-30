import * as categories from '@/db/queries/categories';
import * as tx from '@/db/queries/transactions';
import { allPages, type SqlDb } from '@/db/sqldb';
import { toCsv, type CsvCell } from '@/lib/csv';
import { minorToDecimal } from '@/lib/money';
import { ENTRY_META } from '@/components/entryMeta';

export const CSV_HEADERS = ['Date', 'Type', 'In or out', 'Amount', 'Currency', 'Category', 'Subcategory', 'Person', 'Source', 'Note', 'Due date', 'Photos', 'Added by', 'Entry id'] as const;
/** Entries that are not in Trash, newest first, 200 at a time. Amounts are always positive; "In or out" says the direction. */
export async function exportCsv(db: SqlDb, write: (text: string) => Promise<void>, onRows: (n: number) => void = () => undefined): Promise<number> {
  return db.tx(async (t) => {
    const cats = await allPages((after: categories.CategoryCursor | null) => categories.list(t, { includeArchived: true }, after, 200));
    const byId = new Map(cats.map((c) => [c.id, c]));
    const head = toCsv(CSV_HEADERS, []);
    await write(toCsv(CSV_HEADERS, [], { bom: true }));
    let n = 0;
    for (let after: tx.TxCursor | null = null; ;) {
      const page: Awaited<ReturnType<typeof tx.list>> = await tx.list(t, {}, after, 200);
      const rows = page.rows.map((r): CsvCell[] => {
        const c = r.categoryId === null ? undefined : byId.get(r.categoryId), parent = c && c.parentId !== null ? byId.get(c.parentId) : undefined, m = ENTRY_META[r.type];
        return [r.date, m.label, m.sign === '+' ? 'in' : 'out', minorToDecimal(r.amountMinor, r.currency), r.currency, (parent ?? c)?.name, parent ? c?.name : null, r.personName, r.sourceName, r.note, r.dueDate, r.receiptCount, r.origin, r.id];
      });
      if (rows.length > 0) await write(toCsv(CSV_HEADERS, rows).slice(head.length));
      n += rows.length;
      onRows(n);
      if (page.next === null) return n;
      after = page.next;
    }
  });
}

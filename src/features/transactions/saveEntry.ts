import * as insights from '@/db/queries/insights';
import * as loans from '@/db/queries/loans';
import * as people from '@/db/queries/people';
import * as tx from '@/db/queries/transactions';
import type { SqlDb } from '@/db/sqldb';
import type { NewTx } from '@/db/validate';
import { LibError } from '@/lib/currency';
import { patchOf, type EntryValues } from './entryModel';

/** The same type, amount, currency, category, person and date is already saved. Nothing was written. */
export class DuplicateEntry extends LibError {
  constructor(readonly matches: readonly tx.Tx[]) { super('ENTRY_DUPLICATE', 'The same entry is already saved.'); }
}
async function addPerson(t: SqlDb, p: EntryValues['person'], now: number): Promise<void> {
  if (p?.isNew) await people.create(t, { id: p.id, name: p.name, aliases: [], phone: null, notes: null }, now);
}
export interface NewEntry { row: NewTx; person: EntryValues['person']; allowDuplicate: boolean; /** Photos, inside the same save: all or nothing. */ attach: (t: SqlDb, entryId: string) => Promise<unknown> }
/** New person, entry and photos in one transaction. The same id again adds nothing. */
export async function saveNew(db: SqlDb, e: NewEntry, now: number): Promise<void> {
  await db.tx(async (t) => {
    if (!e.allowDuplicate) {
      const { amountMinor, currency, categoryId, date, type, personId } = e.row;
      const same = await tx.findDuplicates(t, { amountMinor, currency, categoryId, date, type, personId, excludeIds: [e.row.id] });
      if (same.length > 0) throw new DuplicateEntry(same);
    }
    await addPerson(t, e.person, now);
    await tx.insertMany(t, [e.row], now);
    await e.attach(t, e.row.id);
  });
}
/** Returns the entry as it was, for Undo. */
export async function saveEdit(db: SqlDb, id: string, fields: tx.TxPatch, person: EntryValues['person'], now: number): Promise<tx.Tx> {
  return db.tx(async (t) => {
    const before = await tx.get(t, id);
    if (!before) throw new LibError('TX_NOT_FOUND', 'This entry no longer exists.');
    await addPerson(t, person, now);
    await tx.update(t, id, fields, now);
    return before;
  });
}
export const undoEdit = (db: SqlDb, before: tx.Tx, now: number): Promise<void> => tx.update(db, before.id, patchOf(before), now);

const ALL = { from: '0001-01-01', to: '9999-12-31' } as const;
/** Currencies that have entries, most used first. The main currency always leads. */
export async function usedCurrencies(db: SqlDb, base: string): Promise<string[]> {
  const n = new Map<string, number>();
  for (const r of await insights.totalsByType(db, ALL)) n.set(r.currency, (n.get(r.currency) ?? 0) + r.count);
  for (const r of await loans.totals(db)) n.set(r.currency, n.get(r.currency) ?? 0);
  const rest = [...n].filter(([c]) => c !== base).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([c]) => c);
  return [base, ...rest];
}

import { useCallback } from 'react';
import { entryTitle } from '@/components';
import * as tx from '@/db/queries/transactions';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';

/** Also the Undo of a new entry. A restored entry makes its recording "saved" again, and its photos come back with it. */
export async function restoreEntries(db: SqlDb, ids: readonly string[]): Promise<number> {
  const n = await tx.restore(db, ids, Date.now());
  notifyChanged('transactions', 'batches', 'attachments');
  return n;
}
type Row = Parameters<typeof entryTitle>[0] & { id: string };
/** Moves one entry to Trash, with Undo. */
export function useDeleteEntry(after?: () => void) {
  const db = useDb();
  const { run, error, saving } = useSaveGuard({ once: false });
  const remove = useCallback((row: Row) => {
    void run(() => tx.softDelete(db, [row.id], Date.now()), (n) => {
      notifyChanged('transactions', 'attachments');
      if (n === 0) showToast({ tone: 'info', message: 'This entry was already in Trash' });
      else showToast({ tone: 'success', message: `${entryTitle(row)}: moved to Trash`, action: { label: 'Undo', onPress: async () => { await restoreEntries(db, [row.id]); } } });
      after?.();
    });
  }, [after, db, run]);
  return { remove, error, saving };
}

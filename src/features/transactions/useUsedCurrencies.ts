import { useCallback, useMemo } from 'react';
import type { SqlDb } from '@/db/sqldb';
import { useBaseCurrency } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { usedCurrencies } from './saveEntry';

const NONE = [] as const;
/** Main currency first, then the ones used before. Read only while `open`, because it looks at every entry. */
export function useUsedCurrencies(open: boolean): { codes: readonly string[]; loading: boolean; error: unknown; refresh: () => void } {
  const base = useBaseCurrency();
  const load = useCallback((db: SqlDb) => (open ? usedCurrencies(db, base) : Promise.resolve([base])), [open, base]);
  const q = useQueryState(load, NONE);
  const just = useMemo(() => [base], [base]);
  return { codes: q.status === 'ready' ? q.data : just, loading: q.status === 'loading', error: q.status === 'error' ? q.error : null, refresh: q.refresh };
}

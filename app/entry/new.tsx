import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { ErrorState, RouteError, Screen, SkeletonCard } from '@/components';
import * as people from '@/db/queries/people';
import type { SqlDb } from '@/db/sqldb';
import { useBaseCurrency } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useToday } from '@/features/app/useToday';
import { EntryForm } from '@/features/transactions/EntryForm';
import { emptyValues, readType } from '@/features/transactions/entryModel';
import { LOAN_TYPES } from '@/features/transactions/TypeList';
import { LibError } from '@/lib/currency';

export { RouteError as ErrorBoundary };
const NONE = [] as const;
export default function NewEntry() {
  const p = useLocalSearchParams<{ type?: string; personId?: string; group?: string }>();
  const base = useBaseCurrency(), today = useToday(), personId = p.personId || null;
  const load = useCallback(async (db: SqlDb) => {
    const person = personId === null ? null : await people.get(db, personId);
    if (person === undefined) throw new LibError('PERSON_NOT_FOUND', 'This person no longer exists.');
    return { person: person && { id: person.id, name: person.name, isNew: false } };
  }, [personId]);
  const q = useQueryState(load, NONE);
  const data = q.status === 'ready' ? q.data : null;
  if (q.status === 'error') return <Screen title="Add entry" back><ErrorState error={q.error} onRetry={q.refresh} /></Screen>;
  if (data === null) return <Screen title="Add entry" back><SkeletonCard lines={3} /></Screen>;
  // The date is fixed when the form opens; it does not jump at midnight.
  return <EntryForm tx={null} initial={emptyValues({ type: readType(p.type), currency: base, date: today, person: data.person })} types={p.group === 'loan' || personId !== null ? LOAN_TYPES : undefined} />;
}

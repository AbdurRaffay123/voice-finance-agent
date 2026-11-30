import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { ErrorState, RouteError, Screen, SkeletonList } from '@/components';
import * as categories from '@/db/queries/categories';
import * as people from '@/db/queries/people';
import type { SqlDb } from '@/db/sqldb';
import { useQueryState } from '@/features/app/useQueryState';
import { NO_CATEGORY, NO_FILTERS, readParams } from '@/features/transactions/filters';
import { SearchScreen } from '@/features/transactions/SearchScreen';

export { RouteError as ErrorBoundary };
const NONE = [] as const;
export default function Search() {
  const p = useLocalSearchParams<{ categoryId?: string; personId?: string; from?: string; to?: string; type?: string }>();
  const { categoryId, personId, from, to, type } = p;
  const params = useMemo(() => readParams({ categoryId, personId, from, to, type }), [categoryId, personId, from, to, type]);
  const load = useCallback(async (db: SqlDb) => {
    const bad = [...params.bad];
    const none = params.categoryId === NO_CATEGORY, category = params.categoryId === null || none ? null : await categories.get(db, params.categoryId), person = params.personId === null ? null : await people.get(db, params.personId);
    if (category === undefined) bad.push('this category no longer exists');
    if (person === undefined) bad.push('this person no longer exists');
    return {
      bad,
      initial: { ...NO_FILTERS, types: params.types, from: params.from, to: params.to, category: none ? 'none' as const : category ? { id: category.id, name: category.name } : null, person: person ? { id: person.id, name: person.name } : null },
    };
  }, [params]);
  const q = useQueryState(load, NONE);
  if (q.status === 'loading') return <Screen title="Search" back><SkeletonList rows={6} /></Screen>;
  if (q.status === 'error') return <Screen title="Search" back><ErrorState error={q.error} onRetry={q.refresh} /></Screen>;
  return <SearchScreen initial={q.data.initial} bad={q.data.bad} />;
}

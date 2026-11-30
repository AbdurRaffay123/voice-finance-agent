import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, Chip, EmptyState, ErrorState, Field, Screen, Skeleton } from '@/components';
import type { TxFilter } from '@/db/queries/transactions';
import type { SqlDb } from '@/db/sqldb';
import { useQueryState } from '@/features/app/useQueryState';
import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import { EntryList, FlowTotals } from './EntryList';
import { filterChips, toTxFilter, type Filters } from './filters';
import { FilterSheets, type FilterSheet } from './FilterSheets';
import { loadFilterTotals } from './listItems';
import { entryCount, totalPerCurrency } from './totals';
import { useDeleteEntry } from './useDeleteEntry';

const TOPICS = ['transactions', 'categories', 'people', 'attachments'] as const;
/** "23 entries" and what they add up to, per currency. */
function Summary({ filter }: { filter: TxFilter }) {
  const load = useCallback(async (db: SqlDb) => totalPerCurrency(await loadFilterTotals(db, filter)), [filter]);
  const q = useQueryState(load, TOPICS);
  if (q.status === 'loading') return <View className="px-4 py-2"><Skeleton width="60%" height={24} /></View>;
  if (q.status === 'error') return <View className="px-4 py-2"><ErrorState compact title="The total could not be read" error={q.error} onRetry={q.refresh} /></View>;
  const n = q.data.reduce((s, t) => s + t.count, 0);
  if (n === 0) return null;
  return (
    <View className="px-4 py-2" accessibilityLiveRegion="polite">
      <AppText weight="semibold">{entryCount(n)}</AppText>
      {q.data.some((t) => t.expenseMinor > 0 || t.incomeMinor > 0) ? <FlowTotals totals={q.data} /> : null}
    </View>
  );
}
export interface SearchScreenProps { initial: Filters; /** Route values that could not be used. */ bad: readonly string[] }
export function SearchScreen({ initial, bad }: SearchScreenProps) {
  const [filters, setFilters] = useState(initial);
  const [text, setText] = useState(initial.search);
  const [sheet, setSheet] = useState<FilterSheet>(null);
  const { remove, error } = useDeleteEntry();
  // Waits until typing pauses, so each letter does not start a query.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === text ? f : { ...f, search: text })), 300);
    return () => clearTimeout(t);
  }, [text]);
  const key = JSON.stringify(toTxFilter(filters));
  const filter = useMemo(() => JSON.parse(key) as TxFilter | null, [key]);
  const chips = filterChips(filters);
  return (
    <Screen title="Search" back scroll={false} footer={<>
      {error !== null ? <ErrorState compact title="Not moved to Trash" error={error} /> : null}
      <Button testID="search-filters" label={chips.length === 0 ? 'Filters' : `Filters (${chips.length})`} icon="filter" kind={filter === null ? 'primary' : 'secondary'} onPress={() => setSheet('menu')} />
    </>}>
      <View className="gap-2 px-4 pb-2">
        <Field testID="search-text" label="Search entries" hideLabel placeholder="Note, category, person or source" value={text} onChangeText={setText} maxLength={LIMITS.search} autoCorrect={false} returnKeyType="search"
          autoFocus={chips.length === 0} onSubmitEditing={() => setFilters((f) => ({ ...f, search: text }))} />
        {chips.length > 0 ? <View className="flex-row flex-wrap gap-2">{chips.map((c) => <Chip key={c.key} label={`${c.label}  (remove)`} icon="x" onPress={() => setFilters({ ...c.without, search: filters.search })} />)}</View> : null}
        {bad.length > 0 ? <ErrorState compact title="Some filters were not used" error={new LibError('SEARCH_PARAMS', `Not understood: ${bad.join('; ')}.`)} /> : null}
      </View>
      {filter === null ? <EmptyState icon="search" title="What are you looking for?" message="Type a word, or tap Filters to choose a date, person, category, amount or receipt." />
        : <EntryList key={key} filter={filter} onDelete={remove} header={<Summary filter={filter} />} empty={<EmptyState icon="search" title="Nothing found" message="Check the spelling, or remove a filter." />} />}
      <FilterSheets sheet={sheet} setSheet={setSheet} filters={filters} onChange={setFilters} />
    </Screen>
  );
}

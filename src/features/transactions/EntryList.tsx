import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { memo, useCallback, useMemo, type ReactElement } from 'react';
import { View } from 'react-native';
import { AmountText, AppText, EntryRow, ErrorState, SkeletonList, SwipeRow } from '@/components';
import type { TxCursor, TxFilter, TxListRow } from '@/db/queries/transactions';
import type { SqlDb } from '@/db/sqldb';
import { usePagedQuery } from '@/features/app/useQueryState';
import { useToday } from '@/features/app/useToday';
import type { LocalDate } from '@/lib/dates';
import { dayTitle, groupByDay, loadEntries, type DayLine, type ListItem } from './listItems';
import { openEntry } from './nav';
import { entryCount, type FlowTotal } from './totals';

/** "-Rs 500.00  +Rs 2,000.00", one pair per currency. Loans are not spending, so a loans-only day shows its count. */
export function FlowTotals({ totals }: { totals: readonly FlowTotal[] }) {
  const flows = totals.filter((t) => t.expenseMinor > 0 || t.incomeMinor > 0);
  return (
    <View className="flex-row flex-wrap items-center gap-x-4">
      {flows.map((t) => (
        <View key={t.currency} className="flex-row flex-wrap gap-x-4">
          {t.expenseMinor > 0 ? <AmountText minor={t.expenseMinor} currency={t.currency} tone="expense" mark="minus" showIcon /> : null}
          {t.incomeMinor > 0 ? <AmountText minor={t.incomeMinor} currency={t.currency} tone="income" mark="plus" showIcon /> : null}
        </View>
      ))}
      {flows.length === 0 ? <AppText tone="inkMuted">{entryCount(totals.reduce((n, t) => n + t.count, 0))}</AppText> : null}
    </View>
  );
}
const DayHeader = memo(function DayHeader({ day, today }: { day: DayLine; today: LocalDate }) {
  return (
    <View className="min-h-target justify-center bg-surface-alt px-4 py-2">
      <AppText weight="semibold" accessibilityRole="header">{dayTitle(day.date, today)}</AppText>
      <FlowTotals totals={day.totals} />
    </View>
  );
});
/** Edit and Delete are also on the entry's own screen. */
const Row = memo(function Row({ row, onDelete }: { row: TxListRow; onDelete: (row: TxListRow) => void }) {
  return (
    <SwipeRow actions={[{ key: 'edit', label: 'Edit', icon: 'pencil', tone: 'neutral', onPress: () => openEntry(row.id) }, { key: 'delete', label: 'Delete', icon: 'trash-2', tone: 'danger', onPress: () => onDelete(row) }]}>
      <EntryRow row={row} onPress={openEntry} />
    </SwipeRow>
  );
});

const TOPICS = ['transactions', 'categories', 'people', 'attachments'] as const;
const keyOf = (i: ListItem): string => i.key;
const typeOf = (i: ListItem): string => i.kind;
export interface EntryListProps { /** Must be stable (module constant or useMemo). */ filter: TxFilter; onDelete: (row: TxListRow) => void; /** Shown once the first page is there, so its own query never delays the list. */ header?: ReactElement; empty: ReactElement }
/** Entries grouped by day, newest first, read page by page. */
export function EntryList({ filter, onDelete, header, empty }: EntryListProps) {
  const today = useToday();
  const fetch = useCallback((db: SqlDb, after: TxCursor | null) => loadEntries(db, filter, after), [filter]);
  const q = usePagedQuery(fetch, TOPICS);
  const rows = q.status === 'ready' ? q.rows : null;
  const items = useMemo(() => (rows ? groupByDay(rows) : []), [rows]);
  // Keyed by row: a recycled view must never carry an open swipe to another entry.
  const renderItem = useCallback(({ item }: { item: ListItem }) => (item.kind === 'day' ? <DayHeader day={item.day} today={today} /> : <Row key={item.key} row={item.row} onDelete={onDelete} />), [today, onDelete]);
  if (q.status === 'loading') return <View className="flex-1 px-4"><SkeletonList rows={8} /></View>;
  if (q.status === 'error') return <View className="flex-1 p-4"><ErrorState title="Your entries could not be read" error={q.error} onRetry={q.refresh} /></View>;
  return (
    <FlashList data={items} renderItem={renderItem} keyExtractor={keyOf} getItemType={typeOf} onEndReached={q.loadMore} onEndReachedThreshold={0.6} keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header} ListEmptyComponent={empty}
      ListFooterComponent={<View className="px-4 pb-4 pt-2">{q.moreError ? <ErrorState compact title="More entries could not be read" error={q.moreError} onRetry={q.loadMore} /> : q.loadingMore ? <SkeletonList rows={2} /> : null}</View>} />
  );
}
export const openTrash = (): void => router.push('/trash');

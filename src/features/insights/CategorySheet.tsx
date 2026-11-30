import { router } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';
import { AmountText, AppText, BottomSheet, Button, CategoryIcon, EntryRow, ErrorState, ListRow, SkeletonList } from '@/components';
import type { Flow } from '@/db/queries/insights';
import type { SqlDb } from '@/db/sqldb';
import { useQueryState } from '@/features/app/useQueryState';
import { NO_CATEGORY } from '@/features/transactions/filters';
import { formatDate, type DateRange } from '@/lib/dates';
import { donutSegments, type CategorySum } from './aggregate';
import { loadCategoryEntries, type InsightsView } from './load';
import type { CompareWords, Words } from './period';
import { changeSentence, percentText, plural, say } from './sentences';

/** rest = the categories behind Other. id null = entries without a category. */
export type Drill = { kind: 'rest' } | { kind: 'one'; id: string | null };
export interface CategorySheetProps { drill: Drill | null; onDrill: (d: Drill | null) => void; type: Flow; view: InsightsView; base: string; words: Words; compare: CompareWords; range: DateRange }

export function CategorySheet({ drill, onDrill, type, view, base, words, compare, range }: CategorySheetProps) {
  const { sums, categoryChange } = view[type], rest = donutSegments(sums).find((s) => s.members.length > 1)?.members ?? [];
  const one = drill?.kind === 'one' ? sums.find((c) => c.id === drill.id) : undefined;
  const fromRest = one !== undefined && rest.includes(one);
  const seeAll = (id: string | null) => {
    onDrill(null);
    router.push({ pathname: '/search', params: { type, from: range.from, to: range.to, categoryId: id ?? NO_CATEGORY } });
  };
  return (
    <BottomSheet open={drill !== null} onClose={() => onDrill(null)} title={one?.name ?? 'Other categories'} height="tall"
      footer={one || fromRest ? (
        <>
          {fromRest ? <Button kind="secondary" icon="chevron-left" label="All other categories" onPress={() => onDrill({ kind: 'rest' })} /> : null}
          {one ? <Button label="See all entries" icon="list" onPress={() => seeAll(one.id)} /> : null}
        </>
      ) : undefined}>
      {one ? (
        <One sum={one} type={type} base={base} approx={view.totals.approx} share={`${percentText(one.percent, one.totalMinor)} of ${type === 'expense' ? words.spending : words.income}, ${plural(one.count, 'entry', 'entries')}.`}
          change={categoryChange[one.id ?? 'none']?.kind === 'none' ? null : changeSentence(categoryChange[one.id ?? 'none'] ?? { kind: 'none' }, compare, type === 'expense' ? 'Spending' : 'Income')}
          range={range} onEntry={(id) => { onDrill(null); router.push({ pathname: '/entry/[id]', params: { id } }); }} />
      ) : drill?.kind === 'one' ? <AppText>There are no entries in this category any more for this period.</AppText>
        : rest.map((c) => (
          <ListRow key={c.id ?? 'none'} title={c.name} subtitle={`${percentText(c.percent, c.totalMinor)} · ${plural(c.count, 'entry', 'entries')}`} left={<CategoryIcon icon={c.icon} color={null} />}
            label={`${c.name}, ${say(c.totalMinor, base, view.totals.approx)}, ${percentText(c.percent, c.totalMinor)}`} onPress={() => onDrill({ kind: 'one', id: c.id })}
            right={<View className="max-w-[48%]"><AmountText minor={c.totalMinor} currency={base} tone={type} mark={type === 'expense' ? 'minus' : 'plus'} approx={view.totals.approx} /></View>} />
        ))}
    </BottomSheet>
  );
}

function One({ sum, type, base, approx, share, change, range, onEntry }: { sum: CategorySum; type: Flow; base: string; approx: boolean; share: string; change: string | null; range: DateRange; onEntry: (id: string) => void }) {
  const load = useCallback((db: SqlDb) => loadCategoryEntries(db, type, sum.id, { from: range.from, to: range.to }), [type, sum.id, range.from, range.to]);
  const q = useQueryState(load, ['transactions', 'categories', 'people', 'attachments']);
  return (
    <View className="gap-3">
      <AmountText minor={sum.totalMinor} currency={base} tone={type} mark={type === 'expense' ? 'minus' : 'plus'} size="amount" showIcon approx={approx} />
      <AppText>{share}</AppText>
      {change ? <AppText>{change}</AppText> : null}
      {sum.parts.map((p) => (
        <View key={p.id} accessible accessibilityLabel={`${p.name}, ${say(p.totalMinor, base, approx)}, ${plural(p.count, 'entry', 'entries')}`} className="min-h-target flex-row items-center justify-between gap-3">
          <AppText className="flex-1">{p.name}</AppText>
          <View className="max-w-[55%]"><AmountText minor={p.totalMinor} currency={base} tone={type} mark="none" approx={approx} /></View>
        </View>
      ))}
      <AppText size="title" accessibilityRole="header">Latest entries</AppText>
      {q.status === 'loading' ? <SkeletonList rows={3} /> : q.status === 'error' ? <ErrorState compact error={q.error} onRetry={q.refresh} /> : (
        <View style={{ marginHorizontal: -16 }}>
          {q.data.rows.length === 0 ? <AppText className="px-4">No entries.</AppText> : q.data.rows.map((r) => <EntryRow key={r.id} row={r} onPress={onEntry} extra={formatDate(r.date, 'short')} />)}
        </View>
      )}
    </View>
  );
}

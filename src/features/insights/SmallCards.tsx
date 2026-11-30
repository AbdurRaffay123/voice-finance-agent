import { router } from 'expo-router';
import { View } from 'react-native';
import { AmountText, AppText, balanceSentence, balanceTone, Card, EntryRow, ErrorState, Icon, ListRow, PersonAvatar, SectionHeader, SkeletonCard } from '@/components';
import { useQueryState } from '@/features/app/useQueryState';
import type { SqlDb } from '@/db/sqldb';
import { formatDate, type DateRange } from '@/lib/dates';
import { useCallback, type ReactNode } from 'react';
import { ChartCard } from './ChartCard';
import { loadLoans, type InsightsView } from './load';
import type { CompareWords, Words } from './period';
import { averageSentence, biggestSentence, CANNOT_COMPARE, loansSentence, loanTotalLines, say } from './sentences';

export function BiggestCard({ view, base, words, range }: { view: InsightsView; base: string; words: Words; range: DateRange }) {
  if (view.biggest.length === 0 && view.missing.length === 0) return null;
  return (
    <Card>
      <SectionHeader title="Biggest expenses" actionLabel={view.biggest.length > 0 ? 'See all' : undefined}
        onAction={() => router.push({ pathname: '/search', params: { type: 'expense', from: range.from, to: range.to } })} />
      <View style={{ marginHorizontal: -16 }}>
        {view.biggest.map((b) => (
          <EntryRow key={b.row.id} row={b.row} onPress={(id) => router.push({ pathname: '/entry/[id]', params: { id } })}
            extra={[formatDate(b.row.date, 'short'), b.row.currency === base ? null : say(b.baseMinor, base, true)].filter(Boolean).join(' · ')} />
        ))}
      </View>
      <View className="flex-row gap-2 pt-2">
        <Icon name="info" size={20} tone="primary" />
        <AppText weight="medium" className="flex-1">{biggestSentence(view.biggest[0], base, view.totals, words, view.missing.some((m) => m.type === 'expense'))}</AppText>
      </View>
    </Card>
  );
}

export function AverageCard({ view, base, compare }: { view: InsightsView; base: string; compare: CompareWords }) {
  const known = !view.missing.some((m) => m.type === 'expense') || view.averageMinor > 0;
  return (
    <ChartCard title="Average per day" sentence={known ? averageSentence(view.averageMinor, view.days, base, view.averageChange, compare) : 'These amounts have no exchange rate, so there is no average.'}>
      {known ? <AmountText minor={view.averageMinor} currency={base} tone="expense" mark="minus" size="amount" showIcon approx /> : null}
      {view.averageChange.kind === 'unknown' ? <AppText tone="inkMuted">{CANNOT_COMPARE}</AppText> : null}
    </ChartCard>
  );
}

/** All time, not only the period. Each debt stays in its own currency. */
export function LoansCard({ base }: { base: string }) {
  const load = useCallback((db: SqlDb) => loadLoans(db, base), [base]);
  const q = useQueryState(load, ['transactions', 'people']);
  if (q.status === 'loading') return <SkeletonCard lines={3} />;
  if (q.status === 'error') return <ErrorState title="Loans could not be read" error={q.error} onRetry={q.refresh} />;
  const { totals, balances, shown, more } = q.data;
  return (
    <ChartCard title="Loans" subtitle="All time, not only this period" sentence={loansSentence(balances)} numbers={totals.flatMap(loanTotalLines)}>
      {balances.flatMap((b) => [
        b.owedToMeMinor > 0 ? <Total key={`${b.currency}in`} label="Owed to you"><AmountText minor={b.owedToMeMinor} currency={b.currency} tone="owedToMe" size="title" showIcon /></Total> : null,
        b.iOweMinor > 0 ? <Total key={`${b.currency}out`} label="You owe"><AmountText minor={b.iOweMinor} currency={b.currency} tone="iOwe" size="title" showIcon /></Total> : null,
      ])}
      {shown.map((p) => {
        const text = balanceSentence(p.name, p.balanceMinor, p.currency);
        return <ListRow key={`${p.personId}${p.currency}`} title={text} left={<PersonAvatar name={p.name} />} right={<Icon name={balanceTone(p.balanceMinor) === 'owedToMe' ? 'hand-coins' : 'landmark'} tone={p.balanceMinor > 0 ? 'owedToMe' : 'iOwe'} />}
          label={`${text}. Opens ${p.name}.`} onPress={() => router.push({ pathname: '/people/[id]', params: { id: p.personId } })} />;
      })}
      <ListRow icon="list" title={more > 0 ? `See all loans (${more} more)` : 'See all loans'} onPress={() => router.push('/loans')} />
    </ChartCard>
  );
}
function Total({ label, children }: { label: string; children: ReactNode }) {
  return <View className="flex-row items-center justify-between gap-3"><AppText className="shrink">{label}</AppText><View className="max-w-[60%]">{children}</View></View>;
}

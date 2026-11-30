import { router } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';
import { AmountText, AppText, balanceSentence, Button, Card, ErrorState, Icon, MONEY_META, SkeletonCard, SkeletonList, SectionHeader, EmptyState, EntryRow } from '@/components';
import type { SqlDb } from '@/db/sqldb';
import { useBaseCurrency, useWeekStart } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { dateParts, formatDate, type LocalDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { dayTitle } from './listItems';
import { loadHomeMoney, loadHomeOwed, loadRecent, type HomeMoney, type HomeOwed } from './homeData';
import { openEntry, openSearch } from './nav';
import { SumText } from './SumText';
import { sumSentence, type OwedSide } from './totals';

function MoneyView({ data, today, base }: { data: HomeMoney; today: LocalDate; base: string }) {
  const { sums, ranges } = data;
  const last = dateParts(ranges.month.to).day, left = sums.leftMonth;
  const minus = left.has && left.minor < 0;
  return (
    <View className="gap-3">
      <Card tone="expense" testID="home-month" label={`Spent this month ${sumSentence(sums.spentMonth, base)}. Opens these entries.`} onPress={() => openSearch('expense', ranges.month)}>
        <View className="gap-1">
          <AppText weight="medium">Spent this month</AppText>
          <SumText sum={sums.spentMonth} base={base} tone="expense" size="hero" showIcon />
          <AppText tone="inkMuted">{`${formatDate(today, 'month')}, day ${dateParts(today).day} of ${last}`}</AppText>
        </View>
      </Card>
      <View className="flex-row gap-3">
        {([['Today', sums.spentToday, ranges.today], ['This week', sums.spentWeek, ranges.week]] as const).map(([label, sum, range]) => (
          <Card key={label} className="flex-1" testID={label === 'Today' ? 'home-today' : 'home-week'} label={`Spent ${label.toLowerCase()} ${sumSentence(sum, base)}. Opens these entries.`} onPress={() => openSearch('expense', range)}>
            <AppText weight="medium">{`Spent ${label.toLowerCase()}`}</AppText>
            <SumText sum={sum} base={base} tone="expense" size="title" />
          </Card>
        ))}
      </View>
      <View className="flex-row gap-3">
        <Card className="flex-1" testID="home-in" label={`Came in this month ${sumSentence(sums.inMonth, base)}. Opens these entries.`} onPress={() => openSearch('income', ranges.month)}>
          <View className="flex-row items-center gap-1"><Icon name="arrow-down-left" size={20} tone="income" /><AppText weight="medium" className="shrink">Came in</AppText></View>
          <SumText sum={sums.inMonth} base={base} tone="income" size="title" />
          <AppText tone="inkMuted">this month</AppText>
        </Card>
        <Card className="flex-1" testID="home-left">
          <View className="flex-row items-center gap-1"><Icon name="wallet" size={20} /><AppText weight="medium" className="shrink">{minus ? 'Overspent' : 'Left'}</AppText></View>
          <SumText sum={left} base={base} tone={minus ? 'expense' : 'neutral'} size="title" />
          <AppText tone="inkMuted">came in minus spent</AppText>
        </Card>
      </View>
      {sums.missing ? (
        <Card tone="warning">
          <View className="gap-3">
            <View className="flex-row items-center gap-2"><Icon name="triangle-alert" tone="warning" /><AppText className="flex-1">Some money has no exchange rate, so it is not in these totals.</AppText></View>
            <Button label="Add an exchange rate" kind="secondary" icon="arrow-left-right" onPress={() => router.push('/settings/rates')} />
          </View>
        </Card>
      ) : null}
    </View>
  );
}
export function HomeMoneyCards({ today }: { today: LocalDate }) {
  const base = useBaseCurrency(), weekStart = useWeekStart();
  const load = useCallback((db: SqlDb) => loadHomeMoney(db, today, weekStart, base), [today, weekStart, base]);
  const q = useQueryState(load, ['transactions', 'rates']);
  if (q.status === 'loading') return <View className="gap-3"><SkeletonCard lines={2} /><SkeletonCard lines={1} /><SkeletonCard lines={1} /></View>;
  if (q.status === 'ready') return <MoneyView data={q.data} today={today} base={base} />;
  return (
    <View className="gap-3">
      <ErrorState title="Your totals could not be read" error={q.error} onRetry={q.refresh} />
      {q.stale ? <><AppText tone="inkMuted">Last totals that could be read:</AppText><MoneyView data={q.stale} today={today} base={base} /></> : null}
    </View>
  );
}

function OwedCard({ side, title, none, data }: { side: 'owedToMe' | 'iOwe'; title: string; none: string; data: OwedSide }) {
  const empty = data.totals.length === 0;
  const spoken = empty ? none : [title, ...data.totals.map((t) => formatMoney(t.minor, t.currency)), ...data.people.map((p) => balanceSentence(p.name, p.balanceMinor, p.currency))].join('. ');
  return (
    <Card tone={empty ? 'plain' : side} testID={`home-${side}`} label={`${spoken}. Opens loans.`} onPress={() => router.push('/loans')}>
      <View className="gap-1">
        <View className="flex-row items-center gap-2"><Icon name={MONEY_META[side].icon ?? 'scale'} size={22} tone={side} /><AppText weight="medium" className="flex-1">{title}</AppText><Icon name="chevron-right" size={20} tone="inkMuted" /></View>
        {empty ? <AppText tone="inkMuted">{none}</AppText> : null}
        {data.totals.map((t) => <AmountText key={t.currency} minor={t.minor} currency={t.currency} tone={side} size="heading" />)}
        {data.people.map((p) => <AppText key={`${p.personId}-${p.currency}`}>{balanceSentence(p.name, p.balanceMinor, p.currency)}</AppText>)}
        {data.more > 0 ? <AppText tone="inkMuted">{`and ${data.more} more ${data.more === 1 ? 'person' : 'people'}`}</AppText> : null}
      </View>
    </Card>
  );
}
function OwedView({ data }: { data: HomeOwed }) {
  return (
    <View className="gap-3">
      <OwedCard side="owedToMe" title="Owed to you" none="Nobody owes you money." data={data.owedToMe} />
      <OwedCard side="iOwe" title="You owe" none="You owe nobody." data={data.iOwe} />
    </View>
  );
}
export function HomeOwedCards() {
  const base = useBaseCurrency();
  const load = useCallback((db: SqlDb) => loadHomeOwed(db, base), [base]);
  const q = useQueryState(load, ['transactions', 'people']);
  if (q.status === 'loading') return <View className="gap-3"><SkeletonCard lines={1} /><SkeletonCard lines={1} /></View>;
  if (q.status === 'ready') return <OwedView data={q.data} />;
  return <ErrorState title="Your loans could not be read" error={q.error} onRetry={q.refresh} />;
}

const RECENT_TOPICS = ['transactions', 'categories', 'people', 'attachments'] as const;
export function HomeRecent({ today }: { today: LocalDate }) {
  const q = useQueryState(loadRecent, RECENT_TOPICS);
  const some = q.status === 'ready' && q.data.length > 0;
  return (
    <View>
      <SectionHeader title="Latest entries" actionLabel={some ? 'See all' : undefined} onAction={some ? () => router.push('/transactions') : undefined} />
      {q.status === 'loading' ? <SkeletonList rows={5} /> : q.status === 'error' ? <ErrorState title="Your entries could not be read" error={q.error} onRetry={q.refresh} />
        : some ? <View className="-mx-4">{q.data.map((row) => <EntryRow key={row.id} row={row} onPress={openEntry} extra={dayTitle(row.date, today)} />)}</View>
          : <EmptyState icon="mic" title="No entries yet" message="Tap the mic and tell me what you spent today." />}
    </View>
  );
}

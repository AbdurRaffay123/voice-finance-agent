import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useCallback, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { AmountText, AppText, balanceSentence, balanceTone, Button, Card, EmptyState, ErrorState, Icon, ListRow, PersonAvatar, Screen, SectionHeader, SegmentedControl, SkeletonCard, SkeletonList, SwitchRow } from '@/components';
import * as loans from '@/db/queries/loans';
import * as people from '@/db/queries/people';
import { allPages, type SqlDb } from '@/db/sqldb';
import { useBaseCurrency } from '@/features/app/SettingsProvider';
import { usePagedQuery, useQueryState } from '@/features/app/useQueryState';
import { useToday } from '@/features/app/useToday';
import { addDays } from '@/lib/dates';
import { baseFirst, byDue, DUE_SOON_DAYS, dueInfo, loanSentence, overpaidSentence, totalLines } from './loanLogic';
import { LoanRow } from './LoanRow';
import { LoanSheet } from './LoanSheet';
import { NewLoanSheet } from './NewLoanSheet';
import { RepaymentSheet } from './RepaymentSheet';

const TOPICS = ['transactions', 'people'] as const;
const loadSummary = async (db: SqlDb) => ({ totals: await people.balanceTotals(db), allTime: await loans.totals(db), over: await loans.overpayments(db, {}) });
const loadBalances = (db: SqlDb) => people.balances(db, { includeSettled: false });
const VIEWS = [{ value: 'people', label: 'People', icon: 'users' }, { value: 'loans', label: 'Loans', icon: 'list' }] as const;
const PAD = { padding: 16, paddingBottom: 32 } as const;

function TotalCard({ tone, title, none, rows }: { tone: 'owedToMe' | 'iOwe'; title: string; none: string; rows: { currency: string; minor: number }[] }) {
  return (
    <Card tone={tone} className="gap-2">
      <View className="flex-row items-center gap-2"><Icon name={tone === 'owedToMe' ? 'hand-coins' : 'landmark'} tone={tone} /><AppText weight="medium" className="flex-1">{title}</AppText></View>
      {rows.length === 0 ? <AppText size="title">{none}</AppText> : rows.map((r, i) => <AmountText key={r.currency} minor={r.minor} currency={r.currency} tone={tone} mark="none" size={i === 0 ? 'hero' : 'heading'} />)}
    </Card>
  );
}
function DueSoon({ onOpen }: { onOpen: (id: string) => void }) {
  const today = useToday();
  const load = useCallback((db: SqlDb) => allPages((after: loans.LoanCursor | null) => loans.openLoans(db, { dueOnOrBefore: addDays(today, DUE_SOON_DAYS) }, after, 200)), [today]);
  const q = useQueryState(load, TOPICS);
  if (q.status === 'loading') return <SkeletonCard lines={1} />;
  if (q.status === 'error') return <ErrorState compact title="Due dates could not be read" error={q.error} onRetry={q.refresh} />;
  if (q.data.length === 0) return null;
  const rows = [...q.data].sort(byDue);
  return (
    <Card tone="warning">
      <SectionHeader title="Due now or soon" />
      {rows.slice(0, 5).map((l) => <ListRow key={l.id} icon={dueInfo(l.dueDate!, today).kind === 'overdue' ? 'triangle-alert' : 'calendar'} title={loanSentence(l)} subtitle={dueInfo(l.dueDate!, today).text} onPress={() => onOpen(l.id)} />)}
      {rows.length > 5 ? <AppText>{`And ${rows.length - 5} more. See them in Loans below.`}</AppText> : null}
    </Card>
  );
}

/** Who owes me, whom do I owe. */
export function LoansScreen() {
  const base = useBaseCurrency();
  const [view, setView] = useState<'people' | 'loans'>('people');
  const [openLoan, setOpenLoan] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'new' | 'repay' | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const closeLoan = useCallback(() => setOpenLoan(null), []);
  const summary = useQueryState(loadSummary, TOPICS);
  const none = summary.status === 'ready' && summary.data.allTime.length === 0;

  const header = summary.status === 'loading' ? <View className="gap-4 pb-4"><SkeletonCard lines={1} /><SkeletonCard lines={1} /></View>
    : summary.status === 'error' ? <ErrorState error={summary.error} onRetry={summary.refresh} /> : (
      <View className="gap-4 pb-4">
        <TotalCard tone="owedToMe" title="People owe you" none="No one owes you" rows={baseFirst(summary.data.totals, base).filter((t) => t.owedToMeMinor > 0).map((t) => ({ currency: t.currency, minor: t.owedToMeMinor }))} />
        <TotalCard tone="iOwe" title="You owe" none="You owe no one" rows={baseFirst(summary.data.totals, base).filter((t) => t.iOweMinor > 0).map((t) => ({ currency: t.currency, minor: t.iOweMinor }))} />
        <DueSoon onOpen={setOpenLoan} />
        {summary.data.over.map((o) => <Card key={`${o.personId}${o.currency}${o.direction}`} tone="warning"><View className="flex-row items-center gap-2"><Icon name="info" tone="warning" /><AppText className="flex-1">{overpaidSentence(o)}</AppText></View></Card>)}
        <SegmentedControl label="Show" options={VIEWS} value={view} onChange={setView} />
      </View>
    );
  const allTime = summary.status === 'ready' ? (
    <View className="gap-1 pt-6">
      <SectionHeader title="All time" />
      {baseFirst(summary.data.allTime, base).flatMap((t) => totalLines(t).map((line) => <AppText key={`${t.currency}${line}`}>{line}</AppText>))}
    </View>
  ) : undefined;

  return (
    <Screen title="Loans" back scroll={false} footer={(
      <View className="flex-row gap-2">
        <View className="flex-1"><Button testID="loans-new" label="New loan" icon="plus" kind={none ? 'primary' : 'secondary'} onPress={() => setSheet('new')} /></View>
        {none ? null : <View className="flex-1"><Button testID="loans-repay" label="Repayment" icon="undo" onPress={() => setSheet('repay')} /></View>}
      </View>
    )}>
      {none ? <EmptyState icon="hand-coins" title="No loans yet" message="Say “I lent Ali 5,000” to the mic, or tap New loan. Then you see here who owes you and whom you owe." />
        : view === 'people' ? <PeopleList header={header} footer={allTime} /> : <LoanList header={header} onOpen={setOpenLoan} />}
      <LoanSheet loanId={openLoan} onClose={closeLoan} />
      <NewLoanSheet open={sheet === 'new'} onClose={closeSheet} />
      <RepaymentSheet open={sheet === 'repay'} onClose={closeSheet} />
    </Screen>
  );
}

function PeopleList({ header, footer }: { header: ReactElement; footer?: ReactElement }) {
  const q = useQueryState(loadBalances, TOPICS);
  if (q.status === 'error') return <View className="p-4"><ErrorState error={q.error} onRetry={q.refresh} /></View>;
  return (
    <FlashList data={q.status === 'ready' ? q.data : []} keyExtractor={(b) => `${b.personId}${b.currency}`} contentContainerStyle={PAD} ListHeaderComponent={header} ListFooterComponent={footer}
      ListEmptyComponent={q.status === 'loading' ? <SkeletonList rows={4} /> : <EmptyState icon="circle-check" title="All settled" message="Every loan is paid back." />}
      renderItem={({ item: b }) => (
        <ListRow testID={`balance-${b.personId}`} title={b.name} subtitle={b.balanceMinor > 0 ? 'owes you' : 'you owe'} left={<PersonAvatar name={b.name} />} label={balanceSentence(b.name, b.balanceMinor, b.currency)}
          right={<View className="max-w-[45%]"><AmountText minor={Math.abs(b.balanceMinor)} currency={b.currency} tone={balanceTone(b.balanceMinor)} mark="none" showIcon /></View>}
          onPress={() => router.push({ pathname: '/people/[id]', params: { id: b.personId } })} />
      )} />
  );
}
function LoanList({ header, onOpen }: { header: ReactElement; onOpen: (id: string) => void }) {
  const today = useToday();
  const [closed, setClosed] = useState(false);
  const fetch = useCallback((db: SqlDb, after: loans.LoanCursor | null) => loans.list(db, { includeClosed: closed }, after, 50), [closed]);
  const q = usePagedQuery(fetch, TOPICS);
  return (
    <FlashList data={q.status === 'ready' ? q.rows : []} keyExtractor={(l) => l.id} contentContainerStyle={PAD} onEndReached={q.loadMore} onEndReachedThreshold={0.5}
      ListHeaderComponent={<>{header}<SwitchRow title="Show paid loans" value={closed} onChange={setClosed} /></>}
      ListEmptyComponent={q.status === 'loading' ? <SkeletonList rows={4} /> : q.status === 'error' ? <ErrorState error={q.error} onRetry={q.refresh} />
        : <EmptyState icon="circle-check" title="No open loans" message="Every loan is paid back. Switch on Show paid loans to see them." />}
      ListFooterComponent={q.status === 'ready' && q.moreError ? <ErrorState compact error={q.moreError} onRetry={q.loadMore} /> : q.status === 'ready' && q.loadingMore ? <SkeletonList rows={2} /> : null}
      renderItem={({ item }) => <LoanRow loan={item} today={today} onPress={(l) => onOpen(l.id)} />} />
  );
}

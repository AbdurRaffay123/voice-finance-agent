import { FlashList } from '@shopify/flash-list';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AmountText, AppText, balanceSentence, balanceTone, Badge, Button, Card, EmptyState, EntryRow, ErrorState, goBack, Icon, IconButton, Screen, SectionHeader, SkeletonCard, SkeletonList } from '@/components';
import * as loans from '@/db/queries/loans';
import * as peopleQ from '@/db/queries/people';
import type { TxCursor } from '@/db/queries/transactions';
import { allPages, type SqlDb } from '@/db/sqldb';
import { useBaseCurrency } from '@/features/app/SettingsProvider';
import { usePagedQuery, useQueryState } from '@/features/app/useQueryState';
import { useToday } from '@/features/app/useToday';
import { baseFirst, overpaidSentence } from '@/features/loans/loanLogic';
import { LoanRow } from '@/features/loans/LoanRow';
import { LoanSheet } from '@/features/loans/LoanSheet';
import { NewLoanSheet } from '@/features/loans/NewLoanSheet';
import { RepaymentSheet } from '@/features/loans/RepaymentSheet';
import { LibError } from '@/lib/currency';
import { formatRelative } from '@/lib/dates';
import { PersonSheet } from './PersonSheet';

const TOPICS = ['transactions', 'people'] as const;
const MAX_LOANS = 5;

export function PersonScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const base = useBaseCurrency();
  const today = useToday();
  const [sheet, setSheet] = useState<'edit' | 'repay' | 'new' | null>(null);
  const [openLoan, setOpenLoan] = useState<string | null>(null);
  const [allLoans, setAllLoans] = useState(false);
  const close = useCallback(() => setSheet(null), []);
  const closeLoan = useCallback(() => setOpenLoan(null), []);
  const load = useCallback(async (db: SqlDb) => {
    const person = await peopleQ.get(db, id);
    if (!person) throw new LibError('PERSON_NOT_FOUND', 'This person no longer exists.');
    return {
      person, balances: await peopleQ.balances(db, { personId: id, includeSettled: true }), over: await loans.overpayments(db, { personId: id }),
      open: await allPages((after: loans.LoanCursor | null) => loans.openLoans(db, { personId: id }, after, 200)),
    };
  }, [id]);
  const q = useQueryState(load, TOPICS);
  const fetch = useCallback((db: SqlDb, after: TxCursor | null) => peopleQ.history(db, id, after, 40), [id]);
  const h = usePagedQuery(fetch, TOPICS);

  if (q.status === 'error') return <Screen title="Person" back><ErrorState error={q.error} onRetry={q.refresh} /></Screen>;
  const d = q.status === 'ready' ? q.data : null;
  const balances = d ? baseFirst(d.balances, base) : [];
  const owing = balances.filter((b) => b.balanceMinor !== 0);
  const only = owing.length === 1 ? owing[0]! : null;
  const header = d === null ? <View className="px-4 pb-4"><SkeletonCard lines={2} /></View> : (
    <View className="gap-4 px-4 pb-2">
      {d.person.archivedAt !== null ? <Badge label="Archived" icon="archive" /> : null}
      {balances.length === 0 ? <Card><AppText>{`No loans with ${d.person.name} yet.`}</AppText></Card>
        : owing.length === 0 ? <Card><View className="flex-row items-center gap-2"><Icon name="circle-check" tone="primary" /><AppText size="title" className="flex-1">{balanceSentence(d.person.name, 0, balances[0]!.currency)}</AppText></View></Card>
          : owing.map((b) => (
            <Card key={b.currency} tone={b.balanceMinor > 0 ? 'owedToMe' : 'iOwe'}>
              <View accessible accessibilityLabel={balanceSentence(d.person.name, b.balanceMinor, b.currency)} className="gap-1">
                <AppText>{b.balanceMinor > 0 ? `${d.person.name} owes you` : `You owe ${d.person.name}`}</AppText>
                <AmountText minor={Math.abs(b.balanceMinor)} currency={b.currency} tone={balanceTone(b.balanceMinor)} mark="none" size="hero" showIcon />
              </View>
            </Card>
          ))}
      {d.over.map((o) => <Card key={`${o.currency}${o.direction}`} tone="warning"><View className="flex-row items-center gap-2"><Icon name="info" tone="warning" /><AppText className="flex-1">{overpaidSentence(o)}</AppText></View></Card>)}
      {d.open.length > 0 ? (
        <View>
          <SectionHeader title="Open loans" actionLabel={d.open.length > MAX_LOANS ? (allLoans ? 'Show less' : 'See all') : undefined} onAction={() => setAllLoans((v) => !v)} />
          {(allLoans ? d.open : d.open.slice(0, MAX_LOANS)).map((l) => <LoanRow key={l.id} loan={l} today={today} onPress={() => setOpenLoan(l.id)} />)}
        </View>
      ) : null}
      {d.person.phone ? <View className="flex-row items-center gap-2"><Icon name="phone" size={20} tone="inkMuted" /><AppText selectable>{d.person.phone}</AppText></View> : null}
      {d.person.notes ? <AppText tone="inkMuted">{d.person.notes}</AppText> : null}
      <SectionHeader title="History" />
    </View>
  );
  return (
    <Screen title={d?.person.name ?? ''} back scroll={false} right={d ? <IconButton icon="pencil" label="Edit" showLabel onPress={() => setSheet('edit')} /> : undefined}
      footer={d ? (
        <View className="flex-row gap-2">
          <View className="flex-1"><Button label="New loan" icon="plus" kind={owing.length > 0 ? 'secondary' : 'primary'} onPress={() => setSheet('new')} /></View>
          {balances.length > 0 ? <View className="flex-1"><Button testID="person-repay" label="Repayment" icon="undo" kind={owing.length > 0 ? 'primary' : 'secondary'} onPress={() => setSheet('repay')} /></View> : null}
        </View>
      ) : undefined}>
      <FlashList data={h.status === 'ready' ? h.rows : []} extraData={d?.person.name} keyExtractor={(r) => r.id} contentContainerStyle={{ paddingVertical: 16 }} onEndReached={h.loadMore} onEndReachedThreshold={0.5}
        ListHeaderComponent={header}
        ListEmptyComponent={<View className="px-4">{h.status === 'loading' ? <SkeletonList rows={4} /> : h.status === 'error' ? <ErrorState error={h.error} onRetry={h.refresh} />
          : <EmptyState icon="history" title="No entries yet" message="Loans and repayments with this person show here." />}</View>}
        ListFooterComponent={<View className="px-4">{h.status === 'ready' && h.moreError ? <ErrorState compact error={h.moreError} onRetry={h.loadMore} /> : h.status === 'ready' && h.loadingMore ? <SkeletonList rows={2} /> : null}</View>}
        renderItem={({ item }) => (
          <View>
            <EntryRow row={item} extra={formatRelative(item.date, today)} onPress={(txId) => router.push({ pathname: '/entry/[id]', params: { id: txId } })} />
            {item.type !== 'expense' && item.type !== 'income' && d ? <AppText tone="inkMuted" className="pb-2 pl-[72px] pr-4">{`After this: ${balanceSentence(d.person.name, item.runningMinor, item.currency)}`}</AppText> : null}
          </View>
        )} />
      {d ? <PersonSheet open={sheet === 'edit'} onClose={close} person={d.person} onDeleted={goBack} /> : null}
      {d ? <RepaymentSheet open={sheet === 'repay'} onClose={close} preset={{ person: { id, name: d.person.name }, ...(only ? { direction: only.balanceMinor > 0 ? 'given' as const : 'taken' as const, currency: only.currency } : {}) }} /> : null}
      <NewLoanSheet open={sheet === 'new'} onClose={close} personId={id} />
      <LoanSheet loanId={openLoan} onClose={closeLoan} />
    </Screen>
  );
}

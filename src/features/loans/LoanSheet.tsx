import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AmountText, AppText, Badge, BottomSheet, Button, Card, ErrorState, Icon, IconButton, SaveError, SectionHeader, SkeletonCard } from '@/components';
import * as loans from '@/db/queries/loans';
import * as tx from '@/db/queries/transactions';
import { allPages, type SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { useSettings } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useToday } from '@/features/app/useToday';
import { LibError } from '@/lib/currency';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { DueSheet } from './DueSheet';
import { DIRECTION, dueInfo, loanSentence, reminderText } from './loanLogic';
import { RepaymentSheet } from './RepaymentSheet';

interface Link extends loans.Allocation { date: string; trashed: boolean }
interface Detail { loan: loans.OpenLoan; links: Link[] }
/** One loan: what is left, its due date, the repayments linked to it. loanId null = closed. */
export function LoanSheet({ loanId, onClose }: { loanId: string | null; onClose: () => void }) {
  const [held, setHeld] = useState(loanId);
  if (loanId !== null && loanId !== held) setHeld(loanId); // keeps the content while the sheet slides away
  return held === null ? null : <LoanDetail key={held} loanId={held} open={loanId !== null} onClose={onClose} />;
}
function LoanDetail({ loanId, open, onClose }: { loanId: string; open: boolean; onClose: () => void }) {
  const db = useDb();
  const today = useToday();
  const { settings } = useSettings();
  const [child, setChild] = useState<'repay' | 'due' | null>(null);
  const closeChild = useCallback(() => setChild(null), []);
  const { run, saving, error } = useSaveGuard({ once: false });
  const load = useCallback(async (d: SqlDb): Promise<Detail> => {
    const loan = (await loans.list(d, { includeClosed: true, loanId }, null, 1)).rows[0];
    if (!loan) throw new LibError('LOAN_NOT_FOUND', 'This loan no longer exists or is in Trash.');
    const allocations = await allPages((after: loans.AllocationCursor | null) => loans.listAllocations(d, loanId, after, 200));
    const links: Link[] = [];
    for (const a of allocations) { const r = await tx.get(d, a.repaymentId); if (r) links.push({ ...a, date: r.date, trashed: r.deletedAt !== null }); }
    return { loan, links };
  }, [loanId]);
  const q = useQueryState(load, ['transactions', 'people']);
  const unlink = (a: Link) => {
    void run(() => loans.removeAllocation(db, a.id), () => {
      notifyChanged('transactions');
      showToast({ tone: 'success', message: 'Link removed. The money now pays the oldest loans first.', action: { label: 'Undo', onPress: async () => {
        await loans.allocate(db, { id: a.id, repaymentId: a.repaymentId, loanId: a.loanId, amountMinor: a.amountMinor }, Date.now());
        notifyChanged('transactions');
      } } });
    });
  };
  const loan = q.status === 'ready' ? q.data.loan : null;
  const closed = loan !== null && loan.outstandingMinor === 0;
  const due = loan && !closed && loan.dueDate ? dueInfo(loan.dueDate, today) : null;
  return (
    <>
      <BottomSheet open={open} onClose={onClose} title="Loan" height="tall" footer={loan ? (
        <>
          {closed ? null : <Button testID="loan-repay" label="Record repayment" icon="undo" onPress={() => setChild('repay')} />}
          <View className="flex-row gap-2">
            {closed ? null : <View className="flex-1"><Button label={loan.dueDate || loan.reminderAt ? 'Due date' : 'Add due date'} icon="calendar" kind="secondary" onPress={() => setChild('due')} /></View>}
            <View className="flex-1"><Button label="Open entry" icon="pencil" kind="secondary" onPress={() => { onClose(); router.push({ pathname: '/entry/[id]', params: { id: loan.id } }); }} /></View>
          </View>
        </>
      ) : undefined}>
        {q.status === 'loading' ? <SkeletonCard lines={3} /> : q.status === 'error' ? <ErrorState error={q.error} onRetry={q.refresh} /> : (
          <>
            <Card tone={closed ? 'plain' : DIRECTION[q.data.loan.direction].tone}>
              <View className="gap-2">
                <AppText>{loanSentence(q.data.loan)}</AppText>
                <AmountText minor={closed ? q.data.loan.amountMinor : q.data.loan.outstandingMinor} currency={q.data.loan.currency} tone={closed ? 'neutral' : DIRECTION[q.data.loan.direction].tone} size="hero" mark="none" showIcon />
                {closed ? <Badge label="Paid back" icon="circle-check" /> : due ? <Badge label={due.text} icon={due.kind === 'overdue' ? 'triangle-alert' : 'calendar'} tone={due.kind === 'overdue' ? 'danger' : due.kind === 'later' ? 'neutral' : 'warning'} /> : null}
              </View>
            </Card>
            <View className="gap-2">
              <AppText>{`${q.data.loan.direction === 'given' ? 'You lent' : 'You borrowed'} ${formatMoney(q.data.loan.amountMinor, q.data.loan.currency)} on ${formatDate(q.data.loan.date, 'medium')}.`}</AppText>
              {q.data.loan.amountMinor > q.data.loan.outstandingMinor ? <AppText>{`Paid back so far: ${formatMoney(q.data.loan.amountMinor - q.data.loan.outstandingMinor, q.data.loan.currency)}.`}</AppText> : <AppText tone="inkMuted">Nothing is paid back yet.</AppText>}
              {q.data.loan.fifoMinor > 0 ? <AppText tone="inkMuted">{`${formatMoney(q.data.loan.fifoMinor, q.data.loan.currency)} of that came from repayments without a link. They pay the oldest loan first.`}</AppText> : null}
              {q.data.loan.note ? <AppText>{`Note: ${q.data.loan.note}`}</AppText> : null}
              {!closed && q.data.loan.reminderAt !== null ? (
                <View className="flex-row items-center gap-2"><Icon name="bell" size={20} tone="inkMuted" />
                  <AppText className="flex-1">{settings.loanReminders === true ? `Reminder: ${reminderText(q.data.loan.reminderAt, today)}` : 'A reminder is saved, but loan reminders are switched off in Settings.'}</AppText></View>
              ) : null}
            </View>
            {q.data.links.length > 0 ? (
              <View>
                <SectionHeader title="Repayments linked to this loan" />
                {q.data.links.map((a) => (
                  <View key={a.id} className="min-h-[64px] flex-row items-center gap-2">
                    <View className="flex-1">
                      <AmountText minor={a.amountMinor} currency={q.data.loan.currency} tone={DIRECTION[q.data.loan.direction].tone} mark="none" />
                      <AppText tone="inkMuted">{`${formatDate(a.date, 'medium')}${a.trashed ? ', in Trash, not counted' : ''}`}</AppText>
                    </View>
                    <IconButton icon="x" label="Remove link" showLabel disabled={saving} onPress={() => unlink(a)} />
                  </View>
                ))}
                <SaveError error={error} />
              </View>
            ) : null}
          </>
        )}
      </BottomSheet>
      {loan ? <DueSheet loan={loan} open={child === 'due'} onClose={closeChild} /> : null}
      {loan ? <RepaymentSheet open={child === 'repay'} onClose={closeChild} preset={{ person: { id: loan.personId, name: loan.personName }, direction: loan.direction, loanId: loan.id, currency: loan.currency }} /> : null}
    </>
  );
}

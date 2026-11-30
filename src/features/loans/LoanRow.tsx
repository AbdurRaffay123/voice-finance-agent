import { Pressable, View } from 'react-native';
import { AmountText, AppText, Badge, Icon } from '@/components';
import type { OpenLoan } from '@/db/queries/loans';
import { haptics } from '@/features/app/haptics';
import { formatDate, type LocalDate } from '@/lib/dates';
import { DIRECTION, dueInfo, loanSentence, paidText } from './loanLogic';

/** One loan: who, how much is left, when it is due. */
export function LoanRow({ loan, today, onPress }: { loan: OpenLoan; today: LocalDate; onPress: (l: OpenLoan) => void }) {
  const d = DIRECTION[loan.direction], closed = loan.outstandingMinor === 0;
  const due = !closed && loan.dueDate ? dueInfo(loan.dueDate, today) : null;
  const paid = closed ? null : paidText(loan);
  const since = `${loan.direction === 'given' ? 'Lent' : 'Borrowed'} ${formatDate(loan.date, 'medium')}`;
  return (
    <Pressable testID={`loan-${loan.id}`} onPress={() => { haptics.tap(); onPress(loan); }} accessibilityRole="button" accessibilityLabel={[loanSentence(loan), due?.text, paid, since, loan.note].filter(Boolean).join(', ')}
      className="min-h-[72px] flex-row items-center gap-3 py-2 active:opacity-70">
      <View className={`h-11 w-11 items-center justify-center rounded-full ${closed ? 'bg-surface-alt' : d.tone === 'owedToMe' ? 'bg-owed-to-me-soft' : 'bg-i-owe-soft'}`}>
        <Icon name={closed ? 'circle-check' : d.tone === 'owedToMe' ? 'hand-coins' : 'landmark'} size={22} tone={closed ? 'inkMuted' : d.tone} />
      </View>
      <View className="flex-1 gap-1">
        <AppText weight="medium" numberOfLines={1}>{loan.direction === 'given' ? `${loan.personName} owes you` : `You owe ${loan.personName}`}</AppText>
        <AppText tone="inkMuted" numberOfLines={1}>{loan.note ? `${since} · ${loan.note}` : since}</AppText>
        {paid ? <AppText tone="inkMuted" numberOfLines={2}>{paid}</AppText> : null}
        {closed ? <Badge label="Paid back" icon="circle-check" /> : due ? <Badge label={due.text} icon={due.kind === 'overdue' ? 'triangle-alert' : 'calendar'} tone={due.kind === 'overdue' ? 'danger' : due.kind === 'later' ? 'neutral' : 'warning'} /> : null}
      </View>
      <View className="max-w-[42%]"><AmountText minor={closed ? loan.amountMinor : loan.outstandingMinor} currency={loan.currency} tone={closed ? 'neutral' : d.tone} mark="none" /></View>
    </Pressable>
  );
}

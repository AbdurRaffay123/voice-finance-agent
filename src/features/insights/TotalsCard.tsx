import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AmountText, AppText, Badge, Card, Icon } from '@/components';
import { savingsRate, type Change } from './aggregate';
import type { InsightsView } from './load';
import type { CompareWords, Words } from './period';
import { changeBadge, changeSentence, laterSentence, savingsText, spentTitle, totalsSentence } from './sentences';

function ChangeBadge({ change, words, what }: { change: Change; words: CompareWords; what: 'Spending' | 'Income' }) {
  const text = changeBadge(change);
  if (text === null) return null;
  return (
    <View accessible accessibilityLabel={changeSentence(change, words, what)} className="gap-1">
      <Badge label={text} icon={change.kind === 'up' || change.kind === 'new' ? 'trending-up' : change.kind === 'down' ? 'trending-down' : 'scale'} />
      <AppText tone="inkMuted">{changeSentence(change, words, what)}</AppText>
    </View>
  );
}
/** Big number first: what was spent. Then what came in, what is left, and how much was kept. */
export function TotalsCard({ view, base, words, compare }: { view: InsightsView; base: string; words: Words; compare: CompareWords }) {
  const t = view.totals, missing = view.missing.length > 0, rate = savingsText(savingsRate(t), missing), later = laterSentence(view.later, base);
  // Only amounts without a rate: a total of zero would be false.
  const noIncome = t.incomeCount === 0 && view.missing.some((m) => m.type === 'income'), noExpense = t.expenseCount === 0 && view.missing.some((m) => m.type === 'expense');
  return (
    <Card>
      <View className="gap-3">
        <AppText size="title" accessibilityRole="header">{spentTitle(words)}</AppText>
        {noExpense ? <AppText size="title" tone="inkMuted">Not known</AppText> : <AmountText minor={t.expenseMinor} currency={base} tone="expense" mark="minus" size="hero" showIcon approx={t.approx} />}
        <ChangeBadge change={view.expense.change} words={compare} what="Spending" />
        <View className="gap-3 border-t border-line pt-3">
          <Line label="Received">{noIncome ? <AppText tone="inkMuted">Not known</AppText> : <AmountText minor={t.incomeMinor} currency={base} tone="income" mark="plus" size="title" showIcon approx={t.approx} />}</Line>
          <ChangeBadge change={view.income.change} words={compare} what="Income" />
          <Line label={t.netMinor < 0 ? 'Spent more than received' : 'Left'}>{noIncome || noExpense ? <AppText tone="inkMuted">Not known</AppText> : <AmountText minor={t.netMinor} currency={base} tone="neutral" size="title" approx={t.approx} />}</Line>
          <Line label="Savings rate"><AppText size="title" className="text-right">{rate.value}</AppText></Line>
          <AppText tone="inkMuted">{rate.note}</AppText>
        </View>
        <View className="flex-row gap-2">
          <Icon name="info" size={20} tone="primary" />
          <AppText weight="medium" className="flex-1">{totalsSentence(t, base, words, missing)}</AppText>
        </View>
        {later ? <AppText tone="inkMuted">{later}</AppText> : null}
      </View>
    </Card>
  );
}
function Line({ label, children }: { label: string; children: ReactNode }) {
  return <View className="flex-row items-center justify-between gap-3"><AppText className="shrink">{label}</AppText><View className="max-w-[60%] shrink-0">{children}</View></View>;
}

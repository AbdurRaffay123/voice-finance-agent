import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AmountText, AppText, Badge, Button, Card, CategoryIcon, EmptyState, ErrorState, IconButton, Screen, SkeletonCard } from '@/components';
import * as budgets from '@/db/queries/budgets';
import * as categories from '@/db/queries/categories';
import { allPages, type SqlDb } from '@/db/sqldb';
import { useBaseCurrency } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useToday } from '@/features/app/useToday';
import { formatPeriod, periodRange } from '@/lib/dates';
import { budgetStatus, budgetTotals, byShare, leftText, NEARLY_PERCENT, otherCurrencyText, spentText, STATUS_LABEL, type BudgetStatus } from './budgetLogic';
import { BudgetSheet } from './BudgetSheet';

const MONTH = { kind: 'month' } as const;
const LOOK: Readonly<Record<BudgetStatus['kind'], { badge: 'primary' | 'warning' | 'danger'; icon: 'circle-check' | 'triangle-alert' | 'circle-alert'; bar: string }>> = {
  ok: { badge: 'primary', icon: 'circle-check', bar: 'bg-primary' }, nearly: { badge: 'warning', icon: 'triangle-alert', bar: 'bg-warning' },
  used: { badge: 'warning', icon: 'triangle-alert', bar: 'bg-warning' }, over: { badge: 'danger', icon: 'circle-alert', bar: 'bg-danger' },
};
function Bar({ status, label }: { status: BudgetStatus; label: string }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.min(100, status.percent), text: `${status.percent}%` }} className="h-4 w-full overflow-hidden rounded-full bg-surface-alt">
      <View className={`h-4 rounded-full ${LOOK[status.kind].bar}`} style={{ width: `${Math.min(100, status.percent)}%` }} />
    </View>
  );
}
/** Monthly limits per category. */
export function BudgetsScreen() {
  const base = useBaseCurrency();
  const today = useToday();
  const [sheet, setSheet] = useState<{ budget?: budgets.BudgetProgress } | null>(null);
  const [held, setHeld] = useState<{ budget?: budgets.BudgetProgress }>({});
  if (sheet !== null && sheet !== held) setHeld(sheet);
  const close = useCallback(() => setSheet(null), []);
  const { from, to } = periodRange(MONTH, today);
  const load = useCallback(async (db: SqlDb) => {
    const rows = await allPages((after: string | null) => budgets.progress(db, { from, to }, after, 200));
    const cats = await allPages((after: categories.CategoryCursor | null) => categories.list(db, { includeArchived: true, kind: 'expense' }, after, 200));
    return { rows: [...rows].sort(byShare), cats: new Map(cats.map((c) => [c.id, c])) };
  }, [from, to]);
  const q = useQueryState(load, ['budgets', 'transactions', 'categories']);
  const rows = q.status === 'ready' ? q.data.rows : [];
  const totals = q.status === 'ready' ? budgetTotals(rows, new Map([...q.data.cats].map(([id, c]) => [id, c.parentId])), base) : [];
  return (
    <Screen title="Budgets" back footer={<Button testID="budget-add" label="Add budget" icon="plus" disabled={q.status !== 'ready'} onPress={() => setSheet({})} />}>
      {q.status === 'loading' ? <><SkeletonCard lines={2} /><SkeletonCard lines={2} /><SkeletonCard lines={2} /></> : q.status === 'error' ? <ErrorState error={q.error} onRetry={q.refresh} />
        : rows.length === 0 ? <EmptyState icon="target" title="No budgets yet" message="Set a monthly limit for a category, for example Food. You then see here how much is left." /> : (
          <>
            <AppText tone="inkMuted">{formatPeriod(MONTH, today)}</AppText>
            {totals.map((t) => {
              const s = budgetStatus(t);
              return (
                <Card key={t.currency}>
                  <View className="gap-2">
                    <AppText>{s.leftMinor < 0 ? 'Over all budgets by' : 'Left in all budgets'}</AppText>
                    <AmountText minor={Math.abs(s.leftMinor)} currency={t.currency} tone="neutral" mark="none" size="hero" />
                    <Bar status={s} label={spentText(t)} />
                    <AppText tone="inkMuted">{spentText(t)}</AppText>
                  </View>
                </Card>
              );
            })}
            {rows.map((b) => {
              const s = budgetStatus(b), c = q.data.cats.get(b.categoryId), other = otherCurrencyText(b.otherCurrencyCount);
              return (
                <Card key={b.id} testID={`budget-${b.id}`}>
                  <View className="gap-3">
                    <View className="flex-row items-center gap-3">
                      <CategoryIcon icon={c?.icon ?? null} color={c?.color ?? null} />
                      <View className="flex-1"><AppText size="title" numberOfLines={2}>{b.categoryName}</AppText><AppText weight="semibold" tone={s.kind === 'over' ? 'danger' : 'ink'}>{leftText(b)}</AppText></View>
                      <Badge label={STATUS_LABEL[s.kind]} tone={LOOK[s.kind].badge} icon={LOOK[s.kind].icon} />
                    </View>
                    <Bar status={s} label={`${b.categoryName}, ${spentText(b)}`} />
                    <AppText tone="inkMuted">{`${spentText(b)} (${s.percent}%)`}</AppText>
                    {other ? <AppText tone="warning">{other}</AppText> : null}
                    <View className="flex-row justify-end gap-2">
                      <IconButton icon="list" label="See entries" showLabel onPress={() => router.push({ pathname: '/search', params: { categoryId: b.categoryId, from, to, type: 'expense' } })} />
                      <IconButton icon="pencil" label="Edit" showLabel onPress={() => setSheet({ budget: b })} />
                    </View>
                  </View>
                </Card>
              );
            })}
            <AppText tone="inkMuted">{`Spending in subcategories counts too. From ${NEARLY_PERCENT}% on, a budget shows as nearly used.`}</AppText>
          </>
        )}
      {q.status === 'ready' ? <BudgetSheet open={sheet !== null} onClose={close} budget={held.budget} existing={rows} /> : null}
    </Screen>
  );
}

import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppText, Button, Card, ErrorState, IconButton, Skeleton } from '@/components';
import { monthGrid, weekdayNames } from '@/components/calendar';
import { haptics } from '@/features/app/haptics';
import { useQueryState } from '@/features/app/useQueryState';
import type { SqlDb } from '@/db/sqldb';
import { addMonths, dateParts, formatDate, periodRange, type LocalDate, type Weekday } from '@/lib/dates';
import { useTheme } from '@/theme/useTheme';
import type { DaySpend } from './aggregate';
import { ChartCard } from './ChartCard';
import { loadHeat } from './load';
import { FIRST_DAY } from './period';
import { daySentence, heatSentence } from './sentences';

const MONTH = { kind: 'month' } as const;
/** A month of spending. Taller mark = more spent, so it reads without color. Mount with a key so a new period starts on its own month. */
export function HeatmapCard({ start, today, weekStart, base }: { start: LocalDate; today: LocalDate; weekStart: Weekday; base: string }) {
  const { colors } = useTheme();
  const [anchor, setAnchor] = useState(start);
  const [picked, setPicked] = useState<LocalDate | null>(null);
  const { from, to } = periodRange(MONTH, anchor);
  const load = useCallback((db: SqlDb) => loadHeat(db, { from, to }, base), [from, to, base]);
  const q = useQueryState(load, ['transactions', 'rates']);
  const move = (n: number) => { setPicked(null); setAnchor(addMonths(from, n)); };
  const nav = (
    <View className="flex-row items-center justify-between">
      <IconButton icon="chevron-left" label="Earlier month" disabled={from <= FIRST_DAY} onPress={() => move(-1)} />
      <AppText size="title" accessibilityLiveRegion="polite" className="shrink text-center">{formatDate(from, 'month')}</AppText>
      <IconButton icon="chevron-right" label="Later month" disabled={to >= today && to >= start} onPress={() => move(1)} />
    </View>
  );
  if (q.status === 'loading') return <Card>{nav}<View className="gap-3" accessible accessibilityLabel="Loading"><Skeleton height={220} /><Skeleton width="80%" /></View></Card>;
  if (q.status === 'error') return <Card>{nav}<ErrorState compact error={q.error} onRetry={q.refresh} /></Card>;
  const { days, approx } = q.data, byDate = new Map(days.map((d) => [d.date, d]));
  const weeks = monthGrid(from, weekStart).filter((w) => w.some((c) => c?.inMonth));
  const sel = picked === null ? undefined : byDate.get(picked);
  const spent = days.filter((d) => d.count + d.missingCount > 0);
  return (
    <ChartCard title="Spending by day" sentence={heatSentence(days, base, approx, today)} numbers={spent.map((d) => daySentence(d, base, approx, today))}>
      {nav}
      <View style={{ marginHorizontal: -10 }}>
        <View className="flex-row" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {weekdayNames(weekStart).map((w) => <AppText key={w} size="caption" tone="inkMuted" maxFontSizeMultiplier={1.3} className="flex-1 text-center">{w}</AppText>)}
        </View>
        {weeks.map((w, i) => (
          <View key={i} className="flex-row">
            {w.map((c, j) => {
              const d: DaySpend | undefined = c?.inMonth ? byDate.get(c.date) : undefined;
              if (!d) return <View key={j} style={{ flex: 1, height: 52 }} />;
              const on = picked === d.date;
              return (
                <Pressable key={j} testID={`heat-${d.date}`} onPress={() => { haptics.tap(); setPicked(d.date); }} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={daySentence(d, base, approx, today)}
                  style={{ flex: 1, height: 52, padding: 2 }}>
                  <View style={{ flex: 1, borderRadius: 8, overflow: 'hidden', alignItems: 'center', backgroundColor: d.level > 0 ? colors.expenseSoft : colors.surfaceAlt, borderWidth: 2, borderColor: on ? colors.primary : 'transparent' }}>
                    <AppText weight={d.date === today ? 'bold' : 'medium'} tone={d.date > today && d.count === 0 ? 'inkMuted' : 'ink'} maxFontSizeMultiplier={1.2}>{dateParts(d.date).day}</AppText>
                    {d.level > 0 ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: d.level * 5, backgroundColor: colors.expense }} />
                      : d.missingCount > 0 ? <AppText size="caption" tone="warning" maxFontSizeMultiplier={1}>?</AppText> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      <AppText tone="inkMuted">{q.data.missing.length > 0 ? 'A taller mark means more spent. A question mark means no exchange rate.' : 'A taller mark means more spent.'}</AppText>
      <AppText accessibilityLiveRegion="polite">{sel ? daySentence(sel, base, approx, today) : 'Tap a day to see what you spent.'}</AppText>
      {sel && sel.count + sel.missingCount > 0 ? <Button kind="secondary" icon="list" label={`See ${formatDate(sel.date, 'short')}`} onPress={() => router.push({ pathname: '/search', params: { type: 'expense', from: sel.date, to: sel.date } })} /> : null}
    </ChartCard>
  );
}

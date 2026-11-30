import { useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { BarGroup, CartesianChart } from 'victory-native';
import { AppText, Icon, IconButton } from '@/components';
import { haptics } from '@/features/app/haptics';
import { useTheme } from '@/theme/useTheme';
import type { TrendPoint } from './aggregate';
import { ChartCard } from './ChartCard';
import { columnAt, labelStep } from './geometry';
import type { TrendUnit } from './period';
import { pointSentence, trendSentence } from './sentences';

const HEIGHT = 180;
const ACTIONS = [{ name: 'increment', label: 'Next' }, { name: 'decrement', label: 'Previous' }];
export interface TrendCardProps { points: readonly TrendPoint[]; base: string; approx: boolean; unit: TrendUnit; subtitle: string }
/** Two bars per step: left received, right spent. Tap anywhere on a step, or use the arrows, for the exact text. */
export function TrendCard({ points, base, approx, unit, subtitle }: TrendCardProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const n = points.length, sel = at === null ? undefined : points[at];
  const data = points.map((p, i) => ({ i, received: p.incomeMinor, spent: p.expenseMinor }));
  const max = Math.max(0, ...data.map((d) => Math.max(d.received, d.spent)));
  const every = labelStep(width, n, 46 * Math.min(fontScale, 1.5));
  const pick = (i: number) => { haptics.tap(); setAt(Math.min(n - 1, Math.max(0, i))); };
  const text = sel ? pointSentence(sel, base, approx) : 'Tap a bar to see its amounts.';
  return (
    <ChartCard title="Money in and money out" subtitle={subtitle} sentence={trendSentence(points, base, approx, unit)} numbers={points.map((p) => pointSentence(p, base, approx))}>
      <View className="flex-row flex-wrap gap-4">
        <View className="flex-row items-center gap-2"><View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: colors.income }} /><Icon name="arrow-down-left" size={18} tone="income" /><AppText>Received, left bar</AppText></View>
        <View className="flex-row items-center gap-2"><View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: colors.expense }} /><Icon name="arrow-up-right" size={18} tone="expense" /><AppText>Spent, right bar</AppText></View>
      </View>
      {max > 0 ? (
        <View>
          <Pressable onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))} onPress={(e) => { const i = columnAt(e.nativeEvent.locationX, width, n); if (i !== null) pick(i); }}
            accessible accessibilityRole="adjustable" accessibilityLabel="Money in and money out" accessibilityValue={{ text }} accessibilityActions={ACTIONS}
            onAccessibilityAction={(e) => pick(at === null ? 0 : at + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
            style={{ height: HEIGHT, borderBottomWidth: 2, borderBottomColor: colors.lineStrong }}>
            <View pointerEvents="none" style={{ height: HEIGHT - 2 }}>
              {at !== null && width > 0 ? <View style={{ position: 'absolute', left: (at * width) / n, width: width / n, top: 0, bottom: 0, borderRadius: 8, backgroundColor: colors.primarySoft }} /> : null}
              {width > 0 ? (
                <CartesianChart data={data} xKey="i" yKeys={['received', 'spent']} explicitSize={{ width, height: HEIGHT - 2 }} domain={{ x: [-0.5, n - 0.5], y: [0, max] }}>
                  {({ points: pts, chartBounds }) => (
                    <BarGroup chartBounds={chartBounds} betweenGroupPadding={0.3} withinGroupPadding={0.1} roundedCorners={{ topLeft: 4, topRight: 4 }}>
                      <BarGroup.Bar points={pts.received} color={colors.income} />
                      <BarGroup.Bar points={pts.spent} color={colors.expense} />
                    </BarGroup>
                  )}
                </CartesianChart>
              ) : null}
            </View>
          </Pressable>
          <View className="flex-row pt-1" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            {points.map((p, i) => (i % every === 0 ? (
              <View key={p.from} style={{ flex: Math.min(every, n - i) }}>
                <AppText size="caption" tone="inkMuted" numberOfLines={1} maxFontSizeMultiplier={1.5} className={every === 1 ? 'text-center' : 'text-left'}>{p.label}</AppText>
              </View>
            ) : null))}
          </View>
        </View>
      ) : null}
      {max > 0 ? (
        <View className="flex-row items-center gap-2">
          <IconButton icon="chevron-left" label="Previous bar" disabled={at === 0} onPress={() => setAt(at === null ? n - 1 : at - 1)} />
          <AppText className="flex-1 text-center" accessibilityLiveRegion="polite">{text}</AppText>
          <IconButton icon="chevron-right" label="Next bar" disabled={at === n - 1} onPress={() => setAt(at === null ? 0 : at + 1)} />
        </View>
      ) : null}
    </ChartCard>
  );
}

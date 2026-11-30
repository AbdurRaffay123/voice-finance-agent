import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Pie, PolarChart } from 'victory-native';
import { AmountText, AppText, Card, CategoryIcon, ListRow, SectionHeader, SegmentedControl } from '@/components';
import { haptics } from '@/features/app/haptics';
import type { Flow } from '@/db/queries/insights';
import type { DateRange } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { CHART } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';
import { donutSegments, flowMinor, type Segment } from './aggregate';
import { CategorySheet, type Drill } from './CategorySheet';
import { DONUT_START, drawValues, segmentAt } from './geometry';
import type { InsightsView } from './load';
import type { CompareWords, Words } from './period';
import { categorySentence, donutText, percentText, plural, segmentSentence } from './sentences';

const SIZE = 216, HOLE = 0.62;
const FLOWS = [{ value: 'expense', label: 'Spent', icon: 'arrow-up-right' }, { value: 'income', label: 'Received', icon: 'arrow-down-left' }] as const;

export interface CategoryCardProps { view: InsightsView; base: string; words: Words; compare: CompareWords; range: DateRange }
export function CategoryCard({ view, base, words, compare, range }: CategoryCardProps) {
  const { scheme, colors } = useTheme();
  const [flow, setFlow] = useState<Flow>('expense');
  const [picked, setPicked] = useState<string | null>(null);
  const [drill, setDrill] = useState<Drill | null>(null);
  const { sums, categoryChange } = view[flow], approx = view.totals.approx;
  const segs = donutSegments(sums), top = sums[0], palette = CHART[scheme];
  const color = (i: number) => palette[i % palette.length] ?? colors.primary;
  const index = segs.findIndex((s) => s.key === picked), seg = segs[index];
  const missing = view.missing.some((m) => m.type === flow);
  const open = (s: Segment) => setDrill(s.members.length > 1 ? { kind: 'rest' } : { kind: 'one', id: s.members[0]?.id ?? null });
  const parts = drawValues(segs.map((s) => s.totalMinor));
  return (
    <Card>
      <SectionHeader title={flow === 'expense' ? 'Where the money went' : 'Where the money came from'} />
      <View className="gap-3">
        <SegmentedControl label="Show spending or income" options={FLOWS} value={flow} onChange={(v) => { setFlow(v); setPicked(null); }} />
        {segs.length > 0 ? (
          <View className="items-center">
            <View style={{ width: SIZE, height: SIZE }} accessible accessibilityRole="image" accessibilityLabel={donutText(segs, flow, base, approx)}>
              <View pointerEvents="none">
                <PolarChart explicitSize={{ width: SIZE, height: SIZE }} labelKey="label" valueKey="value" colorKey="color"
                  data={parts.map((p) => ({ label: segs[p.index]?.label ?? '', value: p.value, color: index < 0 || index === p.index ? color(p.index) : colors.line }))}>
                  <Pie.Chart innerRadius={`${HOLE * 100}%`} startAngle={DONUT_START}>
                    {() => <><Pie.Slice />{segs.length > 1 ? <Pie.SliceAngularInset angularInset={{ angularStrokeWidth: 3, angularStrokeColor: colors.surface }} /> : null}</>}
                  </Pie.Chart>
                </PolarChart>
              </View>
              <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
                <View style={{ width: SIZE * HOLE * 0.82 }} className="items-center">
                  <AppText numberOfLines={2} maxFontSizeMultiplier={1.3} className="text-center">{seg ? seg.label : flow === 'expense' ? 'Spent' : 'Received'}</AppText>
                  <AppText size="title" weight="bold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.3}>{formatMoney(seg ? seg.totalMinor : flowMinor(view.totals, flow), base, { compact: true })}</AppText>
                  {seg ? <AppText maxFontSizeMultiplier={1.3}>{percentText(seg.percent, seg.totalMinor)}</AppText> : null}
                </View>
              </View>
              <Pressable style={{ position: 'absolute', width: SIZE, height: SIZE }} importantForAccessibility="no" accessible={false}
                onPress={(e) => {
                  const at = segmentAt(e.nativeEvent.locationX, e.nativeEvent.locationY, SIZE, HOLE, segs.map((s) => s.totalMinor));
                  haptics.tap();
                  setPicked(at === null ? null : segs[at]?.key ?? null);
                }} />
            </View>
            <AppText tone="inkMuted" className="pt-2 text-center" accessibilityLiveRegion="polite">{seg ? segmentSentence(seg, flow, base, approx, words) : 'Tap a part of the ring to see its amount.'}</AppText>
          </View>
        ) : null}
        {/* The ranked list is also the legend: same colors, with names and amounts. */}
        {segs.map((s, i) => (
          <ListRow key={s.key} testID={`insight-category-${s.key}`} title={s.label} subtitle={`${percentText(s.percent, s.totalMinor)} · ${plural(s.count, 'entry', 'entries')}`}
            left={<CategoryIcon icon={s.icon} color={color(i)} />} label={`${i + 1}. ${segmentSentence(s, flow, base, approx, words)} Opens details.`} onPress={() => open(s)}
            right={<View className="max-w-[48%]"><AmountText minor={s.totalMinor} currency={base} tone={flow} mark={flow === 'expense' ? 'minus' : 'plus'} approx={approx} /></View>} />
        ))}
        <AppText weight="medium">{categorySentence(top, flow, words, categoryChange[top?.id ?? 'none'] ?? { kind: 'none' }, compare, missing)}</AppText>
      </View>
      <CategorySheet drill={drill} onDrill={setDrill} type={flow} view={view} base={base} words={words} compare={compare} range={range} />
    </Card>
  );
}

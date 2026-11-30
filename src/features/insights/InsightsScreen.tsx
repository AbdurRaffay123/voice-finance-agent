import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { EmptyState, ErrorState, Screen, SkeletonCard } from '@/components';
import { useBaseCurrency, useWeekStart } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useToday } from '@/features/app/useToday';
import type { SqlDb } from '@/db/sqldb';
import { comparisonToDate, formatPeriod, formatRange, periodRange, type LocalDate, type Period } from '@/lib/dates';
import { useUiStore } from '@/store/ui';
import { CategoryCard } from './CategoryCard';
import { HeatmapCard } from './HeatmapCard';
import { loadInsights, type InsightsView } from './load';
import { MissingCard } from './MissingCard';
import { canGoBack, canGoForward, compareWords, heatAnchor, makePeriod, periodWords, step, trendRange, trendUnit, type CustomDraft, type PeriodKind } from './period';
import { CustomDates, PeriodBar } from './PeriodBar';
import { AverageCard, BiggestCard, LoansCard } from './SmallCards';
import { TotalsCard } from './TotalsCard';
import { TrendCard } from './TrendCard';

const NO_DATES: CustomDraft = { from: null, to: null };
export function InsightsScreen() {
  const today = useToday(), base = useBaseCurrency(), weekStart = useWeekStart();
  const saved = useUiStore((s) => s.period), setSaved = useUiStore((s) => s.setPeriod);
  const [draft, setDraft] = useState<CustomDraft>(saved?.kind === 'custom' ? { from: saved.from, to: saved.to } : NO_DATES);
  const [kind, setKind] = useState<PeriodKind>(saved?.kind ?? 'month');
  const [anchor, setAnchor] = useState<LocalDate | null>(null);
  // Rebuilt from the kind, so a changed week start is followed at once.
  const period = useMemo(() => makePeriod(kind, weekStart, draft), [kind, weekStart, draft]);
  const at = anchor ?? today, full = period && periodRange(period, at);

  const changeDraft = (d: CustomDraft) => { setDraft(d); const p = makePeriod('custom', weekStart, d); if (p) setSaved(p); };
  const choose = (k: PeriodKind) => { setKind(k); setAnchor(null); const p = makePeriod(k, weekStart, draft); if (p) setSaved(p); };
  const move = (n: 1 | -1) => {
    if (!period) return;
    const next = step({ period, anchor }, today, n);
    if (next.period.kind === 'custom') changeDraft({ from: next.period.from, to: next.period.to }); else setAnchor(next.anchor);
  };
  return (
    <Screen title="Insights" inTabs footer={(
      <PeriodBar kind={kind} title={period && formatPeriod(period, at)} canBack={full !== null && canGoBack(full)} canForward={full !== null && canGoForward(full, today)}
        today={today} weekStart={weekStart} draft={draft} onKind={choose} onStep={move} />
    )}>
      {kind === 'custom' ? <CustomDates draft={draft} onChange={changeDraft} /> : null}
      {period ? <PeriodBody period={period} at={at} today={today} base={base} /> : null}
      <LoansCard base={base} />
    </Screen>
  );
}

interface BodyProps { period: Period; at: LocalDate; today: LocalDate; base: string }
function PeriodBody({ period, at, today, base }: BodyProps) {
  const weekStart = useWeekStart();
  const load = useCallback((db: SqlDb) => {
    const full = periodRange(period, at);
    return loadInsights(db, { base, today, weekStartsOn: weekStart, full, trend: trendRange(period, full), ...comparisonToDate(period, today, at) });
  }, [period, at, today, base, weekStart]);
  const q = useQueryState(load, ['transactions', 'categories', 'people', 'attachments', 'rates']);
  if (q.status === 'loading') return <><SkeletonCard lines={3} /><SkeletonCard lines={4} /><SkeletonCard lines={3} /></>;
  if (q.status === 'error') return (
    <>
      <ErrorState error={q.error} onRetry={q.refresh} title={q.stale ? 'The newest numbers could not be read' : 'Insights could not be read'} />
      {q.stale ? <Cards view={q.stale} period={period} at={at} today={today} base={base} /> : null}
    </>
  );
  return <Cards view={q.data} period={period} at={at} today={today} base={base} />;
}

function Cards({ view, period, at, today, base }: BodyProps & { view: InsightsView }) {
  const weekStart = useWeekStart();
  const full = periodRange(period, at), words = periodWords(period, today, at), compare = compareWords(period, today, at, comparisonToDate(period, today, at).previous);
  const key = `${full.from}${full.to}`, trend = trendRange(period, full);
  const none = view.totals.incomeCount + view.totals.expenseCount === 0;
  if (none && view.missing.length === 0) return (
    <>
      <EmptyState icon="chart-pie" title={`No spending or income ${words.when}`} message="Tap the mic and tell me what you spent or received. Charts appear here after you save." actionLabel="Record now" onAction={() => router.push('/voice/record')} />
      <HeatmapCard key={key} start={heatAnchor(full, today)} today={today} weekStart={weekStart} base={base} />
    </>
  );
  return (
    <>
      <TotalsCard view={view} base={base} words={words} compare={compare} />
      <MissingCard missing={view.missing} base={base} />
      <CategoryCard key={`c${key}`} view={view} base={base} words={words} compare={compare} range={full} />
      <TrendCard key={`t${key}`} points={view.trend} base={base} approx={view.trendApprox} unit={trendUnit(trend)} subtitle={trend.from === full.from ? formatRange(trend) : `The 7 days up to this day, ${formatRange(trend)}`} />
      <HeatmapCard key={key} start={heatAnchor(full, today)} today={today} weekStart={weekStart} base={base} />
      <BiggestCard view={view} base={base} words={words} range={full} />
      <AverageCard view={view} base={base} compare={compare} />
    </>
  );
}

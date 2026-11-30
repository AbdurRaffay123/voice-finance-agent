import {
  addDays, diffDays, eachDay, formatDate, formatPeriod, formatRange, makeRange, periodRange, previousPeriod, rangeLength, shiftPeriod,
  type DateRange, type LocalDate, type Period, type Weekday,
} from '@/lib/dates';

export type PeriodKind = Period['kind'];
export const PERIOD_KINDS: readonly { kind: PeriodKind; label: string }[] = [
  { kind: 'day', label: 'Day' }, { kind: 'week', label: 'Week' }, { kind: 'month', label: 'Month' },
  { kind: 'quarter', label: 'Quarter' }, { kind: 'year', label: 'Year' }, { kind: 'custom', label: 'Custom dates' },
];
/** Earliest day the pickers and the Back arrow reach. Keeps every comparison range inside the calendar. */
export const FIRST_DAY: LocalDate = '1950-01-01';
/** Last day of the pickers. */
export const LAST_DAY: LocalDate = '2199-12-31';
/** Longest custom range: ten years. Keeps a chart readable and the queries bounded. */
export const CUSTOM_MAX_DAYS = 3660;

export interface CustomDraft { from: LocalDate | null; to: LocalDate | null }
/** A date that would turn the range around clears the other end instead of guessing it. */
export function pickCustom(d: CustomDraft, side: 'from' | 'to', date: LocalDate): CustomDraft {
  const next = { ...d, [side]: date };
  if (next.from !== null && next.to !== null && next.from > next.to) return side === 'from' ? { from: date, to: null } : { from: null, to: date };
  return next;
}
export type CustomState = { ok: true; period: Period & { kind: 'custom' } } | { ok: false; message: string };
export function readCustom(d: CustomDraft): CustomState {
  if (d.from === null && d.to === null) return { ok: false, message: 'Choose the first and the last day.' };
  if (d.from === null) return { ok: false, message: 'Choose the first day.' };
  if (d.to === null) return { ok: false, message: 'Choose the last day.' };
  if (rangeLength(makeRange(d.from, d.to)) > CUSTOM_MAX_DAYS) return { ok: false, message: 'Choose ten years or less.' };
  return { ok: true, period: { kind: 'custom', from: d.from, to: d.to } };
}

/** The period for a kind, with the current week-start setting. null = custom dates are not chosen yet. */
export function makePeriod(kind: PeriodKind, weekStartsOn: Weekday, draft: CustomDraft): Period | null {
  if (kind === 'custom') { const c = readCustom(draft); return c.ok ? c.period : null; }
  return kind === 'week' ? { kind, weekStartsOn } : { kind };
}

export interface Place { period: Period; /** null follows today. */ anchor: LocalDate | null }
/** One period back or forward. Coming back to today's period follows today again. */
export function step(p: Place, today: LocalDate, n: 1 | -1): Place {
  const r = shiftPeriod(p.period, p.anchor ?? today, n);
  if (p.period.kind === 'custom') return { period: { kind: 'custom', from: r.from, to: r.to }, anchor: null };
  return { period: p.period, anchor: today >= r.from && today <= r.to ? null : r.from };
}
export const canGoBack = (full: DateRange): boolean => addDays(full.from, -rangeLength(full)) >= FIRST_DAY;
export const canGoForward = (full: DateRange, today: LocalDate): boolean => full.to < today;

export interface Words {
  /** "this month", "in October 2026", "on 3 Nov 2026" */ when: string;
  /** "this month's spending", "spending in October 2026" */ spending: string;
  /** "this month's income", "income in October 2026" */ income: string;
}
const CURRENT: Record<Exclude<PeriodKind, 'custom'>, string> = { day: 'today', week: 'this week', month: 'this month', quarter: 'this quarter', year: 'this year' };
export function periodWords(period: Period, today: LocalDate, anchor: LocalDate): Words {
  const r = periodRange(period, anchor);
  if (period.kind !== 'custom' && today >= r.from && today <= r.to) {
    const w = CURRENT[period.kind];
    return { when: w, spending: `${w}'s spending`, income: `${w}'s income` };
  }
  const when = whenWords(period.kind, r, formatPeriod(period, anchor));
  return { when, spending: `spending ${when}`, income: `income ${when}` };
}
function whenWords(kind: PeriodKind, r: DateRange, name: string): string {
  if (r.from === r.to) return `on ${formatDate(r.from, 'medium')}`;
  if (kind === 'month' || kind === 'quarter' || kind === 'year') return `in ${name}`;
  return `on ${formatRange(r)}`;
}

/** How the other side of a comparison is named: "up 12% from <from>", "nothing <at>". */
export interface CompareWords { from: string; at: string }
const LAST: Record<'week' | 'month' | 'quarter' | 'year', string> = { week: 'last week', month: 'last month', quarter: 'last quarter', year: 'last year' };
export function compareWords(period: Period, today: LocalDate, anchor: LocalDate, previous: DateRange): CompareWords {
  const full = periodRange(period, anchor), now = today >= full.from && today <= full.to;
  if (period.kind === 'day') {
    if (now) return { from: 'yesterday', at: 'yesterday' };
    const d = formatDate(previous.from, 'medium');
    return { from: d, at: `on ${d}` };
  }
  if (now && period.kind !== 'custom') {
    const l = LAST[period.kind];
    // On the last day of the period both sides are whole.
    if (today === full.to) return { from: l, at: l };
    return { from: `the same days ${l}`, at: `in the same days ${l}` };
  }
  const name = period.kind === 'custom' ? formatRange(previous) : formatPeriod(period, previousPeriod(period, anchor).from);
  return { from: name, at: whenWords(period.kind, previous, name) };
}

export interface Bucket extends DateRange { /** Short axis label. */ label: string; /** Full name for text. */ name: string }
export type TrendUnit = 'day' | 'week' | 'month' | 'year';
/** Few bars, readable on a phone: days up to a week, weeks up to nine weeks, months up to 14 (a custom year can touch 13), then years. */
export function trendUnit(range: DateRange): TrendUnit {
  const days = rangeLength(range);
  return days <= 7 ? 'day' : days <= 63 ? 'week' : days <= 425 ? 'month' : 'year';
}
export function trendBuckets(range: DateRange, weekStartsOn: Weekday): Bucket[] {
  const unit = trendUnit(range);
  if (unit === 'day') return eachDay(range).map((d) => ({ from: d, to: d, label: formatDate(d, 'weekday'), name: `${formatDate(d, 'weekday')} ${formatDate(d, 'medium')}` }));
  if (unit === 'week') return cut(range, { kind: 'week', weekStartsOn }).map((r) => ({ ...r, label: formatDate(r.from, 'short'), name: formatRange(r) }));
  if (unit === 'month') return cut(range, { kind: 'month' }).map((r) => ({ ...r, label: formatDate(r.from, 'month').slice(0, 3), name: formatDate(r.from, 'month') }));
  return cut(range, { kind: 'year' }).map((r) => ({ ...r, label: r.from.slice(0, 4), name: r.from.slice(0, 4) }));
}
/** Calendar units clipped to the range. */
function cut(range: DateRange, unit: Period): DateRange[] {
  const out: DateRange[] = [];
  for (let from = range.from; from <= range.to;) {
    const end = periodRange(unit, from).to, to = end < range.to ? end : range.to;
    out.push({ from, to });
    from = addDays(to, 1);
  }
  return out;
}
/** A single day has no trend, so its chart shows the week that ends on it. */
export const trendRange = (period: Period, full: DateRange): DateRange => (period.kind === 'day' || full.from === full.to ? { from: addDays(full.to, -6), to: full.to } : full);

/** A day in the month the heatmap opens on: today's month when it is in the period, otherwise the period's last month. */
export const heatAnchor = (full: DateRange, today: LocalDate): LocalDate => (today >= full.from && today < full.to ? today : full.to);
/** Days of `current` that count for an average. */
export const daysIn = (current: DateRange): number => diffDays(current.from, current.to) + 1;

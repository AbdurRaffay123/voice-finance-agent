import { LibError } from './currency';

/** Local calendar date, YYYY-MM-DD, year 0001-9999. Compares correctly as a plain string. */
export type LocalDate = string;
/** Both ends inclusive. */
export interface DateRange { from: LocalDate; to: LocalDate }
/** 0 = Sunday, 1 = Monday ... 6 = Saturday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type Period =
  | { kind: 'day' | 'month' | 'quarter' | 'year' }
  | { kind: 'week'; weekStartsOn: Weekday }
  | { kind: 'custom'; from: LocalDate; to: LocalDate };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const DAY_MS = 86_400_000;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** month is 1-12. */
export function daysInMonth(year: number, month: number): number {
  return month === 2 ? (leap(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function tryParts(s: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  return y >= 1 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo) ? [y, mo, d] : null;
}
export const isLocalDate = (s: string): boolean => tryParts(s) !== null;

export function dateParts(date: LocalDate): { year: number; month: number; day: number } {
  const p = tryParts(date);
  if (!p) throw new LibError('DATE_INVALID', `"${date}" is not a valid YYYY-MM-DD date.`);
  return { year: p[0], month: p[1], day: p[2] };
}

export function makeDate(year: number, month: number, day: number): LocalDate {
  const s = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
  if (!isLocalDate(s)) throw new LibError('DATE_INVALID', `"${s}" is not a valid YYYY-MM-DD date.`);
  return s;
}

/** Civil date to day number. UTC is only an even 24h ruler here: no clock or time zone is involved. */
function dayNumber(date: LocalDate): number {
  const { year, month, day } = dateParts(date);
  return new Date(0).setUTCFullYear(year, month - 1, day) / DAY_MS;
}
function fromDayNumber(n: number): LocalDate {
  const d = new Date(n * DAY_MS);
  const y = d.getUTCFullYear();
  if (!(y >= 1 && y <= 9999)) throw new LibError('DATE_OUT_OF_RANGE', 'Date is outside years 1-9999.');
  return makeDate(y, d.getUTCMonth() + 1, d.getUTCDate());
}
function wholeNumber(n: number, what: string): void {
  if (!Number.isSafeInteger(n)) throw new LibError('DATE_ARGUMENT', `${what} must be a whole number, got ${n}.`);
}

/** Calendar date of an instant in the device time zone. */
export function toLocalDate(at: Date): LocalDate {
  if (Number.isNaN(at.getTime())) throw new LibError('DATE_INVALID', 'Invalid Date object.');
  return makeDate(at.getFullYear(), at.getMonth() + 1, at.getDate());
}

/** "Today" where the hours before cutoffHour still belong to the previous day; 0 means midnight. */
export function todayLocal(now: Date, cutoffHour: number): LocalDate {
  if (!Number.isInteger(cutoffHour) || cutoffHour < 0 || cutoffHour > 23) {
    throw new LibError('DATE_CUTOFF', `Cutoff hour must be 0-23, got ${cutoffHour}.`);
  }
  const d = toLocalDate(now);
  return now.getHours() < cutoffHour ? addDays(d, -1) : d;
}

export function addDays(date: LocalDate, days: number): LocalDate {
  wholeNumber(days, 'days');
  return fromDayNumber(dayNumber(date) + days);
}

/** Keeps the day, clamped to the target month's end: 2024-01-31 + 1 = 2024-02-29. */
export function addMonths(date: LocalDate, months: number): LocalDate {
  wholeNumber(months, 'months');
  const { year, month, day } = dateParts(date);
  const idx = year * 12 + (month - 1) + months;
  const y = Math.floor(idx / 12), m = idx - y * 12 + 1;
  if (y < 1 || y > 9999) throw new LibError('DATE_OUT_OF_RANGE', 'Date is outside years 1-9999.');
  return makeDate(y, m, Math.min(day, daysInMonth(y, m)));
}

/** b - a in calendar days. */
export const diffDays = (a: LocalDate, b: LocalDate): number => dayNumber(b) - dayNumber(a);
/** 0 = Sunday. Day 0 (1970-01-01) was a Thursday. */
export const weekdayOf = (date: LocalDate): Weekday => ((((dayNumber(date) + 4) % 7) + 7) % 7) as Weekday;

export function makeRange(from: LocalDate, to: LocalDate): DateRange {
  dateParts(from); dateParts(to);
  if (from > to) throw new LibError('DATE_RANGE', `Start ${from} is after end ${to}.`);
  return { from, to };
}
export const rangeLength = (r: DateRange): number => diffDays(r.from, r.to) + 1;
export const inRange = (date: LocalDate, r: DateRange): boolean => date >= r.from && date <= r.to;
/** Every date of the range, for chart buckets. */
export function eachDay(r: DateRange): LocalDate[] {
  const start = dayNumber(makeRange(r.from, r.to).from);
  return Array.from({ length: rangeLength(r) }, (_, i) => fromDayNumber(start + i));
}

/** The period containing anchor. A custom period is its own fixed range. */
export function periodRange(period: Period, anchor: LocalDate): DateRange {
  const { year, month } = dateParts(anchor);
  switch (period.kind) {
    case 'day': return { from: anchor, to: anchor };
    case 'week': {
      const from = addDays(anchor, -((weekdayOf(anchor) - period.weekStartsOn + 7) % 7));
      return { from, to: addDays(from, 6) };
    }
    case 'month': return months(year, month, 1);
    case 'quarter': return months(year, month - ((month - 1) % 3), 3);
    case 'year': return months(year, 1, 12);
    case 'custom': return makeRange(period.from, period.to);
  }
}
function months(year: number, month: number, count: number): DateRange {
  const last = month + count - 1;
  return { from: makeDate(year, month, 1), to: makeDate(year, last, daysInMonth(year, last)) };
}

/** Moves n periods: calendar units step whole units; custom steps by its own length. */
export function shiftPeriod(period: Period, anchor: LocalDate, n: number): DateRange {
  wholeNumber(n, 'n');
  const { from, to } = periodRange(period, anchor);
  switch (period.kind) {
    case 'day': case 'week': case 'custom': {
      const by = n * rangeLength({ from, to });
      return { from: addDays(from, by), to: addDays(to, by) };
    }
    case 'month': return periodRange(period, addMonths(from, n));
    case 'quarter': return periodRange(period, addMonths(from, n * 3));
    case 'year': return periodRange(period, addMonths(from, n * 12));
  }
}
/** Previous calendar unit (month vs whole month), or the equal-length range before a custom one. */
export const previousPeriod = (period: Period, anchor: LocalDate): DateRange => shiftPeriod(period, anchor, -1);
/** The same number of days, ending the day before the range starts. */
export function previousSameLength(r: DateRange): DateRange {
  const len = rangeLength(makeRange(r.from, r.to));
  return { from: addDays(r.from, -len), to: addDays(r.from, -1) };
}
/**
 * The period containing `anchor` and the one before it. While it is unfinished (its last day included) both are cut to the same
 * number of elapsed days; the previous one is never longer than its own length. A finished period compares whole with whole.
 */
export function comparisonToDate(period: Period, today: LocalDate, anchor: LocalDate = today): { current: DateRange; previous: DateRange } {
  dateParts(today);
  const full = periodRange(period, anchor);
  const prev = previousPeriod(period, anchor);
  if (today < full.from || today > full.to) return { current: full, previous: prev };
  const end = addDays(prev.from, diffDays(full.from, today));
  return { current: { from: full.from, to: today }, previous: { from: prev.from, to: end < prev.to ? end : prev.to } };
}

/** short 1 Dec | medium 1 Dec 2026 | long Tuesday, 1 December 2026 | weekday Tue | month December 2026 */
export type DateStyle = 'short' | 'medium' | 'long' | 'weekday' | 'month';
export function formatDate(date: LocalDate, style: DateStyle): string {
  const { year, month, day } = dateParts(date);
  const name = MONTHS[month - 1]!, wd = WEEKDAYS[weekdayOf(date)]!;
  switch (style) {
    case 'short': return `${day} ${name.slice(0, 3)}`;
    case 'medium': return `${day} ${name.slice(0, 3)} ${year}`;
    case 'long': return `${wd}, ${day} ${name} ${year}`;
    case 'weekday': return wd.slice(0, 3);
    case 'month': return `${name} ${year}`;
  }
}

export function formatRange(r: DateRange): string {
  const { from, to } = makeRange(r.from, r.to);
  if (from === to) return formatDate(from, 'medium');
  if (from.slice(0, 7) === to.slice(0, 7)) return `${dateParts(from).day} – ${formatDate(to, 'medium')}`;
  return `${formatDate(from, from.slice(0, 4) === to.slice(0, 4) ? 'short' : 'medium')} – ${formatDate(to, 'medium')}`;
}

/** Title for the period switcher. */
export function formatPeriod(period: Period, anchor: LocalDate): string {
  const r = periodRange(period, anchor);
  const { year, month } = dateParts(r.from);
  switch (period.kind) {
    case 'month': return formatDate(r.from, 'month');
    case 'quarter': return `Q${Math.ceil(month / 3)} ${year}`;
    case 'year': return String(year);
    default: return formatRange(r);
  }
}

/** Today / Yesterday / Tomorrow, otherwise the medium date. */
export function formatRelative(date: LocalDate, today: LocalDate): string {
  const d = diffDays(today, date);
  return d === 0 ? 'Today' : d === -1 ? 'Yesterday' : d === 1 ? 'Tomorrow' : formatDate(date, 'medium');
}

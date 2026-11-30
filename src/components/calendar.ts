import { addDays, dateParts, daysInMonth, makeDate, weekdayOf, type LocalDate, type Weekday } from '@/lib/dates';

export interface DayCell { date: LocalDate; day: number; inMonth: boolean }
/** Six full weeks around the month, so the grid never changes height. Days outside years 1-9999 are left out. */
export function monthGrid(anchor: LocalDate, weekStartsOn: Weekday): (DayCell | null)[][] {
  const { year, month } = dateParts(anchor);
  const first = makeDate(year, month, 1), lead = (weekdayOf(first) - weekStartsOn + 7) % 7, len = daysInMonth(year, month);
  return Array.from({ length: 6 }, (_w, w) => Array.from({ length: 7 }, (_d, d) => {
    const offset = w * 7 + d - lead;
    if (offset >= 0 && offset < len) return { date: makeDate(year, month, offset + 1), day: offset + 1, inMonth: true };
    try { const date = addDays(first, offset); return { date, day: dateParts(date).day, inMonth: false }; } catch { return null; }
  }));
}
const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const weekdayNames = (weekStartsOn: Weekday): string[] => NAMES.map((_, i) => NAMES[(i + weekStartsOn) % 7]!);
export const allowed = (date: LocalDate, min?: LocalDate, max?: LocalDate): boolean => (min === undefined || date >= min) && (max === undefined || date <= max);

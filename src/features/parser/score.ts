/** Confidence per field, flag order and the unusual-amount check. */
import { FLAGS, type AmountStats, type FieldConfidence, type Flag } from '@/types/parser';

export const CONFIDENCE = {
  amount: { clear: 0.98, corrected: 0.85, ambiguous: 0.5, missing: 0 },
  category: { learned: 0.98, strong: 0.95, place: 0.7, weak: 0.65, ambiguous: 0.5, missing: 0, notNeeded: 1 },
  person: { exact: 0.98, fuzzy: 0.6, unknown: 0.4, missing: 0, notNeeded: 1 },
  date: { defaulted: 1, spoken: 0.97, inherited: 0.85, nearby: 0.8, ambiguous: 0.5 },
} as const;

/** Far outside this category's normal range. Needs at least 3 earlier entries. */
export function isUnusual(minor: number, s: AmountStats | undefined): boolean {
  if (!s || s.count < 3 || s.meanMinor <= 0) return false;
  return (minor > s.maxMinor && minor > s.meanMinor * 5) || minor > s.maxMinor * 3 || minor * 20 < s.meanMinor;
}
export const sortFlags = (flags: Iterable<Flag>): Flag[] => { const s = new Set(flags); return FLAGS.filter((f) => s.has(f)); };
export const clamp = (c: FieldConfidence): FieldConfidence => {
  const r = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
  return { type: r(c.type), amount: r(c.amount), category: r(c.category), person: r(c.person), date: r(c.date) };
};

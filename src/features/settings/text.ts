import type { Category } from '@/db/queries/categories';
import type { CategoryRef } from '@/types/parser';

export const RETENTION_DAYS = [0, 1, 7, 30, 90] as const;
export function retentionLabel(days: number): string {
  return days === 0 ? 'Delete as soon as it is text' : days === 1 ? 'Keep 1 day' : `Keep ${days} days`;
}
/** 0 = midnight. Hours before it still belong to the day before. */
export const CUTOFF_HOURS = [0, 1, 2, 3, 4, 5, 6] as const;
export const hourLabel = (h: number): string => (h === 0 ? 'Midnight' : h < 12 ? `${h} AM` : h === 12 ? 'Noon' : `${h - 12} PM`);
export function cutoffSentence(h: number): string {
  return h === 0 ? 'A new day starts at midnight.' : `What you record before ${hourLabel(h)} counts for the day before.`;
}
export const WEEK_STARTS = [{ value: 1, label: 'Monday' }, { value: 0, label: 'Sunday' }, { value: 6, label: 'Saturday' }] as const;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dayName = (n: number): string => DAYS[n] ?? 'Monday';
export const THEME_LABEL = { system: 'Same as phone', light: 'Light', dark: 'Dark' } as const;
/** Offered first in onboarding and pickers. None is chosen for the user. */
export const FIRST_CURRENCIES = ['PKR', 'USD', 'AED', 'SAR', 'GBP', 'EUR'] as const;

export interface DefaultGroup { id: string; name: string; kind: 'expense' | 'income'; children: CategoryRef[] }
export function groupDefaults(defaults: readonly CategoryRef[]): DefaultGroup[] {
  return defaults.filter((c) => c.parentId === undefined).map((c) => ({ id: c.id, name: c.name, kind: c.kind, children: defaults.filter((x) => x.parentId === c.id) }));
}
/** What to add and what to remove so that the list holds the ticked defaults. The user's own categories are never touched. Children go first. */
export function categoryPlan(defaults: readonly CategoryRef[], existing: readonly Pick<Category, 'id' | 'parentId'>[], chosen: ReadonlySet<string>): { add: CategoryRef[]; remove: string[] } {
  const keep = (c: CategoryRef) => chosen.has(c.parentId ?? c.id), known = new Map(defaults.map((c) => [c.id, c]));
  const drop = existing.filter((e) => { const d = known.get(e.id); return d !== undefined && !keep(d); });
  return { add: defaults.filter(keep), remove: [...drop.filter((e) => e.parentId !== null), ...drop.filter((e) => e.parentId === null)].map((e) => e.id) };
}
export function categoryProblem(groups: readonly DefaultGroup[], chosen: ReadonlySet<string>): string | null {
  const has = (k: 'expense' | 'income') => groups.some((g) => g.kind === k && chosen.has(g.id));
  return !has('expense') ? 'Keep at least one category for spending.' : !has('income') ? 'Keep at least one category for income.' : null;
}
export const modelTitle = (m: { name: string; format: string; bytes: number }): string => `${m.name} (${m.format}), ${Math.round(m.bytes / 1024 / 1024)} MB`;

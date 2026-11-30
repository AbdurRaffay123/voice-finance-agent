import { z } from 'zod';
import type { Category } from '@/db/queries/categories';
import { CATEGORY_COLORS, CATEGORY_ICONS } from '@/components/iconNames';
import { LIMITS } from '@/lib/limits';

export const COLOR_NAMES: Readonly<Record<(typeof CATEGORY_COLORS)[number], string>> = {
  '#EA580C': 'Orange', '#DC2626': 'Red', '#E11D48': 'Rose', '#DB2777': 'Pink', '#C026D3': 'Magenta', '#9333EA': 'Purple', '#7C3AED': 'Violet', '#4F46E5': 'Indigo', '#2563EB': 'Blue',
  '#0891B2': 'Cyan', '#0D9488': 'Teal', '#059669': 'Emerald', '#15803D': 'Green', '#65A30D': 'Lime', '#CA8A04': 'Yellow', '#B45309': 'Brown', '#57534E': 'Stone', '#64748B': 'Grey',
};
export const colorName = (hex: string): string => COLOR_NAMES[hex.toUpperCase() as keyof typeof COLOR_NAMES] ?? 'Own color';
export const iconLabel = (name: string): string => name.replace(/-\d+$/, '').replace(/-/g, ' ');
/** Offered choices, plus the stored one when it is not among them, so editing never changes it silently. */
export const offered = (list: readonly string[], stored: string | null): string[] => (stored !== null && stored !== '' && !list.includes(stored) ? [stored, ...list] : [...list]);

export const categorySchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(LIMITS.categoryName, `A name can have at most ${LIMITS.categoryName} characters.`),
  parentId: z.string().nullable(), icon: z.string().min(1, 'Choose an icon.'), color: z.string().min(1, 'Choose a color.'),
  keywords: z.array(z.string()).max(LIMITS.keywordsMax), keywordDraft: z.string().max(LIMITS.keyword),
});
export type CategoryForm = z.infer<typeof categorySchema>;
/** A subcategory starts with its parent's look. A new main category starts without one: the user chooses. */
export const emptyCategory = (parent: Category | null): CategoryForm => ({ name: '', parentId: parent?.id ?? null, icon: parent?.icon ?? '', color: parent?.color ?? '', keywords: [], keywordDraft: '' });
export const fromCategory = (c: Category): CategoryForm => ({ name: c.name, parentId: c.parentId, icon: c.icon, color: c.color, keywords: c.keywords, keywordDraft: '' });

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
/** The same name twice under one parent cannot be told apart. */
export function categoryNameClash(all: readonly Category[], selfId: string | null, f: { name: string; parentId: string | null; kind: 'expense' | 'income' }): string | null {
  const hit = all.find((c) => c.id !== selfId && c.parentId === f.parentId && c.kind === f.kind && norm(c.name) === norm(f.name));
  return hit ? `You already have ${hit.name}${hit.archivedAt === null ? '' : ' in the archived categories'}. Choose another name.` : null;
}
/** Voice words that another active category also uses: the app would then ask which one is meant. */
export function sharedKeywords(all: readonly Category[], selfId: string | null, words: readonly string[]): { word: string; owner: string }[] {
  return words.flatMap((w) => {
    const owner = all.find((c) => c.id !== selfId && c.archivedAt === null && (norm(c.name) === norm(w) || c.keywords.some((k) => norm(k) === norm(w))));
    return owner ? [{ word: w, owner: owner.name }] : [];
  });
}
export const sharedText = (s: readonly { word: string; owner: string }[]): string | undefined => (s.length === 0 ? undefined
  : s.length === 1 ? `“${s[0]!.word}” is also used by ${s[0]!.owner}. The app will ask which one you mean.` : `${s.length} words are also used by other categories. The app will ask which one you mean.`);

export interface CategoryRow { category: Category; level: 0 | 1; children: number }
/** Parents with their subcategories right under them, in list order. An archived child of an active parent shows only with archived on. */
export function categoryRows(all: readonly Category[], kind: 'expense' | 'income', archived: boolean): CategoryRow[] {
  const shown = all.filter((c) => c.kind === kind && (archived || c.archivedAt === null)), ids = new Set(shown.map((c) => c.id));
  return shown.filter((c) => c.parentId === null || !ids.has(c.parentId)).flatMap((c) => {
    const kids = shown.filter((k) => k.parentId === c.id);
    return [{ category: c, level: 0 as const, children: kids.length }, ...kids.map((k) => ({ category: k, level: 1 as const, children: 0 }))];
  });
}
/** Categories that may become the parent. None when it has subcategories itself: only two levels exist. */
export function parentChoices(all: readonly Category[], selfId: string | null, kind: 'expense' | 'income'): Category[] {
  if (selfId !== null && all.some((c) => c.parentId === selfId)) return [];
  return all.filter((c) => c.id !== selfId && c.kind === kind && c.parentId === null && c.archivedAt === null);
}
export const nextSortOrder = (all: readonly Category[]): number => all.reduce((m, c) => Math.max(m, c.sortOrder), -1) + 1;
export const ICON_CHOICES: readonly string[] = CATEGORY_ICONS;

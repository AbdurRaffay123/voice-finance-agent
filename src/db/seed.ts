import type { CategoryRef } from '@/types/parser';
import { LibError } from '@/lib/currency';
import { create, get } from './queries/categories';
import type { SqlDb } from './sqldb';

interface Style { icon: string; color: string }
/** Lucide icon names and colors by lower-case default name; one line per default, no others (parity test). Subcategories without their own line use their parent's. */
export const STYLES: Readonly<Record<string, Style>> = {
  food: { icon: 'utensils', color: '#EA580C' }, groceries: { icon: 'shopping-basket', color: '#65A30D' }, bills: { icon: 'receipt-text', color: '#CA8A04' },
  electricity: { icon: 'zap', color: '#CA8A04' }, gas: { icon: 'flame', color: '#CA8A04' }, internet: { icon: 'wifi', color: '#CA8A04' },
  phone: { icon: 'smartphone', color: '#CA8A04' }, rent: { icon: 'key-round', color: '#7C3AED' },
  transport: { icon: 'bus', color: '#2563EB' }, fuel: { icon: 'fuel', color: '#DC2626' }, health: { icon: 'heart-pulse', color: '#E11D48' },
  education: { icon: 'graduation-cap', color: '#4F46E5' }, shopping: { icon: 'shopping-bag', color: '#DB2777' }, clothing: { icon: 'shirt', color: '#C026D3' },
  entertainment: { icon: 'clapperboard', color: '#9333EA' }, 'home renovation': { icon: 'hammer', color: '#B45309' },
  maintenance: { icon: 'wrench', color: '#57534E' },
  family: { icon: 'users', color: '#0891B2' }, gifts: { icon: 'gift', color: '#BE185D' }, charity: { icon: 'hand-heart', color: '#059669' },
  business: { icon: 'briefcase', color: '#1D4ED8' }, salary: { icon: 'banknote', color: '#15803D' }, freelance: { icon: 'laptop', color: '#0D9488' },
  other: { icon: 'circle-ellipsis', color: '#64748B' },
};
/** Neutral look for a default this table does not know; seedDefaults names those in its result. */
const PLAIN: Style = { icon: 'tag', color: '#64748B' };

/** Inserts missing defaults, parents first, all or none. Existing rows (renamed, recolored, archived) are never touched. */
export async function seedDefaults(db: SqlDb, categories: readonly CategoryRef[], now: number): Promise<{ inserted: number; unstyled: string[]; skipped: string[] }> {
  const byId = new Map(categories.map((c) => [c.id, c]));
  if (byId.size !== categories.length) throw new LibError('SEED_DUPLICATE_ID', 'Two default categories share an id.');
  const own = (c: CategoryRef) => STYLES[c.name.trim().toLowerCase()];
  const unstyled: string[] = [], skipped: string[] = [];
  return db.tx(async (t) => {
    let inserted = 0;
    const have = new Set((await t.all<{ id: string }>('select id from categories where id in (select value from json_each(?))', [JSON.stringify([...byId.keys()])])).map((r) => r.id));
    const ordered = categories.map((c, i) => ({ c, i })).sort((a, b) => Number(a.c.parentId !== undefined) - Number(b.c.parentId !== undefined) || a.i - b.i);
    for (const { c, i } of ordered) {
      const parent = c.parentId === undefined ? undefined : byId.get(c.parentId);
      if (c.parentId !== undefined && (!parent || parent.parentId !== undefined || parent.kind !== c.kind)) {
        throw new LibError('SEED_PARENT', `Default category ${c.name} needs a top-level parent of the same kind.`);
      }
      const style = own(c) ?? (parent && own(parent));
      if (!style) unstyled.push(c.name);
      if (have.has(c.id)) continue;
      // The user archived, moved or deleted the parent: leave this new default out rather than undo that.
      const home = parent && await get(t, parent.id);
      if (parent && (!home || home.archivedAt !== null || home.parentId !== null || home.kind !== c.kind)) { skipped.push(c.name); continue; }
      const row = { id: c.id, name: c.name, parentId: c.parentId ?? null, ...(style ?? PLAIN), kind: c.kind, keywords: [...c.keywords], sortOrder: i };
      if (await create(t, row, now)) inserted += 1;
    }
    return { inserted, unstyled, skipped };
  });
}

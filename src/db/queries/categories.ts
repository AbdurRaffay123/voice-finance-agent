import { LibError } from '@/lib/currency';
import type { CategoryRef } from '@/types/parser';
import { allPages, pageLimit, toPage, type Page, type SqlDb } from '../sqldb';
import { type NewCategory, parseStrings, valid, zCategory, zStamp } from '../validate';

export type Category = NewCategory & { archivedAt: number | null; createdAt: number; updatedAt: number };
export interface CategoryCursor { sortOrder: number; name: string; id: string }
type Row = Omit<Category, 'keywords'> & { keywords: string };
const COLS = `id, name, parent_id as parentId, icon, color, kind, keywords_json as keywords, sort_order as sortOrder,
  archived_at as archivedAt, created_at as createdAt, updated_at as updatedAt`;
const fromRow = (r: Row): Category => ({ ...r, keywords: parseStrings(r.keywords, 'Category keywords') });

export async function get(db: SqlDb, id: string): Promise<Category | undefined> {
  const [r] = await db.all<Row>(`select ${COLS} from categories where id = ?`, [id]);
  return r && fromRow(r);
}
export interface CategoryQuery { includeArchived: boolean; kind?: 'expense' | 'income'; /** null = top level only. */ parentId?: string | null }
export async function list(db: SqlDb, q: CategoryQuery, after: CategoryCursor | null, limit: number): Promise<Page<Category, CategoryCursor>> {
  const rows = await db.all<Row>(`select ${COLS} from categories where (? = 1 or archived_at is null) and (? is null or kind = ?)
    and (? = 0 or parent_id is ?) and (? = 0 or (sort_order, name, id) > (?, ?, ?)) order by sort_order, name, id limit ?`,
  [q.includeArchived ? 1 : 0, q.kind ?? null, q.kind ?? null, q.parentId === undefined ? 0 : 1, q.parentId ?? null,
    after ? 1 : 0, after?.sortOrder ?? null, after?.name ?? null, after?.id ?? null, pageLimit(limit) + 1]);
  return toPage(rows.map(fromRow), limit, (c) => ({ sortOrder: c.sortOrder, name: c.name, id: c.id }));
}
/** Active categories for the parser. */
export async function refs(db: SqlDb): Promise<CategoryRef[]> {
  const all = await allPages((after: CategoryCursor | null) => list(db, { includeArchived: false }, after, 200));
  return all.map((c) => ({ id: c.id, name: c.name, ...(c.parentId === null ? {} : { parentId: c.parentId }), kind: c.kind, keywords: c.keywords }));
}

async function checkParent(t: SqlDb, c: NewCategory): Promise<void> {
  if (c.parentId === null) return;
  if (c.parentId === c.id) throw new LibError('CATEGORY_DEPTH', 'A category cannot be its own parent.');
  const parent = await get(t, c.parentId);
  if (!parent) throw new LibError('CATEGORY_PARENT', 'The parent category does not exist.');
  if (parent.parentId !== null) throw new LibError('CATEGORY_DEPTH', 'Categories can only be two levels deep.');
  if (parent.kind !== c.kind) throw new LibError('CATEGORY_KIND', 'A subcategory must have the same kind as its parent.');
  if (parent.archivedAt !== null) throw new LibError('CATEGORY_PARENT_ARCHIVED', 'The parent category is archived.');
}
const count = async (t: SqlDb, sql: string, id: string) => (await t.all<{ n: number }>(sql, [id]))[0]?.n ?? 0;

/** The same category again changes nothing; returns false then. Its id with other details is an error. */
export async function create(db: SqlDb, input: NewCategory, now: number): Promise<boolean> {
  const c = valid(zCategory, input, 'Category');
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const old = await get(t, c.id);
    if (old) {
      if (old.name !== c.name || old.parentId !== c.parentId || old.icon !== c.icon || old.color !== c.color || old.kind !== c.kind
        || old.sortOrder !== c.sortOrder || JSON.stringify(old.keywords) !== JSON.stringify(c.keywords)) {
        throw new LibError('CATEGORY_ID_CONFLICT', 'This category id was already saved with different details.');
      }
      return false;
    }
    await checkParent(t, c);
    return (await t.run(`insert into categories (id, name, parent_id, icon, color, kind, keywords_json, sort_order, archived_at, created_at, updated_at)
      values (?,?,?,?,?,?,?,?,null,?,?)`,
    [c.id, c.name, c.parentId, c.icon, c.color, c.kind, JSON.stringify(c.keywords), c.sortOrder, now, now])).changes === 1;
  });
}
export async function update(db: SqlDb, id: string, patch: Partial<Omit<NewCategory, 'id'>>, now: number): Promise<void> {
  valid(zStamp, now, 'now');
  await db.tx(async (t) => {
    const old = await get(t, id);
    if (!old) throw new LibError('CATEGORY_NOT_FOUND', 'This category no longer exists.');
    const { archivedAt: _a, createdAt: _c, updatedAt: _u, ...base } = old;
    const c = valid(zCategory, { ...base, ...patch, id }, 'Category');
    if (c.parentId !== old.parentId || c.kind !== old.kind) await checkParent(t, c);
    const children = await count(t, 'select count(*) as n from categories where parent_id = ?', id);
    if (children > 0 && c.parentId !== null) throw new LibError('CATEGORY_DEPTH', 'A category with subcategories cannot become a subcategory.');
    if (c.kind !== old.kind) {
      if (children > 0) throw new LibError('CATEGORY_KIND', 'Its subcategories have the old kind.');
      if (await count(t, 'select count(*) as n from transactions where category_id = ?', id)) throw new LibError('CATEGORY_IN_USE', 'A category used by entries cannot change kind.');
      if (c.kind !== 'expense' && await count(t, 'select count(*) as n from budgets where category_id = ?', id)) throw new LibError('CATEGORY_HAS_BUDGET', 'Delete its budget first: budgets are only for expense categories.');
    }
    await t.run('update categories set name=?, parent_id=?, icon=?, color=?, kind=?, keywords_json=?, sort_order=?, updated_at=? where id=?',
      [c.name, c.parentId, c.icon, c.color, c.kind, JSON.stringify(c.keywords), c.sortOrder, now, id]);
  });
}
/** Archives active subcategories with it, under the same stamp, so unarchive brings back exactly those. */
export async function archive(db: SqlDb, id: string, now: number): Promise<number> {
  valid(zStamp, now, 'now');
  return (await db.run('update categories set archived_at = ?, updated_at = ? where archived_at is null and (id = ? or parent_id = ?)', [now, now, id, id])).changes;
}
export async function unarchive(db: SqlDb, id: string, now: number): Promise<number> {
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const c = await get(t, id);
    if (!c) throw new LibError('CATEGORY_NOT_FOUND', 'This category no longer exists.');
    if (c.archivedAt === null) return 0;
    if (c.parentId !== null && (await get(t, c.parentId))?.archivedAt !== null) throw new LibError('CATEGORY_PARENT_ARCHIVED', 'Restore the parent category first.');
    return (await t.run('update categories set archived_at = null, updated_at = ? where id = ? or (parent_id = ? and archived_at = ?)', [now, id, id, c.archivedAt])).changes;
  });
}
/** Only an unused category; anything used (Trash included) must be archived instead. Its learned words and budget go with it. */
export async function remove(db: SqlDb, id: string): Promise<boolean> {
  return db.tx(async (t) => {
    if (await count(t, 'select count(*) as n from categories where parent_id = ?', id)) throw new LibError('CATEGORY_HAS_CHILDREN', 'Delete or move its subcategories first.');
    if (await count(t, 'select count(*) as n from transactions where category_id = ?', id)) throw new LibError('CATEGORY_IN_USE', 'Entries use this category. Archive it instead.');
    return (await t.run('delete from categories where id = ?', [id])).changes === 1;
  });
}

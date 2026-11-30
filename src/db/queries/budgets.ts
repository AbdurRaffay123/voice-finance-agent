import { LibError } from '@/lib/currency';
import type { DateRange } from '@/lib/dates';
import type { budgets } from '../schema';
import { minor, pageLimit, slot, toPage, type Page, type SqlDb } from '../sqldb';
import { type NewBudget, valid, zBudget, zRange, zStamp } from '../validate';

export type Budget = typeof budgets.$inferSelect;
/** otherCurrencyCount: expenses in the period that are not in the budget's currency, so not in spentMinor. */
export type BudgetProgress = Budget & { categoryName: string; spentMinor: number; otherCurrencyCount: number };

/** One monthly budget per category; setting it again replaces the amount and currency. The same id edits its row. Returns the id of the stored row. */
export async function set(db: SqlDb, input: NewBudget, now: number): Promise<string> {
  const b = valid(zBudget, input, 'Budget');
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const [c] = await t.all<{ kind: string }>('select kind from categories where id = ?', [b.categoryId]);
    if (c?.kind !== 'expense') throw new LibError('BUDGET_CATEGORY', c ? 'Budgets are only for expense categories.' : 'This category does not exist.');
    const row = await slot(t, 'budgets', b.id, { category_id: b.categoryId }, () => new LibError('BUDGET_TAKEN', 'This category already has a budget.'));
    if (row === null) await t.run('insert into budgets (category_id, amount_minor, currency, updated_at, created_at, id) values (?,?,?,?,?,?)', [b.categoryId, b.amountMinor, b.currency, now, now, b.id]);
    else await t.run('update budgets set category_id=?, amount_minor=?, currency=?, updated_at=? where id=?', [b.categoryId, b.amountMinor, b.currency, now, row]);
    return row ?? b.id;
  });
}
export async function remove(db: SqlDb, id: string): Promise<boolean> {
  return (await db.run('delete from budgets where id = ?', [id])).changes === 1;
}
/** Spending includes subcategories. */
export async function progress(db: SqlDb, r: DateRange, afterId: string | null, limit: number): Promise<Page<BudgetProgress, string>> {
  const { from, to } = valid(zRange, { from: r.from, to: r.to }, 'Budget period');
  const rows = await db.all<Omit<BudgetProgress, 'spentMinor'> & { spent: string }>(`select b.id, b.category_id as categoryId, b.amount_minor as amountMinor, b.currency,
      b.created_at as createdAt, b.updated_at as updatedAt, c.name as categoryName,
      cast(coalesce(sum(case when t.currency = b.currency then t.amount_minor end), 0) as text) as spent,
      count(case when t.currency <> b.currency then 1 end) as otherCurrencyCount
    from (select * from budgets where ? is null or id > ? order by id limit ?) b join categories c on c.id = b.category_id
    left join transactions t on t.category_id in (select id from categories x where x.id = b.category_id or x.parent_id = b.category_id)
      and t.type = 'expense' and +t.deleted_at is null and t.date between ? and ?
    group by b.id order by b.id`, [afterId, afterId, pageLimit(limit) + 1, from, to]);
  return toPage(rows.map(({ spent, ...x }) => ({ ...x, spentMinor: minor(spent) })), limit, (x) => x.id);
}

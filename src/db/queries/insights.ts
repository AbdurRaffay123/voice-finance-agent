import type { DateRange } from '@/lib/dates';
import type { AmountStats } from '@/types/parser';
import { minor, pageLimit, type SqlDb } from '../sqldb';
import { valid, zCurrency, zRange } from '../validate';
import { TX_JOINS, TX_VIEW, type TxListRow } from './transactions';

/** Everything here is per currency (convert with lib/rates) and leaves loans, repayments and Trash out of income and expense. */
export type Flow = 'expense' | 'income';
const LIVE = "t.type in ('expense','income') and +t.deleted_at is null and t.date between ? and ?";
const bounds = (r: DateRange): [string, string] => { const v = valid(zRange, { from: r.from, to: r.to }, 'Date range'); return [v.from, v.to]; };
type Sum<T> = Omit<T, 'totalMinor'> & { total: string };
const total = <T extends { totalMinor: number }>(rows: Sum<T>[]) => rows.map(({ total: s, ...r }) => ({ ...r, totalMinor: minor(s) }) as unknown as T);

export interface TypeTotal { type: Flow; currency: string; count: number; totalMinor: number }
export async function totalsByType(db: SqlDb, r: DateRange): Promise<TypeTotal[]> {
  return total<TypeTotal>(await db.all<Sum<TypeTotal>>(`select t.type, t.currency, count(*) as count, cast(sum(t.amount_minor) as text) as total
    from transactions t where ${LIVE} group by t.type, t.currency order by t.type, t.currency`, bounds(r)));
}
/** categoryId null = no category. parentId lets the caller roll subcategories up. */
export interface CategoryTotal extends TypeTotal { categoryId: string | null; parentId: string | null; categoryName: string | null; color: string | null; icon: string | null }
export async function totalsByCategory(db: SqlDb, r: DateRange): Promise<CategoryTotal[]> {
  return total<CategoryTotal>(await db.all<Sum<CategoryTotal>>(`select t.type, t.category_id as categoryId, c.parent_id as parentId, c.name as categoryName, c.color, c.icon,
      t.currency, count(*) as count, cast(sum(t.amount_minor) as text) as total
    from transactions t left join categories c on c.id = t.category_id where ${LIVE}
    group by t.type, t.category_id, t.currency order by t.type, t.currency, sum(t.amount_minor) desc, t.category_id`, bounds(r)));
}
/** Per date, so each day can be converted with the rate of that day. Days without entries are not listed. */
export interface DayFlow extends TypeTotal { date: string }
export async function dailySeries(db: SqlDb, r: DateRange): Promise<DayFlow[]> {
  return total<DayFlow>(await db.all<Sum<DayFlow>>(`select t.date, t.type, t.currency, count(*) as count, cast(sum(t.amount_minor) as text) as total
    from transactions t where ${LIVE} group by t.date, t.type, t.currency order by t.date, t.type, t.currency`, bounds(r)));
}
export interface CategoryDay extends DayFlow { categoryId: string | null }
export async function categoryDays(db: SqlDb, r: DateRange): Promise<CategoryDay[]> {
  return total<CategoryDay>(await db.all<Sum<CategoryDay>>(`select t.date, t.type, t.category_id as categoryId, t.currency, count(*) as count, cast(sum(t.amount_minor) as text) as total
    from transactions t where ${LIVE} group by t.date, t.type, t.category_id, t.currency order by t.date, t.type, t.category_id, t.currency`, bounds(r)));
}
export async function biggestExpenses(db: SqlDb, r: DateRange, currency: string, limit: number): Promise<TxListRow[]> {
  return db.all<TxListRow>(`select ${TX_VIEW} from (select * from transactions t where t.type = 'expense' and +t.deleted_at is null and t.date between ? and ? and t.currency = ?
      order by t.amount_minor desc, t.date desc, t.id desc limit ?) t ${TX_JOINS} order by t.amount_minor desc, t.date desc, t.id desc`,
  [...bounds(r), valid(zCurrency, currency, 'Currency'), pageLimit(limit)]);
}
/** For ParserContext, keyed `${categoryId}:${currency}`. The mean is rounded half up in whole minor units. */
export async function amountStats(db: SqlDb): Promise<Record<string, AmountStats>> {
  const rows = await db.all<{ k: string; count: number; mean: string; max: number }>(`select t.category_id || ':' || t.currency as k, count(*) as count,
      cast((sum(t.amount_minor) + count(*) / 2) / count(*) as text) as mean, max(t.amount_minor) as max
    from transactions t where t.type in ('expense','income') and t.category_id is not null and +t.deleted_at is null group by t.category_id, t.currency`, []);
  return Object.fromEntries(rows.map((r) => [r.k, { count: r.count, meanMinor: minor(r.mean), maxMinor: r.max }]));
}

import * as insights from '@/db/queries/insights';
import * as people from '@/db/queries/people';
import * as rates from '@/db/queries/rates';
import * as tx from '@/db/queries/transactions';
import { allPages, PAGE_MAX, type SqlDb } from '@/db/sqldb';
import type { LocalDate, Weekday } from '@/lib/dates';
import { homeRanges, homeSums, owedSide, type HomeRanges, type HomeSums, type OwedSide } from './totals';

export interface HomeMoney { ranges: HomeRanges; sums: HomeSums }
export async function loadHomeMoney(db: SqlDb, today: LocalDate, weekStartsOn: Weekday, base: string): Promise<HomeMoney> {
  const ranges = homeRanges(today, weekStartsOn);
  const rows = await insights.categoryDays(db, ranges.all);
  // Rates are only needed for foreign money.
  const all = rows.some((r) => r.currency !== base) ? await allPages((after: rates.RateCursor | null) => rates.list(db, after, PAGE_MAX)) : [];
  return { ranges, sums: homeSums(rows, ranges, base, all) };
}
export interface HomeOwed { owedToMe: OwedSide; iOwe: OwedSide }
export const OWED_SHOWN = 3;
export async function loadHomeOwed(db: SqlDb, base: string): Promise<HomeOwed> {
  const totals = await people.balanceTotals(db), balances = await people.balances(db, { includeSettled: false });
  return { owedToMe: owedSide('owedToMe', totals, balances, base, OWED_SHOWN), iOwe: owedSide('iOwe', totals, balances, base, OWED_SHOWN) };
}
export const RECENT = 5;
export const loadRecent = async (db: SqlDb): Promise<tx.TxListRow[]> => (await tx.list(db, {}, null, RECENT)).rows;

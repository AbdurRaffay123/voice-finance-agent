import type { BudgetProgress } from '@/db/queries/budgets';
import { formatMoney } from '@/lib/money';

/** From this share of the budget on, the app says it is nearly used. */
export const NEARLY_PERCENT = 80;
export interface BudgetStatus { kind: 'ok' | 'nearly' | 'used' | 'over'; /** Whole percent, rounded down, may pass 100. */ percent: number; leftMinor: number }
type Amounts = Pick<BudgetProgress, 'spentMinor' | 'amountMinor'>;
export function budgetStatus(b: Amounts): BudgetStatus {
  const percent = Number((BigInt(b.spentMinor) * 100n) / BigInt(b.amountMinor)), leftMinor = b.amountMinor - b.spentMinor;
  return { kind: leftMinor < 0 ? 'over' : leftMinor === 0 ? 'used' : percent >= NEARLY_PERCENT ? 'nearly' : 'ok', percent, leftMinor };
}
export const STATUS_LABEL: Readonly<Record<BudgetStatus['kind'], string>> = { ok: 'On track', nearly: 'Nearly used', used: 'All used', over: 'Over budget' };
export function leftText(b: Amounts & { currency: string }): string {
  const { leftMinor } = budgetStatus(b);
  return leftMinor < 0 ? `${formatMoney(-leftMinor, b.currency)} over` : `${formatMoney(leftMinor, b.currency)} left`;
}
export const spentText = (b: Amounts & { currency: string }): string => `${formatMoney(b.spentMinor, b.currency)} of ${formatMoney(b.amountMinor, b.currency)} spent`;
/** Needs attention first: highest share, then name. Shares are compared exactly, without rounding. */
export function byShare(a: BudgetProgress, b: BudgetProgress): number {
  const l = BigInt(a.spentMinor) * BigInt(b.amountMinor), r = BigInt(b.spentMinor) * BigInt(a.amountMinor);
  return l > r ? -1 : l < r ? 1 : a.categoryName.localeCompare(b.categoryName) || a.id.localeCompare(b.id);
}
export interface BudgetTotal { currency: string; spentMinor: number; amountMinor: number }
/** One total per currency, main currency first. A subcategory budget under a budgeted parent is left out: its spending is already in the parent. */
export function budgetTotals(rows: readonly BudgetProgress[], parentOf: ReadonlyMap<string, string | null>, base: string): BudgetTotal[] {
  const byCategory = new Map(rows.map((r) => [r.categoryId, r]));
  const sums = new Map<string, BudgetTotal>();
  for (const r of rows) {
    const parent = parentOf.get(r.categoryId) ?? null;
    if (parent !== null && byCategory.get(parent)?.currency === r.currency) continue;
    const t = sums.get(r.currency) ?? { currency: r.currency, spentMinor: 0, amountMinor: 0 };
    t.spentMinor += r.spentMinor;
    t.amountMinor += r.amountMinor;
    sums.set(r.currency, t);
  }
  return [...sums.values()].sort((a, b) => Number(b.currency === base) - Number(a.currency === base) || a.currency.localeCompare(b.currency));
}
export const otherCurrencyText = (n: number): string | null => (n === 0 ? null : n === 1 ? '1 entry in another currency is not counted.' : `${n} entries in other currencies are not counted.`);

import { getCurrency, LibError } from '@/lib/currency';
import { parseRateInput } from '@/lib/rates';
import type { exchangeRates } from '../schema';
import { pageLimit, slot, toPage, type Page, type SqlDb } from '../sqldb';
import { type NewRate, valid, zDate, zRate, zStamp } from '../validate';

export type Rate = typeof exchangeRates.$inferSelect;
export interface RateCursor { fromCurrency: string; toCurrency: string; effectiveFrom: string }
const COLS = 'id, from_currency as fromCurrency, to_currency as toCurrency, rate_decimal as rateDecimal, effective_from as effectiveFrom, created_at as createdAt, updated_at as updatedAt';

/** One rate per pair and start date; setting it again replaces the value. The same id edits its row. Returns the id of the stored row. */
export async function set(db: SqlDb, input: NewRate, now: number): Promise<string> {
  const r = valid(zRate, input, 'Exchange rate'), p = parseRateInput(r.rateDecimal);
  if (!p.ok) throw new LibError(p.code, p.message.replace(/^\[\w+\] /, ''));
  valid(zStamp, now, 'now');
  return db.tx(async (t) => {
    const row = await slot(t, 'exchange_rates', r.id, { from_currency: r.fromCurrency, to_currency: r.toCurrency, effective_from: r.effectiveFrom },
      () => new LibError('RATE_TAKEN', `There is already a ${r.fromCurrency} to ${r.toCurrency} rate from ${r.effectiveFrom}.`));
    if (row === null) await t.run('insert into exchange_rates (from_currency, to_currency, rate_decimal, effective_from, updated_at, created_at, id) values (?,?,?,?,?,?,?)', [r.fromCurrency, r.toCurrency, p.rateDecimal, r.effectiveFrom, now, now, r.id]);
    else await t.run('update exchange_rates set from_currency=?, to_currency=?, rate_decimal=?, effective_from=?, updated_at=? where id=?', [r.fromCurrency, r.toCurrency, p.rateDecimal, r.effectiveFrom, now, row]);
    return row ?? r.id;
  });
}
/**
 * The rate in force on that date, this direction only (no inverse). undefined = missing, so show it as missing. Same answers as
 * pickRate in lib: one currency to itself is exactly 1 (a computed row, not stored; id `same:PKR`), an unknown currency is an error.
 */
export async function on(db: SqlDb, from: string, to: string, date: string): Promise<Rate | undefined> {
  valid(zDate, date, 'Rate date');
  getCurrency(from); getCurrency(to);
  if (from === to) return { id: `same:${from}`, fromCurrency: from, toCurrency: to, rateDecimal: '1', effectiveFrom: date, createdAt: 0, updatedAt: 0 };
  return (await db.all<Rate>(`select ${COLS} from exchange_rates where from_currency = ? and to_currency = ? and effective_from <= ? order by effective_from desc limit 1`, [from, to, date]))[0];
}
export async function list(db: SqlDb, after: RateCursor | null, limit: number): Promise<Page<Rate, RateCursor>> {
  const rows = await db.all<Rate>(`select ${COLS} from exchange_rates where (? = 0 or (from_currency, to_currency, effective_from) > (?, ?, ?))
    order by from_currency, to_currency, effective_from limit ?`, [after ? 1 : 0, after?.fromCurrency ?? null, after?.toCurrency ?? null, after?.effectiveFrom ?? null, pageLimit(limit) + 1]);
  return toPage(rows, limit, (r) => ({ fromCurrency: r.fromCurrency, toCurrency: r.toCurrency, effectiveFrom: r.effectiveFrom }));
}
export async function remove(db: SqlDb, id: string): Promise<boolean> {
  return (await db.run('delete from exchange_rates where id = ?', [id])).changes === 1;
}

import { ENTRY_META } from '@/components/entryMeta';
import { readAmount } from '@/components/padLogic';
import type { TxFilter } from '@/db/queries/transactions';
import { formatDate, isLocalDate, type LocalDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { ENTRY_TYPES, type EntryType } from '@/types/parser';

export interface AmountRange { currency: string; min: number | null; max: number | null }
export interface Filters {
  search: string; types: readonly EntryType[]; category: { id: string; name: string } | 'none' | null; person: { id: string; name: string } | null;
  amount: AmountRange | null; hasReceipt: boolean | null; from: LocalDate | null; to: LocalDate | null;
}
export const NO_FILTERS: Filters = { search: '', types: [], category: null, person: null, amount: null, hasReceipt: null, from: null, to: null };

/** null = nothing is asked for yet, so there is nothing to list. */
export function toTxFilter(f: Filters): TxFilter | null {
  const out: TxFilter = {};
  if (f.search.trim() !== '') out.search = f.search.trim();
  if (f.types.length > 0) out.types = ENTRY_TYPES.filter((t) => f.types.includes(t));
  if (f.category === 'none') out.uncategorised = true; else if (f.category !== null) out.categoryIds = [f.category.id];
  if (f.person !== null) out.personId = f.person.id;
  if (f.amount !== null) out.amount = { currency: f.amount.currency, ...(f.amount.min === null ? {} : { min: f.amount.min }), ...(f.amount.max === null ? {} : { max: f.amount.max }) };
  if (f.hasReceipt !== null) out.hasReceipt = f.hasReceipt;
  if (f.from !== null) out.from = f.from;
  if (f.to !== null) out.to = f.to;
  return Object.keys(out).length === 0 ? null : out;
}

export interface FilterChip { key: string; label: string; /** The filters without this one. */ without: Filters }
export function dateLabel(from: LocalDate | null, to: LocalDate | null): string {
  if (from !== null && to !== null) return from === to ? formatDate(from, 'medium') : `${formatDate(from, 'medium')} to ${formatDate(to, 'medium')}`;
  return from !== null ? `From ${formatDate(from, 'medium')}` : to !== null ? `Until ${formatDate(to, 'medium')}` : 'Any date';
}
export function amountLabel(a: AmountRange): string {
  const m = (v: number) => formatMoney(v, a.currency);
  if (a.min !== null && a.max !== null) return a.min === a.max ? m(a.min) : `${m(a.min)} to ${m(a.max)}`;
  return a.min !== null ? `${m(a.min)} or more` : a.max !== null ? `${m(a.max)} or less` : `In ${a.currency}`;
}
/** Active filters in plain words, one chip each. The typed text is in the search box, so it has no chip. */
export function filterChips(f: Filters): FilterChip[] {
  const out: FilterChip[] = [];
  const add = (key: string, label: string, patch: Partial<Filters>) => out.push({ key, label, without: { ...f, ...patch } });
  for (const t of ENTRY_TYPES) if (f.types.includes(t)) add(`type-${t}`, ENTRY_META[t].label, { types: f.types.filter((x) => x !== t) });
  if (f.category !== null) add('category', f.category === 'none' ? 'No category' : f.category.name, { category: null });
  if (f.person !== null) add('person', f.person.name, { person: null });
  if (f.amount !== null) add('amount', amountLabel(f.amount), { amount: null });
  if (f.hasReceipt !== null) add('receipt', f.hasReceipt ? 'Has a receipt' : 'No receipt', { hasReceipt: null });
  if (f.from !== null || f.to !== null) add('dates', dateLabel(f.from, f.to), { from: null, to: null });
  return out;
}

export type AmountRangeResult = { ok: true; range: AmountRange } | { ok: false; field: 'min' | 'max'; message: string };
/** Empty boxes mean no limit on that side. */
export function parseAmountRange(minText: string, maxText: string, currency: string): AmountRangeResult {
  const read = (text: string): { v: number | null } | { error: string } => {
    if (text.trim() === '') return { v: null };
    const r = readAmount(text, currency);
    return r.ok ? { v: r.minor } : { error: r.message };
  };
  const min = read(minText), max = read(maxText);
  if ('error' in min) return { ok: false, field: 'min', message: min.error };
  if ('error' in max) return { ok: false, field: 'max', message: max.error };
  if (min.v !== null && max.v !== null && min.v > max.v) return { ok: false, field: 'max', message: 'This must be the bigger amount.' };
  return { ok: true, range: { currency, min: min.v, max: max.v } };
}

type Param = string | string[] | undefined;
const one = (p: Param): string | undefined => { const v = Array.isArray(p) ? p[0] : p; return v === '' ? undefined : v; };
export interface SearchParams { categoryId: string | null; personId: string | null; from: LocalDate | null; to: LocalDate | null; types: EntryType[]; /** Values that could not be used, for the error box. */ bad: string[] }
/** Route param for entries without a category. No category id has this value: ids are made by the app. */
export const NO_CATEGORY = 'none';
/** Route params. Anything not understood is reported, never silently dropped. `type` may hold several, separated by commas; `categoryId=none` = no category. */
export function readParams(p: { categoryId?: Param; personId?: Param; from?: Param; to?: Param; type?: Param }): SearchParams {
  const bad: string[] = [];
  const date = (name: string, v: string | undefined): LocalDate | null => { if (v === undefined) return null; if (isLocalDate(v)) return v; bad.push(`${name}: ${v}`); return null; };
  const types: EntryType[] = [];
  for (const t of one(p.type)?.split(',') ?? []) { if ((ENTRY_TYPES as readonly string[]).includes(t)) types.push(t as EntryType); else bad.push(`type: ${t}`); }
  let from = date('from', one(p.from)), to = date('to', one(p.to));
  if (from !== null && to !== null && from > to) { bad.push(`dates: ${from} is after ${to}`); from = null; to = null; }
  return { categoryId: one(p.categoryId) ?? null, personId: one(p.personId) ?? null, from, to, types, bad };
}

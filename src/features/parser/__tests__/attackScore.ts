import { DEFAULT_CATEGORIES } from '@/features/parser';
import type { Flag, ParsedEntry, ParseResult, ParserContext } from '@/types/parser';

/**
 * Checks one sentence against short expectations such as "EXP 800 food | EXP 100 food !AA".
 * Per entry: type (ANY = any), amount in major units (* = any, null = missing), then in any order a currency, a category slug
 * ("-" = none), a person ("p-ali", "new:Zed"), a date ("@2026-11-18"), and required flags ("!AA", "!UC/AC" = one of).
 * "NONE" means no entry and the words kept as unparsed. Several expectations: any one passes.
 */
export interface AttackCase { n: number | string; text: string; ok: string[] }
export const ATTACK_CTX: ParserContext = {
  today: '2026-11-18', baseCurrency: 'PKR', categories: DEFAULT_CATEGORIES, learned: [], amountStats: {},
  people: ['Ali', 'Sara', 'Bilal', 'Ahmed Khan', 'Usman', 'Ayesha'].map((name) => ({ id: `p-${name.split(' ')[0]!.toLowerCase()}`, name, aliases: name === 'Bilal' ? ['Billu'] : [] })),
};
const TYPES: Record<string, string> = { EXP: 'expense', INC: 'income', LG: 'loan_given', LT: 'loan_taken', RI: 'repayment_in', RO: 'repayment_out' };
const SHORT: Record<string, Flag> = {
  MA: 'MISSING_AMOUNT', AA: 'AMBIGUOUS_AMOUNT', UC: 'UNKNOWN_CATEGORY', AC: 'AMBIGUOUS_CATEGORY', UP: 'UNKNOWN_PERSON', MP: 'MISSING_PERSON', FP: 'FUZZY_PERSON',
  AI: 'AMBIGUOUS_INTENT', AS: 'ASSUMED_CURRENCY', AD: 'AMBIGUOUS_DATE', FD: 'FUTURE_DATE',
};
function entryOk(e: ParsedEntry, spec: string): boolean {
  const [type, amount, ...rest] = spec.trim().split(/\s+/);
  if (type !== 'ANY' && e.type !== TYPES[type!]) return false;
  if (amount !== '*' && e.amountMinor !== (amount === 'null' ? null : Math.round(Number(amount) * 100))) return false;
  return rest.every((x) => {
    if (x[0] === '!') return x.slice(1).split('/').some((f) => { if (!SHORT[f]) throw new Error(`[TEST_FLAG] ${f}`); return e.flags.includes(SHORT[f]); });
    if (x[0] === '@') return e.date === x.slice(1);
    if (x === '-') return !e.categoryId;
    if (/^[A-Z]{3}$/.test(x)) return e.currency === x;
    if (x.startsWith('p-')) return e.personId === x;
    if (x.startsWith('new:')) return e.newPersonName === x.slice(4).replace(/_/g, ' ');
    return e.categoryId === `cat-${x}`;
  });
}
export const attackOk = (r: ParseResult, ok: readonly string[]): boolean => ok.some((alt) => {
  if (alt === 'NONE') return r.entries.length === 0 && r.unparsed.length > 0;
  const specs = alt.split('|');
  return specs.length === r.entries.length && specs.every((s, i) => entryOk(r.entries[i]!, s));
});
const T: Record<string, string> = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [v, k]));
export const describeResult = (r: ParseResult): string => `${r.entries.map((e) => [
  T[e.type], e.amountMinor === null ? 'null' : e.amountMinor / 100, e.currency, (e.categoryId ?? '-').replace('cat-', ''), e.personId ?? (e.newPersonName ? `new:${e.newPersonName}` : ''), e.date.slice(5), `{${e.flags.join()}}`,
].join(' ')).join(' | ') || 'NONE'}${r.unparsed.length ? ` U:${JSON.stringify(r.unparsed.map((u) => u.text))}` : ''}`;

import { entryTitle } from '@/components/entryMeta';
import type { BalanceTotal } from '@/db/queries/people';
import type { LoanTotal } from '@/db/queries/loans';
import type { Flow } from '@/db/queries/insights';
import type { TxListRow } from '@/db/queries/transactions';
import { formatDate, type LocalDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { percentOf, type CategorySum, type Change, type DaySpend, type Segment, type Totals, type TrendPoint } from './aggregate';
import type { Missing } from './convert';
import type { CompareWords, TrendUnit, Words } from './period';

/** "about" marks a figure that used an exchange rate. */
export const say = (minor: number, currency: string, approx = false): string => `${approx ? 'about ' : ''}${formatMoney(minor, currency)}`;
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** "32%", or "less than 1%" for a small part that is not zero. */
export const percentText = (percent: number, part: number): string => (percent === 0 && part !== 0 ? 'less than 1%' : `${percent}%`);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: readonly string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** "up 12% from the same days last month"; null when there is nothing to say. */
export function changeWords(c: Change, w: CompareWords): string | null {
  switch (c.kind) {
    case 'unknown': case 'none': return null;
    case 'new': return `up from nothing ${w.at}`;
    case 'same': return `about the same as ${w.from}`;
    case 'up': return c.percent >= 1000 ? `about ${c.times} times as much as ${w.from}` : `up ${c.percent}% from ${w.from}`;
    case 'down': return `down ${c.percent}% from ${w.from}`;
  }
}
/** Short badge text with arrow; the spoken text is changeWords. */
export function changeBadge(c: Change): string | null {
  switch (c.kind) {
    case 'up': return c.percent >= 1000 ? `▲ ${c.times} times` : `▲ ${c.percent}%`;
    case 'down': return `▼ ${c.percent}%`;
    case 'same': return 'About the same';
    case 'new': return '▲ From nothing';
    case 'unknown': return 'Cannot compare';
    case 'none': return null;
  }
}
export const CANNOT_COMPARE = 'This cannot be compared: some amounts have no exchange rate.';
export function changeSentence(c: Change, w: CompareWords, what: 'Spending' | 'Income'): string {
  if (c.kind === 'unknown') return CANNOT_COMPARE;
  if (c.kind === 'none') return `${what === 'Spending' ? 'Nothing was spent' : 'Nothing came in'} ${w.at} either.`;
  return `${what} is ${changeWords(c, w)}.`;
}

/** `missing`: some amounts of the period have no rate, so "nothing" would be false. */
export function totalsSentence(t: Totals, base: string, w: Words, missing: boolean): string {
  if (missing && (t.incomeCount === 0 || t.expenseCount === 0)) {
    if (t.incomeCount === 0 && t.expenseCount === 0) return `Nothing can be added up ${w.when}: the amounts have no exchange rate.`;
    return t.incomeCount === 0 ? `You spent ${say(t.expenseMinor, base, t.approx)} ${w.when}, not counting amounts without an exchange rate.` : `You received ${say(t.incomeMinor, base, t.approx)} ${w.when}, not counting amounts without an exchange rate.`;
  }
  const spent = say(t.expenseMinor, base, t.approx), got = say(t.incomeMinor, base, t.approx);
  if (t.incomeCount === 0 && t.expenseCount === 0) return `There is no spending or income ${w.when}.`;
  if (t.incomeCount === 0) return `You spent ${spent} ${w.when}. Nothing came in.`;
  if (t.expenseCount === 0) return `You received ${got} ${w.when} and spent nothing.`;
  const head = `You received ${got} and spent ${spent} ${w.when}`;
  if (t.netMinor === 0) return `${head}. Nothing is left.`;
  return t.netMinor > 0 ? `${head}, so ${say(t.netMinor, base, t.approx)} is left.` : `${head}: ${say(-t.netMinor, base, t.approx)} more than came in.`;
}
export function savingsText(rate: number | null, missing: boolean): { value: string; note: string } {
  if (missing) return { value: 'Not known', note: 'Some amounts have no exchange rate.' };
  if (rate === null) return { value: 'Not known', note: 'No money came in, so there is no savings rate.' };
  if (rate < 0) return { value: `${rate}%`, note: 'You spent more than came in.' };
  return { value: `${rate}%`, note: rate === 0 ? 'You saved nothing from what came in.' : `You kept ${rate}% of what came in.` };
}

const noun = (type: Flow): string => (type === 'expense' ? 'expense' : 'source of income');
const of = (type: Flow, w: Words): string => (type === 'expense' ? w.spending : w.income);
/** The line under the donut: "Food is your biggest expense: 32% of this month's spending, up 12% from the same days last month." */
export const NOTHING_COUNTED = 'These amounts have no exchange rate, so they cannot be compared.';
export function categorySentence(top: CategorySum | undefined, type: Flow, w: Words, change: Change, cw: CompareWords, missing: boolean): string {
  if (!top && missing) return NOTHING_COUNTED;
  if (!top) return type === 'expense' ? `No spending ${w.when}.` : `No income ${w.when}.`;
  const tail = changeWords(change, cw);
  const part = top.percent === 100 ? `all of ${of(type, w)}` : `${percentText(top.percent, top.totalMinor)} of ${of(type, w)}`;
  const head = top.id === null ? `Entries with no category are the biggest part: ${part}` : `${top.name} is your biggest ${noun(type)}: ${part}`;
  return `${head}${tail ? `, ${tail}` : ''}.`;
}
export const segmentSentence = (s: Segment, type: Flow, base: string, approx: boolean, w: Words): string =>
  `${s.label}: ${say(s.totalMinor, base, approx)}, ${percentText(s.percent, s.totalMinor)} of ${of(type, w)}, ${plural(s.count, 'entry', 'entries')}.`;
/** Text alternative of the whole donut. */
export const donutText = (segs: readonly Segment[], type: Flow, base: string, approx: boolean): string =>
  `${type === 'expense' ? 'Spending' : 'Income'} by category. ${segs.map((s) => `${s.label} ${percentText(s.percent, s.totalMinor)}, ${say(s.totalMinor, base, approx)}`).join('. ')}.`;

const without = (n: number): string => (n === 0 ? '' : ` ${plural(n, 'entry', 'entries')} without an exchange rate ${n === 1 ? 'is' : 'are'} not counted.`);
const empty = (p: TrendPoint): boolean => p.incomeMinor === 0 && p.expenseMinor === 0;
export const pointSentence = (p: TrendPoint, base: string, approx: boolean): string =>
  (p.future && empty(p) && p.missingCount === 0 ? `${p.name}: not started yet.` : `${p.name}: received ${say(p.incomeMinor, base, approx)}, spent ${say(p.expenseMinor, base, approx)}.${without(p.missingCount)}`);
/** "Most spending: 9 – 15 Nov 2026, Rs 4,000. More came in than went out in 2 of 5 weeks." */
export function trendSentence(points: readonly TrendPoint[], base: string, approx: boolean, unit: TrendUnit): string {
  const seen = points.filter((p) => !p.future || p.incomeMinor > 0 || p.expenseMinor > 0);
  const top = seen.reduce<TrendPoint | null>((m, p) => (p.expenseMinor > (m?.expenseMinor ?? 0) ? p : m), null);
  const unsure = points.some((p) => p.missingCount > 0);
  if (seen.every(empty)) return unsure ? NOTHING_COUNTED : 'No spending or income in this chart.';
  if (!top) return unsure ? 'No spending in this chart could be counted.' : 'You spent nothing in this chart.';
  if (unsure) return `Most spending counted: ${top.name}, ${say(top.expenseMinor, base, approx)}. Amounts without an exchange rate are left out.`;
  const more = seen.filter((p) => p.incomeMinor > p.expenseMinor).length;
  return `Most spending: ${top.name}, ${say(top.expenseMinor, base, approx)}. More came in than went out in ${more} of ${plural(seen.length, unit)}.`;
}

export function daySentence(d: DaySpend, base: string, approx: boolean, today: LocalDate): string {
  const date = formatDate(d.date, 'long');
  if (d.count === 0 && d.missingCount > 0) return `${date}:${without(d.missingCount)}`;
  if (d.count === 0) return d.date > today ? `${date}: not here yet.` : `${date}: you spent nothing.`;
  return `${date}: you spent ${say(d.expenseMinor, base, approx)} in ${plural(d.count, 'entry', 'entries')}.${without(d.missingCount)}`;
}
export function heatSentence(days: readonly DaySpend[], base: string, approx: boolean, today: LocalDate): string {
  const past = days.filter((d) => d.date <= today || d.count + d.missingCount > 0);
  if (past.length === 0) return 'This month has not started yet.';
  const top = past.reduce((m, d) => (d.expenseMinor > m.expenseMinor ? d : m));
  if (top.expenseMinor === 0) return past.some((d) => d.missingCount > 0) ? NOTHING_COUNTED : 'You spent nothing in this month.';
  const free = past.filter((d) => d.count + d.missingCount === 0).length;
  return `Your biggest spending day was ${formatDate(top.date, 'weekday')} ${formatDate(top.date, 'short')}: ${say(top.expenseMinor, base, approx)}. You spent nothing on ${free} of ${plural(past.length, 'day')}.`;
}

export interface BigExpense { row: TxListRow; baseMinor: number }
export function biggestSentence(b: BigExpense | undefined, base: string, t: Totals, w: Words, missing: boolean): string {
  if (!b && missing) return NOTHING_COUNTED;
  if (!b) return `No spending ${w.when}.`;
  const p = percentOf(b.baseMinor, t.expenseMinor);
  const money = say(b.baseMinor, base, b.row.currency !== base);
  return `Your biggest expense was ${money} for ${entryTitle(b.row)} on ${formatDate(b.row.date, 'short')}${p === null ? '' : `, ${percentText(p, b.baseMinor)} of ${w.spending}`}.`;
}
export function averageSentence(avgMinor: number, days: number, base: string, change: Change, w: CompareWords): string {
  const tail = changeWords(change, w);
  return `You spent ${say(avgMinor, base, true)} a day over ${plural(days, 'day')}${tail ? `, ${tail}` : ''}.`;
}

const moneyList = (xs: readonly { currency: string; minor: number }[]): string => list(xs.filter((x) => x.minor > 0).map((x) => formatMoney(x.minor, x.currency)));
/** Debts stay in the currency they were made in. */
export function loansSentence(totals: readonly BalanceTotal[]): string {
  const mine = moneyList(totals.map((t) => ({ currency: t.currency, minor: t.owedToMeMinor }))), theirs = moneyList(totals.map((t) => ({ currency: t.currency, minor: t.iOweMinor })));
  if (!mine && !theirs) return 'Nobody owes you, and you owe nobody.';
  if (!theirs) return `People owe you ${mine}. You owe nobody.`;
  return mine ? `People owe you ${mine}. You owe ${theirs}.` : `You owe ${theirs}. Nobody owes you.`;
}
export const loanTotalLines = (t: LoanTotal): string[] => [
  ...(t.lentMinor > 0 || t.repaidToMeMinor > 0 ? [`You lent ${formatMoney(t.lentMinor, t.currency)} in total. ${formatMoney(t.repaidToMeMinor, t.currency)} was paid back to you.`] : []),
  ...(t.borrowedMinor > 0 || t.repaidByMeMinor > 0 ? [`You borrowed ${formatMoney(t.borrowedMinor, t.currency)} in total. You paid back ${formatMoney(t.repaidByMeMinor, t.currency)}.`] : []),
];
export const missingLine = (m: Missing): string => `${m.type === 'expense' ? 'Spent' : 'Received'} ${formatMoney(m.totalMinor, m.currency)} in ${plural(m.count, 'entry', 'entries')}`;
export const missingReason = (ms: readonly Missing[], base: string): string =>
  `There is no exchange rate from ${list([...new Set(ms.map((m) => m.currency))])} to ${base} for these dates. Add the rate to count them.`;
export const laterSentence = (t: Totals, base: string): string | null => {
  const xs = [...(t.expenseCount > 0 ? [`${say(t.expenseMinor, base, t.approx)} spent`] : []), ...(t.incomeCount > 0 ? [`${say(t.incomeMinor, base, t.approx)} received`] : [])];
  return xs.length === 0 ? null : `This includes ${list(xs)} dated after today. Averages and comparisons leave it out.`;
};
export const spentTitle = (w: Words): string => cap(`spent ${w.when}`);

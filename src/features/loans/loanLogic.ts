import type { LoanDirection, LoanTotal, OpenLoan, Overpayment } from '@/db/queries/loans';
import { addDays, dateParts, diffDays, formatDate, formatRelative, toLocalDate, type LocalDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { EntryType } from '@/types/parser';

export const DIRECTION: Readonly<Record<LoanDirection, { tone: 'owedToMe' | 'iOwe'; repayment: EntryType; loan: EntryType; repaidLabel: string }>> = {
  given: { tone: 'owedToMe', repayment: 'repayment_in', loan: 'loan_given', repaidLabel: 'They paid me back' },
  taken: { tone: 'iOwe', repayment: 'repayment_out', loan: 'loan_taken', repaidLabel: 'I paid them back' },
};
type LoanText = Pick<OpenLoan, 'direction' | 'personName' | 'outstandingMinor' | 'amountMinor' | 'currency'>;
export function loanSentence(l: LoanText): string {
  if (l.outstandingMinor === 0) return l.direction === 'given' ? `${l.personName} paid back ${formatMoney(l.amountMinor, l.currency)}` : `You paid ${l.personName} back ${formatMoney(l.amountMinor, l.currency)}`;
  const money = formatMoney(l.outstandingMinor, l.currency);
  return l.direction === 'given' ? `${l.personName} owes you ${money}` : `You owe ${l.personName} ${money}`;
}
/** Null when nothing was paid back yet. */
export function paidText(l: Pick<OpenLoan, 'amountMinor' | 'outstandingMinor' | 'currency'>): string | null {
  const paid = l.amountMinor - l.outstandingMinor;
  return paid > 0 ? `${formatMoney(paid, l.currency)} of ${formatMoney(l.amountMinor, l.currency)} paid back` : null;
}
export function overpaidSentence(o: Overpayment): string {
  const money = formatMoney(o.overpaidMinor, o.currency);
  return o.direction === 'given' ? `${o.personName} paid you ${money} more than you lent` : `You paid ${o.personName} ${money} more than you borrowed`;
}
/** All-time lines, only the ones that happened. */
export function totalLines(t: LoanTotal): string[] {
  const m = (v: number) => formatMoney(v, t.currency);
  return [
    t.lentMinor > 0 ? `You lent ${m(t.lentMinor)}` : '', t.repaidToMeMinor > 0 ? `You got back ${m(t.repaidToMeMinor)}` : '',
    t.borrowedMinor > 0 ? `You borrowed ${m(t.borrowedMinor)}` : '', t.repaidByMeMinor > 0 ? `You paid back ${m(t.repaidByMeMinor)}` : '',
  ].filter(Boolean);
}

export interface DueInfo { kind: 'overdue' | 'today' | 'soon' | 'later'; text: string }
export const DUE_SOON_DAYS = 7;
export function dueInfo(due: LocalDate, today: LocalDate): DueInfo {
  const d = diffDays(today, due);
  if (d < 0) return { kind: 'overdue', text: d === -1 ? 'Overdue by 1 day' : `Overdue by ${-d} days` };
  if (d === 0) return { kind: 'today', text: 'Due today' };
  if (d === 1) return { kind: 'soon', text: 'Due tomorrow' };
  return d <= DUE_SOON_DAYS ? { kind: 'soon', text: `Due in ${d} days` } : { kind: 'later', text: `Due ${formatDate(due, 'medium')}` };
}
/** Earliest due first, then oldest loan. */
export const byDue = (a: Pick<OpenLoan, 'dueDate' | 'date' | 'id'>, b: Pick<OpenLoan, 'dueDate' | 'date' | 'id'>): number =>
  (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.date.localeCompare(b.date) || a.id.localeCompare(b.id);

/** Main currency first, then by code. */
export const baseFirst = <T extends { currency: string }>(rows: readonly T[], base: string): T[] =>
  [...rows].sort((a, b) => Number(b.currency === base) - Number(a.currency === base) || a.currency.localeCompare(b.currency));

/** The one currency of these loans, or null when there are none or several: then the user must choose. */
export function onlyCurrency(loans: readonly Pick<OpenLoan, 'currency'>[]): string | null {
  const set = new Set(loans.map((l) => l.currency));
  return set.size === 1 ? [...set][0]! : null;
}
export const openTotal = (loans: readonly Pick<OpenLoan, 'currency' | 'outstandingMinor'>[], currency: string): number =>
  loans.reduce((s, l) => (l.currency === currency ? s + l.outstandingMinor : s), 0);
/** Part of a repayment that can go to the chosen loan; the rest closes the oldest loans first. */
export function splitRepayment(amountMinor: number, loanOutstanding: number): { linked: number; rest: number } {
  const linked = Math.min(amountMinor, loanOutstanding);
  return { linked, rest: amountMinor - linked };
}
export interface RepayNoteInput { amountMinor: number; currency: string; direction: LoanDirection; personName: string; openMinor: number; loanOutstanding: number | null }
/** What will happen, in plain words; the warning is set when more is repaid than is owed. */
export function repayNotes(r: RepayNoteInput): { effect: string; warning: string | null } {
  const m = (v: number) => formatMoney(v, r.currency);
  const left = r.openMinor - r.amountMinor;
  const effect: string[] = [];
  if (r.loanOutstanding !== null) {
    const { linked, rest } = splitRepayment(r.amountMinor, r.loanOutstanding);
    if (rest > 0) effect.push(`${m(linked)} goes to this loan. The other ${m(rest)} pays the oldest loans first.`);
  }
  if (left > 0) effect.push(r.direction === 'given' ? `${r.personName} will still owe you ${m(left)}.` : `You will still owe ${r.personName} ${m(left)}.`);
  else if (left === 0) effect.push(r.direction === 'given' ? `${r.personName} will owe you nothing.` : `You will owe ${r.personName} nothing.`);
  const over = -left;
  const warning = over <= 0 ? null : r.openMinor === 0
    ? `There is no open loan in ${r.currency} for this. ${m(r.amountMinor)} will show as paid too much.`
    : `This is ${m(over)} more than is owed. The extra will show as paid too much.`;
  return { effect: effect.join(' '), warning };
}

/** Hour of the day for reminders. */
export const REMINDER_HOUR = 9;
/** 9:00 that morning, phone time. */
export function reminderMillis(date: LocalDate): number {
  const { year, month, day } = dateParts(date);
  return new Date(year, month - 1, day, REMINDER_HOUR, 0, 0, 0).getTime();
}
export interface ReminderChoice { key: string; label: string; at: number }
/** Offered times that are still ahead. */
export function reminderChoices(due: LocalDate, now: number): ReminderChoice[] {
  return ([['day', 'On the due day', 0], ['1', '1 day before', -1], ['3', '3 days before', -3], ['7', '1 week before', -7]] as const)
    .map(([key, label, days]) => ({ key, label, at: reminderMillis(addDays(due, days)) })).filter((c) => c.at > now);
}
export function reminderText(at: number, today: LocalDate): string {
  const d = new Date(at), date = toLocalDate(d);
  const time = `${d.getHours() % 12 === 0 ? 12 : d.getHours() % 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
  return `${formatRelative(date, today)}, about ${time}`;
}

export const REMINDER_PREFIX = 'loan:';
export interface Wanted { id: string; at: number }
/** What to set and cancel so the phone matches the ledger. Times already past are not set again. */
export function reminderDiff(wanted: readonly Wanted[], existing: readonly Wanted[], now: number): { set: Wanted[]; cancel: string[] } {
  const want = new Map(wanted.filter((w) => w.at > now).map((w) => [w.id, w.at])), have = new Map(existing.map((e) => [e.id, e.at]));
  return { set: [...want].filter(([id, at]) => have.get(id) !== at).map(([id, at]) => ({ id, at })), cancel: [...have.keys()].filter((id) => id.startsWith(REMINDER_PREFIX) && !want.has(id)) };
}

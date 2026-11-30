import { formatMoney } from '@/lib/money';
import { formatDate } from '@/lib/dates';
import type { MoneyTone } from '@/theme/tokens';
import type { EntryType } from '@/types/parser';
import type { UiIconName } from './iconNames';

export interface EntryMeta { label: string; tone: MoneyTone; icon: UiIconName; /** Money in +, money out -. */ sign: '+' | '-'; needsPerson: boolean; categoryKind: 'expense' | 'income' | null; description: string }
/** One wording, icon, color and sign per entry type, used everywhere. */
export const ENTRY_META: Readonly<Record<EntryType, EntryMeta>> = {
  expense: { label: 'Spent', tone: 'expense', icon: 'arrow-up-right', sign: '-', needsPerson: false, categoryKind: 'expense', description: 'You paid for something' },
  income: { label: 'Received', tone: 'income', icon: 'arrow-down-left', sign: '+', needsPerson: false, categoryKind: 'income', description: 'Money came in' },
  loan_given: { label: 'You lent', tone: 'owedToMe', icon: 'hand-coins', sign: '-', needsPerson: true, categoryKind: null, description: 'Someone now owes you' },
  loan_taken: { label: 'You borrowed', tone: 'iOwe', icon: 'landmark', sign: '+', needsPerson: true, categoryKind: null, description: 'You now owe someone' },
  repayment_in: { label: 'Paid back to you', tone: 'owedToMe', icon: 'undo', sign: '+', needsPerson: true, categoryKind: null, description: 'Someone returned your money' },
  repayment_out: { label: 'You paid back', tone: 'iOwe', icon: 'redo', sign: '-', needsPerson: true, categoryKind: null, description: 'You returned money you owed' },
};

export function entryTitle(e: { type: EntryType; categoryName: string | null; personName: string | null; sourceName?: string | null }): string {
  const who = e.personName;
  switch (e.type) {
    case 'expense': return e.categoryName ?? 'No category';
    case 'income': return e.sourceName || e.categoryName || 'Income';
    case 'loan_given': return who ? `You lent ${who}` : 'You lent';
    case 'loan_taken': return who ? `You borrowed from ${who}` : 'You borrowed';
    case 'repayment_in': return who ? `${who} paid you back` : 'Paid back to you';
    case 'repayment_out': return who ? `You paid back ${who}` : 'You paid back';
  }
}
/** Full sentence for screen readers. */
export function entrySentence(e: { type: EntryType; amountMinor: number; currency: string; date: string; note: string | null; categoryName: string | null; personName: string | null; sourceName?: string | null; receiptCount?: number }): string {
  const money = formatMoney(e.amountMinor, e.currency);
  const head = e.type === 'expense' ? `Spent ${money} on ${e.categoryName ?? 'no category'}`
    : e.type === 'income' ? `Received ${money}${e.sourceName ? ` from ${e.sourceName}` : e.categoryName ? `, ${e.categoryName}` : ''}`
      : `${entryTitle(e)}, ${money}`;
  return [head, e.note, formatDate(e.date, 'medium'), e.receiptCount ? `${e.receiptCount} ${e.receiptCount === 1 ? 'receipt' : 'receipts'}` : null].filter(Boolean).join(', ');
}
/** Positive balance = they owe me (as in people.balances). */
export function balanceSentence(name: string, balanceMinor: number, currency: string): string {
  if (balanceMinor === 0) return `You and ${name} are settled`;
  const money = formatMoney(balanceMinor, currency, { sign: 'never' });
  return balanceMinor > 0 ? `${name} owes you ${money}` : `You owe ${name} ${money}`;
}
export const balanceTone = (balanceMinor: number): MoneyTone => (balanceMinor > 0 ? 'owedToMe' : balanceMinor < 0 ? 'iOwe' : 'neutral');

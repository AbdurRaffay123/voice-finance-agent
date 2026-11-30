import { z } from 'zod';
import { ENTRY_META } from '@/components/entryMeta';
import { readAmount } from '@/components/padLogic';
import type { Tx, TxPatch } from '@/db/queries/transactions';
import type { NewTx } from '@/db/validate';
import { isCurrency, LibError } from '@/lib/currency';
import { isLocalDate, type LocalDate } from '@/lib/dates';
import { LIMITS } from '@/lib/limits';
import { AMOUNT_INPUT_MAX, minorToDecimal } from '@/lib/money';
import { ENTRY_TYPES, type EntryType } from '@/types/parser';

const isLoan = (t: EntryType | null): boolean => t === 'loan_given' || t === 'loan_taken';
export const hasDueDate = isLoan;

const base = z.object({
  /** null = not chosen yet. There is no default type. */
  type: z.enum(ENTRY_TYPES).nullable(),
  /** Number pad text. */
  amountText: z.string().max(AMOUNT_INPUT_MAX),
  currency: z.string().refine(isCurrency, 'Choose a currency.'),
  /** null = not chosen yet, 'none' = the user chose "No category". */
  category: z.union([z.literal('none'), z.object({ id: z.string(), name: z.string(), icon: z.string(), color: z.string() })]).nullable(),
  person: z.object({ id: z.string(), name: z.string().max(LIMITS.personName), isNew: z.boolean() }).nullable(),
  sourceName: z.string().max(LIMITS.sourceName, `Use at most ${LIMITS.sourceName} characters.`),
  date: z.string().refine(isLocalDate, 'Choose a date.'),
  note: z.string().max(LIMITS.note, `Use at most ${LIMITS.note} characters.`),
  dueDate: z.string().refine(isLocalDate, 'Choose a date.').nullable(),
});
export type EntryValues = z.infer<typeof base>;
/** Plain-words messages for the form. The database checks everything again. */
export const entrySchema = base.superRefine((v, ctx) => {
  const issue = (path: keyof EntryValues, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (v.type === null) issue('type', 'Choose what kind of entry this is.');
  const amount = readAmount(v.amountText, v.currency);
  if (!amount.ok) issue('amountText', amount.message);
  if (v.type === null) return;
  const m = ENTRY_META[v.type];
  if (m.categoryKind !== null && v.category === null) issue('category', 'Choose a category, or choose "No category".');
  if (m.needsPerson && v.person === null) issue('person', 'Choose a person.');
  if (isLoan(v.type) && v.dueDate !== null && v.dueDate < v.date) issue('dueDate', 'The due date is before the loan date.');
});

export const emptyValues = (o: { type: EntryType | null; currency: string; date: LocalDate; person: EntryValues['person'] }): EntryValues => ({
  type: o.type, amountText: '', currency: o.currency, category: null, person: o.person, sourceName: '', date: o.date, note: '', dueDate: null,
});
type Named = { id: string; name: string };
export function valuesFromTx(t: Tx, category: (Named & { icon: string; color: string }) | null, person: Named | null): EntryValues {
  return {
    type: t.type, amountText: minorToDecimal(t.amountMinor, t.currency).replace(/\.0+$/, ''), currency: t.currency,
    category: category ? { id: category.id, name: category.name, icon: category.icon, color: category.color } : 'none',
    person: person ? { id: person.id, name: person.name, isNew: false } : null,
    sourceName: t.sourceName ?? '', date: t.date, note: t.note ?? '', dueDate: t.dueDate,
  };
}
/** A category belongs to one kind, so it is asked again when the kind changes. A due date only exists on loans. */
export function changeType(v: EntryValues, type: EntryType): EntryValues {
  const was = v.type === null ? null : ENTRY_META[v.type].categoryKind, now = ENTRY_META[type].categoryKind;
  return { ...v, type, category: was === now ? v.category : null, dueDate: isLoan(type) ? v.dueDate : null };
}

type Fields = Omit<NewTx, 'id' | 'batchId' | 'origin'>;
/** Form to row. Call only after entrySchema accepted the values. `reminderAt` is what the entry had before. */
export function toFields(v: EntryValues, reminderAt: number | null): Fields {
  const amount = readAmount(v.amountText, v.currency);
  if (v.type === null) throw new LibError('ENTRY_TYPE_MISSING', 'Choose what kind of entry this is.');
  if (!amount.ok) throw new LibError(amount.code, amount.message);
  const text = (s: string): string | null => (s.trim() === '' ? null : s.trim());
  const dueDate = isLoan(v.type) ? v.dueDate : null;
  return {
    type: v.type, amountMinor: amount.minor, currency: v.currency, categoryId: v.category === null || v.category === 'none' ? null : v.category.id, personId: v.person?.id ?? null,
    sourceName: text(v.sourceName), date: v.date, note: text(v.note), dueDate, reminderAt: dueDate === null ? null : reminderAt,
  };
}
/** Everything an edit can change, to put an entry back. */
export const patchOf = (t: Tx): TxPatch => ({
  type: t.type, amountMinor: t.amountMinor, currency: t.currency, categoryId: t.categoryId, personId: t.personId, sourceName: t.sourceName, date: t.date, note: t.note, dueDate: t.dueDate, reminderAt: t.reminderAt,
});

/** What is still needed after the amount, so the pad's button can open it at once. */
export function nextPick(v: EntryValues): 'category' | 'person' | null {
  if (v.type === null) return null;
  const m = ENTRY_META[v.type];
  return m.categoryKind !== null && v.category === null ? 'category' : m.needsPerson && v.person === null ? 'person' : null;
}
export const personLabel = (type: EntryType): string => {
  switch (type) {
    case 'loan_given': return 'Who did you lend to?';
    case 'loan_taken': return 'Who did you borrow from?';
    case 'repayment_in': return 'Who paid you back?';
    case 'repayment_out': return 'Who did you pay back?';
    default: return 'Person (optional)';
  }
};
export const readType = (p: string | string[] | undefined): EntryType | null => {
  const v = Array.isArray(p) ? p[0] : p;
  return ENTRY_TYPES.find((t) => t === v) ?? null;
};

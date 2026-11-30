import { z } from 'zod';
import { isCurrency, LibError } from '@/lib/currency';
import { isLocalDate } from '@/lib/dates';
import { LIMITS, MAX_AMOUNT_MINOR } from '@/lib/limits';
import { ENTRY_TYPES } from '@/types/parser';

/** Guards what the column CHECKs cannot see: enums, whole numbers, real dates, known currencies, JSON list sizes. */
export const zId = z.string().min(1).max(64);
export const zDate = z.string().refine(isLocalDate, 'not a valid YYYY-MM-DD date');
export const zCurrency = z.string().refine(isCurrency, 'unknown currency');
export const zMinor = z.number().int().min(1).max(MAX_AMOUNT_MINOR);
export const zStamp = z.number().int().nonnegative();
export const zKind = z.enum(['expense', 'income']);
const text = (max: number) => z.string().max(max);
const list = (each: number, max: number) => z.array(z.string().min(1).max(each)).max(max);

export const zTx = z.strictObject({
  id: zId, type: z.enum(ENTRY_TYPES), amountMinor: zMinor, currency: zCurrency, categoryId: zId.nullable(), personId: zId.nullable(),
  sourceName: text(LIMITS.sourceName).nullable(), date: zDate, note: text(LIMITS.note).nullable(), batchId: zId.nullable(),
  origin: z.enum(['voice', 'manual']), dueDate: zDate.nullable(), reminderAt: zStamp.nullable(),
}).refine((t) => t.type === 'expense' || t.type === 'income' || t.personId !== null, 'a loan or repayment needs a person')
  .refine((t) => (t.dueDate === null && t.reminderAt === null) || t.type === 'loan_given' || t.type === 'loan_taken', 'only a loan can have a due date or reminder')
  .refine((t) => t.dueDate === null || t.dueDate >= t.date, 'the due date is before the loan date');
export const zCategory = z.strictObject({
  id: zId, name: text(LIMITS.categoryName).trim().min(1), parentId: zId.nullable(), icon: z.string().min(1).max(40),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/), kind: zKind, keywords: list(LIMITS.keyword, LIMITS.keywordsMax), sortOrder: z.number().int(),
});
export const zPerson = z.strictObject({
  id: zId, name: text(LIMITS.personName).trim().min(1), aliases: list(LIMITS.alias, LIMITS.aliasesMax),
  phone: text(LIMITS.phone).nullable(), notes: text(LIMITS.personNotes).nullable(),
});
export const zBatch = z.strictObject({
  id: zId, transcript: text(LIMITS.transcript), audioPath: z.string().min(1).nullable(), audioExpiresAt: zStamp.nullable(), parserVersion: z.string().min(1),
});
export const zAttachment = z.strictObject({
  id: zId, filePath: z.string().min(1), thumbPath: z.string().min(1), mime: z.string().min(1).max(100), sizeBytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export const zLearned = z.strictObject({ id: zId, term: text(LIMITS.learnedTerm).min(1), kind: z.enum(['category', 'person']), targetId: zId });
export const zRate = z.strictObject({ id: zId, fromCurrency: zCurrency, toCurrency: zCurrency, rateDecimal: z.string(), effectiveFrom: zDate })
  .refine((r) => r.fromCurrency !== r.toCurrency, 'the two currencies must differ');
export const zBudget = z.strictObject({ id: zId, categoryId: zId, amountMinor: zMinor, currency: zCurrency });
export const zRange = z.strictObject({ from: zDate, to: zDate }).refine((r) => r.from <= r.to, 'start is after end');

export type NewTx = z.infer<typeof zTx>;
export type NewCategory = z.infer<typeof zCategory>;
export type NewPerson = z.infer<typeof zPerson>;
export type NewBatch = z.infer<typeof zBatch>;
export type NewAttachment = z.infer<typeof zAttachment>;
export type NewLearned = z.infer<typeof zLearned>;
export type NewRate = z.infer<typeof zRate>;
export type NewBudget = z.infer<typeof zBudget>;

export function valid<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  throw new LibError('DB_INVALID', `${what}: ${r.error.issues.map((i) => `${i.path.join('.') || 'value'} ${i.message}`).join('; ')}`);
}
export function parseStrings(json: string, what: string): string[] {
  let v: unknown;
  try { v = JSON.parse(json); } catch { throw new LibError('DB_BAD_JSON', `${what} is not valid JSON.`); }
  const r = z.array(z.string()).safeParse(v);
  if (!r.success) throw new LibError('DB_BAD_JSON', `${what} is not a list of text.`);
  return r.data;
}

import { sql } from 'drizzle-orm';
import { type AnySQLiteColumn, check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { ENTRY_TYPES } from '../types/parser';
import { LIMITS, MAX_AMOUNT_MINOR } from '../lib/limits';
import { RATE_INPUT_MAX } from '../lib/rates';

const n = (v: number) => sql.raw(String(v));
const oneOf = (name: string, c: AnySQLiteColumn, values: readonly string[]) => check(name, sql`${c} in (${sql.raw(values.map((v) => `'${v}'`).join(','))})`);
/** INTEGER columns also store 1.5 or text, so the type is checked too. */
const amount = (name: string, c: AnySQLiteColumn) => check(name, sql`typeof(${c}) = 'integer' and ${c} between 1 and ${n(MAX_AMOUNT_MINOR)}`);
const currency = (name: string, c: AnySQLiteColumn) => check(name, sql`length(${c}) = 3`);
/** A real calendar date: date() turns 2026-02-30 into 2026-03-02. The glob comes first, so date() never sees words like 'now'. */
const isDate = (c: AnySQLiteColumn) => sql`(${c} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' and date(${c}) is ${c})`;
const id = () => text('id').primaryKey();
const stamps = { createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull() };

export const categories = sqliteTable('categories', {
  id: id(), name: text('name').notNull(), parentId: text('parent_id').references((): AnySQLiteColumn => categories.id),
  icon: text('icon').notNull(), color: text('color').notNull(), kind: text('kind', { enum: ['expense', 'income'] }).notNull(),
  keywords: text('keywords_json', { mode: 'json' }).$type<string[]>().notNull(), sortOrder: integer('sort_order').notNull(),
  archivedAt: integer('archived_at'), ...stamps,
}, (t) => [index('categories_parent').on(t.parentId), check('categories_name_len', sql`length(${t.name}) between 1 and ${n(LIMITS.categoryName)}`),
  oneOf('categories_kind', t.kind, ['expense', 'income'])]);

export const people = sqliteTable('people', {
  id: id(), name: text('name').notNull(), aliases: text('aliases_json', { mode: 'json' }).$type<string[]>().notNull(),
  phone: text('phone'), notes: text('notes'), archivedAt: integer('archived_at'), ...stamps,
}, (t) => [
  check('people_name_len', sql`length(${t.name}) between 1 and ${n(LIMITS.personName)}`),
  check('people_phone_len', sql`${t.phone} is null or length(${t.phone}) <= ${n(LIMITS.phone)}`),
  check('people_notes_len', sql`${t.notes} is null or length(${t.notes}) <= ${n(LIMITS.personNotes)}`),
]);

export const voiceBatches = sqliteTable('voice_batches', {
  id: id(), transcript: text('transcript').notNull(), audioPath: text('audio_path'), audioExpiresAt: integer('audio_expires_at'),
  audioDeletedAt: integer('audio_deleted_at'), parserVersion: text('parser_version').notNull(),
  status: text('status', { enum: ['draft', 'saved', 'undone'] }).notNull(), draftJson: text('draft_json'), ...stamps,
}, (t) => [index('batches_status').on(t.status), check('batches_len', sql`length(${t.transcript}) <= ${n(LIMITS.transcript)}`),
  oneOf('batches_status_value', t.status, ['draft', 'saved', 'undone'])]);

export const transactions = sqliteTable('transactions', {
  id: id(), type: text('type', { enum: ENTRY_TYPES }).notNull(), amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(), categoryId: text('category_id').references(() => categories.id),
  personId: text('person_id').references(() => people.id), sourceName: text('source_name'), date: text('date').notNull(),
  note: text('note'), batchId: text('batch_id').references(() => voiceBatches.id),
  origin: text('origin', { enum: ['voice', 'manual'] }).notNull(), dueDate: text('due_date'), reminderAt: integer('reminder_at'),
  deletedAt: integer('deleted_at'), ...stamps,
}, (t) => [
  index('tx_date').on(t.date, t.id), index('tx_category').on(t.categoryId, t.date), index('tx_person').on(t.personId, t.date),
  index('tx_type').on(t.type, t.date), index('tx_batch').on(t.batchId), index('tx_deleted').on(t.deletedAt),
  amount('tx_amount', t.amountMinor), currency('tx_currency', t.currency), oneOf('tx_type_value', t.type, ENTRY_TYPES), oneOf('tx_origin', t.origin, ['voice', 'manual']),
  check('tx_date_fmt', isDate(t.date)), check('tx_due_fmt', sql`${t.dueDate} is null or ${isDate(t.dueDate)}`),
  check('tx_note_len', sql`${t.note} is null or length(${t.note}) <= ${n(LIMITS.note)}`),
  check('tx_source_len', sql`${t.sourceName} is null or length(${t.sourceName}) <= ${n(LIMITS.sourceName)}`),
  check('tx_person_required', sql`${t.type} in ('expense','income') or ${t.personId} is not null`),
]);

/** Optional link of a repayment to a specific loan; unlinked repayments close loans oldest-first at query time. */
export const loanAllocations = sqliteTable('loan_allocations', {
  id: id(), repaymentId: text('repayment_id').notNull().references(() => transactions.id, { onDelete: 'cascade' }),
  loanId: text('loan_id').notNull().references(() => transactions.id, { onDelete: 'cascade' }),
  amountMinor: integer('amount_minor').notNull(), createdAt: integer('created_at').notNull(),
}, (t) => [uniqueIndex('alloc_pair').on(t.repaymentId, t.loanId), index('alloc_loan').on(t.loanId), amount('alloc_amount', t.amountMinor)]);

/** transactionId is null for standalone receipts; draftBatchId/draftEntryId hold photos added before confirm, always both or neither (so a batch cannot be deleted under its photos). */
export const attachments = sqliteTable('attachments', {
  id: id(), transactionId: text('transaction_id').references(() => transactions.id, { onDelete: 'cascade' }),
  draftBatchId: text('draft_batch_id').references(() => voiceBatches.id), draftEntryId: text('draft_entry_id'),
  filePath: text('file_path').notNull(), thumbPath: text('thumb_path').notNull(), mime: text('mime').notNull(),
  sizeBytes: integer('size_bytes').notNull(), sha256: text('sha256').notNull(), deletedAt: integer('deleted_at'),
  createdAt: integer('created_at').notNull(),
}, (t) => [
  index('att_tx').on(t.transactionId), index('att_draft').on(t.draftBatchId, t.draftEntryId), index('att_deleted').on(t.deletedAt),
  check('att_draft_pair', sql`(${t.draftBatchId} is null) = (${t.draftEntryId} is null)`), check('att_one_target', sql`${t.transactionId} is null or ${t.draftBatchId} is null`),
  check('att_size', sql`typeof(${t.sizeBytes}) = 'integer' and ${t.sizeBytes} > 0`),
]);

/** 1 unit of fromCurrency = rateDecimal units of toCurrency. Decimal text, never a float. */
export const exchangeRates = sqliteTable('exchange_rates', {
  id: id(), fromCurrency: text('from_currency').notNull(), toCurrency: text('to_currency').notNull(),
  rateDecimal: text('rate_decimal').notNull(), effectiveFrom: text('effective_from').notNull(), ...stamps,
}, (t) => [
  uniqueIndex('rate_unique').on(t.fromCurrency, t.toCurrency, t.effectiveFrom), currency('rate_from', t.fromCurrency), currency('rate_to', t.toCurrency),
  check('rate_pair', sql`${t.fromCurrency} <> ${t.toCurrency}`), check('rate_from_fmt', isDate(t.effectiveFrom)),
  check('rate_decimal_fmt', sql`length(${t.rateDecimal}) <= ${n(RATE_INPUT_MAX)} and ${t.rateDecimal} glob '[0-9]*' and ${t.rateDecimal} glob '*[1-9]*'
    and ${t.rateDecimal} not glob '*[^0-9.]*' and ${t.rateDecimal} not glob '*.*.*' and ${t.rateDecimal} not glob '*.'`),
]);

export const learnedTerms = sqliteTable('learned_terms', {
  id: id(), term: text('term').notNull(), kind: text('kind', { enum: ['category', 'person'] }).notNull(),
  categoryId: text('category_id').references(() => categories.id, { onDelete: 'cascade' }),
  personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }), createdAt: integer('created_at').notNull(),
}, (t) => [uniqueIndex('learned_unique').on(t.term, t.kind), check('learned_len', sql`length(${t.term}) between 1 and ${n(LIMITS.learnedTerm)}`),
  check('learned_target', sql`(${t.kind} = 'category' and ${t.categoryId} is not null and ${t.personId} is null) or (${t.kind} = 'person' and ${t.personId} is not null and ${t.categoryId} is null)`)]);

export const budgets = sqliteTable('budgets', {
  id: id(), categoryId: text('category_id').notNull().references(() => categories.id, { onDelete: 'cascade' }),
  amountMinor: integer('amount_minor').notNull(), currency: text('currency').notNull(), ...stamps,
}, (t) => [uniqueIndex('budget_category').on(t.categoryId), amount('budget_amount', t.amountMinor), currency('budget_currency', t.currency)]);

export const settings = sqliteTable('settings', { key: text('key').primaryKey(), value: text('value').notNull() });

/** Frozen parser contract. Pure TypeScript: no React Native imports anywhere under features/parser. */
export const ENTRY_TYPES = ['expense', 'income', 'loan_given', 'loan_taken', 'repayment_in', 'repayment_out'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];
/** [start, end) character offsets in the original transcript. */
export type Span = readonly [number, number];
export const FLAGS = [
  'MISSING_AMOUNT', 'AMBIGUOUS_AMOUNT', 'UNUSUAL_AMOUNT', 'UNKNOWN_CATEGORY', 'AMBIGUOUS_CATEGORY',
  'UNKNOWN_PERSON', 'MISSING_PERSON', 'FUZZY_PERSON', 'AMBIGUOUS_INTENT', 'ASSUMED_CURRENCY',
  'AMBIGUOUS_DATE', 'FUTURE_DATE',
] as const;
export type Flag = (typeof FLAGS)[number];
export interface FieldConfidence { type: number; amount: number; category: number; person: number; date: number }
export interface ParsedEntry {
  type: EntryType;
  /** Integer minor units of `currency`; null only with MISSING_AMOUNT. Never saved while null. */
  amountMinor: number | null;
  currency: string;
  categoryId?: string;
  personId?: string;
  newPersonName?: string;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  note?: string;
  sourceSpan: Span;
  confidence: FieldConfidence;
  flags: Flag[];
}
export interface UnparsedChunk { span: Span; text: string; reason: 'NO_AMOUNT_OR_VERB' | 'UNASSIGNED' }
export interface ParseResult { parserVersion: string; entries: ParsedEntry[]; unparsed: UnparsedChunk[] }
export interface CategoryRef { id: string; name: string; parentId?: string; kind: 'expense' | 'income'; keywords: string[] }
export interface PersonRef { id: string; name: string; aliases: string[] }
export interface LearnedTerm { term: string; kind: 'category' | 'person'; targetId: string }
export interface AmountStats { count: number; meanMinor: number; maxMinor: number }
export interface ParserContext {
  /** Local date, YYYY-MM-DD. Injected; the parser never reads the clock. */
  today: string;
  baseCurrency: string;
  categories: CategoryRef[];
  people: PersonRef[];
  learned: LearnedTerm[];
  /** Keyed by `${categoryId}:${currency}`. */
  amountStats: Record<string, AmountStats>;
}
export type Parse = (transcript: string, ctx: ParserContext) => ParseResult;

import { DEFAULT_CATEGORIES, parse } from '@/features/parser';
import type { ParsedEntry, ParserContext } from '@/types/parser';

/** Wednesday 18 November 2026. */
export const CTX: ParserContext = {
  today: '2026-11-18', baseCurrency: 'PKR', categories: DEFAULT_CATEGORIES, learned: [], amountStats: {},
  people: [
    { id: 'p-ali', name: 'Ali', aliases: [] }, { id: 'p-sara', name: 'Sara', aliases: [] }, { id: 'p-bilal', name: 'Bilal', aliases: ['Billu'] },
    { id: 'p-ahmed', name: 'Ahmed Khan', aliases: [] }, { id: 'p-usman', name: 'Usman', aliases: [] },
  ],
};
export const one = (text: string, over: Partial<ParserContext> = {}): ParsedEntry => {
  const r = parse(text, { ...CTX, ...over });
  if (r.entries.length !== 1) throw new Error(`[TEST_ENTRY_COUNT] "${text}" gave ${r.entries.length} entries: ${JSON.stringify(r)}`);
  return r.entries[0]!;
};
/** Deterministic generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

import { getCurrency } from '@/lib/currency';

export interface PromptInput { baseCurrency: string; otherCurrencies: readonly string[]; /** Most used first. */ categories: readonly string[]; /** Most recent first. */ people: readonly string[] }
/** Whisper reads only the last 224 tokens of a prompt; 600 characters stays under that for names and short words. */
export const PROMPT_MAX = 600;

/** "Pakistani Rupee" is heard as "rupees". */
export function spokenUnit(code: string): string {
  const last = getCurrency(code).name.split(' ').pop()!.toLowerCase();
  return /(?:yen|yuan|won|baht|rand|ringgit|renminbi|dong|shekel)$/.test(last) ? last : /y$/.test(last) && last.length > 3 ? `${last.slice(0, -1)}ies` : last.endsWith('s') ? last : `${last}s`;
}
const clean = (s: string): string => s.replace(/[^\p{L}\p{N}\s'&-]/gu, ' ').replace(/\s+/g, ' ').trim();
const unique = (xs: readonly string[]): string[] => {
  const seen = new Set<string>();
  return xs.map(clean).filter((x) => { const k = x.toLowerCase(); if (!x || seen.has(k)) return false; seen.add(k); return true; });
};

/**
 * Biases recognition towards the user's own words. Written as one of their sentences, because Whisper copies the style it sees:
 * digits for amounts, names with capitals. The people come last, where the model pays most attention.
 */
export function buildPrompt(p: PromptInput): string {
  const unit = spokenUnit(p.baseCurrency), codes = unique([p.baseCurrency, ...p.otherCurrencies.slice(0, 4)]);
  const units = unique([unit, ...p.otherCurrencies.slice(0, 4).map(spokenUnit)]);
  const head = `Today I spent 500 ${unit} on groceries, 1,500 on lunch. Salary received. I lent, borrowed, returned, owe. ${units.join(', ')}, ${codes.join(', ')}, hundred, thousand, lakh.`;
  const fit = (title: string, words: readonly string[], room: number): string => {
    let out = '';
    for (const w of words) {
      const next = out === '' ? ` ${title} ${w}` : `${out}, ${w}`;
      if (next.length + 1 > room) break;
      out = next;
    }
    return out === '' ? '' : `${out}.`;
  };
  const people = fit('People:', unique(p.people), Math.max(0, Math.floor((PROMPT_MAX - head.length) * 0.6)));
  const categories = fit('For:', unique(p.categories), Math.max(0, PROMPT_MAX - head.length - people.length));
  return `${head}${categories}${people}`;
}

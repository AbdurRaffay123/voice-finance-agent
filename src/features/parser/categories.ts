import type { CategoryRef, LearnedTerm } from '@/types/parser';
import { UNSURE_KEYWORDS, WEAK_KEYWORDS } from './defaults';
import type { Token } from './tokenize';
import { DETERMINERS } from './vocab';

export interface CategoryHit { from: number; to: number; id: string; kind: 'expense' | 'income'; weak: boolean; learned: boolean; location: boolean; unsure: boolean }
interface Phrase { stems: string[]; id: string; kind: 'expense' | 'income'; weak: boolean; learned: boolean }
export interface CategoryIndex { phrases: Map<string, Phrase[]>; parents: Map<string, string | undefined> }

/** Light singular form; applied to both keywords and speech, so it only has to be consistent. */
export function stem(w: string): string {
  if (w.length <= 3) return w;
  if (/ies?$/.test(w)) return w.replace(/ies?$/, 'y');
  if (/[^h]oes$/.test(w)) return w.slice(0, -2);
  if (/(?:s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  return /[^su]s$/.test(w) ? w.slice(0, -1) : w;
}
const stems = (s: string) => s.toLowerCase().replace(/[\u2019']s\b/g, '').split(/[^a-z0-9\u00C0-\uFEFC]+/).filter(Boolean).map(stem);

const WEAK: ReadonlySet<string> = new Set([...WEAK_KEYWORDS].map(stem));

export function indexCategories(categories: readonly CategoryRef[], learned: readonly LearnedTerm[]): CategoryIndex {
  const phrases = new Map<string, Phrase[]>(), byId = new Map(categories.map((c) => [c.id, c]));
  const add = (text: string, c: CategoryRef, isLearned: boolean) => {
    const s = stems(text), head = s[0];
    if (!head) return;
    const list = phrases.get(head) ?? [];
    if (!list.some((p) => p.id === c.id && p.learned === isLearned && p.stems.join(' ') === s.join(' '))) {
      list.push({ stems: s, id: c.id, kind: c.kind, weak: !isLearned && s.length === 1 && WEAK.has(s[0]!), learned: isLearned });
    }
    phrases.set(head, list);
  };
  for (const c of categories) for (const k of [c.name, ...c.keywords]) add(k, c, false);
  for (const l of learned) {
    const c = l.kind === 'category' ? byId.get(l.targetId) : undefined;
    if (c) add(l.term, c, true);
  }
  return { phrases, parents: new Map(categories.map((c) => [c.id, c.parentId])) };
}

/** All keyword hits; a hit inside a longer one is dropped, learned terms are always kept. */
export function matchCategories(T: readonly Token[], index: CategoryIndex, blocked: readonly boolean[]): CategoryHit[] {
  const found: CategoryHit[] = [];
  for (let i = 0; i < T.length; i++) {
    const t = T[i]!;
    if (blocked[i] || (t.kind !== 'word' && t.kind !== 'label')) continue;
    if (t.lower === 'food' && /^(?:cat|dog|pet|bird|fish|animal|baby)$/.test(T[i - 1]?.lower ?? '')) continue;
    for (const p of index.phrases.get(stem(t.lower)) ?? []) {
      let j = i + 1, ok = true;
      for (const s of p.stems.slice(1)) {
        while (j < T.length && j - i < 4 && !blocked[j] && DETERMINERS.has(T[j]!.lower) && stem(T[j]!.lower) !== s) j++;
        if (j >= T.length || blocked[j] || stem(T[j]!.lower) !== s) { ok = false; break; }
        j++;
      }
      if (!ok) continue;
      let k = i - 1;
      while (k >= 0 && DETERMINERS.has(T[k]!.lower)) k--;
      const location = k >= 0 && /^(?:to|from|at|near|outside|via)$/.test(T[k]!.lower);
      found.push({ from: i, to: j, id: p.id, kind: p.kind, weak: p.weak, learned: p.learned, location, unsure: !p.learned && p.stems.length === 1 && UNSURE_KEYWORDS.has(t.lower) });
    }
  }
  return found.filter((h) => h.learned || !found.some((o) => o !== h && o.kind === h.kind && o.to - o.from > h.to - h.from && o.from <= h.from && o.to >= h.to));
}

export interface CategoryChoice { id?: string; ambiguous: boolean; tier: number; hits: CategoryHit[] }

/** Best category for one entry: learned, then strong, then place names, then weak words. */
export function chooseCategory(hits: readonly CategoryHit[], kind: 'expense' | 'income', index: CategoryIndex, markerEnd: number): CategoryChoice {
  const tier = (h: CategoryHit) => (h.learned ? 4 : h.weak ? (h.location ? 0 : 1) : h.location ? 2 : 3);
  let pool = hits.filter((h) => h.kind === kind);
  const corrected = pool.filter((h) => h.from >= markerEnd && tier(h) >= 2);
  if (markerEnd >= 0 && corrected.length) pool = corrected;
  if (!pool.length) return { ambiguous: false, tier: -1, hits: [] };
  const best = Math.max(...pool.map(tier));
  let top = pool.filter((h) => tier(h) === best).sort((a, b) => a.from - b.from || b.to - a.to);
  // "chicken burger", "school uniform": the last noun is the thing bought.
  top = top.filter((h) => !top.some((o) => o.from === h.to && o.id !== h.id));
  let ids = [...new Set(top.map((h) => h.id))];
  ids = ids.filter((id) => !ids.some((o) => o !== id && index.parents.get(o) === id));
  return { id: ids[0], ambiguous: ids.length > 1 || top.every((h) => h.unsure), tier: best, hits: top };
}

import type { LearnedTerm, PersonRef } from '@/types/parser';
import { LIMITS } from '@/lib/limits';
import { isBreak, tokenize, type Token } from './tokenize';
import { HONORIFICS, RELATIONS, STOP } from './vocab';

export interface PersonHit { from: number; to: number; ids: string[] }

const parts = (s: string) => tokenize(s).filter((t) => t.kind === 'word' || t.kind === 'label').map((t) => t.lower);

/** Exact names, aliases and learned person words. `isKeyword` words need a capital ("Rose", "Bill"). */
export function findPeople(T: readonly Token[], people: readonly PersonRef[], learned: readonly LearnedTerm[], blocked: readonly boolean[], isKeyword: (i: number) => boolean): PersonHit[] {
  const phrases = new Map<string, { words: string[]; id: string }[]>();
  const add = (text: string, id: string) => {
    const words = parts(text), head = words[0];
    if (head) phrases.set(head, [...(phrases.get(head) ?? []), { words, id }]);
  };
  for (const p of people) for (const n of [p.name, ...p.aliases]) add(n, p.id);
  const known = new Set(people.map((p) => p.id));
  for (const l of learned) if (l.kind === 'person' && known.has(l.targetId)) add(l.term, l.targetId);
  const out: PersonHit[] = [];
  for (let i = 0; i < T.length;) {
    const t = T[i]!;
    let len = 0, ids: string[] = [];
    if (!blocked[i] && t.kind !== 'punct') {
      for (const p of phrases.get(t.lower) ?? []) {
        if (!p.words.every((w, k) => T[i + k]?.lower === w && !blocked[i + k])) continue;
        if (p.words.length === 1 && !t.cap && !RELATIONS.has(t.lower) && (STOP.has(t.lower) || isKeyword(i))) continue;
        if (p.words.length > len) { len = p.words.length; ids = [p.id]; }
        else if (p.words.length === len && !ids.includes(p.id)) ids.push(p.id);
      }
    }
    if (!len) { i++; continue; }
    let to = i + len;
    while (T[to] && !isBreak(T[to]) && HONORIFICS.has(T[to]!.lower) && !T[to - 1]!.poss) to++;
    out.push({ from: i, to, ids });
    i = to;
  }
  return out;
}

/** Spelling-tolerant key: Aly, Ally and Ali are equal; Sarah and Sara are equal. */
export function soundKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z]/g, '').replace(/ph/g, 'f').replace(/[ck]h/g, (m) => (m === 'kh' ? 'k' : m)).replace(/q/g, 'k').replace(/w/g, 'v')
    .replace(/ee|ea|ie|y/g, 'i').replace(/oo|ou|o/g, 'u').replace(/z/g, 's').replace(/(.)\1+/g, '$1').replace(/(.)h$/, '$1');
}
const skeleton = (name: string) => soundKey(name).replace(/ck|c/g, 'k').replace(/(?!^)[aeiuh]/g, '');

export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  }
  return d[a.length]![b.length]!;
}

/** Higher is closer; 0 means not similar. Short names need the same sound, long ones allow a typo. */
export function similarity(spoken: string, name: string): number {
  const a = spoken.toLowerCase(), b = name.toLowerCase();
  if (a === b) return 1;
  if (soundKey(a) === soundKey(b)) return 0.9;
  const dist = editDistance(a, b), min = Math.min(a.length, b.length), max = Math.max(a.length, b.length);
  if (min >= 4 && dist <= 1 && a[0] === b[0] && skeleton(a) === skeleton(b)) return 0.8;
  if (min >= 5 && dist <= 2 && skeleton(a) === skeleton(b)) return 0.8;
  if (min >= 5 && dist <= 1) return 0.75;
  return max >= 8 && min >= 7 && dist <= 2 ? 0.7 : 0;
}

export interface PersonMatch { personId?: string; newPersonName?: string; status: 'exact' | 'fuzzy' | 'unknown' }
const titled = (s: string) => s.replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** Resolves words heard in a person slot. Never picks between equally close people. */
export function resolveName(words: readonly string[], people: readonly PersonRef[], possessive: boolean): PersonMatch {
  let use = words.filter((w) => !/^(?:mr|mrs|ms|dr)\.?$/i.test(w));
  if (!use.length) use = [...words];
  // "my friend Hamza" -> Hamza; "uncle Rashid" keeps its title; "my brother" -> Brother.
  const named = use.filter((w) => !RELATIONS.has(w.toLowerCase()));
  if (named.length && (possessive || !HONORIFICS.has(use[0]!.toLowerCase()))) use = named;
  const spoken = use.join(' ');
  const plain = use.filter((w) => !HONORIFICS.has(w.toLowerCase())).join(' ') || spoken;
  const scored = people.map((p) => {
    const full = Math.max(...[p.name, ...p.aliases].map((n) => Math.max(similarity(plain, n), similarity(spoken, n))));
    const first = plain.split(' ')[0]!, nameFirst = p.name.split(' ')[0]!;
    const partial = p.name.includes(' ') && !plain.includes(' ') ? similarity(first, nameFirst) * 0.85 : 0;
    const extended = plain.includes(' ') && !p.name.includes(' ') ? similarity(first, p.name) * 0.6 : 0;
    return { id: p.id, score: Math.max(full, partial, extended > 0.55 ? extended : 0) };
  }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  const [best, second] = scored;
  const newPersonName = titled(spoken).slice(0, LIMITS.personName).trim();
  if (!best) return { newPersonName, status: 'unknown' };
  if (second && second.score === best.score) return { newPersonName, status: 'unknown' };
  return { personId: best.id, status: best.score === 1 ? 'exact' : 'fuzzy' };
}

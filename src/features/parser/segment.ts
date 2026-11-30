/** Splits the token stream into groups: one group is one entry or one unparsed chunk. Learned terms play no part here, so they cannot move amounts. */
import type { CategoryHit } from './categories';
import type { DateHit } from './dates';
import type { Amount, Marker } from './numbers';
import type { PersonHit } from './people';
import { isBreak, type Token } from './tokenize';
import {
  BE_VERBS, CONNECTORS, DETERMINERS, FILLERS, GENERIC_OBJECTS, HARD_FILLERS, LOAN_WORDS, MODALS, NEGATIONS, PREPOSITIONS, PRONOUN_SUBJECTS, QUANTITY_UNITS, RELATIONS, STOP, STRONG, TENS, UNITS, VERBS,
} from './vocab';

export interface Doc {
  T: readonly Token[]; amounts: readonly Amount[]; dates: readonly DateHit[]; hits: readonly CategoryHit[]; people: readonly PersonHit[];
  markers: readonly Marker[]; glue: readonly [number, number][];
  /** Tokens that belong to an amount, a currency or a date. */
  used: readonly boolean[];
}
export interface Group {
  from: number; to: number; amount?: Amount; sentence: number; joined: boolean; financial: boolean; chatter: boolean;
  /** Holds only an amount that a later correction replaced. */
  orphan: boolean;
}
const within = <X extends { from: number; to: number }>(xs: readonly X[], from: number, to: number) => xs.filter((x) => x.from >= from && x.to <= to);
export const inPerson = (d: Doc, k: number) => d.people.some((p) => k >= p.from && k < p.to);
const markerAt = (d: Doc, k: number) => d.markers.some((m) => k >= m.from && k < m.to);

/** Capitalised unknown word that is not at the start of a sentence, or any known person. */
export const properNoun = (d: Doc, k: number): boolean => {
  const t = d.T[k];
  if (!t || t.kind !== 'word') return false;
  if (inPerson(d, k)) return true;
  if (!t.cap || k === 0 || isBreak(d.T[k - 1]) || STOP.has(t.lower) || VERBS.has(t.lower) || FILLERS.has(t.lower) || d.used[k]) return false;
  return !d.hits.some((h) => k >= h.from && k < h.to);
};

/** "paid ... back", "got ... back": index of the word back, or -1. */
export function backAt(d: Doc, from: number, to: number): number {
  for (let k = from + 1; k < to; k++) {
    if (d.T[k]!.lower !== 'back' || /^(?:way|come|came|went|go|going|my)$/.test(d.T[k - 1]!.lower) || /^(?:pain|bag|pack|door|side|yard|home|ache|support)$/.test(d.T[k + 1]?.lower ?? '')) continue;
    for (let j = k - 1; j >= Math.max(from, k - 8); j--) {
      const v = VERBS.get(d.T[j]!.lower);
      if (v && /^(?:PAY|GIVE|SEND|GOT|REC|TOOK)$/.test(v)) return d.T.slice(j, k).some((t) => t.lower === 'for') ? -1 : k;
    }
  }
  return -1;
}

export function isQuestion(d: Doc, from: number, to: number): boolean {
  for (let k = from; k < to; k++) {
    const t = d.T[k]!;
    if (FILLERS.has(t.lower) || t.kind === 'punct' || t.lower === 'and') continue;
    return /^(?:how|what|when|where|why|who|which|did|do|does|can|could|should|is|are)$/.test(t.lower);
  }
  return false;
}

interface Features {
  amount?: Amount; verbs: string[]; strong: boolean; financial: boolean; cats: string[]; topic: boolean; people: boolean; generic: boolean; chatter: boolean;
  amountFirst: boolean; amountOnly: boolean; prep: boolean; empty: boolean; filler: boolean; dateOnly: boolean; marker: boolean; markerOnly: boolean; words: number;
}

export function features(d: Doc, from: number, to: number): Features {
  const { T } = d;
  const amount = within(d.amounts, from, to).find((a) => !a.dead);
  const cats = [...new Set(within(d.hits, from, to).filter((h) => !h.weak).map((h) => h.id))];
  const anyCat = within(d.hits, from, to).length > 0;
  const verbs: string[] = [];
  let content = 0, pronoun = false, modal = false, neg = false, person = false, other = 0, money = false, words = 0, hasMe = false, hasMarker = false, first = -1;
  const dates = within(d.dates, from, to);
  for (let k = from; k < to; k++) {
    const t = T[k]!;
    if (t.kind === 'punct' || t.kind === 'sym') continue;
    if (d.used[k]) { if (first < 0 && d.amounts.some((a) => !a.dead && k >= a.from && k < a.to)) first = k; continue; }
    if (markerAt(d, k)) { hasMarker = true; continue; }
    if (FILLERS.has(t.lower) || HARD_FILLERS.has(t.lower)) continue;
    words++;
    if (t.lower === 'had' && T[k + 1]?.lower === 'to' && VERBS.has(T[k + 2]?.lower ?? '')) { k++; continue; }
    const modalPhrase = /^(?:have|has|supposed)$/.test(t.lower) && T[k + 1]?.lower === 'to';
    if (MODALS.has(t.lower) || modalPhrase) { modal = true; other++; continue; }
    if (NEGATIONS.has(t.lower)) neg = true;
    const v = VERBS.get(t.lower);
    if (v) { if (!(T[k - 1]?.lower === 'to' && verbs.length)) verbs.push(v); continue; }
    if (GENERIC_OBJECTS.has(t.lower) || LOAN_WORDS.has(t.lower)) { if (/^(?:money|cash|amount|rupees|loan|udhaar|udhar|qarz)$/.test(t.lower)) money = true; other++; continue; }
    if (PRONOUN_SUBJECTS.has(t.lower)) { pronoun = true; if (t.lower === 'i' || t.lower === 'we') hasMe = true; continue; }
    if (/^(?:me|us)$/.test(t.lower)) { hasMe = true; continue; }
    if (BE_VERBS.has(t.lower)) { pronoun ||= true; continue; }
    if (properNoun(d, k) || RELATIONS.has(t.lower)) { person = true; if (first < 0) first = k; continue; }
    if (QUANTITY_UNITS.has(t.lower) || t.kind === 'num' || Object.hasOwn(UNITS, t.lower) || Object.hasOwn(TENS, t.lower)) { other++; continue; }
    if (STOP.has(t.lower) || PREPOSITIONS.has(t.lower) || DETERMINERS.has(t.lower)) { if (!PREPOSITIONS.has(t.lower) && !DETERMINERS.has(t.lower)) other++; continue; }
    content++;
    if (first < 0) first = k;
  }
  const topic = content > 0 || cats.length > 0;
  const back = backAt(d, from, to) >= 0;
  const has = (...vs: string[]) => verbs.some((v) => vs.includes(v));
  const ask = isQuestion(d, from, to);
  const income = within(d.hits, from, to).some((h) => h.kind === 'income');
  const financial = !neg && !modal && !ask && (
    (has('BUY', 'ORDER') && topic) || (has('PAY', 'SPEND', 'DONATE', 'FIX', 'FILL') && anyCat) || (has('PAY') && within(d.people, from, to).length > 0 && verbs.length === 1) || has('LENT', 'BOR') || (has('OWE') && (hasMe || person))
    || (has('RET') && (money || T.slice(from, to).some((t) => /^repa(?:id|y|ys)$/.test(t.lower))))
    || (back && (has('PAY') || money)) || (has('GOT', 'REC', 'EARN', 'CREDIT', 'DEPOSIT') && income) || (has('GOT') && cats.length > 0 && !within(d.hits, from, to).every((h) => h.location))
    || (has('GIVE', 'TOOK', 'GOT', 'SEND') && money && person) || (has('REPAYN') && person));
  const isAmountWord = first >= 0 && d.amounts.some((a) => !a.dead && first >= a.from && first < a.to);
  const meaningful = words > 0 || !!amount || dates.length > 0;
  let p = from;
  while (p < to && (FILLERS.has(T[p]!.lower) || T[p]!.kind === 'punct')) p++;
  return {
    amount, verbs, strong: verbs.some((v) => STRONG.has(v)) || back, financial, cats, topic, people: person, generic: other > 0, chatter: !amount && !financial && (pronoun || modal || neg) && cats.length === 0 && words > 0,
    amountFirst: isAmountWord, amountOnly: !!amount && !topic && !person && !verbs.some((v) => !/^(?:PAY|CHARGE|SPEND|GIVE)$/.test(v)),
    prep: PREPOSITIONS.has(T[p]?.lower ?? ''), empty: !meaningful && !hasMarker, filler: words === 0 && !amount && dates.length === 0 && !hasMarker,
    dateOnly: !amount && dates.length > 0 && words === 0, marker: d.markers.some((m) => m.from >= from && m.from <= p), markerOnly: hasMarker && words === 0 && !amount && dates.length === 0, words,
  };
}

/** Where one piece holds several live amounts: before a new verb, before the amount, or after it. */
function splitPiece(d: Doc, from: number, to: number): [number, number][] {
  const { T } = d, live = within(d.amounts, from, to).filter((a) => !a.dead || a.orphan), out: [number, number][] = [];
  let start = from;
  const content = (a: number, b: number) => { for (let k = a; k < b; k++) if (!d.used[k] && T[k]!.kind === 'word' && !VERBS.has(T[k]!.lower) && !FILLERS.has(T[k]!.lower) && (!STOP.has(T[k]!.lower) || inPerson(d, k))) return true; return false; };
  for (let n = 0; n + 1 < live.length; n++) {
    const a = live[n]!, b = live[n + 1]!;
    if (d.glue.some(([f, t]) => a.from >= f && b.to <= t)) continue;
    let cut = -1;
    for (let k = a.to; k < b.from; k++) if (VERBS.has(T[k]!.lower) && T[k - 1]?.lower !== 'to' && !(T[k]!.lower === 'cost')) { cut = k; break; }
    if (cut >= 0) {
      const lead = (k: number) => {
        const t = T[k]!;
        return PRONOUN_SUBJECTS.has(t.lower) || BE_VERBS.has(t.lower) || FILLERS.has(t.lower) || d.dates.some((x) => k >= x.from && k < x.to) || /^(?:my|the|already)$/.test(t.lower)
          || ((properNoun(d, k) || RELATIONS.has(t.lower)) && /^(?:LENT|BOR|OWE|RET|PAY|GIVE|SEND|SETTLE|TOOK)$/.test(VERBS.get(T[cut]!.lower) ?? '') && !PREPOSITIONS.has(T[k - 1]?.lower ?? ''));
      };
      const verb = cut;
      while (cut > a.to && lead(cut - 1)) cut--;
      // "salary came 150000 rent paid 45000": the noun before the verb belongs to the second amount.
      if (cut === verb && b.from === verb + 1 && content(start, a.from) && !T.slice(a.to, verb).some((t) => PREPOSITIONS.has(t.lower)) && content(a.to, verb)) cut = a.to;
      if (cut < verb && d.dates.some((x) => cut > x.from && cut < x.to)) cut = verb;
    } else {
      let k = a.to;
      while (k < b.from && FILLERS.has(T[k]!.lower)) k++;
      const hits = within(d.hits, a.to, b.from).filter((h) => !h.weak), after = T[b.to]?.lower ?? '';
      if (PREPOSITIONS.has(T[k]?.lower ?? '')) cut = hits.length > 1 && !PREPOSITIONS.has(after) && b.to >= to ? hits[hits.length - 1]!.from : b.from;
      else if (!content(start, a.from) && hits.length > 1 && !content(b.to, to) && hits[0]!.id !== hits[hits.length - 1]!.id) cut = hits[hits.length - 1]!.from; // "45000 rent salary came 150000"
      else cut = content(start, a.from) ? a.to : b.from;
    }
    if (cut > start) { out.push([start, cut]); start = cut; }
  }
  out.push([start, to]);
  return out;
}

interface Piece { from: number; to: number; sentence: number; first: boolean; joined: boolean }

function pieces(d: Doc): Piece[] {
  const { T } = d, out: Piece[] = [];
  let start = -1, sentence = 0, first = true, joined = false;
  const locked = (k: number) => d.glue.some(([f, t]) => k > f && k < t - 1) || d.amounts.some((a) => k > a.from && k < a.to) || d.dates.some((x) => k > x.from && k < x.to) || inPerson(d, k);
  const flush = (end: number) => {
    if (start < 0) return;
    for (const [f, t] of splitPiece(d, start, end)) { out.push({ from: f, to: t, sentence, first, joined }); first = false; joined = false; }
    start = -1;
  };
  for (let k = 0; k < T.length; k++) {
    const t = T[k]!, prev = T[k - 1]?.lower ?? '';
    if (!locked(k) && isBreak(t)) { flush(k); sentence++; first = true; joined = false; continue; }
    const connector = CONNECTORS.has(t.lower) && !d.used[k] && !(/^(?:also|then)$/.test(t.lower) && (PRONOUN_SUBJECTS.has(prev) || BE_VERBS.has(prev)));
    if (!locked(k) && (connector || /^[,:&—–()"،]$/.test(t.text) || (t.text === '-' && !t.glued) || t.text === '&')) {
      flush(k);
      if (connector && (first || out.length === 0 || out[out.length - 1]!.sentence !== sentence)) joined = true;
      continue;
    }
    if (start < 0) start = k;
  }
  flush(T.length);
  return out.filter((p) => T.slice(p.from, p.to).some((t) => t.kind !== 'punct'));
}

export function segment(d: Doc): Group[] {
  const ps = pieces(d), f = ps.map((p) => features(d, p.from, p.to));
  type G = Piece & { locked?: boolean };
  const groups: G[] = [];
  let pending = -1; // start of a pronoun/filler-only piece that belongs to the next one
  let afterMarker = false;
  const sentenceEnd = (i: number) => { let j = i; while (j + 1 < ps.length && ps[j + 1]!.sentence === ps[i]!.sentence) j++; return j; };

  for (let i = 0; i < ps.length; i++) {
    const p = ps[i]!, x = f[i]!;
    let g = groups[groups.length - 1];
    const from = pending >= 0 ? pending : p.from;
    const open = () => { groups.push({ ...p, from }); pending = -1; afterMarker = false; };
    const join = () => { g!.to = p.to; pending = -1; };
    if (!g) { open(); continue; }
    if (orphaned(d, p) || orphaned(d, g)) { open(); continue; }
    const G = features(d, g.from, g.to), live = d.amounts.filter((a) => !a.dead && a.from >= g!.from && a.to <= g!.to).length > 0;
    const amount = !!x.amount;
    if (d.glue.some(([a, b]) => a < g!.to && b > p.from)) { join(); continue; }

    if (p.first || p.sentence !== g.sentence) {
      const end = sentenceEnd(i), S = features(d, p.from, ps[end]!.to), single = end === i;
      const thin = !G.amount && (G.topic || G.people || G.financial) && G.words > 0 && !G.chatter && (G.financial || (G.words <= 4 && G.verbs.length === 0));
      const correction = S.marker && !S.markerOnly && !S.amount && S.verbs.length === 0 && (S.cats.length > 0 || S.people || S.dateOnly) && S.words <= 5 && live;
      if (correction) { g.to = ps[end]!.to; i = end; pending = -1; continue; }
      if (x.filler && single && i + 1 < ps.length) { if (T(d, p).some((t) => !HARD_FILLERS.has(t.lower) && t.kind !== 'punct')) open(); continue; }
      if (G.dateOnly || (G.filler && !live)) { // "Yesterday." or "Basically." belongs to what follows
        if (G.filler && T(d, g).every((t) => HARD_FILLERS.has(t.lower) || t.kind === 'punct')) { groups.pop(); g = undefined; open(); } else { join(); g.sentence = p.sentence; }
        continue;
      }
      if (thin && x.amountOnly && single) { join(); g.sentence = p.sentence; continue; }
      if (live && !G.topic && !G.people && !amount && x.prep && single && x.words <= 5 && !x.chatter) { join(); continue; }
      open(); continue;
    }

    if (x.filler) { if (live && pronounOnly(d, p)) pending = from; else join(); continue; }
    if (x.markerOnly) { join(); afterMarker = true; continue; }
    if (onlyPronouns(d, p) && live && i + 1 < ps.length && ps[i + 1]!.sentence === p.sentence) { pending = from; continue; }
    if (amount) {
      const differs = G.cats.length > 0 && x.cats.length > 0 && !x.cats.some((c) => G.cats.includes(c));
      if (live) open();
      else if (G.financial && x.verbs.length > 0 && (x.topic || x.people) && !x.amountOnly) open();
      else if (G.financial && differs && !x.amountOnly && d.T.slice(p.from, p.from + 2).some((t) => /^(?:had|ate|took|have)$/.test(t.lower))) open();
      else if (differs && G.verbs.length + (G.chatter ? 1 : 0) > 0 && x.verbs.some((v) => STRONG.has(v)) && !x.amountOnly) open();
      else join();
      continue;
    }
    if (!live) {
      const bareAmount = f.slice(i + 1).some((y, k) => ps[i + 1 + k]!.sentence === p.sentence && y.amount && !y.financial && (y.amountOnly || y.verbs.length === 0));
      if (G.financial && ((x.financial && x.topic) || (x.chatter && !bareAmount))) open(); else join();
      continue;
    }
    if (aside(d, g, p)) { join(); continue; }
    // Group already has its amount; this piece has none.
    if (afterMarker && ((!x.financial && !x.chatter) || (d.T[p.from]!.lower === 'not' && x.people && x.words <= 3))) { join(); continue; }
    if (x.financial) { if (!G.topic && !G.people) join(); else open(); continue; }
    let q = -1;
    for (let j = i + 1; j < ps.length && ps[j]!.sentence === p.sentence; j++) {
      if (f[j]!.amount) { q = j; break; }
      if (f[j]!.financial) break;
    }
    if (q < 0) { if (x.chatter) open(); else join(); continue; }
    const Q = f[q]!;
    const personOnly = x.people && !x.topic;
    let next: boolean;
    if (Q.verbs.length > 0) next = Q.amountOnly || x.chatter;
    else if (Q.amountFirst || x.prep) next = Q.amountOnly && G.topic && !x.prep;
    else next = !(personOnly && Q.cats.length > 0) && !x.dateOnly;
    if (next || x.chatter) open(); else join();
  }

  return groups.map((g): Group => {
    const G = features(d, g.from, g.to);
    return { from: g.from, to: g.to, ...(G.amount ? { amount: G.amount } : {}), sentence: g.sentence, joined: g.joined, financial: G.financial, chatter: G.chatter, orphan: orphaned(d, g) };
  });
}
const T = (d: Doc, p: { from: number; to: number }) => d.T.slice(p.from, p.to);
const pronounOnly = (d: Doc, p: Piece) => T(d, p).every((t) => PRONOUN_SUBJECTS.has(t.lower) || FILLERS.has(t.lower) || t.kind === 'punct');
const onlyPronouns = (d: Doc, p: Piece) => pronounOnly(d, p) && T(d, p).some((t) => PRONOUN_SUBJECTS.has(t.lower));
const orphaned = (d: Doc, p: { from: number; to: number }) => { const xs = within(d.amounts, p.from, p.to); return xs.some((a) => a.orphan) && xs.every((a) => a.dead); };
/** A remark without an amount that still describes the entry before it. */
function aside(d: Doc, g: Piece, p: Piece): boolean {
  const words = T(d, p).filter((t) => t.kind === 'word' && !FILLERS.has(t.lower)), verbs = (x: Piece) => T(d, x).flatMap((t) => VERBS.get(t.lower) ?? []);
  if (!words.length || words.length > 9) return false;
  const it = words.some((t) => t.lower === 'it'), loan = verbs(g).some((v) => /^(?:LENT|BOR|OWE)$/.test(v));
  // "it's business income"
  if (/^(?:it's|it|that's|this|that)$/.test(words[0]!.lower) && words.length <= 5 && !verbs(p).length && !T(d, p).some((t) => NEGATIONS.has(t.lower)) && d.hits.some((h) => h.from >= p.from && h.to <= p.to)) return true;
  // "received it today"
  if (it && words.length <= 4 && verbs(p).length === 1 && /^(?:REC|GOT|PAY)$/.test(verbs(p)[0]!) && VERBS.has(words[0]!.lower)) return true;
  // "actually it was the day before yesterday"
  if (d.markers.some((m) => m.from === p.from) && d.dates.some((x) => x.from >= p.from && x.to <= p.to) && T(d, p).every((t, k) => t.kind === 'punct' || d.dates.some((x) => p.from + k >= x.from && p.from + k < x.to) || d.markers.some((m) => p.from + k >= m.from && p.from + k < m.to) || /^(?:it|was|that|is|on|happened)$/.test(t.lower))) return true;
  // "he will return it next month"
  if (loan && PRONOUN_SUBJECTS.has(words[0]!.lower) && words.some((t) => /^(?:will|would|he'll|she'll|i'll|they'll)$/.test(t.lower)) && verbs(p).some((v) => /^(?:RET|PAY|GIVE)$/.test(v))) return true;
  // "actually it was Usman"
  if (loan && d.markers.some((m) => m.from === p.from) && d.people.some((x) => x.from >= p.from && x.to <= p.to) && !verbs(p).length && words.length <= 5) return true;
  // "sorry, not Ali, I lent it to Bilal"
  return it && loan && verbs(p).length === 1 && verbs(g).includes(verbs(p)[0]!) && d.markers.some((m) => m.from >= g.from && m.to <= p.to);
}

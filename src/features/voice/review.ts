import { z } from 'zod';
import { ENTRY_META } from '@/components/entryMeta';
import type { BatchSave } from '@/db/queries/batches';
import type { DuplicateKey } from '@/db/queries/transactions';
import { zCurrency, zDate, zId, zMinor, type NewLearned, type NewPerson, type NewTx } from '@/db/validate';
import { STOP } from '@/features/parser/vocab';
import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import { minorToDecimal, parseAmountInput } from '@/lib/money';
import { ENTRY_TYPES, type CategoryRef, type EntryType, type Flag, type ParsedEntry, type ParseResult, type PersonRef, type Span } from '@/types/parser';

/** Everything the review sheet knows, as plain data. No React, no database, no clock. */
export type PersonChoice = { kind: 'existing'; id: string } | { kind: 'new'; name: string; /** The user said yes to adding this person. */ confirmed: boolean };
export interface Values { type: EntryType | null; amountMinor: number | null; currency: string; categoryId: string | null; person: PersonChoice | null; date: string; note: string | null; sourceName: string | null }
export type Field = keyof Values;
export interface Card {
  /** Also the id of the saved entry and of its draft photos. */ id: string;
  origin: 'spoken' | 'chunk' | 'manual';
  /** Latest parser answer; null for cards the user made. */ parsed: ParsedEntry | null;
  base: Values; edits: Partial<Values>;
  /** Place in the transcript; kept for a card whose words are gone, so it can find them again. */ span: Span | null;
  /** Its words are no longer in the text, but the user worked on it. */ stray: boolean;
  deleted: boolean; keepDuplicate: boolean;
  /** Fields the user set where the text now says something different: their value is kept, and they are asked to look. */ conflicts: Field[];
  /** Terms the user chose not to remember. */ forget: string[];
}
export interface ChunkCard { span: Span; text: string; state: 'open' | 'dismissed' | 'entry' }
export interface Review { transcript: string; cards: Card[]; chunks: ChunkCard[] }
export interface Look { categories: ReadonlyMap<string, CategoryRef>; people: ReadonlyMap<string, PersonRef> }
export const EMPTY_REVIEW: Review = { transcript: '', cards: [], chunks: [] };

export const nameKey = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');
const needsPerson = (t: EntryType | null): boolean => t !== null && ENTRY_META[t].needsPerson;
const kindOf = (t: EntryType | null): 'expense' | 'income' | null => (t === null ? null : ENTRY_META[t].categoryKind);

export function fromParsed(p: ParsedEntry): Values {
  return {
    type: p.type, amountMinor: p.amountMinor, currency: p.currency, categoryId: p.categoryId ?? null,
    person: p.personId !== undefined ? { kind: 'existing', id: p.personId } : p.newPersonName !== undefined ? { kind: 'new', name: p.newPersonName, confirmed: false } : null,
    date: p.date, note: p.note?.slice(0, LIMITS.note) ?? null, sourceName: null,
  };
}
const card = (id: string, origin: Card['origin'], base: Values, parsed: ParsedEntry | null, span: Span | null): Card =>
  ({ id, origin, parsed, base, edits: {}, span, stray: false, deleted: false, keepDuplicate: false, conflicts: [], forget: [] });
/** Type and amount are the user's choice; today and the main currency are only the starting point. */
export const manualCard = (id: string, today: string, currency: string, note: string | null = null): Card =>
  card(id, 'manual', { type: null, amountMinor: null, currency, categoryId: null, person: null, date: today, note: note?.slice(0, LIMITS.note) ?? null, sourceName: null }, null, null);

// ---------- Re-parsing while the user's work is kept ----------

/** Where a place in the old text is in the new one. Places touched by the edit grow to the whole edited part. */
export function spanMapper(before: string, after: string): (s: Span) => Span {
  const max = Math.min(before.length, after.length);
  let p = 0, q = 0;
  while (p < max && before[p] === after[p]) p++;
  while (q < max - p && before[before.length - 1 - q] === after[after.length - 1 - q]) q++;
  const oldEnd = before.length - q, newEnd = after.length - q, delta = after.length - before.length;
  return ([a, b]) => {
    const start = a <= p ? a : a >= oldEnd ? a + delta : p;
    const end = b <= p ? b : b >= oldEnd ? b + delta : newEnd;
    return [Math.max(0, start), Math.max(start, end)];
  };
}
const overlap = (a: Span, b: Span): number => {
  const inter = Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
  return inter <= 0 ? 0 : inter / (Math.max(a[1], b[1]) - Math.min(a[0], b[0]));
};
const hasEdits = (c: Card): boolean => Object.keys(c.edits).length > 0;

/** Best pairs first; each side is used once. Equal scores keep the reading order. */
function pairUp(olds: readonly Span[], news: readonly Span[]): Map<number, number> {
  const all = olds.flatMap((o, i) => news.map((n, j) => ({ i, j, s: overlap(o, n) }))).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i || a.j - b.j);
  const out = new Map<number, number>(), used = new Set<number>();
  for (const { i, j } of all) if (!used.has(i) && !out.has(j)) { used.add(i); out.set(j, i); }
  return out; // new index -> old index
}

/** Cards the user changed, deleted or added photos to are never replaced: only the values nobody touched follow the text. */
export function applyParse(old: Review, transcript: string, result: ParseResult, makeId: () => string, hasPhotos: (cardId: string) => boolean): Review {
  const map = spanMapper(old.transcript, transcript);
  const held = old.cards.filter((c) => c.span !== null);
  const spans = held.map((c): Span => { const [a, b] = map(c.span!); return c.stray || a === b ? [Math.max(0, a - 1), b + 1] : [a, b]; });
  const pairs = pairUp(spans, result.entries.map((e) => e.sourceSpan)), matched = new Set<string>();
  const cards: Card[] = result.entries.map((p, j) => {
    const i = pairs.get(j), was = i === undefined ? undefined : held[i]!;
    if (!was) return card(makeId(), 'spoken', fromParsed(p), p, p.sourceSpan);
    matched.add(was.id);
    const base = fromParsed(p);
    // A yes to "add this person" stands while the heard name is the same.
    const said = was.base.person;
    if (base.person?.kind === 'new' && said?.kind === 'new' && said.confirmed && nameKey(said.name) === nameKey(base.person.name)) base.person = { ...base.person, confirmed: true };
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const conflicts = (Object.keys(was.edits) as Field[]).filter((f) => !same(base[f], was.edits[f]) && (was.conflicts.includes(f) || !same(base[f], was.base[f])));
    return { ...was, parsed: p, base, span: p.sourceSpan, stray: false, conflicts };
  });
  for (const c of old.cards) {
    if (matched.has(c.id)) continue;
    if (c.span === null) { cards.push(c); continue; }
    const at = spans[held.indexOf(c)]!;
    if (c.origin === 'chunk' && c.parsed === null) { cards.push({ ...c, span: at }); continue; }
    if (!c.deleted && (hasEdits(c) || hasPhotos(c.id))) cards.push({ ...c, span: at, stray: true });
  }
  const live = old.chunks, chunkPairs = pairUp(live.map((c) => map(c.span)), result.unparsed.map((u) => u.span));
  const chunks = result.unparsed.map((u, j): ChunkCard => {
    const i = chunkPairs.get(j), was = i === undefined ? undefined : live[i]!;
    const keep = was && (was.state === 'entry' ? true : was.state === 'dismissed' && nameKey(was.text) === nameKey(u.text));
    return { span: u.span, text: u.text, state: keep ? was.state : 'open' };
  });
  return { transcript, cards, chunks };
}

// ---------- User actions ----------

/** "500.00" is easier to change as "500". */
export const padText = (minor: number | null, currency: string): string => (minor === null ? '' : minorToDecimal(minor, currency).replace(/\.0+$/, ''));
/** The number that was said stays the same in the other currency: Rs 500.00 becomes ¥500. Null when it cannot be written exactly. */
export function sameNumber(minor: number | null, from: string, to: string): number | null {
  if (minor === null) return null;
  const r = parseAmountInput(minorToDecimal(minor, from).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''), to);
  return r.ok ? r.minor : null;
}

const patch = (r: Review, id: string, f: (c: Card) => Card): Review => ({ ...r, cards: r.cards.map((c) => (c.id === id ? f(c) : c)) });
/** A minor amount means nothing without its currency, so an amount set by the user pins the currency, and a new currency carries the amount over. */
export const editCard = (r: Review, id: string, change: Partial<Values>): Review => patch(r, id, (c) => {
  const edits = { ...change }, from = c.edits.currency ?? c.base.currency;
  if (edits.amountMinor !== undefined && edits.currency === undefined) edits.currency = from;
  else if (edits.currency !== undefined && edits.amountMinor === undefined && c.edits.amountMinor !== undefined) edits.amountMinor = sameNumber(c.edits.amountMinor, from, edits.currency);
  return { ...c, edits: { ...c.edits, ...edits }, keepDuplicate: false, conflicts: c.conflicts.filter((f) => !(f in edits)) };
});
export const setDeleted = (r: Review, id: string, deleted: boolean): Review => patch(r, id, (c) => ({ ...c, deleted }));
export const keepDuplicate = (r: Review, id: string): Review => patch(r, id, (c) => ({ ...c, keepDuplicate: true }));
export const toggleForget = (r: Review, id: string, term: string): Review => patch(r, id, (c) => ({ ...c, forget: c.forget.includes(term) ? c.forget.filter((t) => t !== term) : [...c.forget, term] }));
/** "Looks right": the shown values become the user's own, so they are sure and stay through a re-parse. */
export const acceptCard = (r: Review, id: string, look: Look): Review => patch(r, id, (c) => {
  const v = resolve(c, look), edits: Partial<Values> = { ...c.edits };
  for (const f of Object.keys(v.unsure) as Field[]) Object.assign(edits, { [f]: v.values[f] });
  if ('amountMinor' in edits) edits.currency = v.values.currency;
  return { ...c, edits, conflicts: [] };
});
export const addManual = (r: Review, c: Card): Review => ({ ...r, cards: [...r.cards, c] });
export const setChunk = (r: Review, at: number, state: ChunkCard['state']): Review => ({ ...r, chunks: r.chunks.map((c, i) => (i === at ? { ...c, state } : c)) });
export function chunkToEntry(r: Review, at: number, id: string, today: string, currency: string): Review {
  const c = r.chunks[at];
  if (!c) return r;
  return setChunk({ ...r, cards: [...r.cards, { ...manualCard(id, today, currency, c.text), origin: 'chunk', span: c.span }] }, at, 'entry');
}
/** Deleting the card made from a chunk brings the chunk back: those words still need an answer. */
export function removeCard(r: Review, id: string): Review {
  const c = r.cards.find((x) => x.id === id);
  if (!c) return r;
  const open = c.origin === 'chunk' && c.parsed === null && c.span !== null ? r.chunks.findIndex((k) => k.state === 'entry' && overlap(k.span, c.span!) > 0) : -1;
  const next = setDeleted(r, id, true);
  return open < 0 ? next : setChunk(next, open, 'open');
}
/** Undo of removeCard. */
export function restoreCard(r: Review, id: string): Review {
  const c = r.cards.find((x) => x.id === id);
  if (!c) return r;
  const at = c.origin === 'chunk' && c.parsed === null && c.span !== null ? r.chunks.findIndex((k) => overlap(k.span, c.span!) > 0) : -1;
  const next = setDeleted(r, id, false);
  return at < 0 ? next : setChunk(next, at, 'entry');
}
/** One yes counts for every card with the same new name. */
export function confirmPerson(r: Review, name: string): Review {
  const key = nameKey(name), yes = (p: PersonChoice | null | undefined) => (p?.kind === 'new' && nameKey(p.name) === key ? { ...p, confirmed: true } : p);
  return { ...r, cards: r.cards.map((c) => ({ ...c, base: { ...c.base, person: yes(c.base.person) ?? null }, edits: 'person' in c.edits ? { ...c.edits, person: yes(c.edits.person) ?? null } : c.edits })) };
}
/** Every card that was heard as `name` gets the chosen person. */
export function choosePerson(r: Review, id: string, choice: PersonChoice, look: Look): Review {
  const me = r.cards.find((c) => c.id === id);
  const heard = me ? resolve(me, look).values.person : null;
  if (heard?.kind !== 'new') return editCard(r, id, { person: choice });
  const key = nameKey(heard.name);
  return { ...r, cards: r.cards.map((c) => { const p = resolve(c, look).values.person; return c.id === id || (!c.deleted && p?.kind === 'new' && nameKey(p.name) === key) ? { ...c, edits: { ...c.edits, person: choice } } : c; }) };
}

// ---------- What a card means right now ----------

export type Missing = 'type' | 'amount' | 'person' | 'confirmPerson';
export interface Resolved { values: Values; missing: Missing[]; /** Amber, with the reason in plain words. */ unsure: Partial<Record<Field, string>>; personName: string | null }
const FLAG_TEXT: Partial<Record<Flag, readonly [Field, string]>> = {
  AMBIGUOUS_AMOUNT: ['amountMinor', 'Check the amount'], UNUSUAL_AMOUNT: ['amountMinor', 'Not your usual amount for this'],
  AMBIGUOUS_CATEGORY: ['categoryId', 'It could be another category'], FUZZY_PERSON: ['person', 'The name was not clear'], UNKNOWN_PERSON: ['person', 'New person'],
  AMBIGUOUS_INTENT: ['type', 'Check what kind of entry this is'], ASSUMED_CURRENCY: ['currency', 'You did not say the currency'],
  AMBIGUOUS_DATE: ['date', 'Check the date'], FUTURE_DATE: ['date', 'This date is in the future'],
};
const CONF: readonly (readonly [keyof ParsedEntry['confidence'], Field])[] = [['type', 'type'], ['amount', 'amountMinor'], ['category', 'categoryId'], ['person', 'person'], ['date', 'date']];
export const SURE = 0.75;

export function resolve(c: Card, look: Look): Resolved {
  const v: Values = { ...c.base, ...c.edits }, kind = kindOf(v.type), loan = needsPerson(v.type), edited = (f: Field) => f in c.edits;
  if (edited('currency') && !edited('amountMinor')) v.amountMinor = sameNumber(c.base.amountMinor, c.base.currency, v.currency);
  const category = v.categoryId === null ? undefined : look.categories.get(v.categoryId);
  // Removed since, or of the other kind after the type changed: never saved, asked again.
  const badCategory = v.categoryId !== null && (category === undefined || category.kind !== kind);
  if (badCategory || kind === null) v.categoryId = null;
  if (v.type !== 'income') v.sourceName = null;
  if (!loan) v.person = null;
  else if (v.person?.kind === 'existing') { if (!look.people.has(v.person.id)) v.person = null; }
  else if (v.person?.kind === 'new') {
    const key = nameKey(v.person.name), same = [...look.people.values()].filter((p) => [p.name, ...p.aliases].some((n) => nameKey(n) === key));
    if (key === '') v.person = null;
    else if (same.length === 1) v.person = { kind: 'existing', id: same[0]!.id };
  }
  const missing: Missing[] = [];
  if (v.type === null) missing.push('type');
  if (v.amountMinor === null) missing.push('amount');
  if (loan && v.person === null) missing.push('person');
  if (v.person?.kind === 'new' && !v.person.confirmed) missing.push('confirmPerson');

  const unsure: Partial<Record<Field, string>> = {};
  const applies = (f: Field): boolean => !edited(f) && (f !== 'categoryId' || kind !== null) && (f !== 'person' || loan) && (f !== 'amountMinor' || v.amountMinor !== null);
  if (c.parsed) {
    for (const flag of c.parsed.flags) { const t = FLAG_TEXT[flag]; if (t && applies(t[0])) unsure[t[0]] ??= t[1]; }
    for (const [k, f] of CONF) if (c.parsed.confidence[k] < SURE && applies(f)) unsure[f] ??= 'Not sure about this';
  }
  if (kind !== null && v.categoryId === null && (badCategory || !edited('categoryId'))) unsure.categoryId = 'No category yet';
  if (unsure.person === 'New person' && v.person !== null && (v.person.kind === 'existing' || v.person.confirmed)) delete unsure.person;
  for (const f of c.conflicts) unsure[f] = 'Your change was kept, but the text now says something else';
  const personName = v.person === null ? null : v.person.kind === 'new' ? v.person.name : look.people.get(v.person.id)?.name ?? null;
  return { values: v, missing, unsure, personName };
}
export const MISSING_TEXT: Readonly<Record<Missing, string>> = { type: 'Choose what kind of entry this is', amount: 'Add the amount', person: 'Choose the person', confirmPerson: 'Is this a new person?' };

export interface Shown { card: Card; resolved: Resolved; state: 'missing' | 'check' | 'ready' }
/** In spoken order; "please check" first, cards that cannot be saved yet at the very top. */
export function shownCards(r: Review, look: Look): { check: Shown[]; ready: Shown[] } {
  const at = (c: Card): number => c.span?.[0] ?? Number.MAX_SAFE_INTEGER;
  const all = r.cards.filter((c) => !c.deleted).map((c, i): Shown & { i: number } => {
    const resolved = resolve(c, look);
    return { card: c, resolved, i, state: resolved.missing.length > 0 ? 'missing' : Object.keys(resolved.unsure).length > 0 || c.stray ? 'check' : 'ready' };
  }).sort((a, b) => at(a.card) - at(b.card) || a.i - b.i);
  return { check: [...all.filter((s) => s.state === 'missing'), ...all.filter((s) => s.state === 'check')], ready: all.filter((s) => s.state === 'ready') };
}
export interface Blocked { missing: number; people: number; chunks: number; empty: boolean }
export function blockers(r: Review, look: Look): Blocked {
  const { check, ready } = shownCards(r, look), has = (m: Missing) => (s: Shown) => s.resolved.missing.includes(m);
  return {
    missing: check.filter((s) => s.resolved.missing.some((m) => m !== 'confirmPerson')).length, people: check.filter(has('confirmPerson')).length,
    chunks: r.chunks.filter((c) => c.state === 'open').length, empty: check.length + ready.length === 0,
  };
}
const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** Why Save is off, in one line; null when it can be saved. */
export function blockedText(b: Blocked): string | null {
  const parts = [
    b.missing > 0 ? `complete ${count(b.missing, 'entry', 'entries')}` : null, b.people > 0 ? `say if ${count(b.people, 'new person is', 'new people are')} right` : null,
    b.chunks > 0 ? `decide about ${count(b.chunks, 'part', 'parts')} I did not understand` : null,
  ].filter((x): x is string => x !== null);
  if (parts.length > 0) return `To save: ${parts.join(', then ')}.`;
  return b.empty ? 'Add at least one entry to save.' : null;
}

// ---------- Learned words ----------

export interface Lesson { term: string; kind: 'category' | 'person'; targetName: string; target: { id: string } | { newPerson: string } }
const words = (s: string): string[] => s.toLowerCase().replace(/[’]/g, "'").split(/[^\p{L}\p{N}']+/u).map((w) => w.replace(/'s$/, '').replace(/^'+|'+$/g, '')).filter(Boolean);
/** The short run of words in the spoken text that names the thing bought: in the note, not a filler, a number or a person. */
export function categoryTerm(spoken: string, note: string, look: Look): string | null {
  const people = new Set([...look.people.values()].flatMap((p) => [p.name, ...p.aliases].flatMap(words)));
  const content = new Set(words(note).filter((w) => w.length > 2 && !STOP.has(w) && !people.has(w) && !/\d/.test(w)));
  const runs: string[][] = [];
  let run: string[] = [];
  for (const w of [...words(spoken), '']) { if (content.has(w)) run.push(w); else if (run.length > 0) { runs.push(run); run = []; } }
  const best = runs.find((x) => x.length <= 3)?.join(' ');
  return best !== undefined && best.length <= LIMITS.learnedTerm ? best : null;
}
/** What saving this card would teach the app. Only from what the user changed, never from a guess they left alone. */
export function lessons(c: Card, transcript: string, look: Look): Lesson[] {
  if (!c.parsed || c.deleted || c.stray) return [];
  const { values: v } = resolve(c, look), out: Lesson[] = [], p = c.parsed;
  if ('categoryId' in c.edits && v.categoryId !== null && v.categoryId !== p.categoryId && c.span) {
    const term = categoryTerm(transcript.slice(c.span[0], c.span[1]), p.note ?? '', look), target = look.categories.get(v.categoryId);
    if (term !== null && target && nameKey(target.name) !== term) out.push({ term, kind: 'category', targetName: target.name, target: { id: target.id } });
  }
  if (p.newPersonName !== undefined && 'person' in c.edits && v.person !== null) {
    const term = nameKey(p.newPersonName), name = v.person.kind === 'new' ? v.person.name : look.people.get(v.person.id)?.name;
    if (name !== undefined && nameKey(name) !== term && term.length <= LIMITS.learnedTerm && !STOP.has(term)) {
      out.push({ term, kind: 'person', targetName: name, target: v.person.kind === 'new' ? { newPerson: name } : { id: v.person.id } });
    }
  }
  return out;
}

// ---------- Duplicates and saving ----------

/** Cards that could be a repeat and were not answered yet. */
export function duplicateKeys(r: Review, look: Look): { id: string; key: DuplicateKey }[] {
  return shownCards(r, look).check.concat(shownCards(r, look).ready).flatMap(({ card: c, resolved: { values: v } }) => {
    if (c.keepDuplicate || v.amountMinor === null || v.type === null || v.person?.kind === 'new') return [];
    return [{ id: c.id, key: { amountMinor: v.amountMinor, currency: v.currency, categoryId: v.categoryId, date: v.date, excludeIds: r.cards.map((x) => x.id).slice(0, 1000), type: v.type, personId: v.person?.id ?? null } }];
  });
}
/** Ids of cards that repeat an earlier card of this same recording. */
export function innerDuplicates(r: Review, look: Look): Set<string> {
  const seen = new Set<string>(), out = new Set<string>();
  for (const { card: c, resolved: { values: v } } of [...r.cards].filter((x) => !x.deleted).sort((a, b) => (a.span?.[0] ?? Infinity) - (b.span?.[0] ?? Infinity) || 0).map((x) => ({ card: x, resolved: resolve(x, look) }))) {
    if (v.amountMinor === null || v.type === null) continue;
    const who = v.person === null ? '' : v.person.kind === 'new' ? `new:${nameKey(v.person.name)}` : v.person.id;
    const key = [v.type, v.amountMinor, v.currency, v.categoryId ?? '', who, v.date, nameKey(v.note ?? '')].join('|');
    if (seen.has(key) && !c.keepDuplicate) out.add(c.id);
    seen.add(key);
  }
  return out;
}
/** The one write of Confirm & Save All. Throws [REVIEW_INCOMPLETE] instead of saving anything unfinished. */
export function buildSave(batchId: string, r: Review, look: Look, makeId: () => string): BatchSave {
  const why = blockedText(blockers(r, look));
  if (why !== null) throw new LibError('REVIEW_INCOMPLETE', why);
  const people = new Map<string, NewPerson>(), learned = new Map<string, NewLearned>();
  const personId = (name: string): string => {
    const key = nameKey(name), old = people.get(key);
    if (old) return old.id;
    const p: NewPerson = { id: makeId(), name: name.trim().replace(/\s+/g, ' '), aliases: [], phone: null, notes: null };
    people.set(key, p);
    return p.id;
  };
  const order = [...r.cards].filter((c) => !c.deleted).sort((a, b) => (a.span?.[0] ?? Number.MAX_SAFE_INTEGER) - (b.span?.[0] ?? Number.MAX_SAFE_INTEGER));
  const entries = order.map((c) => {
    const { values: v } = resolve(c, look);
    if (v.type === null || v.amountMinor === null) throw new LibError('REVIEW_INCOMPLETE', 'An entry is not complete.');
    const note = v.note?.trim() ?? '', source = v.sourceName?.trim() ?? '';
    const tx: NewTx = {
      id: c.id, type: v.type, amountMinor: v.amountMinor, currency: v.currency, categoryId: v.categoryId,
      personId: v.person === null ? null : v.person.kind === 'new' ? personId(v.person.name) : v.person.id,
      sourceName: source === '' ? null : source, date: v.date, note: note === '' ? null : note, batchId, origin: 'voice', dueDate: null, reminderAt: null,
    };
    return { tx, draftEntryId: c.id };
  });
  for (const c of order) for (const l of lessons(c, r.transcript, look)) {
    if (c.forget.includes(l.term)) continue;
    learned.set(`${l.kind}:${l.term}`, { id: makeId(), term: l.term, kind: l.kind, targetId: 'id' in l.target ? l.target.id : personId(l.target.newPerson) });
  }
  return { batchId, entries, people: [...people.values()], learned: [...learned.values()] };
}

// ---------- Draft storage ----------

const zPerson = z.union([z.object({ kind: z.literal('existing'), id: zId }), z.object({ kind: z.literal('new'), name: z.string().max(LIMITS.personName), confirmed: z.boolean() })]);
const zValues = z.object({
  type: z.enum(ENTRY_TYPES).nullable(), amountMinor: zMinor.nullable(), currency: zCurrency, categoryId: zId.nullable(), person: zPerson.nullable(), date: zDate,
  note: z.string().max(LIMITS.note).nullable(), sourceName: z.string().max(LIMITS.sourceName).nullable(),
});
const zSpan = z.tuple([z.number().int().min(0), z.number().int().min(0)]).readonly();
const zReview = z.object({
  transcript: z.string().max(LIMITS.transcript),
  cards: z.array(z.object({
    id: zId, origin: z.enum(['spoken', 'chunk', 'manual']), base: zValues, edits: zValues.partial(), span: zSpan.nullable(), stray: z.boolean(), deleted: z.boolean(),
    keepDuplicate: z.boolean(), conflicts: z.array(z.enum(['type', 'amountMinor', 'currency', 'categoryId', 'person', 'date', 'note', 'sourceName'])), forget: z.array(z.string()),
    /** Only that there was an answer; opening the draft parses the text again. */ heard: z.boolean(),
  })),
  chunks: z.array(z.object({ span: zSpan, text: z.string(), state: z.enum(['open', 'dismissed', 'entry']) })),
});
/** audio = recorded, not yet text. text = turned into text. */
const zDraft = z.object({ v: z.literal(1), stage: z.enum(['audio', 'text']), cut: z.boolean(), review: zReview.nullable() });
export interface Draft { stage: 'audio' | 'text'; cut: boolean; review: Review | null }
export const packDraft = (d: Draft): string => JSON.stringify({
  v: 1, stage: d.stage, cut: d.cut,
  review: d.review && { ...d.review, cards: d.review.cards.map(({ parsed, ...c }) => ({ ...c, heard: parsed !== null })) },
} satisfies z.input<typeof zDraft>);
/** A draft this version cannot read loses only the card edits: the text and the sound are stored separately. */
export function unpackDraft(json: string | null, transcript: string): Draft & { unreadable: boolean } {
  const lost = { stage: transcript === '' ? 'audio' as const : 'text' as const, cut: false, review: null, unreadable: json !== null };
  if (json === null) return lost;
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return lost; }
  const d = zDraft.safeParse(raw);
  if (!d.success) return lost;
  const { review } = d.data;
  return { stage: d.data.stage, cut: d.data.cut, unreadable: false, review: review && {
    ...review, cards: review.cards.map(({ heard, ...c }): Card => ({ ...c, parsed: heard ? PENDING(c.base) : null })) } };
}
/** Stands in until the text is parsed again, which happens before anything is shown. */
const PENDING = (v: Values): ParsedEntry => ({ type: v.type ?? 'expense', amountMinor: v.amountMinor, currency: v.currency, date: v.date, sourceSpan: [0, 0], confidence: { type: 1, amount: 1, category: 1, person: 1, date: 1 }, flags: [] });

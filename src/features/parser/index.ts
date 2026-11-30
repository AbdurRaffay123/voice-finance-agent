import { getCurrency } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import type { Flag, Parse, ParsedEntry, ParserContext, ParseResult, UnparsedChunk } from '@/types/parser';
import { chooseCategory, indexCategories, matchCategories, stem, type CategoryHit, type CategoryIndex } from './categories';
import { findDates, type DateHit } from './dates';
import { buildShape, classify, type Intent, type IntentEnv } from './intent';
import { applyContext, applyCorrections, currencyAt, findAmounts, findMarkers, sharedPrice, toMinor, unitPrice, type Amount, type Heard } from './numbers';
import { findPeople, resolveName } from './people';
import { clamp, CONFIDENCE, isUnusual, sortFlags } from './score';
import { segment, type Doc, type Group } from './segment';
import { tokenize, type Token } from './tokenize';
import { CONNECTORS, DETERMINERS, FILLERS, HARD_FILLERS, PREPOSITIONS, PRONOUN_SUBJECTS, RELATIONS, STOP, VERBS } from './vocab';

export { DEFAULT_CATEGORIES } from './defaults';
export const PARSER_VERSION = '1.1.0';

const mask = (n: number, ranges: readonly { from: number; to: number }[]) => {
  const m = new Array<boolean>(n).fill(false);
  for (const r of ranges) m.fill(true, r.from, r.to);
  return m;
};
const trivial = (t: Token) => t.kind === 'punct' || t.kind === 'sym' || HARD_FILLERS.has(t.lower);

/** "Lunch eight hundred fifty tea", "dinner two thousand and fifty for tip": the last words may be a second amount. */
function flagMerged(T: readonly Token[], amounts: readonly Amount[], hits: readonly CategoryHit[]): void {
  for (const a of amounts) {
    if (a.dead || !a.tail || !hits.some((h) => h.to === a.from || h.to === a.from - 1)) continue;
    const next = T[a.to]?.lower ?? '', follower = hits.find((h) => h.from === a.to);
    const own = follower && amounts.some((x) => x.from >= follower.to && x.from - follower.to <= 2);
    if ((a.tail === 'and' && /^(?:for|on)$/.test(next)) || (follower && !own)) a.ambiguous = true;
  }
}

/** Everything that does not depend on learned words, so they can never change amounts or splitting. */
function read(T: readonly Token[], ctx: ParserContext, index: CategoryIndex): Doc {
  const dates = findDates(T, ctx.today), blocked = mask(T.length, dates);
  const amounts = findAmounts(T, blocked, ctx.baseCurrency), markers = findMarkers(T);
  const currencies: { from: number; to: number }[] = [];
  for (let i = 0; i < T.length; i++) { const c = currencyAt(T, i, ctx.baseCurrency); if (c) currencies.push({ from: i, to: i + c.len }); }
  const used = mask(T.length, [...dates, ...amounts, ...currencies]);
  const hits = matchCategories(T, index, used);
  const inHit = mask(T.length, hits);
  const people = findPeople(T, ctx.people, [], used, (i) => inHit[i]!);
  const inside = <X extends { from: number; to: number }>(xs: readonly X[], from: number, to: number) => xs.filter((x) => x.from >= from && x.to <= to);
  const heard: Heard = {
    words: (from, to) => {
      const out = inside(hits, from, to).map((h) => T.slice(h.from, h.to).map((t) => stem(t.lower)).join(' '));
      for (let k = from; k < to; k++) {
        const t = T[k]!;
        if (t.kind !== 'word' || used[k] || inHit[k] || people.some((p) => k >= p.from && k < p.to) || markers.some((m) => k >= m.from && k < m.to)) continue;
        if (!STOP.has(t.lower) && !VERBS.has(t.lower) && !PREPOSITIONS.has(t.lower) && !DETERMINERS.has(t.lower) && !FILLERS.has(t.lower) && !HARD_FILLERS.has(t.lower)) out.push(stem(t.lower));
      }
      return out;
    },
    people: (from, to) => inside(people, from, to).map((p) => p.ids.join()),
  };
  const glue = [...applyContext(T, amounts, ctx.baseCurrency), ...applyCorrections(T, amounts, markers, heard)];
  flagMerged(T, amounts, hits);
  return { T, dates, amounts, markers, used, hits, people, glue };
}

function trim(T: readonly Token[], from: number, to: number): [number, number] {
  let a = from, b = to;
  while (a < b && (T[a]!.kind === 'punct' || CONNECTORS.has(T[a]!.lower))) a++;
  while (b > a && (T[b - 1]!.kind === 'punct' || CONNECTORS.has(T[b - 1]!.lower))) b--;
  return [a, b];
}

export const parse: Parse = (transcript: string, ctx: ParserContext): ParseResult => {
  const T = tokenize(transcript), plain = indexCategories(ctx.categories, []), base = read(T, ctx, plain);
  const index = ctx.learned.length ? indexCategories(ctx.categories, ctx.learned) : plain;
  const hits = ctx.learned.length ? matchCategories(T, index, base.used) : base.hits;
  const inHit = mask(T.length, hits);
  const doc: Doc = { ...base, hits, people: ctx.learned.length ? findPeople(T, ctx.people, ctx.learned, base.used, (i) => inHit[i]!) : base.people };
  const groups = segment(base);

  const entries: ParsedEntry[] = [], unparsed: UnparsedChunk[] = [];
  let prev: { intent: Intent; group: Group; dates: DateHit[]; date: string; personId?: string; newPersonName?: string; ownVerb: boolean; entry: ParsedEntry; modal: boolean; start: number; theirs: boolean } | undefined;
  let lastPerson: { personId?: string; newPersonName?: string } | undefined;

  const env = (g: Group, expenseTier: number, incomeTier: number): IntentEnv => ({
    expenseTier, incomeTier,
    isRelation: (p, set) => p.split(' ').some((x) => { const k = Number(x.slice(1)); return x[0] === '~' ? set.has(T[k]!.lower) : T.slice(doc.people[k]!.from, doc.people[k]!.to).some((t) => set.has(t.lower)); }),
    isInitial: (p) => /^~\d+$/.test(p) && Number(p.slice(1)) === T.findIndex((t, k) => k >= g.from && t.kind === 'word' && !FILLERS.has(t.lower)) && T[Number(p.slice(1))]!.cap && !/ly$/.test(T[Number(p.slice(1))]!.lower),
    isCapital: (p) => p.split(' ').some((x) => x[0] === '@' || (T[Number(x.slice(1))]!.cap && Number(x.slice(1)) > g.from)),
  });

  const topics: { group: Group; start: number; end: number; listed: boolean; own: boolean; corrected: boolean; spend: boolean; topic: boolean }[] = [];
  const doubt = (e: ParsedEntry, flag: Flag = 'AMBIGUOUS_INTENT') => {
    e.flags = sortFlags([...e.flags, flag]);
    e.confidence = flag === 'AMBIGUOUS_INTENT' ? { ...e.confidence, type: Math.min(e.confidence.type, 0.5) } : { ...e.confidence, amount: Math.min(e.confidence.amount, CONFIDENCE.amount.ambiguous) };
  };
  const chunk = (a: number, b: number, reason: UnparsedChunk['reason']) => {
    const span = [T[a]!.start, T[b - 1]!.end] as const;
    unparsed.push({ span, text: transcript.slice(span[0], span[1]), reason });
  };

  for (const g of groups) {
    const [a, b] = trim(T, g.from, g.to);
    if (a >= b || T.slice(a, b).every(trivial)) continue;
    const tail = T.slice(a, b).map((t) => t.lower).join(' ');
    // "... but I did not", "cancel that": what was said before may never have happened.
    if (!g.amount && prev && entries.length && prev.entry === entries[entries.length - 1]) {
      if (SPLIT.test(tail)) { doubt(prev.entry, 'AMBIGUOUS_AMOUNT'); chunk(a, b, 'UNASSIGNED'); continue; }
      const undone = CANCEL.test(tail) || (prev.entry.type === 'expense' && RETURNED.test(tail)), denied = prev.group.sentence === g.sentence && DENIED.test(tail);
      if (undone || denied) {
        if (denied && prev.modal) {
          const at = T[prev.start]!.start;
          entries.pop(); topics.pop();
          for (let k = unparsed.length - 1; k >= 0 && unparsed[k]!.span[0] >= at; k--) unparsed.pop(); // the new chunk covers them
          chunk(prev.start, b, 'NO_AMOUNT_OR_VERB'); prev = undefined; continue;
        }
        doubt(prev.entry);
        chunk(a, b, 'UNASSIGNED');
        continue;
      }
    }
    if (g.orphan || (g.amount && notMoneyMoved(T, a, b, g.amount))) { chunk(a, b, g.orphan ? 'UNASSIGNED' : 'NO_AMOUNT_OR_VERB'); continue; }
    if (!g.amount && !g.financial) {
      const named = doc.people.filter((x) => x.from >= g.from && x.to <= g.to).at(-1);
      if (named?.ids.length === 1) lastPerson = { personId: named.ids[0]! };
      chunk(a, b, g.chatter || !base.markers.some((m) => m.from >= a && m.to <= b) ? 'NO_AMOUNT_OR_VERB' : 'UNASSIGNED');
      continue;
    }

    const inside = <X extends { from: number; to: number }>(xs: readonly X[]) => xs.filter((x) => x.from >= g.from && x.to <= g.to);
    const myHits = inside(doc.hits), myMarkers = inside(doc.markers), markerEnd = myMarkers.length ? myMarkers[myMarkers.length - 1]!.to : -1;
    const exp = chooseCategory(myHits, 'expense', index, markerEnd), inc = chooseCategory(myHits, 'income', index, markerEnd);

    // "..., total 500" after the items it adds up
    if (g.amount?.micro != null && entries.length > 1 && !base.hits.some((h) => h.from >= g.from && h.to <= g.to) && /^(?:total|altogether|overall|sum|so|in|that's|it's)/.test(T[a]!.lower) && T.slice(a, b).some((t) => /^(?:total|altogether|overall)$/.test(t.lower))) {
      const code = g.amount.currency ?? ctx.baseCurrency, { minor } = toMinor(g.amount.micro, code);
      let sum = 0, adds = false;
      for (let k = entries.length - 1; k >= 0 && entries[k]!.currency === code; k--) { sum += entries[k]!.amountMinor ?? 0; if (k < entries.length - 1 && sum === minor) adds = true; }
      if (!adds) for (let k = entries.length - 1; k >= 0 && topics[k]?.group.sentence === g.sentence; k--) doubt(entries[k]!, 'AMBIGUOUS_AMOUNT'); // the spoken total does not match
      if (adds || topics[topics.length - 1]?.group.sentence === g.sentence) { chunk(a, b, 'UNASSIGNED'); continue; }
    }

    let shape = buildShape(doc, g.from, g.to);
    // "Ali lent me 500, sorry, I lent Ali 500": the words after the correction decide the direction.
    if (markerEnd > g.from && markerEnd < g.to) {
      const post = buildShape(doc, markerEnd, g.to);
      if (post.verbs.some((v) => DIRECTION.test(v)) && shape.verbs.length > post.verbs.length) shape = { ...post, multiPerson: false, ...(shape.markerPerson ? { markerPerson: shape.markerPerson } : {}) };
    }
    const sameFlow = prev && (prev.group.sentence === g.sentence || g.joined);
    const carries = prev && (prev.group.sentence === g.sentence || myMarkers.some((m) => m.from === a));
    let intent = classify(shape, env(g, exp.tier, inc.tier), carries ? prev!.intent : undefined);
    if (g.amount?.net) intent = { type: 'expense', ambiguous: true, confidence: 0.5, explicit: true };
    else if (g.amount?.conflict || (VERBS.has(T[a]!.lower) && T[a - 1]?.lower === 'and' && prev?.theirs && prev.group.sentence === g.sentence && plainType(intent.type))) intent = { ...intent, ambiguous: true, confidence: Math.min(intent.confidence, 0.5) };
    const type = intent.type, loan = type !== 'expense' && type !== 'income';
    const flags = new Set<Flag>();
    if (intent.ambiguous) flags.add('AMBIGUOUS_INTENT');

    // amount and currency
    const amt = g.amount;
    let currency = amt?.currency, amountMinor: number | null = null, amountConf: number = CONFIDENCE.amount.missing;
    if (!currency) { // "15 for hosting in dollars"
      for (let i = g.from; i < g.to; i++) {
        const c = currencyAt(T, i, ctx.baseCurrency);
        if (c && !c.sub && !c.slang && T[i - 1]?.lower === 'in' && !base.amounts.some((x) => i >= x.from && i < x.to)) currency = c.code;
      }
    }
    if (!currency) {
      currency = ctx.baseCurrency;
      const near = groups.filter((o) => o.sentence === g.sentence && o !== g && o.amount?.currency && o.amount.currency !== ctx.baseCurrency);
      if (amt && near.length) flags.add('ASSUMED_CURRENCY');
    }
    if (amt?.slang && !/^(?:USD|CAD|AUD|NZD)$/.test(ctx.baseCurrency)) flags.add('ASSUMED_CURRENCY');
    if (amt?.micro != null) {
      const r = toMinor(amt.micro, currency);
      amountMinor = r.minor;
      amountConf = amt.corrected ? CONFIDENCE.amount.corrected : CONFIDENCE.amount.clear;
      if (!r.exact || amt.ambiguous || (amt.dot && getCurrency(currency).exponent !== 3) || sharedPrice(T, a, b)) { flags.add('AMBIGUOUS_AMOUNT'); amountConf = CONFIDENCE.amount.ambiguous; }
    } else if (amt) flags.add('AMBIGUOUS_AMOUNT');
    if (amountMinor === null) { flags.add('MISSING_AMOUNT'); amountConf = CONFIDENCE.amount.missing; }

    // category
    const choice = type === 'income' ? inc : exp;
    let categoryConf: number = CONFIDENCE.category.notNeeded;
    if (!loan) {
      const c = CONFIDENCE.category;
      categoryConf = !choice.id ? c.missing : choice.ambiguous ? c.ambiguous : choice.tier === 4 ? c.learned : choice.tier === 3 ? c.strong : choice.tier === 2 ? c.place : c.weak;
      if (!choice.id) flags.add('UNKNOWN_CATEGORY');
      else if (choice.ambiguous) flags.add('AMBIGUOUS_CATEGORY');
    }

    // person
    let personId: string | undefined, newPersonName: string | undefined, personConf: number = CONFIDENCE.person.notNeeded;
    const personToks = new Set<number>();
    if (loan) {
      const c = CONFIDENCE.person;
      const parts = intent.person?.split(' ') ?? [];
      const hit = parts.find((x) => x[0] === '@');
      let words: number[] = parts.filter((x) => x[0] === '~').map((x) => Number(x.slice(1)));
      if (hit) {
        const h = doc.people[Number(hit.slice(1))]!;
        for (let k = h.from; k < h.to; k++) personToks.add(k);
        const surname = words.find((k) => k === h.to && T[k]!.cap && !RELATIONS.has(T[k]!.lower));
        if (h.ids.length === 1) {
          personId = h.ids[0];
          if (surname !== undefined) { flags.add('FUZZY_PERSON'); personConf = c.fuzzy; personToks.add(surname); } else personConf = c.exact;
        } else {
          newPersonName = T.slice(h.from, h.to).map((t) => t.text).join(' ').slice(0, LIMITS.personName);
          flags.add('UNKNOWN_PERSON'); personConf = c.unknown;
        }
      } else if (words.length) {
        // keep the capitalised run; lower-case speech keeps at most two words
        const caps = words.filter((k) => T[k]!.cap);
        if (caps.length) { const first = words.indexOf(caps[0]!); const run: number[] = []; for (let i = first; i < words.length && (T[words[i]!]!.cap || RELATIONS.has(T[words[i]!]!.lower)) && words[i]! === words[first]! + (i - first); i++) run.push(words[i]!); words = [...words.slice(0, first).filter((k) => RELATIONS.has(T[k]!.lower)), ...run]; }
        else words = words.slice(0, RELATIONS.has(T[words[0]!]!.lower) ? 2 : 1);
        words.forEach((k) => personToks.add(k));
        const prevTok = T[words[0]! - 1]?.lower ?? '';
        const r = resolveName(words.map((k) => (T[k]!.poss ? T[k]!.text.replace(/['’]s$/i, '') : T[k]!.text)), ctx.people, /^(?:my|our|his|her|the|a)$/.test(prevTok));
        personId = r.personId; newPersonName = r.newPersonName;
        if (r.status === 'fuzzy') { flags.add('FUZZY_PERSON'); personConf = c.fuzzy; }
        else if (r.status === 'unknown') { flags.add('UNKNOWN_PERSON'); personConf = c.unknown; }
        else personConf = c.exact;
      } else if (intent.pronoun && lastPerson) {
        personId = lastPerson.personId; newPersonName = lastPerson.newPersonName;
        flags.add(personId ? 'FUZZY_PERSON' : 'UNKNOWN_PERSON'); personConf = c.fuzzy;
      }
      if (!personId && !newPersonName) { flags.add('MISSING_PERSON'); personConf = c.missing; }
      else {
        if (shape.multiPerson && !shape.markerPerson) { flags.add('FUZZY_PERSON'); personConf = Math.min(personConf, c.unknown); }
        lastPerson = personId ? { personId } : { newPersonName: newPersonName! };
      }
    } else {
      const known = inside(doc.people).at(-1);
      if (known?.ids.length === 1) lastPerson = { personId: known.ids[0]! };
    }

    // date
    const modalAt = amt ? T.findIndex((t, k) => k >= amt.to && k < g.to && /^(?:will|would|should|he'll|she'll|they'll|i'll)$/.test(t.lower)) : -1;
    const mine = inside(doc.dates).filter((x) => !x.due && !(modalAt >= 0 && x.from > modalAt));
    let date = ctx.today, dateConf: number = CONFIDENCE.date.defaulted;
    const own = mine.length > 1 && !myMarkers.some((m) => mine.some((x) => x.from >= m.to)) ? mine[0] : mine[mine.length - 1];
    if (own) {
      date = own.iso; dateConf = CONFIDENCE.date.spoken;
      const different = new Set(mine.map((x) => x.iso)).size > 1 && own === mine[0];
      if (own.ambiguous || different) { flags.add('AMBIGUOUS_DATE'); dateConf = CONFIDENCE.date.ambiguous; }
    } else if (sameFlow && prev && prev.dates.length) {
      date = prev.date;
      const sure = prev.group.sentence === g.sentence;
      dateConf = sure ? CONFIDENCE.date.inherited : CONFIDENCE.date.ambiguous;
      if (!sure || prev.entry.flags.includes('AMBIGUOUS_DATE')) { flags.add('AMBIGUOUS_DATE'); dateConf = CONFIDENCE.date.ambiguous; }
    } else if (doc.dates.length) dateConf = CONFIDENCE.date.nearby;
    if (date > ctx.today) flags.add('FUTURE_DATE');

    if (amountMinor !== null && choice.id && !loan && isUnusual(amountMinor, ctx.amountStats[`${choice.id}:${currency}`])) { flags.add('UNUSUAL_AMOUNT'); amountConf = Math.min(amountConf, CONFIDENCE.amount.ambiguous); }

    const note = buildNote(doc, a, b, personToks, shape.verbs.length > 0);
    const entry: ParsedEntry = {
      type, amountMinor, currency,
      ...(!loan && choice.id ? { categoryId: choice.id } : {}), ...(personId ? { personId } : {}), ...(newPersonName ? { newPersonName } : {}),
      date, ...(note ? { note } : {}), sourceSpan: [T[a]!.start, T[b - 1]!.end],
      confidence: clamp({ type: intent.confidence, amount: amountConf, category: categoryConf, person: personConf, date: dateConf }), flags: sortFlags(flags),
    };

    // "500 on groceries and 200 on fuel yesterday": the day covers the items before it that share the verb.
    if (own && mine[0]!.from > (amt?.from ?? g.to) && shape.verbs.length === 0 && prev?.group.sentence === g.sentence) {
      for (let k = entries.length - 1, gi = groups.indexOf(g) - 1; k >= 0 && gi >= 0 && groups[gi]!.sentence === g.sentence; k--, gi--) {
        const o = groups[gi]!;
        if (doc.dates.some((x) => x.from >= o.from && x.to <= o.to)) break;
        const e = entries[k]!;
        e.date = date; e.confidence = { ...e.confidence, date: CONFIDENCE.date.ambiguous };
        e.flags = sortFlags([...e.flags, 'AMBIGUOUS_DATE', ...(date > ctx.today ? ['FUTURE_DATE' as const] : [])]);
        if (buildShape(doc, o.from, o.to).verbs.length) break;
      }
    }
    entries.push(entry);
    // "I owe Ali 5000 and paid him 2000": the first part may only describe a debt that is already recorded.
    if (/^repayment/.test(type) && prev && prev.group.sentence === g.sentence && prev.intent.verb === 'OWE' && /^loan/.test(prev.entry.type) && prev.entry.personId === entry.personId && prev.entry.newPersonName === entry.newPersonName) doubt(prev.entry);
    prev = { intent, group: g, dates: mine.length ? mine : sameFlow && prev ? prev.dates : [], date, ownVerb: shape.verbs.length > 0, entry, modal: shape.modal, start: a, theirs: OTHERS.test(shape.text) && !/ (?:i|me) /.test(shape.text) };
    topics.push({ group: g, start: a, end: b, listed: myHits.some((h) => !h.weak && myHits.some((o) => !o.weak && o.from > h.to && o.from <= h.to + 3 && T.slice(h.to, o.from).some((t) => t.lower === 'and' || t.text === ','))), own: shape.verbs.length > 0 || myHits.length > 0 || inside(doc.people).length > 0 || intent.person !== undefined, corrected: !!amt?.corrected, spend: shape.verbs.every((v) => /^(?:SPEND|PAY|BUY|CHARGE)$/.test(v)), topic: base.hits.some((h) => h.kind === 'expense' && h.from >= g.from && h.to <= g.to) });
  }
  reconcile();
  return { parserVersion: PARSER_VERSION, entries, unparsed: unparsed.sort((x, y) => x.span[0] - y.span[0]) };

  function reconcile(): void {
    for (let k = entries.length - 1; k >= 0; k--) {
      const e = entries[k]!, t = topics[k]!, next = topics[k + 1];
      // "Lunch and dinner, 500 and 700": which number belongs to which item is not certain.
      if (next && next.group.sentence === t.group.sentence && t.listed && !next.own && !next.corrected) { doubt(e, 'AMBIGUOUS_AMOUNT'); doubt(entries[k + 1]!, 'AMBIGUOUS_AMOUNT'); }
      // "I spent 5000, 3000 on food and 2000 on fuel": a total said first is not a third purchase.
      if (!t.spend || t.topic || e.amountMinor === null) continue; // base words only: a learned word must not change the number of entries
      let sum = 0;
      for (let j = k + 1; j < entries.length && topics[j]!.group.sentence === t.group.sentence && entries[j]!.currency === e.currency && topics[j]!.spend && topics[j]!.topic; j++) {
        sum += entries[j]!.amountMinor ?? 0;
        if (j > k + 1 && sum === e.amountMinor && (j + 1 === entries.length || topics[j + 1]!.group.sentence !== t.group.sentence)) { entries.splice(k, 1); topics.splice(k, 1); chunk(t.start, t.end, 'UNASSIGNED'); break; }
      }
    }
  }
};
const DIRECTION = /^(?:LENT|BOR|OWE|RET|REC|GOT|EARN|RECBACK)$/;
const SPLIT = /^(?:and )?(?:we |they |i )?(?:split|shared|divided) (?:it|that|the)\b/;
/** "My cousin borrowed my bike and paid 500": the second verb may have the same subject. */
const OTHERS = /^(?:(?: (?:my|our|the))* (?:@\d+|he|she|they)| (?:my|our) ~\d+)(?: (?:has|have|had|also|just))* (?:PAY|BUY|SPEND|GIVE|TOOK|GOT|REC|ORDER|SEND|BOR) /;
const plainType = (t: ParsedEntry['type']) => t === 'expense' || t === 'income';
const RETURNED = /^(?:i |we |then |later )*(?:returned|refunded|exchanged) (?:it|them)\b/;
const CANCEL = /^(?:(?:no|please|actually|sorry) )?(?:cancel|delete|remove|forget|ignore|undo|skip|scratch) (?:that|it|this)\b|^(?:oh )?never ?mind\b/;
const DENIED = /^(?:i |we |he |she |they )?(?:did not|didn't|didnt|do not|don't|have not|haven't|has not|hasn't|never|could not|couldn't|will not|won't|changed my mind|decided not)\b(?!.*\b(?:remember|know|like|see|think|have|receipt|sure|enjoy)\b)/;

/** Statements with a number that moved no money: budgets, balances, prices, scores, requests, own cash taken from a machine. */
function notMoneyMoved(T: readonly Token[], a: number, b: number, amount: Amount): boolean {
  const text = ` ${T.slice(a, b).map((t) => t.lower).join(' ')} `, verbs = T.slice(a, b).flatMap((t) => VERBS.get(t.lower) ?? []), own = verbs.filter((v) => v !== 'WITHDRAW');
  if (own.length) return false;
  if (verbs.length || / (?:withdrawal|withdrawals) /.test(text)) return !/ (?:fee|charges|charge|tax) /.test(text);
  if (/ asked /.test(text) && !/ (?:loan|udhaar|udhar|qarz|so) /.test(text)) return true;
  if (/ (?:budget|temperature|scored|walked|jogged|weighs|weighed|population|degrees) /.test(text)) return true;
  if (/ (?:is|are|was) (?:still )?(?:left|remaining|pending) /.test(text)) return true;
  if (/ (?:balance|savings|limit|target) (?:is|was|are|were) /.test(text)) return true;
  if (/ (?:price|prices|rate) (?:\S+ ){0,3}?(?:is|are) /.test(text) || (/ (?:is|are) /.test(text) && unitPrice(T, amount.to))) return true;
  return false;
}

/** Remaining words of the entry, without amounts, dates, verbs and the loan person. */
function buildNote(d: Doc, a: number, b: number, person: ReadonlySet<number>, hasVerb: boolean): string | undefined {
  const { T } = d, keep: Token[] = [];
  const markers = mask(T.length, d.markers);
  for (let k = a; k < b; k++) {
    const t = T[k]!;
    if (t.kind === 'punct' || t.kind === 'sym' || d.used[k] || markers[k] || person.has(k) || FILLERS.has(t.lower) || HARD_FILLERS.has(t.lower)) {
      if (t.lower === 'and' && !d.used[k]) keep.push(t);
      continue;
    }
    if (hasVerb && VERBS.has(t.lower) && !keep.length) continue;
    keep.push(t);
  }
  const edge = (t: Token) => PREPOSITIONS.has(t.lower) || DETERMINERS.has(t.lower) || PRONOUN_SUBJECTS.has(t.lower) || VERBS.has(t.lower)
    || /^(?:and|me|us|is|was|are|were|have|has|had|back|loan|money|him|them|which|think|only|worth|amount|rupees)$/.test(t.lower);
  while (keep.length && edge(keep[0]!)) keep.shift();
  while (keep.length && edge(keep[keep.length - 1]!)) keep.pop();
  const s = keep.map((t) => t.text).join(' ').slice(0, LIMITS.note).trim();
  return s || undefined;
}

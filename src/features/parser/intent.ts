/** Reads direction and type from a simplified "shape": canonical verbs, # amounts, @n known people, ~n name-like words. */
import type { EntryType } from '@/types/parser';
import { backAt, inPerson, isQuestion, type Doc } from './segment';
import { DETERMINERS, FILLERS, HARD_FILLERS, LOAN_WORDS, MODALS, NEGATIONS, PAYERS, PREPOSITIONS, RELATIONS, SERVICE, STOP, VERBS } from './vocab';

export interface Shape { text: string; negated: boolean; modal: boolean; question: boolean; verbs: string[]; multiPerson: boolean; markerPerson?: string }

/** Only small words between a correction marker and a name: the name is the corrected person. */
const restated = (T: Doc['T'], from: number, to: number) => T.slice(from, to).every((x) => x.kind === 'punct' || FILLERS.has(x.lower) || PREPOSITIONS.has(x.lower) || VERBS.has(x.lower) || /^(?:i|it|was|is|that|meant)$/.test(x.lower));

export function buildShape(d: Doc, from: number, to: number): Shape {
  const { T } = d, out: string[] = [], verbs: string[] = [];
  const back = backAt(d, from, to);
  let backVerb = -1;
  if (back >= 0) for (let j = back - 1; j >= from; j--) if (/^(?:PAY|GIVE|SEND|GOT|REC|TOOK)$/.test(VERBS.get(T[j]!.lower) ?? '')) { backVerb = j; break; }
  let negated = false, modal = false, sawAmount = false, markerPerson: string | undefined, markerEnd = -1;
  const push = (s: string) => out.push(s);
  for (let k = from; k < to; k++) {
    const t = T[k]!, w = t.lower;
    const a = d.amounts.find((x) => x.from === k);
    if (a) { if (!a.dead) { push('#'); sawAmount = true; } k = a.to - 1; continue; }
    const dt = d.dates.find((x) => x.from === k);
    if (dt) { k = dt.to - 1; continue; }
    const m = d.markers.find((x) => x.from === k);
    if (m && m.to <= to) { markerEnd = m.to; k = m.to - 1; continue; }
    if (w === 'not' && (inPerson(d, k + 1) || (T[k + 1]?.cap && T[k + 1]!.kind === 'word' && !STOP.has(T[k + 1]!.lower) && !VERBS.has(T[k + 1]!.lower)))) { // "not Ali"
      k++;
      while (k + 1 < to && inPerson(d, k + 1)) k++;
      continue;
    }
    const ph = d.people.findIndex((x) => x.from === k);
    if (ph >= 0) {
      push(`@${ph}`);
      if (markerEnd >= 0 && restated(T, markerEnd, k)) markerPerson = `@${ph}`;
      k = d.people[ph]!.to - 1; continue;
    }
    if (t.kind === 'punct' || t.kind === 'sym' || d.used[k] || t.kind === 'time' || t.kind === 'ord') { if (t.text === ',') push(','); continue; }
    if (k === back) continue;
    if (k === backVerb) { const v = /^(?:GOT|REC|TOOK)$/.test(VERBS.get(w)!) ? 'RECBACK' : 'RET'; push(v); verbs.push(v); continue; }
    if (w === 'ne' || w === 'like' || w === 'just' || (FILLERS.has(w) && !/^(?:too|there|only)$/.test(w))) continue;
    if (w === 'had' && T[k + 1]?.lower === 'to' && VERBS.has(T[k + 2]?.lower ?? '')) { k++; continue; } // "had to pay": it happened
    if ((/^(?:almost|nearly)$/.test(w) && VERBS.has(T[k + 1]?.lower ?? '')) || /^(?:if|unless)$/.test(w) || (/^(?:forgot|asked)$/.test(w) && T[k + 1]?.lower === 'to') || (w === 'asked' && /^(?:me|us)$/.test(T[k + 1]?.lower ?? '') && T[k + 2]?.lower === 'to')
      || (w === 'about' && T[k + 1]?.lower === 'to' && VERBS.has(T[k + 2]?.lower ?? ''))) { modal = true; push('MODAL'); if (T[k + 1]?.lower === 'to') k++; else if (w === 'asked') k += 2; continue; }
    if ((/^(?:have|has|had|supposed|going|need|needs|needed|want|wants|wanted|plan|planning|planned)$/.test(w) && T[k + 1]?.lower === 'to') || MODALS.has(w)) {
      if (sawAmount && verbs.length) break; // "... he will return it next month"
      modal = true; push('MODAL');
      if (/^(?:i'll|we'll|he'll|she'll|they'll|you'll)$/.test(w)) out.splice(out.length - 1, 0, w.split("'")[0]!);
      if (T[k + 1]?.lower === 'to') k++;
      continue;
    }
    if (w === 'not' && d.amounts.some((x) => x.dead && x.from === k + 1)) continue; // "3000 not 2000"
    if (NEGATIONS.has(w)) { negated = true; push('NOT'); continue; }
    const v = VERBS.get(w);
    if (v) {
      const purpose = T[k - 1]?.lower === 'to' && verbs.length > 0;
      if (purpose || (v === 'ORDER' && w === 'order' && DETERMINERS.has(T[k - 1]?.lower ?? ''))) { push(w); continue; }
      push(v); verbs.push(v); continue;
    }
    if (w === 'off' && out[out.length - 1] === 'PAY') { out[out.length - 1] = 'SETTLE'; continue; }
    if (LOAN_WORDS.has(w)) { push('LOAN'); continue; }
    if (/^(?:debt|dues|balance)$/.test(w)) { push('DEBT'); continue; }
    if (/^(?:advance)$/.test(w)) { push('ADVANCE'); continue; }
    if (RELATIONS.has(w)) { push(`~${k}`); continue; }
    if (/^(?:income|profit|won|commission|prize|deposit|security|installment|installments|instalment|emi|due|cut|deducted|debited|put|increased|rising|said|says|told|heard|stolen|stole|lost|found|robbed|snatched)$/.test(w)) { push(w); continue; }
    const inc = d.hits.find((h) => h.kind === 'income' && !h.weak && k >= h.from && k < h.to);
    if (inc) { push('INC'); k = Math.min(inc.to, to) - 1; continue; }
    const keyword = d.hits.some((h) => k >= h.from && k < h.to);
    const name = (t.kind === 'word' || t.kind === 'label') && !keyword && !STOP.has(w) && !HARD_FILLERS.has(w) && !PREPOSITIONS.has(w) && !DETERMINERS.has(w);
    if (name) {
      push(`~${k}`);
      if (markerEnd >= 0 && t.cap && restated(T, markerEnd, k)) markerPerson = `~${k}`;
      continue;
    }
    push(w === 'us' ? 'me' : w === 'we' ? 'i' : w);
  }
  const text = ` ${out.join(' ')} `;
  // "Ali and Sara": two people for one loan. A name after the amount's own clause does not count.
  const multiPerson = /(?:@\d+|~\d+) (?:, )?and (?:@\d+)/.test(text);
  return { text, negated, modal, question: isQuestion(d, from, to), verbs, multiPerson, ...(markerPerson ? { markerPerson } : {}) };
}

export interface Intent {
  type: EntryType; ambiguous: boolean; confidence: number;
  /** "@2" or "~5 ~6" from the shape. */
  person?: string;
  /** False when the type came from the category, the previous entry, or a default. */
  explicit: boolean;
  /** Pronoun in the person slot. */
  pronoun?: boolean;
  /** First verb of the entry; inherited by later items without one. */
  verb?: string;
}
export interface IntentEnv {
  expenseTier: number; incomeTier: number;
  isRelation: (person: string, group: ReadonlySet<string>) => boolean;
  isCapital: (person: string) => boolean;
  /** One capitalised unknown word at the very start: a name or just the first word. */
  isInitial: (person: string) => boolean;
}

const P = '((?:[@~]\\d+)(?: [@~]\\d+)*)';
const D = '(?:(?:my|our|the|a|an|his|her|their|one|of|some) )*';
const AUX = '(?:(?:has|have|had|is|was|been|already|finally|also|then|only|still|now|later|again|recently|did|today|has been|NOT) )*';
const HE = '(?:he|she|they|who)';
const X = (src: string) => new RegExp(src.replace(/ P(?= |\))/g, ` ${P}`).replace(/\(P /g, `(?:${P} `).replace(/\bD /g, D).replace(/AUX ?/g, AUX).replace(/HE/g, HE));
type Rule = [RegExp, EntryType, 0 | 1];
const R = (src: string, type: EntryType, ambiguous: 0 | 1 = 0): Rule => [X(src), type, ambiguous];

/** First match wins. Capture 1 is the person when present. */
const LOAN_RULES: Rule[] = [
  // "my loan from Ali is paid"
  R(' LOAN .*?from D P (?:\\S+ )*?(?:is|was|been) (?:\\S+ )?(?:PAY|SETTLE|RET) ', 'repayment_out'), R(' LOAN .*?to D P (?:\\S+ )*?(?:is|was|been) (?:\\S+ )?(?:PAY|SETTLE|RET) ', 'repayment_in'),
  // a purchase somebody else paid for
  R(' P AUX PAY .*? i AUX OWE (?:# )?(?:him|her|them|it) ', 'loan_taken'),
  // money coming back, "got/received ... back"
  R(' P AUX RECBACK .*from me ', 'repayment_out', 1), R(' RECBACK .*?(?:from|by) D P ', 'repayment_in'), R(' from D P RECBACK ', 'repayment_in'), R(' P AUX RECBACK ', 'repayment_out', 1),
  R(' REPAYN .*?from D P ', 'repayment_in'), R(' REPAYN .*?(?:to|for) D P ', 'repayment_out'), R(' (?:REC|GOT) .*?REPAYN ', 'repayment_in'), R(' (?:PAY|GIVE|SEND|made) .*?REPAYN ', 'repayment_out'), R(' P REPAYN ', 'repayment_in'),
  // requests and instalments
  R(' P AUX MODAL BOR ', 'loan_given', 1), R(' P AUX MODAL LENT ', 'loan_given', 1), R(' LOAN .*?PAY (?:# )?to D P ', 'repayment_out', 1), R(' LOAN (?:payment|installment|instalment|emi|installments) ', 'repayment_out', 1),
  // obligations still to come
  R(' i AUX MODAL (?:PAY|GIVE|RET|SEND) (?:# )?(?:to )?D P ', 'loan_taken', 1), R(' i AUX MODAL (?:PAY|GIVE|RET|SEND) .*?to D P ', 'loan_taken', 1),
  R(' P AUX MODAL (?:PAY|GIVE|RET|SEND) ', 'loan_given', 1),
  // returned / paid back
  R(' (?:GOT|was|been) RET .*?by D P ', 'repayment_in'), R(' (?:GOT|was|been) RET ', 'repayment_in'),
  R(' by D P RET ', 'repayment_in', 1),
  R(' P AUX RET ', 'repayment_in'), R(' P # RET ', 'repayment_in'), R(' P AUX(?:~\\d+ )RET ', 'repayment_in'),
  R(' HE AUX RET ', 'repayment_in'),
  R(' RET (?:(?!LENT|GIVE|BOR|OWE)\\S+ ){0,6}?me ', 'repayment_in'),
  R(' RET (?:#|money|it) from D P ', 'repayment_in', 1),
  R(' RET D P ', 'repayment_out'), R(' RET .*?to D P ', 'repayment_out'), R(' RET ', 'repayment_out'),
  R(' P AUX PAY .*?(?:his|her|their|the) (?:LOAN|DEBT) ', 'repayment_in'), R(' P AUX SETTLE .*?(?:LOAN|DEBT) ', 'repayment_in'), R(' HE AUX SETTLE .*?(?:LOAN|DEBT) ', 'repayment_in'), R(' SETTLE .*?(?:with|to|of|from) D P ', 'repayment_out'), R(' SETTLE .*?(?:LOAN|DEBT) ', 'repayment_out'),
  R(' (?:GOT|REC) (?:\\S+ )*?# (?:\\S+ )*?D P AUX OWE ', 'repayment_in'),
  // paid what was owed
  R(' P AUX(?:PAY|GIVE|SEND) me .*?(?:OWE|BOR|LENT) ', 'repayment_in'), R(' HE AUX(?:PAY|GIVE|SEND) me .*?(?:OWE|BOR|LENT) ', 'repayment_in'),
  R(' (?:PAY|GIVE|SEND) (?:# )?(?:to )?D P .*?i AUX(?:OWE|BOR) ', 'repayment_out'), R(' (?:PAY|GIVE|SEND) .*? i AUX(?:OWE|BOR) (?:from )?D P ', 'repayment_out'), R(' (?:PAY|GIVE|SEND) .*? i AUX(?:OWE|BOR) ', 'repayment_out'),
  R(' (?:PAY|GIVE|SEND) (?:to )?D P .*? LENT me ', 'repayment_out'),
  R(' (?:REC|GOT|TOOK) .*?from D P .*?(?:HE AUX(?:OWE|BOR)|i AUX LENT) ', 'repayment_in'), R(' (?:REC|GOT) .*?(?:for|of|against|towards) (?:\\S+ )?(?:LOAN|DEBT) .*?from D P ', 'repayment_in', 1),
  R(' (?:REC|GOT) .*?from D P .*?(?:for|of|against|towards) (?:the |his |her |my )?(?:LOAN|DEBT) ', 'repayment_in'),
  R(' (?:REC|GOT) (?:the |my )?(?:LOAN (?:money|payment|amount)|DEBT) ', 'repayment_in', 1),
  // lent
  R(' P AUX LENT me ', 'loan_taken'), R(' HE AUX LENT me ', 'loan_taken'), R(' (?:GOT|was|been) LENT .*?by D P ', 'loan_taken'),
  R(' LENT .*?to me ', 'loan_taken'), R(' LENT me ', 'loan_taken'), R(' i AUX LENT D P ', 'loan_given'), R(' i AUX LENT .*?to D P ', 'loan_given'), R(' i AUX LENT ', 'loan_given'),
  R(' P AUX LENT ', 'loan_taken', 1), R(' LENT (?:# )?from D P ', 'loan_taken', 1),
  R(' LENT D P ', 'loan_given'), R(' LENT .*?to D P ', 'loan_given'), R(' LENT # P ', 'loan_given'), R(' LENT ', 'loan_given'),
  // borrowed
  R(' from D P BOR ', 'loan_taken'), R(' P AUX BOR .*?from [@~]', 'loan_given', 1), R(' P AUX BOR ', 'loan_given'), R(' HE AUX BOR ', 'loan_given'),
  R(' BOR .*?from me ', 'loan_given'), R(' BOR .*?(?:from|off) D P ', 'loan_taken'), R(' BOR D P ', 'loan_taken'), R(' BOR ', 'loan_taken'),
  // owe
  R(' P AUX OWE (?:# )?(?:to )?me ', 'loan_given'), R(' HE AUX OWE ', 'loan_given'), R(' i AUX OWE .*?by D P ', 'loan_given'), R(' OWE (?:# )?by D P ', 'loan_given'),
  R(' i AUX OWE D P ', 'loan_taken'), R(' i AUX OWE .*?to D P ', 'loan_taken'), R(' i AUX OWE ', 'loan_taken'),
  R(' OWE me ', 'loan_given'), R(' P AUX OWE ', 'loan_given'), R(' OWE .*?to D P ', 'loan_taken'), R(' OWE D P ', 'loan_taken'), R(' OWE ', 'loan_taken', 1),
  // the word loan
  R(' P AUX(?:GIVE|SEND) me .*?LOAN ', 'loan_taken'), R(' HE AUX(?:GIVE|SEND) me .*?LOAN ', 'loan_taken'), R(' GIVE me .*?LOAN ', 'loan_taken'),
  R(' PAY .*?LOAN .*?to D P ', 'repayment_out', 1), R(' PAY .*?to D P .*?LOAN ', 'repayment_out', 1), R(' PAY D P .*?LOAN ', 'repayment_out', 1),
  R(' from D P (?:TOOK|GOT|REC) .*?LOAN ', 'loan_taken'), R(' P AUX(?:TOOK|GOT|REC|asked) .*?LOAN ', 'loan_given'), R(' P AUX REC .*?from me ', 'loan_given', 1),
  R(' (?:TOOK|GOT|REC) (?:(?!from)\\S+ )*?LOAN (?:(?!from)\\S+ )*?to D P ', 'loan_given', 1), R(' (?:TOOK|GOT|REC) .*?LOAN .*?from D P ', 'loan_taken'), R(' (?:TOOK|GOT|REC) .*?from D P .*?LOAN ', 'loan_taken'), R(' (?:TOOK|GOT|REC) .*?LOAN ', 'loan_taken'),
  R(' (?:GIVE|SEND) (?:# )?(?:to )?D P .*?LOAN ', 'loan_given'), R(' (?:GIVE|SEND) .*?LOAN .*?to D P ', 'loan_given'), R(' (?:GIVE|SEND) .*?to D P .*?LOAN ', 'loan_given'), R(' (?:GIVE|SEND) .*?LOAN ', 'loan_given'),
];
const LOAN_NOUN_RULES: Rule[] = [R(' LOAN .*?(?:to|for) D P ', 'loan_given'), R(' LOAN .*?from D P ', 'loan_taken'), R(' to D P .*?LOAN ', 'loan_given'), R(' from D P .*?LOAN ', 'loan_taken'), R(' LOAN ', 'loan_taken', 1)];

const SELLERS: ReadonlySet<string> = new Set(['shopkeeper', 'bank']);
const isLoan = (t: EntryType) => t !== 'expense' && t !== 'income';
/** Any person mentioned, known people first. */
function anyPerson(s: Shape, env: IntentEnv): string | undefined {
  const known = /@\d+/.exec(s.text)?.[0];
  if (known) return known;
  for (const m of s.text.matchAll(/(?:~\d+ )*~\d+/g)) if (env.isCapital(m[0]) || env.isRelation(m[0], RELATIONS)) return m[0];
  return undefined;
}

const DOES = '(?:RET|LENT|GIVE|SEND|PAY|OWE)';
const TWO_PEOPLE = [X(` P AUX${DOES} (?:# )?(?:to )?D P `), X(` P AUX${DOES} (?:(?!for|from)\\S+ )*?to D P `)];
const PAYS = '(?:PAY|BUY|SPEND|ORDER)';

export function classify(s: Shape, env: IntentEnv, prev?: Intent): Intent {
  const r = decide(s, env, prev);
  // "Sara said Ali lent me 400": hearsay is never certain
  if (X(' P AUX(?:said|says|told|heard) ').test(s.text) || X(' HE AUX(?:said|says|told) ').test(s.text)) { r.ambiguous = true; r.confidence = Math.min(r.confidence, 0.5); }
  const verb = s.verbs[0] ?? prev?.verb;
  return { ...r, ...(verb ? { verb } : {}) };
}

function decide(s: Shape, env: IntentEnv, prev?: Intent): Intent {
  const { text } = s;
  const has = (re: RegExp) => re.test(text);
  const strongExpense = env.expenseTier >= 2;
  const out = (type: EntryType, ambiguous: boolean | 0 | 1, confidence = 0.95, explicit = true, person?: string): Intent => ({
    type, ambiguous: !!ambiguous || s.negated || (s.modal && !ambiguous) || s.question, confidence: ambiguous || s.negated || s.modal ? Math.min(confidence, 0.5) : confidence, explicit,
    ...(person && isLoan(type) ? { person } : {}),
  });

  const real = (p: string | undefined): p is string => !!p && (p.startsWith('@') || env.isCapital(p) || env.isRelation(p, RELATIONS));
  // somebody else's news, theft, plans told by others
  if (has(/ found /) && !s.verbs.length) return out('income', 1, 0.4);
  if (has(/ (?:stolen|stole|lost|robbed|snatched) /)) return out('expense', 1, 0.4);
  if (!has(/ (?:me|i|my) /)) {
    for (const re of TWO_PEOPLE) {
      const m = re.exec(text);
      if (!m || !real(m[1]) || !real(m[2]) || env.isRelation(m[1], PAYERS)) continue;
      return has(/ (?:RET|SETTLE) /) ? out('repayment_in', 1, 0.4, true, m[1]) : has(/ (?:OWE|LENT) /) ? out('loan_given', 1, 0.4, true, has(/ OWE /) ? m[1] : m[2]) : out('expense', 1, 0.4);
    }
  }
  if (has(/ (?:RET|RECBACK) /) && has(/ (?:deposit|security|ADVANCE) /) && !has(/ i (?:\S+ )?RET /)) return out('income', 1, 0.5);

  if (has(/ REFUND /)) {
    const gave = has(/ i (?:\S+ )?REFUND /) || /^ (?:MODAL )?REFUND (?:the |a |my )?[@~]\d/.test(text) || (has(/ (?:GIVE|PAY|SEND|MADE|made) .*REFUND /) && !has(/ (?:GIVE|PAY|SEND) me /) && has(/ i (?:\S+ )?(?:GIVE|PAY|SEND) | to [@~]| to the |^ (?:GIVE|PAY|SEND|MADE|made) /)) || has(/ REFUND (?:\S+ )*?PAY /);
    return gave && !has(/ REFUND me /) ? out('expense', has(/ REFUND (?:\S+ )*?PAY /), 0.85) : out('income', 0, 0.9);
  }
  if (has(/ SOLD /)) return out('income', 0, 0.9);
  // "I owe Ali 5000 and paid him 2000", "Ali owed me 5000 and gave me 2000"
  if (prev && isLoan(prev.type) && !prev.ambiguous) {
    if (prev.type === 'loan_taken' && has(/ (?:PAY|GIVE|SEND|RET) (?:# )?(?:to )?(?:him|her|them) /)) return { ...out('repayment_out', 0, 0.8), pronoun: true };
    if (prev.type === 'loan_given' && has(/ (?:PAY|GIVE|SEND) (?:# )?(?:to )?me /) && !X(' P AUX(?:PAY|GIVE|SEND) ').test(text)) return { ...out('repayment_in', 1, 0.5), pronoun: true };
    if (prev.type === 'loan_given' && X(' HE AUX(?:PAY|GIVE|SEND) (?:me )?(?:# )').test(text) && !has(/ (?:for|to) /) && env.expenseTier < 0) return { ...out('repayment_in', 1, 0.5), pronoun: true };
  }

  const firstSpend = text.search(/ (?:SPEND|BUY|ORDER) /);
  for (const [re, type, amb] of LOAN_RULES) {
    const m = re.exec(text);
    if (!m) continue;
    const person = s.markerPerson ?? m.slice(1).find((g) => g !== undefined) ?? anyPerson(s, env);
    // "returned the shoes": a shop return, not a repayment, unless someone is named.
    if (/ RET /.test(m[0]) && type === 'repayment_out' && strongExpense && !person) return out(has(/ RECBACK /) ? 'income' : 'expense', 1, 0.4);
    if (/RECBACK/.test(m[0]) && person && !env.isCapital(person) && !env.isRelation(person, RELATIONS) && !person.startsWith('@')) return out('income', 1, 0.5);
    if (type === 'repayment_in' && person && (env.isRelation(person, SERVICE) || env.isRelation(person, SELLERS))) return out('income', 1, 0.5); // change or a refund from a seller
    const conflict = firstSpend >= 0 && m.index !== undefined && env.expenseTier >= 0;
    // "Ali still owes me 3000 after paying back 2000": nobody named, so the loan before it decides.
    const elided = !person && type === 'repayment_out' && prev && /^loan/.test(prev.type) && !has(/ i /);
    if (elided) return { ...out(prev.type === 'loan_given' ? 'repayment_in' : 'repayment_out', prev.type === 'loan_given', 0.8), pronoun: true };
    const part = / (?:OWE|BOR|LENT) /.test(m[0]) && has(/ half | one third | a third /); // "Ali owes me half"
    const r = out(firstSpend >= 0 && firstSpend < m.index ? 'expense' : type, amb || conflict || part, 0.95, true, person);
    if (!person && isLoan(r.type) && prev && isLoan(prev.type) && has(/ (?:OWE|RET) /)) r.pronoun = true; // "Sara returned 1500 but still owes me 500"
    if (!person && isLoan(r.type) && /\b(?:he|she|they|him|her|them)\b/.test(text)) r.pronoun = true;
    if (s.markerPerson && r.person) r.person = s.markerPerson;
    return r;
  }
  if (has(/ (?:PAY|SPEND) .*LOAN /)) return out('expense', 1, 0.4);
  for (const [re, type, amb] of LOAN_NOUN_RULES) {
    const m = re.exec(text);
    if (m) return out(type, amb, 0.85, true, s.markerPerson ?? m[1] ?? anyPerson(s, env));
  }

  if (has(/ RECBACK /)) return has(/ RECBACK .*?from /) ? out('income', 1, 0.5) : { ...out('repayment_in', 1, 0.5), pronoun: has(/ (?:him|her|them) /) };
  // "gift of 5000 from my uncle", "got an advance of 5000 from Ali"
  const giver = X(' (?:gift|eidi|salami|money|present|ADVANCE) .*?from D P ').exec(text)?.[1];
  if (real(giver) && s.verbs.every((v) => /^(?:GOT|REC|TOOK)$/.test(v)) && !env.isRelation(giver, PAYERS)) return out('income', 1, 0.5);

  // giving and taking without the word loan
  const toAccount = X(' P AUX(?:GIVE|SEND|PAY) .*?(?:to|into|in) my (?:bank )?account ').exec(text);
  if (toAccount) return out('income', !(env.isRelation(toAccount[1]!, PAYERS) || env.incomeTier >= 1), 0.85);
  const toMe = X(' P AUX(?:GIVE|SEND) me ').exec(text) ?? X(' P AUX(?:GIVE|SEND) .*?to me ').exec(text);
  if (toMe || has(/ (?:GIVE|SEND) (?:# )?(?:to )?me /)) {
    const payer = toMe?.[1] && env.isRelation(toMe[1], PAYERS);
    return out('income', !(payer || env.incomeTier >= 1), 0.6);
  }
  const tookMe = X(' P AUX TOOK .*?from me ').exec(text);
  if (tookMe) return out('loan_given', 1, 0.5, true, tookMe[1]);
  const took = X(' TOOK (?:\\S+ )?from D P ').exec(text);
  if (took) return out('loan_taken', 1, 0.5, true, took[1]);
  if (has(/ (?:GIVE|SEND) /)) {
    const giving = X(' P AUX(?:GIVE|SEND) ').exec(text);
    if (giving && !has(/ i (?:\S+ )?(?:GIVE|SEND) /)) return env.isRelation(giving[1]!, PAYERS) && !has(/ SEND to /) ? out('income', env.incomeTier < 1, 0.8) : out('expense', 1, 0.4);
    const to = s.markerPerson ?? (X(' (?:GIVE|SEND) (?:# )?(?:to )?D P ').exec(text) ?? X(' (?:GIVE|SEND) .*?to D P ').exec(text))?.[1];
    if (to && env.isRelation(to, SERVICE)) return out('expense', 0, 0.8);
    if (to && !strongExpense && !(env.expenseTier >= 0 && !to.startsWith('@')) && (to.startsWith('@') || env.isCapital(to) || env.isRelation(to, RELATIONS))) return out('loan_given', 1, 0.5, true, to);
    if (to && (to.startsWith('@') || env.isCapital(to) || env.isRelation(to, RELATIONS))) return out('expense', 1, 0.5);
    return out('expense', env.expenseTier < 0 && !has(/ for /), 0.85);
  }

  // income
  if (has(/ (?:GOT|was|been|am) PAY /)) return out('income', 0);
  if (has(/ INC (?:has |have )?PAY /)) return out('income', 0, 0.9);
  const payMe = X(' P AUX PAY me ').exec(text);
  if (payMe) return out('income', !(env.isRelation(payMe[1]!, PAYERS) || env.incomeTier >= 1), 0.8);
  if (has(/ PAY (?:# )?(?:to )?me /)) return out('income', !(env.incomeTier >= 1 || has(/ (?:company|office|boss|employer|customer) /)), 0.8);
  const paySubject = X(' P AUX PAY ').exec(text);
  if (paySubject && env.isRelation(paySubject[1]!, new Set(['client', 'boss', 'employer', 'customer']))) return out('income', 0, 0.9);
  if (paySubject && env.isRelation(paySubject[1]!, new Set(['tenant']))) return out('income', 1, 0.5);
  // "Ali got his salary", "my brother earns 100000": somebody else's income
  const earns = X(' P AUX(?:REC|EARN|GOT|CREDIT) ').exec(text);
  const earner = earns && !/ (?:from|to|with|for|by|of)(?: (?:my|our|the|a))*$/.test(text.slice(0, earns.index)) ? earns : null;
  const otherEarner = (!!earner && real(earner[1]) && !has(/ (?:i|me|we) /)) || (X(' (?:he|she|they) AUX(?:REC|EARN|GOT) ').test(text) && !has(/ i /));
  if (otherEarner) return out(env.incomeTier >= 1 || has(/ (?:EARN|REC) /) ? 'income' : 'expense', 1, 0.4);
  if (has(/ (?:company|office|employer|customer) (?:has |have )?PAY /)) return out('income', 0, 0.8);
  if (has(/ (?:REC|CREDIT|EARN) /) && env.incomeTier >= 1 && !has(/ (?:SPEND|BUY|PAY) /)) return out('income', 0);
  if (has(/ (?:WITHDRAW|withdrawal) /)) return out('expense', 1, 0.4);
  if (has(/ (?:SPEND|BUY|ORDER|DONATE) /) || (has(/ PAY /) && !has(/ PAY by /))) {
    const third = X(` P AUX${PAYS} `).exec(text), mine = text.search(new RegExp(` i (?:\\S+ )?${PAYS} `));
    const theirs = third?.[1] !== undefined && (third[1].startsWith('@') || env.isRelation(third[1], RELATIONS) || (env.isCapital(third[1]) && third.index === 0)
      || (env.isInitial(third[1]) && third.index === 0 && (!third[0].includes(' PAY ') || env.expenseTier >= 0 || has(/ (?:has|have|for) /))));
    const pronounSubject = X(` (?:he|she|they|someone|somebody) AUX${PAYS} `).exec(text);
    const who = theirs ? third!.index : pronounSubject ? pronounSubject.index : -1;
    // "Sara paid 2000 for the gift I bought": my own verb counts only when it comes first or the amount follows it.
    const foreign = who >= 0 && !(mine >= 0 && (mine < who || / #/.test(text.slice(mine))));
    const paidWhom = X(' PAY (?:# )?(?:to )?D P ').exec(text)?.[1];
    const whom = !!paidWhom && env.expenseTier < 1 && (paidWhom.startsWith('@') || (env.isCapital(paidWhom) || env.isRelation(paidWhom, RELATIONS)) && !env.isRelation(paidWhom, SERVICE)) && !has(/ for (?:(?:the|a|my|some) )*(?:~|\w)/);
    return out('expense', foreign || whom, 0.95);
  }
  if (has(/ i (?:\S+ )?CREDIT /)) return out('expense', 1, 0.4); // own money moved into a bank
  if (has(/ DEPOSIT /)) return out(env.incomeTier >= 1 ? 'income' : 'expense', env.incomeTier < 1, 0.8); // own money moved into a bank, unless it is a salary
  if (has(/ EARN /) || has(/ CREDIT /) || has(/ (?:income|profit|won|commission) /) || has(/ MADE # /)) return out('income', 0);
  if (has(/ REC /)) {
    const from = X(' REC .*?from D P ').exec(text)?.[1] ?? X(' from D P .*?REC ').exec(text)?.[1];
    const plain = !!from && env.incomeTier < 0 && !env.isRelation(from, PAYERS) && (from.startsWith('@') || env.isCapital(from) || env.isRelation(from, RELATIONS));
    return out('income', plain, 0.95);
  }
  if (has(/ GOT /)) {
    if (env.incomeTier >= 1 || has(/ GOT .*(?:payment|refund|prize|money from) /)) return out('income', 0, 0.9);
    const giving = X(' GOT .*?from D P ').exec(text)?.[1];
    if (!strongExpense && real(giving) && !env.isRelation(giving, PAYERS)) return out('income', 1, 0.5);
    if (has(/ GOT (?:(?:my|a|the|an|about|around) )*# /)) {
      if (strongExpense && has(/ # (?:worth )?of /)) return out('expense', 0, 0.9);
      if (strongExpense && !has(/ # from /)) return out('expense', 1, 0.5);
      const from = X(' GOT .*?from D P ').exec(text)?.[1];
      return out('income', !!from && !env.isRelation(from, PAYERS), 0.85);
    }
    return out('expense', 0, 0.85);
  }

  // no deciding verb
  // "tax was cut from my salary": income words with money leaving
  if (env.incomeTier >= 1 && has(/ (?:cut|deducted|debited) /)) return out('expense', 1, 0.5);
  if (!s.verbs.length && has(/ (?:due|went up|goes up|increased|rising) /)) return out('expense', 1, 0.5);
  if (env.incomeTier >= 1 && !s.verbs.length && has(/ is # /) && has(/ (?:a|per|every) (?:month|year|week) /)) return out('income', 1, 0.5);
  if (X(' P put ').test(text) && !has(/ i put /)) return out('expense', 1, 0.4);
  if (has(/ (?:i|we) have (?:(?:a|the|about|around|only|still) )*# /)) return out('expense', 1, 0.4); // "I have 5000 in my wallet"
  const anyVerb = s.verbs.length > 0;
  if (env.incomeTier >= 1 && env.expenseTier < 2) return out('income', 0, 0.9, anyVerb);
  if (prev?.explicit && !anyVerb) {
    if (isLoan(prev.type)) {
      const slot = X(' (?:to|from) D P ').exec(text)?.[1];
      const who = s.markerPerson ?? slot ?? anyPerson(s, env) ?? (X('^ P # $').exec(text)?.[1]);
      if (who && !(strongExpense && !who.startsWith('@'))) return out(prev.type, prev.ambiguous, 0.85, true, who);
      if (!who && env.expenseTier < 0) return out(prev.type, 1, 0.5, true);
      if (has(/ # for /)) return out('expense', 1, 0.5); // "lent Ali 1000 for groceries and 500 for petrol"
    } else if (prev.type === 'expense' && real(X(' # to D P ').exec(text)?.[1]) && !strongExpense) { // "gave 500 to the driver and 1000 to Ali"
      const to = X(' # to D P ').exec(text)![1]!;
      if (!env.isRelation(to, SERVICE)) return prev.verb === 'GIVE' || prev.verb === 'SEND' ? out('loan_given', 1, 0.5, true, to) : out('expense', 1, 0.5);
    } else if (real(X(' # from D P ').exec(text)?.[1]) && !env.isRelation(X(' # from D P ').exec(text)![1]!, PAYERS) && !strongExpense) {
      return out('income', 1, 0.5); // "got 5000 from a client and 2000 from Ali"
    } else if (prev.type === 'income' && env.expenseTier < 2) return out('income', env.expenseTier < 0 && !has(/ from /), 0.7);
    else if (prev.type === 'income' && has(/ from /)) return out('income', 0, 0.7);
  }
  if (!anyVerb && strongExpense && has(/ i (?:MODAL )?NOT /)) return out('expense', 1, 0.4);
  if (env.expenseTier >= 0) return out('expense', !anyVerb && !!prev?.explicit && prev.ambiguous && prev.type === 'expense' && env.expenseTier < 1, anyVerb ? 0.9 : 0.8, anyVerb || (prev?.explicit ?? false));
  const bare = !has(/ (?:on|for|CHARGE|ATE|FILL|FIX|fee|bill|tip|cost) /);
  const inherited = prev?.explicit && prev.type === 'expense' && !has(/^ [@~]\d+ # $/);
  // A statement about somebody or something ("my budget is", "Ali 500") is not a purchase just because it has a number.
  const statement = !anyVerb && has(/ (?:i|he|she|they|we|you|@\d+|is|are|asked) /);
  return out('expense', (bare && !inherited && !s.text.match(/~\d+/)) || (statement && !inherited), bare ? 0.5 : 0.75, anyVerb);
}

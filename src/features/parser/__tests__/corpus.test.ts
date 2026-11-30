import { DEFAULT_CATEGORIES, parse } from '@/features/parser';
import type { Flag, ParsedEntry, ParserContext, PersonRef } from '@/types/parser';
import corpus from './corpus.json';

interface Expected { type: string; amountMinor: number | null; currency: string; categoryId: string | null; person: string | null; date: string; flags?: Flag[] }
type Field = 'type' | 'amount' | 'currency' | 'category' | 'person' | 'date';
/** `allowFlagged`: these fields also pass when they are wrong but flagged (exam labels). `ctx` picks another fixed context. */
interface Case { text: string; group: string; ctx?: string; allowFlagged?: Field[]; entries: Expected[]; unparsed?: string[]; expectUnparsed?: boolean }
interface Ctx { today: string; baseCurrency: string; people: PersonRef[] }
const cases = corpus.cases as Case[];
const full = (c: Ctx): ParserContext => ({ ...c, categories: DEFAULT_CATEGORIES, learned: [], amountStats: {} });
const contexts: Record<string, ParserContext> = Object.fromEntries(Object.entries(corpus.contexts as Record<string, Ctx>).map(([k, v]) => [k, full(v)]));
const base = full(corpus.context as Ctx);
const key = (e: Expected) => [e.type, e.amountMinor, e.currency, e.categoryId ?? '-', e.person ?? '-', e.date].join(' ');
const seen = (e: ParsedEntry): Expected => ({
  type: e.type, amountMinor: e.amountMinor, currency: e.currency, categoryId: e.categoryId ?? null,
  person: e.personId ?? (e.newPersonName ? `new:${e.newPersonName}` : null), date: e.date,
});
const FIELD_FLAGS: Record<Field, readonly Flag[]> = {
  type: ['AMBIGUOUS_INTENT'], amount: ['MISSING_AMOUNT', 'AMBIGUOUS_AMOUNT', 'UNUSUAL_AMOUNT'], currency: ['ASSUMED_CURRENCY'],
  category: ['UNKNOWN_CATEGORY', 'AMBIGUOUS_CATEGORY'], person: ['UNKNOWN_PERSON', 'MISSING_PERSON', 'FUZZY_PERSON'], date: ['AMBIGUOUS_DATE', 'FUTURE_DATE'],
};
const entryOk = (e: ParsedEntry | undefined, w: Expected | undefined, allow: readonly Field[]): boolean => {
  if (!e || !w) return false;
  const g = seen(e), same = (a: string | number | null, b: string | number | null, f: Field) => a === b || (allow.includes(f) && e.flags.some((x) => FIELD_FLAGS[f].includes(x)));
  return same(g.type, w.type, 'type') && same(g.amountMinor, w.amountMinor, 'amount') && same(g.currency, w.currency, 'currency')
    && same(g.categoryId, w.categoryId, 'category') && same(g.person, w.person, 'person') && same(g.date, w.date, 'date');
};

test('corpus is large enough and has no duplicates', () => {
  expect(cases.length).toBeGreaterThanOrEqual(320);
  expect(new Set(cases.map((c) => c.text)).size).toBe(cases.length);
});

test('corpus accuracy is at least 98% at entry level', () => {
  let total = 0, right = 0, flagTotal = 0, flagRight = 0, examTotal = 0, examRight = 0;
  const failures: string[] = [];
  for (const c of cases) {
    const r = parse(c.text, c.ctx ? contexts[c.ctx]! : base), want = c.entries;
    // An extra entry is as wrong as a missing one.
    const n = Math.max(r.entries.length, want.length), ok = Array.from({ length: n }, (_, i) => entryOk(r.entries[i], want[i], c.allowFlagged ?? [])).filter(Boolean).length;
    total += n; right += ok;
    if (c.ctx) { examTotal += n; examRight += ok; }
    if (ok < n) failures.push(`[${c.group}] "${c.text}"\n    want ${want.map(key).join(' | ') || '(none)'}\n    got  ${r.entries.map((e) => `${key(seen(e))} {${e.flags.join()}}`).join(' | ') || '(none)'}${r.unparsed.length ? ` + unparsed ${JSON.stringify(r.unparsed.map((u) => u.text))}` : ''}`);
    c.entries.forEach((e, i) => {
      if (!e.flags) return;
      flagTotal++;
      const have = [...(r.entries[i]?.flags ?? [])].sort().join(), need = [...e.flags].sort().join();
      if (have === need) flagRight++; else failures.push(`[flags] "${c.text}" #${i} want [${need}] got [${have}]`);
    });
    for (const u of c.unparsed ?? []) {
      flagTotal++;
      if (r.unparsed.some((x) => x.text === u)) flagRight++; else failures.push(`[unparsed] "${c.text}" want "${u}" got ${JSON.stringify(r.unparsed.map((x) => x.text))}`);
    }
    if (c.expectUnparsed !== undefined) {
      flagTotal++;
      if (c.expectUnparsed === r.unparsed.length > 0) flagRight++; else failures.push(`[expectUnparsed] "${c.text}" want ${c.expectUnparsed} got ${JSON.stringify(r.unparsed.map((x) => x.text))}`);
    }
  }
  const pct = (a: number, b: number) => ((100 * a) / b).toFixed(2);
  process.stdout.write(`\ncorpus: ${cases.length} sentences, entries ${right}/${total} = ${pct(right, total)}% (retired exam ${examRight}/${examTotal}), flags/unparsed ${flagRight}/${flagTotal} = ${pct(flagRight, flagTotal)}%\n${failures.join('\n')}${failures.length ? '\n' : ''}`);
  expect(right / total).toBeGreaterThanOrEqual(0.98);
  expect(flagRight / flagTotal).toBeGreaterThanOrEqual(0.98);
});

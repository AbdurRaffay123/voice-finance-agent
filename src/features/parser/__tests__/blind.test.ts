import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ParsedEntry, ParseResult } from '@/types/parser';
import { scoreBlind, type BlindItem, type BlindRow } from './blindScore';

// Prints aggregates only. Never log a sentence, an id or an expected value here, and never tune the parser to the result.
const FILE = resolve(__dirname, '../../../../.cache/blind/blind.json');
const line = (s: string) => process.stdout.write(`${s}\n`);
const pct = (a: number, b: number) => (b ? `${a}/${b} = ${((100 * a) / b).toFixed(1)}%` : 'none');

const row = (o: Partial<BlindRow> = {}): BlindRow => ({ type: 'expense', amountMinor: 50000, currency: 'PKR', categoryName: 'Food', personName: null, date: '2026-12-02', ...o });
const entry = (o: Partial<ParsedEntry> = {}): ParsedEntry => ({
  type: 'expense', amountMinor: 50000, currency: 'PKR', categoryId: 'cat-food', date: '2026-12-02', sourceSpan: [0, 1],
  confidence: { type: 1, amount: 1, category: 1, person: 1, date: 1 }, flags: [], ...o,
});
const score = (expected: BlindRow[], entries: ParsedEntry[], allowFlagged: string[] = []) => {
  const item: BlindItem = { id: 'x', family: 'f', text: 't', expected, expectUnparsed: false, allowFlagged };
  return scoreBlind([item], (): ParseResult => ({ parserVersion: '', entries, unparsed: [] }));
};
describe('scorer', () => {
  test('a right entry is exact', () => expect(score([row()], [entry()])).toMatchObject({ exact: 1, exactStrict: 1, sentenceExact: 1, segmented: 1, silentAmount: 0, silentAny: 0 }));
  test('an unflagged wrong amount is silent', () => expect(score([row()], [entry({ amountMinor: 5 })])).toMatchObject({ exact: 0, silentAmount: 1, silentAmountAligned: 1, silentAny: 1 }));
  test('a flagged wrong amount is never silent, and passes only when allowed', () => {
    const e = entry({ amountMinor: 5, flags: ['AMBIGUOUS_AMOUNT'] });
    expect(score([row()], [e])).toMatchObject({ exact: 0, silentAmount: 0, silentAny: 0 });
    expect(score([row()], [e], ['amount'])).toMatchObject({ exact: 1, exactStrict: 0, flaggedExact: 1 });
  });
  test('a flag on another field does not excuse a wrong one', () => expect(score([row()], [entry({ amountMinor: 5, flags: ['UNKNOWN_CATEGORY'] })], ['amount', 'category'])).toMatchObject({ exact: 0, silentAmount: 1 }));
  test('missing and invented entries fail', () => {
    expect(score([row(), row()], [entry()])).toMatchObject({ exact: 1, compared: 2, missing: 1, segmented: 0, sentenceExact: 0 });
    expect(score([row()], [entry(), entry()])).toMatchObject({ exact: 1, compared: 2, extra: 1, silentAmount: 1, silentExtra: 1 });
    expect(score([], [])).toMatchObject({ compared: 0, segmented: 1, sentenceExact: 1 });
  });
  test('people: known by id, new by name, not graded on a plain expense', () => {
    const loan = (p: string) => row({ type: 'loan_given', categoryName: null, personName: p }), e = (o: Partial<ParsedEntry>) => entry({ type: 'loan_given', categoryId: undefined, ...o });
    expect(score([loan('Ali')], [e({ personId: 'p-Ali' })]).exact).toBe(1);
    expect(score([loan('Ali')], [e({ newPersonName: 'Ali', flags: ['UNKNOWN_PERSON'] })]).exact).toBe(0);
    expect(score([loan('Zed')], [e({ newPersonName: 'Zed', flags: ['UNKNOWN_PERSON'] })]).exact).toBe(1);
    expect(score([row()], [entry({ personId: 'p-Ali' })]).exact).toBe(1);
    expect(score([row({ personName: 'Ali' })], [entry()])).toMatchObject({ exact: 0, silentAny: 1 });
    expect(score([row({ personName: 'Ali' })], [entry({ flags: ['AMBIGUOUS_INTENT'] })])).toMatchObject({ exact: 1, silentAny: 0 });
  });
});

const have = existsSync(FILE);
if (!have) line(`[BLIND_SKIPPED] ${FILE} is not there (it is gitignored); the blind exam was not run.`);
(have ? test : test.skip)(have ? 'blind exam' : 'blind exam [BLIND_SKIPPED: .cache/blind/blind.json is missing]', () => {
  const items = JSON.parse(readFileSync(FILE, 'utf8')) as BlindItem[], r = scoreBlind(items);
  const table = (m: Map<string, [number, number]>) => [...m].map(([k, v]) => `  ${k}: ${pct(...v)}`).join('\n');
  line(`BLIND ${r.sentences} sentences, ${r.expectedEntries} expected entries, ${r.gotEntries} produced, ${r.threw} parser errors, ${r.unknownLabels} category labels outside the defaults
exact entries (allowed flags count): ${pct(r.exact, r.compared)}; value right in every field: ${pct(r.exactStrict, r.compared)}
whole sentence exact: ${pct(r.sentenceExact, r.sentences)}
segmentation (entry count right): ${pct(r.segmented, r.sentences)}; missing entries ${r.missing}, invented entries ${r.extra}
fields, flag rule applied:\n${table(r.fields)}\nfields, value only:\n${table(r.strict)}
silent wrong amount: ${r.silentAmount} (${r.silentAmountAligned} in sentences with the right entry count, ${r.silentExtra} invented entries)
silent wrong any field: ${r.silentAny} entries (${r.silentAnyAligned} with the right entry count); by field ${JSON.stringify(Object.fromEntries(r.silentBy))}
flag rate: ${pct(r.flaggedEntries, r.gotEntries)}; exact entries that carry a flag: ${pct(r.flaggedExact, r.exact)}
unparsed chunk present when expected: ${pct(r.unparsedFound, r.unparsedWanted)}; sentences with an unexpected one: ${r.unparsedExtra}
by type:\n${table(r.types)}\nby family:\n${table(r.families)}`);
  expect(r.sentences).toBeGreaterThan(0);
  expect(r.threw).toBe(0);
});

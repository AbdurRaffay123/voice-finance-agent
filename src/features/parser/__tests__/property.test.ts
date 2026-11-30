import { parse } from '@/features/parser';
import type { ParseResult, ParserContext } from '@/types/parser';
import { normalizeNumber } from '../numbers';
import { tokenize } from '../tokenize';
import attack from './attack.json';
import corpus from './corpus.json';
import { CTX, rng } from './helpers';

const WORDS = `spent paid bought lent borrowed returned owe owes gave got received sold earned Ali Sara Bilaal Rashid me I he him my from to for on at and then also plus , . ! ? back
 groceries petrol rent lunch electricity bill salary client tailor 500 1,500 2.5k Rs. $12.50 rupees dollars cents lakh thousand hundred fifty two a half couple of few no wait sorry actually not
 yesterday Monday last 2nd December 31/12/2026 5 pm kg shirts each um like loan 0 99999999999999999999 - / % " ' ( ) \n 😀 دوست é`.split(/ +/);
const JUNK = 'abc XYZ0123456789.,!?$€-/\'"\n\t ()%:;\u0000‍😀é漢ا';
const meaningful = (text: string, r: ParseResult): string[] => {
  const spans = [...r.entries.map((e) => e.sourceSpan), ...r.unparsed.map((u) => u.span)];
  const skip = /^(?:um|umm|uh|uhh|uhm|hmm|hm|mm|ah|ahh|er|erm|okay|ok|so|well|yeah|yes|yep|alright|and|then|also|plus|but)$/;
  return tokenize(text).filter((t) => t.kind !== 'punct' && t.kind !== 'sym' && !skip.test(t.lower) && !spans.some(([a, b]) => t.start >= a && t.end <= b)).map((t) => t.text);
};
function invariants(text: string, ctx: ParserContext): ParseResult {
  const r = parse(text, ctx);
  const spans = [...r.entries.map((e) => e.sourceSpan), ...r.unparsed.map((u) => u.span)].sort((a, b) => a[0] - b[0]);
  spans.forEach(([a, b], i) => {
    if (!(a >= 0 && a < b && b <= text.length) || (i > 0 && a < spans[i - 1]![1])) throw new Error(`[TEST_SPAN] ${JSON.stringify(text)} ${JSON.stringify(spans)}`);
  });
  const lost = meaningful(text, r);
  if (lost.length) throw new Error(`[TEST_LOST_WORDS] ${JSON.stringify(text)} lost ${lost.join()}`);
  for (const u of r.unparsed) expect(u.text).toBe(text.slice(u.span[0], u.span[1]));
  for (const e of r.entries) {
    expect(e.amountMinor === null || (Number.isSafeInteger(e.amountMinor) && e.amountMinor > 0)).toBe(true);
    expect(e.flags.includes('MISSING_AMOUNT')).toBe(e.amountMinor === null);
    expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(e.flags.includes('FUTURE_DATE')).toBe(e.date > ctx.today);
    expect(e.currency).toMatch(/^[A-Z]{3}$/);
    const loan = e.type !== 'expense' && e.type !== 'income';
    expect(e.flags.includes('MISSING_PERSON')).toBe(loan && !e.personId && !e.newPersonName);
    expect(e.flags.includes('UNKNOWN_PERSON')).toBe(!!e.newPersonName);
    expect(e.flags.includes('UNKNOWN_CATEGORY')).toBe(!loan && !e.categoryId);
    expect(Object.values(e.confidence).every((c) => c >= 0 && c <= 1)).toBe(true);
  }
  return r;
}

test('random word salad keeps every invariant', () => {
  const next = rng(20261118);
  for (let n = 0; n < 3000; n++) {
    const text = Array.from({ length: 1 + Math.floor(next() * 22) }, () => WORDS[Math.floor(next() * WORDS.length)]!).join(next() < 0.1 ? '' : ' ');
    invariants(text, CTX);
  }
});
test('random characters never throw', () => {
  const next = rng(7);
  for (let n = 0; n < 2000; n++) invariants(Array.from({ length: Math.floor(next() * 60) }, () => JUNK[Math.floor(next() * JUNK.length)]!).join(''), CTX);
});
test('corpus sentences keep every invariant, alone and joined', () => {
  const texts = [...corpus.cases, ...attack.cases].map((c) => c.text);
  for (const t of texts) invariants(t, CTX);
  for (let i = 0; i + 4 < texts.length; i += 4) invariants(texts.slice(i, i + 4).join(' '), CTX);
});
test('same input gives the same output and nothing is mutated', () => {
  const frozen = JSON.stringify(CTX);
  for (const c of corpus.cases) expect(parse(c.text, CTX)).toEqual(parse(c.text, CTX));
  expect(JSON.stringify(CTX)).toBe(frozen);
});
test('learned terms never change amounts, spans or the number of entries', () => {
  const learned = ['groceries', 'lunch', 'tailor', 'five hundred', '500', 'fuel', 'taxi', 'no wait', 'haircut'].map((term) => ({ term, kind: 'category' as const, targetId: 'cat-business' }))
    .concat([{ term: 'shopkeeper', kind: 'category', targetId: 'cat-business' }]);
  const people = [{ term: 'rashid', kind: 'person' as const, targetId: 'p-ali' }, { term: 'lunch', kind: 'person' as const, targetId: 'p-ali' }];
  const shape = (r: ParseResult) => r.entries.map((e) => [e.amountMinor, e.currency, ...e.sourceSpan]);
  for (const c of [...corpus.cases, ...attack.cases]) expect(shape(parse(c.text, { ...CTX, learned: [...learned, ...people] }))).toEqual(shape(parse(c.text, CTX)));
});
test('a filler that sounds like a correction never removes another item', () => {
  const items = ['lunch', 'tea', 'petrol', 'medicine', 'shoes', 'milk'];
  for (const a of items) for (const b of items) for (const m of ['wait', 'sorry', 'no', 'no wait', 'actually', 'oops', 'I mean', 'scratch that']) for (const sep of [', ', '. ']) {
    if (a === b) continue;
    const text = `${a} 500${sep}${m}, ${b} 700`, r = parse(text, CTX);
    expect([text, r.entries.map((e) => e.amountMinor), r.entries.some((e) => e.flags.includes('AMBIGUOUS_AMOUNT'))]).toEqual([text, [50_000, 70_000], true]);
  }
  for (const a of items) for (const m of ['wait', 'sorry', 'no', 'no wait', 'actually', 'oops', 'I mean', 'scratch that']) {
    for (const text of [`${a} 500, ${m}, 700`, `${a} 500. ${m}, ${a} 700`]) expect([text, parse(text, CTX).entries.map((e) => e.amountMinor)]).toEqual([text, [70_000]]);
  }
});
test('a long transcript stays fast', () => {
  const text = corpus.cases.map((c) => c.text).join(' ').slice(0, 20_000);
  const t0 = process.hrtime.bigint();
  expect(parse(text, CTX).entries.length).toBeGreaterThan(200);
  expect(Number(process.hrtime.bigint() - t0) / 1e6).toBeLessThan(20_000);
});

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const below1000 = (n: number, and: boolean): string => {
  const h = Math.floor(n / 100), r = n % 100, rest = r < 20 ? ONES[r]! : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ''}`;
  return [h ? `${ONES[h]} hundred` : '', h && r && and ? 'and' : '', rest].filter(Boolean).join(' ');
};
const spell = (n: number, and: boolean) => [n >= 1000 ? `${below1000(Math.floor(n / 1000), and)} thousand` : '', below1000(n % 1000, and)].filter(Boolean).join(' ');
test('numbers 1..999999 survive words, digits and grouping', () => {
  const next = rng(42), sample = [...Array.from({ length: 2000 }, (_, i) => i + 1), ...Array.from({ length: 3000 }, () => 1 + Math.floor(next() * 999_999)), 999_999];
  for (const n of sample) {
    const forms = [spell(n, false), spell(n, true), String(n), n.toLocaleString('en-US'), n.toLocaleString('en-IN')];
    expect([n, ...forms.map((f) => normalizeNumber(tokenize(f)))]).toEqual([n, ...forms.map(() => String(n))]);
  }
});

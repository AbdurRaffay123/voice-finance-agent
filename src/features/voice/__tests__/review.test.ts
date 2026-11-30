import { DEFAULT_CATEGORIES, parse } from '@/features/parser';
import type { ParserContext, PersonRef } from '@/types/parser';
import {
  acceptCard, addManual, applyParse, blockedText, blockers, buildSave, categoryTerm, chunkToEntry, choosePerson, confirmPerson, duplicateKeys, editCard, EMPTY_REVIEW, innerDuplicates,
  keepDuplicate, lessons, manualCard, packDraft, padText, removeCard, resolve, restoreCard, sameNumber, setChunk, setDeleted, shownCards, spanMapper, toggleForget, unpackDraft, type Look, type Review,
} from '../review';

const PEOPLE: PersonRef[] = [{ id: 'p-ali', name: 'Ali', aliases: [] }, { id: 'p-bilal', name: 'Bilal', aliases: ['Billu'] }];
const CTX: ParserContext = { today: '2026-11-18', baseCurrency: 'PKR', categories: DEFAULT_CATEGORIES, learned: [], amountStats: {}, people: PEOPLE };
const LOOK: Look = { categories: new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c])), people: new Map(PEOPLE.map((p) => [p.id, p])) };
const id = (name: string) => DEFAULT_CATEGORIES.find((c) => c.name === name)!.id;
let n = 0;
const makeId = () => `id${++n}`;
const go = (r: Review, text: string, photos: string[] = []) => applyParse(r, text, parse(text, CTX), makeId, (c) => photos.includes(c));
const start = (text: string) => go(EMPTY_REVIEW, text);
const live = (r: Review) => r.cards.filter((c) => !c.deleted);
const value = (r: Review, at: number) => resolve(live(r)[at]!, LOOK).values;

describe('re-parsing keeps the user\'s work', () => {
  const T = 'I spent 500 on lunch. I spent 2000 on fuel. I spent 300 on groceries.';
  test('cards keep their id, and edits on one card survive an edit of another sentence', () => {
    let r = start(T);
    expect(live(r).map((c) => resolve(c, LOOK).values.amountMinor)).toEqual([50000, 200000, 30000]);
    const ids = live(r).map((c) => c.id);
    r = editCard(r, ids[1]!, { note: 'Shell', categoryId: id('Transport') });
    r = go(r, T.replace('500 on lunch', '650 on a nice lunch'));
    expect(live(r).map((c) => c.id)).toEqual(ids);
    expect(value(r, 0).amountMinor).toBe(65000);
    expect(value(r, 1)).toMatchObject({ amountMinor: 200000, note: 'Shell', categoryId: id('Transport') });
    expect(live(r)[1]!.conflicts).toEqual([]);
  });
  test('an untouched field follows the text; a touched one stays and is marked when the text disagrees', () => {
    let r = start(T);
    const c = live(r)[0]!;
    r = editCard(r, c.id, { amountMinor: 55000 });
    r = go(r, T.replace('500 on lunch', '900 on fuel'));
    expect(value(r, 0)).toMatchObject({ amountMinor: 55000, categoryId: id('Fuel') });
    expect(resolve(live(r)[0]!, LOOK).unsure.amountMinor).toContain('text now says');
    r = editCard(r, c.id, { amountMinor: 90000 });
    expect(resolve(live(r)[0]!, LOOK).unsure.amountMinor).toBeUndefined();
  });
  test('typing through half-finished words does not lose an edited card or make a second one', () => {
    let r = start(T);
    const c = live(r)[1]!;
    r = editCard(r, c.id, { note: 'Shell' });
    r = go(r, 'I spent 500 on lunch. I spent 300 on groceries.');
    expect(live(r).find((x) => x.id === c.id)).toMatchObject({ stray: true });
    expect(shownCards(r, LOOK).check.map((s) => s.card.id)).toContain(c.id);
    r = go(r, T);
    expect(live(r)).toHaveLength(3);
    expect(live(r).find((x) => x.id === c.id)).toMatchObject({ stray: false, edits: { note: 'Shell' } });
  });
  test('untouched cards go with their words; cards with photos stay', () => {
    const r = start(T), short = 'I spent 500 on lunch. I spent 300 on groceries.';
    expect(live(go(r, short))).toHaveLength(2);
    const fuel = live(r)[1]!.id;
    expect(live(go(r, short, [fuel])).map((c) => c.id)).toContain(fuel);
  });
  test('a deleted entry stays deleted, manual cards always stay', () => {
    let r = start(T);
    const lunch = live(r)[0]!.id;
    r = addManual(setDeleted(r, lunch, true), manualCard('m1', CTX.today, 'PKR'));
    r = go(r, `${T} I spent 50 on tea.`);
    expect(live(r).map((c) => c.id)).not.toContain(lunch);
    expect(live(r).map((c) => c.id)).toContain('m1');
    expect(live(r)).toHaveLength(4);
  });
  test('empty text and text inserted in front', () => {
    let r = start(T);
    const ids = live(r).map((c) => c.id);
    r = go(r, `I spent 70 on tea. ${T}`);
    expect(live(r).slice(1).map((c) => c.id)).toEqual(ids);
    expect(live(go(r, ''))).toHaveLength(0);
  });
  test('spanMapper', () => {
    const f = spanMapper('abc def ghi', 'abc XXXX ghi');
    expect([f([0, 3]), f([4, 7]), f([8, 11])]).toEqual([[0, 3], [4, 8], [9, 12]]);
    expect(spanMapper('aa', 'aa')([0, 2])).toEqual([0, 2]);
  });
  test('random edits never crash, never repeat an id and never lose an edited card', () => {
    let seed = 7;
    const rnd = (k: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k; };
    let r = start(T);
    const kept = live(r)[2]!.id;
    r = editCard(r, kept, { note: 'mine' });
    let text = T;
    for (let i = 0; i < 300; i++) {
      const at = rnd(text.length + 1), cut = rnd(8), add = ['', 'and 200 for tea ', '5', '. ', 'lent Ali 100 '][rnd(5)]!;
      text = (text.slice(0, at) + add + text.slice(Math.min(text.length, at + cut))).slice(0, 400);
      r = go(r, text);
      expect(new Set(r.cards.map((c) => c.id)).size).toBe(r.cards.length);
      expect(r.cards.find((c) => c.id === kept)?.edits.note).toBe('mine');
      for (const c of r.cards) if (c.span) expect(c.span[0]).toBeLessThanOrEqual(c.span[1]);
    }
  });
});

describe('what blocks saving', () => {
  test('missing amount, then saved amount', () => {
    let r = start('I bought medicine.');
    expect(resolve(live(r)[0]!, LOOK).missing).toEqual(['amount']);
    expect(blockedText(blockers(r, LOOK))).toBe('To save: complete 1 entry.');
    r = editCard(r, live(r)[0]!.id, { amountMinor: 100 });
    expect(blockedText(blockers(r, LOOK))).toBeNull();
  });
  test('a new person needs a yes; one yes counts for every card with that name', () => {
    let r = start('I lent Hamza 500. I borrowed 200 from Hamza.');
    expect(live(r).map((c) => resolve(c, LOOK).missing)).toEqual([['confirmPerson'], ['confirmPerson']]);
    r = confirmPerson(r, 'hamza');
    expect(blockedText(blockers(r, LOOK))).toBeNull();
    expect(resolve(live(r)[0]!, LOOK).unsure.person).toBeUndefined();
    r = go(r, 'I lent Hamza 700. I borrowed 200 from Hamza.');
    expect(blockedText(blockers(r, LOOK))).toBeNull();
  });
  test('a loan without a person, and a removed person, are missing', () => {
    let r = editCard(start('I spent 500 on lunch'), '', {});
    r = editCard(r, live(r)[0]!.id, { type: 'loan_given' });
    expect(resolve(live(r)[0]!, LOOK)).toMatchObject({ missing: ['person'], values: { categoryId: null } });
    r = editCard(r, live(r)[0]!.id, { person: { kind: 'existing', id: 'gone' } });
    expect(resolve(live(r)[0]!, LOOK).missing).toEqual(['person']);
    r = editCard(r, live(r)[0]!.id, { type: 'expense' });
    expect(resolve(live(r)[0]!, LOOK)).toMatchObject({ missing: [], values: { person: null, categoryId: id('Food') } });
  });
  test('unparsed parts must be answered: dismissed, or made an entry that needs type and amount', () => {
    let r = start('The weather was very nice. I spent 500 on lunch.');
    expect(r.chunks).toHaveLength(1);
    expect(blockedText(blockers(r, LOOK))).toContain('1 part');
    expect(blockedText(blockers(setChunk(r, 0, 'dismissed'), LOOK))).toBeNull();
    r = chunkToEntry(r, 0, 'c1', CTX.today, 'PKR');
    expect(resolve(r.cards.find((c) => c.id === 'c1')!, LOOK).missing).toEqual(['type', 'amount']);
    expect(r.cards.find((c) => c.id === 'c1')!.base.note).toContain('weather');
    const back = removeCard(r, 'c1');
    expect(back.chunks[0]!.state).toBe('open');
    expect(restoreCard(back, 'c1').chunks[0]!.state).toBe('entry');
    // the answer stands through a re-parse elsewhere, but not when the words change
    const d = setChunk(start('The weather was very nice. I spent 500 on lunch.'), 0, 'dismissed');
    expect(go(d, 'The weather was very nice. I spent 600 on lunch.').chunks[0]!.state).toBe('dismissed');
    expect(go(d, 'The weather was extremely nice. I spent 500 on lunch.').chunks[0]!.state).toBe('open');
  });
  test('a part that was made an entry and then becomes readable gives one card, not two', () => {
    let r = start('The weather was very nice. I spent 500 on lunch.');
    r = editCard(chunkToEntry(r, 0, 'c1', CTX.today, 'PKR'), 'c1', { amountMinor: 70000 });
    r = go(r, 'I spent 700 on a nice taxi. I spent 500 on lunch.');
    expect(live(r)).toHaveLength(2);
    expect(value(r, 0)).toMatchObject({ amountMinor: 70000, type: 'expense', categoryId: id('Transport') });
  });
  test('nothing at all', () => { expect(blockedText(blockers(EMPTY_REVIEW, LOOK))).toBe('Add at least one entry to save.'); });
});

describe('amber', () => {
  test('flags and low confidence show reasons, sorted to the top; "Looks right" clears them and keeps values', () => {
    let r = start('I spent 300 on lunch. I bought a zorp for 900.');
    const { check, ready } = shownCards(r, LOOK);
    expect(check).toHaveLength(1); expect(ready).toHaveLength(1);
    expect(check[0]!.resolved.unsure.categoryId).toBe('No category yet');
    r = acceptCard(r, check[0]!.card.id, LOOK);
    expect(shownCards(r, LOOK).check).toHaveLength(0);
    expect(value(r, 1)).toMatchObject({ amountMinor: 90000, categoryId: null });
    expect(lessons(live(r)[1]!, r.transcript, LOOK)).toEqual([]);
  });
  test('a category of the other kind is never kept after the type changes', () => {
    let r = start('I spent 500 on lunch');
    r = editCard(r, live(r)[0]!.id, { type: 'income' });
    expect(resolve(live(r)[0]!, LOOK)).toMatchObject({ values: { categoryId: null }, unsure: { categoryId: 'No category yet' } });
  });
});

describe('learned words', () => {
  test('a changed category teaches the word that was said, unless the user says no', () => {
    let r = start('I paid 500 to the zorper');
    const c = live(r)[0]!.id;
    r = editCard(r, c, { categoryId: id('Clothing') });
    expect(lessons(live(r)[0]!, r.transcript, LOOK)).toEqual([{ term: 'zorper', kind: 'category', targetName: 'Clothing', target: { id: id('Clothing') } }]);
    expect(buildSave('b', r, LOOK, makeId).learned).toMatchObject([{ term: 'zorper', kind: 'category', targetId: id('Clothing') }]);
    expect(buildSave('b', toggleForget(r, c, 'zorper'), LOOK, makeId).learned).toEqual([]);
    expect(buildSave('b', toggleForget(toggleForget(r, c, 'zorper'), c, 'zorper'), LOOK, makeId).learned).toHaveLength(1);
  });
  test('the learned word works in the parser next time', () => {
    let r = start('I paid 500 to the zorper');
    r = editCard(r, live(r)[0]!.id, { categoryId: id('Clothing') });
    const [l] = buildSave('b', r, LOOK, makeId).learned;
    expect(parse('zorper 900', { ...CTX, learned: [{ term: l!.term, kind: l!.kind, targetId: l!.targetId }] }).entries[0]!.categoryId).toBe(id('Clothing'));
  });
  test('a misheard name teaches the person; every card with that name follows', () => {
    let r = start('I lent Hamza 500. I borrowed 200 from Hamza.');
    r = choosePerson(r, live(r)[0]!.id, { kind: 'existing', id: 'p-bilal' }, LOOK);
    expect(live(r).map((c) => resolve(c, LOOK).personName)).toEqual(['Bilal', 'Bilal']);
    expect(buildSave('b', r, LOOK, makeId).learned).toMatchObject([{ term: 'hamza', kind: 'person', targetId: 'p-bilal' }]);
    const two = choosePerson(start('I lent Hamza 500.'), '', { kind: 'existing', id: 'x' }, LOOK);
    expect(live(two)[0]!.edits).toEqual({});
  });
  test('no lesson from names, numbers or long descriptions', () => {
    expect(categoryTerm('gave to Ali for 500', 'Ali 500', LOOK)).toBeNull();
    expect(categoryTerm('big red wooden garden table', 'big red wooden garden table', LOOK)).toBeNull();
    expect(categoryTerm('my tailor’s bill', 'tailor', LOOK)).toBe('tailor');
  });
});

describe('saving', () => {
  test('one write: entries in spoken order, one new person, nothing deleted', () => {
    let r = start('I lent Hamza 500. I spent 900 on fuel yesterday. I borrowed 200 from Hamza.');
    r = setDeleted(confirmPerson(r, 'Hamza'), live(r)[1]!.id, true);
    r = editCard(addManual(r, manualCard('m', CTX.today, 'USD', '  ')), 'm', { type: 'income', amountMinor: 4500, sourceName: ' Client ' });
    const s = buildSave('b1', r, LOOK, makeId);
    expect(s.people).toHaveLength(1);
    expect(s.people[0]).toMatchObject({ name: 'Hamza' });
    expect(s.entries.map((e) => [e.tx.type, e.tx.amountMinor, e.tx.personId === s.people[0]!.id])).toEqual([['loan_given', 50000, true], ['loan_taken', 20000, true], ['income', 4500, false]]);
    expect(s.entries[2]!.tx).toMatchObject({ currency: 'USD', note: null, sourceName: 'Client', batchId: 'b1', origin: 'voice' });
    expect(s.entries.every((e) => e.draftEntryId === e.tx.id)).toBe(true);
  });
  test('unfinished reviews throw instead of saving', () => {
    expect(() => buildSave('b', start('I bought medicine.'), LOOK, makeId)).toThrow('[REVIEW_INCOMPLETE]');
    expect(() => buildSave('b', EMPTY_REVIEW, LOOK, makeId)).toThrow('[REVIEW_INCOMPLETE]');
  });
  test('a name that exists by now uses that person', () => {
    const r = start('I lent Hamza 500.'), look: Look = { ...LOOK, people: new Map([...LOOK.people, ['p-h', { id: 'p-h', name: 'hamza', aliases: [] }]]) };
    expect(buildSave('b', r, look, makeId)).toMatchObject({ people: [], entries: [{ tx: { personId: 'p-h' } }] });
  });
});

describe('duplicates', () => {
  test('repeats inside one recording are found until answered', () => {
    let r = start('I spent 500 on lunch. I spent 500 on lunch.');
    const [a, b] = live(r);
    expect([...innerDuplicates(r, LOOK)]).toEqual([b!.id]);
    r = keepDuplicate(r, b!.id);
    expect(innerDuplicates(r, LOOK).size).toBe(0);
    expect(duplicateKeys(r, LOOK).map((k) => k.id)).toEqual([a!.id]);
  });
  test('keys carry what the database compares; unfinished cards are left out', () => {
    expect(duplicateKeys(start('I spent 500 on lunch. I bought medicine.'), LOOK)).toMatchObject([{ key: { amountMinor: 50000, currency: 'PKR', categoryId: id('Food'), date: CTX.today, type: 'expense', personId: null } }]);
  });
});

test('changing the currency keeps the spoken number, or asks again', () => {
  expect([sameNumber(50000, 'PKR', 'JPY'), sameNumber(500, 'JPY', 'KWD'), sameNumber(50050, 'PKR', 'JPY'), sameNumber(null, 'PKR', 'USD'), sameNumber(1000000, 'PKR', 'USD')]).toEqual([500, 500000, null, null, 1000000]);
  expect([padText(50000, 'PKR'), padText(50050, 'PKR'), padText(1000, 'JPY'), padText(null, 'PKR')]).toEqual(['500', '500.50', '1000', '']);
});
test('an amount never changes its meaning when the currency changes, by hand or in the text', () => {
  const T = 'I spent 500 on lunch.';
  // currency by hand: the spoken number stays
  let r = start(T);
  r = editCard(r, live(r)[0]!.id, { currency: 'JPY' });
  expect(value(r, 0)).toMatchObject({ amountMinor: 500, currency: 'JPY' });
  expect(value(go(r, 'I spent 700 on lunch.'), 0)).toMatchObject({ amountMinor: 700, currency: 'JPY' });
  // amount by hand, then the text says another currency: both stay together, and it is marked
  r = start(T);
  r = editCard(r, live(r)[0]!.id, { amountMinor: 55000 });
  r = go(r, 'I spent 500 yen on lunch.');
  expect(value(r, 0)).toMatchObject({ amountMinor: 55000, currency: 'PKR' });
  expect(shownCards(r, LOOK).check).toHaveLength(1);
  // both by hand
  r = editCard(r, live(r)[0]!.id, { currency: 'JPY' });
  expect(value(r, 0)).toMatchObject({ amountMinor: 550, currency: 'JPY' });
  // "Looks right" keeps them together too
  r = acceptCard(r, live(r)[0]!.id, LOOK);
  expect(value(r, 0)).toMatchObject({ amountMinor: 550, currency: 'JPY' });
});
describe('draft storage', () => {
  test('round trip: after opening and parsing again the review is the same', () => {
    let r = start('The weather was very nice. I spent 500 on lunch. I lent Hamza 300.');
    r = confirmPerson(editCard(setChunk(r, 0, 'dismissed'), live(r)[0]!.id, { note: 'x' }), 'Hamza');
    r = addManual(r, manualCard('m', CTX.today, 'PKR'));
    const d = unpackDraft(packDraft({ stage: 'text', cut: true, review: r }), r.transcript);
    expect(d).toMatchObject({ stage: 'text', cut: true, unreadable: false });
    expect(go(d.review!, d.review!.transcript)).toEqual(r);
  });
  test('an unreadable draft never hides the text', () => {
    for (const json of ['{', '{"v":2}', '{"v":1,"stage":"text","cut":false,"review":{"transcript":1}}']) expect(unpackDraft(json, 'hello')).toEqual({ stage: 'text', cut: false, review: null, unreadable: true });
    expect(unpackDraft(null, '')).toEqual({ stage: 'audio', cut: false, review: null, unreadable: false });
  });
});

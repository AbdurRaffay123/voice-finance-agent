import { LIMITS } from '@/lib/limits';
import { DEFAULT_CATEGORIES, parse, PARSER_VERSION } from '@/features/parser';
import { indexCategories, matchCategories, stem } from '../categories';
import { editDistance, resolveName, similarity } from '../people';
import { isUnusual, sortFlags } from '../score';
import { tokenize } from '../tokenize';
import { CTX, one } from './helpers';

describe('default categories', () => {
  const ids = DEFAULT_CATEGORIES.map((c) => c.id);
  test('match brief 4.2, with unique stable ids', () => {
    expect(DEFAULT_CATEGORIES.filter((c) => !c.parentId).map((c) => c.name)).toEqual(['Food', 'Groceries', 'Bills', 'Rent', 'Transport', 'Fuel', 'Health', 'Education', 'Shopping', 'Clothing',
      'Entertainment', 'Home Renovation', 'Maintenance', 'Family', 'Gifts', 'Charity', 'Business', 'Salary', 'Freelance', 'Other']);
    expect(DEFAULT_CATEGORIES.filter((c) => c.parentId).map((c) => c.id)).toEqual(['cat-bills-electricity', 'cat-bills-gas', 'cat-bills-internet', 'cat-bills-phone']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DEFAULT_CATEGORIES.filter((c) => c.kind === 'income').map((c) => c.id)).toEqual(['cat-salary', 'cat-freelance']);
  });
  test('parents exist and limits hold', () => {
    for (const c of DEFAULT_CATEGORIES) {
      if (c.parentId) expect(ids).toContain(c.parentId);
      expect(c.name.length).toBeLessThanOrEqual(LIMITS.categoryName);
      expect([c.id, c.keywords.length <= LIMITS.keywordsMax]).toEqual([c.id, true]);
      for (const k of c.keywords) expect(k.length > 0 && k.length <= LIMITS.keyword).toBe(true);
    }
  });
  test('no strong keyword belongs to two categories of one kind', () => {
    const seen = new Map<string, string>();
    for (const c of DEFAULT_CATEGORIES) for (const k of c.keywords) {
      const key = `${c.kind}:${k.toLowerCase().split(' ').map(stem).join(' ')}`;
      expect([k, seen.get(key) ?? c.id]).toEqual([k, c.id]);
      seen.set(key, c.id);
    }
  });
});

describe('categories', () => {
  const hit = (s: string) => { const t = tokenize(s); return matchCategories(t, indexCategories(DEFAULT_CATEGORIES, []), t.map(() => false)).map((h) => h.id); };
  test('the longer phrase wins', () => {
    expect(hit('electricity bill')).toEqual(['cat-bills-electricity']);
    expect(hit('car wash')).toEqual(['cat-maintenance']);
  });
  test('learned terms outrank keywords', () => {
    const learned = [{ term: 'tailor', kind: 'category' as const, targetId: 'cat-clothing' }, { term: 'lunch', kind: 'category' as const, targetId: 'cat-business' }];
    expect(one('Paid the tailor 2000').flags).toContain('UNKNOWN_CATEGORY');
    expect(one('Paid the tailor 2000', { learned })).toMatchObject({ categoryId: 'cat-clothing', amountMinor: 200_000 });
    expect(one('Spent 500 on lunch', { learned }).categoryId).toBe('cat-business');
    expect(one('Spent 500 on lunch', { learned: [{ term: 'lunch', kind: 'category', targetId: 'cat-gone' }] }).categoryId).toBe('cat-food');
  });
  test('custom categories and subcategories', () => {
    const categories = [...DEFAULT_CATEGORIES, { id: 'c1', name: 'Pets', kind: 'expense' as const, keywords: ['dog food', 'vet'] }, { id: 'c2', name: 'Plaster', parentId: 'cat-home-renovation', kind: 'expense' as const, keywords: [] }];
    expect(one('Dog food 900', { categories }).categoryId).toBe('c1');
    expect(one('Plaster 9000', { categories }).categoryId).toBe('c2');
  });
  test('two equal categories are flagged', () => expect(one('Spent 3000 on petrol and shoes').flags).toContain('AMBIGUOUS_CATEGORY'));
});

describe('people', () => {
  test('distance and similarity', () => {
    expect(editDistance('ahmed', 'ahmad')).toBe(1);
    expect(editDistance('ab', 'ba')).toBe(1);
    expect(similarity('Aly', 'Ali')).toBe(0.9);
    expect(similarity('Sana', 'Sara')).toBe(0);
    expect(similarity('Bilaal', 'Bilal')).toBeGreaterThan(0.7);
  });
  test('never chooses between equally close people', () => {
    const people = [{ id: 'a', name: 'Ali Khan', aliases: [] }, { id: 'b', name: 'Ali Raza', aliases: [] }];
    expect(resolveName(['Ali'], people, false)).toEqual({ newPersonName: 'Ali', status: 'unknown' });
    expect(one('Lent Ali 500', { people })).toMatchObject({ newPersonName: 'Ali', flags: ['UNKNOWN_PERSON'] });
    expect(one('Lent Ali Raza 500', { people })).toMatchObject({ personId: 'b', flags: [] });
  });
  test('aliases, learned people and relations', () => {
    expect(one('Lent Billu 500')).toMatchObject({ personId: 'p-bilal', flags: [] });
    expect(one('Borrowed 500 from my brother', { learned: [{ term: 'brother', kind: 'person', targetId: 'p-usman' }] })).toMatchObject({ personId: 'p-usman', flags: [] });
    expect(one('Lent 500 to my friend Hamza')).toMatchObject({ newPersonName: 'Hamza', flags: ['UNKNOWN_PERSON'] });
    expect(one('Borrowed 500 from uncle Rashid').newPersonName).toBe('Uncle Rashid');
  });
  test('two people on one loan are never settled silently', () => expect(one('Lent Ali and Sara 500').flags).toContain('FUZZY_PERSON'));
  test('expenses do not carry a person', () => expect(one('Lunch with Ali for 800')).not.toHaveProperty('personId'));
});

describe('intent direction', () => {
  test.each([
    ['Ali paid me back 500', 'repayment_in'], ['I paid Ali back 500', 'repayment_out'], ['Ali lent me 500', 'loan_taken'], ['I lent Ali 500', 'loan_given'], ['Got paid 50000', 'income'],
    ['Ali owes me 500', 'loan_given'], ['I owe Ali 500', 'loan_taken'], ['Ali borrowed 500 from me', 'loan_given'], ['I borrowed 500 from Ali', 'loan_taken'], ['Gave Ali 500 as a loan', 'loan_given'],
    ['Ali gave me 500 as a loan', 'loan_taken'], ['Ali returned 500', 'repayment_in'], ['Returned 500 to Ali', 'repayment_out'], ['Got 500 back from Ali', 'repayment_in'], ['Sold my bike for 500', 'income'],
  ])('%s', (s, type) => expect(one(s)).toMatchObject({ type }));
  test.each(['I gave Ali 500', 'Ali paid me 500', 'Paid Ali 500', 'Took 500 from Ali', '500 rupees', "I didn't spend 500 on lunch", 'I need to pay 500 for lunch'])('"%s" is flagged', (s) => expect(one(s).flags).toContain('AMBIGUOUS_INTENT'));
});

describe('flags and scores', () => {
  test('unusual amounts need history', () => {
    const s = { count: 10, meanMinor: 50_000, maxMinor: 90_000 };
    expect([isUnusual(60_000, s), isUnusual(300_000, s), isUnusual(1000, s), isUnusual(300_000, { ...s, count: 2 }), isUnusual(300_000, undefined)]).toEqual([false, true, true, false, false]);
    expect(one('Lunch 50000', { amountStats: { 'cat-food:PKR': s } }).flags).toEqual(['UNUSUAL_AMOUNT']);
    expect(one('Lunch 600', { amountStats: { 'cat-food:PKR': s } }).flags).toEqual([]);
  });
  test('flags are unique and ordered', () => expect(sortFlags(['FUTURE_DATE', 'MISSING_AMOUNT', 'FUTURE_DATE'])).toEqual(['MISSING_AMOUNT', 'FUTURE_DATE']));
  test('base currency decides what rupees and dollars mean', () => {
    expect(one('Lunch 500 rupees', { baseCurrency: 'INR' }).currency).toBe('INR');
    expect(one('Lunch 5 dollars', { baseCurrency: 'CAD' }).currency).toBe('CAD');
    expect(one('Lunch 500', { baseCurrency: 'USD' })).toMatchObject({ currency: 'USD', flags: [] });
  });
  test('version and empty input', () => {
    expect(parse('', CTX)).toEqual({ parserVersion: PARSER_VERSION, entries: [], unparsed: [] });
    expect(PARSER_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
  test('note keeps the remaining words', () => {
    expect(one('Spent 500 rupees on groceries yesterday').note).toBe('groceries');
    expect(one('Lent Ali 5000 for his wedding').note).toBe('wedding');
    expect(one('Lunch with Ali and Sara for 800').note).toBe('Lunch with Ali and Sara');
  });
});

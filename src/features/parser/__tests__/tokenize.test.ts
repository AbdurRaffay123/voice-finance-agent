import { isBreak, tokenize } from '../tokenize';

const kinds = (s: string) => tokenize(s).map((t) => `${t.kind}:${t.text}`);

test('every token keeps its exact span and tokens never overlap', () => {
  const s = "  Um, I've paid Rs. 1,50,000 — on 2nd Dec.\nTwenty-five $12.50 دوست 5k";
  const t = tokenize(s);
  t.forEach((x, i) => {
    expect(s.slice(x.start, x.end)).toBe(x.text);
    if (i) expect(x.start).toBeGreaterThanOrEqual(t[i - 1]!.end);
  });
});
test.each([
  ['1,500', ['num:1,500']], ['1,50,000.75', ['num:1,50,000.75']], ['500, 600', ['num:500', 'punct:,', 'num:600']], ['5k', ['num:5', 'word:k']],
  ['7up', ['label:7up']], ['G10', ['label:G10']], ['2nd', ['ord:2nd']], ['5:30 pm', ['time:5:30 pm']], ['5 p.m.', ['time:5 p.m.']], ['2026-12-02', ['date:2026-12-02']],
  ['Rs. 500', ['word:Rs.', 'num:500']], ['Rs500', ['word:Rs', 'num:500']], ['$5', ['sym:$', 'num:5']], ['500/-', ['num:500', 'sym:/', 'sym:-']], ['twenty-five', ['word:twenty', 'word:five']],
  ['500 Rs.', ['num:500', 'word:Rs', 'punct:.']],
])('%s', (s, want) => expect(kinds(s)).toEqual(want));
test('possessives and contractions are normalised', () => {
  expect(tokenize("Ali’s").map((t) => [t.lower, t.poss])).toEqual([['ali', true]]);
  expect(tokenize("I've it's didn't").map((t) => t.lower)).toEqual(['i', 'it', "didn't"]);
});
test('sentence ends', () => {
  expect(tokenize('a. b! c? d; e\nf').filter(isBreak).map((t) => t.text)).toEqual(['.', '!', '?', ';', '\n']);
  expect(tokenize('Rs. 500').some(isBreak)).toBe(false);
});

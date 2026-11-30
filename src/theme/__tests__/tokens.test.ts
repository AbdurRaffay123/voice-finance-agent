import { readFileSync } from 'fs';
import { join } from 'path';
import { CHART, COLORS, contrast, cssBlock, inkOn, TYPE, type ColorName, type Scheme } from '../tokens';
import { STYLES } from '@/db/seed';

const SCHEMES: Scheme[] = ['light', 'dark'];
const TEXT: ColorName[] = ['ink', 'inkMuted', 'primary', 'income', 'expense', 'owedToMe', 'iOwe', 'warning', 'danger'];
describe.each(SCHEMES)('%s theme meets WCAG AA', (s) => {
  const c = COLORS[s];
  test.each(TEXT.flatMap((t) => (['bg', 'surface', 'surfaceAlt'] as ColorName[]).map((b) => [t, b] as const)))('%s text on %s', (t, b) => {
    expect(contrast(c[t], c[b])).toBeGreaterThanOrEqual(4.5);
  });
  test.each([['primary', 'primarySoft'], ['income', 'incomeSoft'], ['expense', 'expenseSoft'], ['owedToMe', 'owedToMeSoft'], ['iOwe', 'iOweSoft'],
    ['warning', 'warningSoft'], ['danger', 'dangerSoft'], ['onPrimary', 'primary'], ['onDanger', 'danger'], ['ink', 'warningSoft'], ['ink', 'primarySoft']] as [ColorName, ColorName][])('%s on %s', (t, b) => {
    expect(contrast(c[t], c[b])).toBeGreaterThanOrEqual(4.5);
  });
  test('input borders reach 3:1 on every background', () => {
    for (const b of ['bg', 'surface', 'surfaceAlt'] as ColorName[]) expect(contrast(c.lineStrong, c[b])).toBeGreaterThanOrEqual(3);
  });
  test('chart colors reach 3:1 on a card and the four money colors differ', () => {
    for (const x of CHART[s]) expect(contrast(x, c.surface)).toBeGreaterThanOrEqual(3);
    expect(new Set([c.income, c.expense, c.owedToMe, c.iOwe, c.primary, c.danger]).size).toBe(6);
  });
});
test('global.css holds exactly these colors', () => {
  const css = readFileSync(join(__dirname, '../../../global.css'), 'utf8');
  for (const s of SCHEMES) expect(css).toContain(cssBlock(s));
});
test('every default category color has a readable icon ink', () => {
  for (const { color } of Object.values(STYLES)) expect(contrast(color, inkOn(color))).toBeGreaterThanOrEqual(3);
});
test('body text is at least 16 and bad colors are rejected', () => {
  expect(TYPE.body.size).toBeGreaterThanOrEqual(16);
  expect(() => contrast('red', '#fff')).toThrow('[COLOR_INVALID]');
});

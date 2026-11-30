import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_CATEGORIES } from '@/features/parser';
import { isCurrency } from '@/lib/currency';
import { SETTINGS } from '@/db/queries/settings';
import { TIMEOUTS } from '@/features/lock/lockLogic';
import { BUNDLED, MODEL_HEAD, readModel } from '../model';
import { categoryPlan, categoryProblem, CUTOFF_HOURS, cutoffSentence, FIRST_CURRENCIES, groupDefaults, hourLabel, RETENTION_DAYS, retentionLabel, WEEK_STARTS } from '../text';

const FILE = join(__dirname, '../../../../assets/models/ggml-base.en-q5_1.bin');
const MB = 1024 * 1024;
function head(o: Partial<Record<'magic' | 'vocab' | 'state' | 'layers' | 'ftype' | 'mels' | 'textState', number>> = {}): Uint8Array {
  const b = new Uint8Array(MODEL_HEAD), v = new DataView(b.buffer), state = o.state ?? 512, layers = o.layers ?? 6;
  [o.magic ?? 0x67676d6c, o.vocab ?? 51864, 1500, state, 8, layers, 448, o.textState ?? state, 8, layers, o.mels ?? 80, o.ftype ?? 1].forEach((x, i) => v.setInt32(i * 4, x, true));
  return b;
}
test('the built-in model is described as it really is', () => {
  let bytes: number;
  try { bytes = statSync(FILE).size; } catch { return; } // fetched by npm run model, not committed
  const b = new Uint8Array(MODEL_HEAD), fd = openSync(FILE, 'r');
  readSync(fd, b, 0, MODEL_HEAD, 0); closeSync(fd);
  expect(readModel(b, bytes)).toEqual(BUNDLED);
});
test('accepted models', () => {
  expect(readModel(head(), 142 * MB)).toMatchObject({ name: 'base.en', format: 'half size' });
  expect(readModel(head({ state: 384, layers: 4, ftype: 1009 }), 31 * MB)).toMatchObject({ name: 'tiny.en', format: 'q5_1' });
  expect(readModel(head({ state: 768, layers: 12, ftype: 1007 }), 252 * MB)).toMatchObject({ name: 'small.en', format: 'q8_0' });
});
test.each([
  ['too small', new Uint8Array(10), 'MODEL_NOT_VALID'], ['wrong magic', head({ magic: 0x46554747 }), 'MODEL_NOT_VALID'], ['many languages', head({ vocab: 51865 }), 'MODEL_NOT_ENGLISH'],
  ['large', head({ state: 1280, layers: 32 }), 'MODEL_TOO_BIG'], ['odd shape', head({ state: 100 }), 'MODEL_NOT_VALID'], ['layers do not fit', head({ layers: 9 }), 'MODEL_NOT_VALID'],
  ['different text size', head({ textState: 384 }), 'MODEL_NOT_VALID'], ['mels', head({ mels: 128 }), 'MODEL_NOT_VALID'], ['format', head({ ftype: 55 }), 'MODEL_NOT_VALID'], ['negative format', head({ ftype: -1 }), 'MODEL_NOT_VALID'],
])('refused: %s', (_n, h, code) => { expect(() => readModel(h, 142 * MB)).toThrow(`[${code}]`); });
test('a cut file is refused by size', () => { for (const s of [3 * MB, 44 * MB, 900 * MB]) expect(() => readModel(head(), s)).toThrow('[MODEL_SIZE]'); });

test('every choice on a settings screen is a value the database accepts', () => {
  for (const d of RETENTION_DAYS) expect(SETTINGS.audioRetentionDays.safeParse(d).success).toBe(true);
  for (const h of CUTOFF_HOURS) expect(SETTINGS.dayCutoffHour.safeParse(h).success).toBe(true);
  for (const w of WEEK_STARTS) expect(SETTINGS.weekStartsOn.safeParse(w.value).success).toBe(true);
  for (const t of TIMEOUTS) expect(SETTINGS.lockTimeoutSeconds.safeParse(t.value).success).toBe(true);
  for (const c of FIRST_CURRENCIES) expect(isCurrency(c)).toBe(true);
  expect(FIRST_CURRENCIES[0]).toBe('PKR');
});
test('labels', () => {
  expect([0, 1, 7].map(retentionLabel)).toEqual(['Delete as soon as it is text', 'Keep 1 day', 'Keep 7 days']);
  expect([0, 4, 12, 15].map(hourLabel)).toEqual(['Midnight', '4 AM', 'Noon', '3 PM']);
  expect(cutoffSentence(4)).toBe('What you record before 4 AM counts for the day before.');
});
test('category confirmation: adds what is ticked, removes what is not, never touches own categories, children before parents', () => {
  const groups = groupDefaults(DEFAULT_CATEGORIES), all = new Set(groups.map((g) => g.id));
  const existing = DEFAULT_CATEGORIES.map((c) => ({ id: c.id, parentId: c.parentId ?? null }));
  expect(categoryPlan(DEFAULT_CATEGORIES, existing, all)).toEqual({ add: DEFAULT_CATEGORIES, remove: [] });
  const bills = groups.find((g) => g.children.length > 0)!;
  const some = new Set([...all].filter((id) => id !== bills.id)), p = categoryPlan(DEFAULT_CATEGORIES, [...existing, { id: 'mine', parentId: null }], some);
  expect(p.remove).toEqual([...bills.children.map((c) => c.id), bills.id]);
  expect(p.add.some((c) => c.id === bills.id || c.parentId === bills.id)).toBe(false);
  expect(categoryPlan(DEFAULT_CATEGORIES, [], some).remove).toEqual([]);
  expect([categoryProblem(groups, all), categoryProblem(groups, new Set()), categoryProblem(groups, new Set(groups.filter((g) => g.kind === 'expense').map((g) => g.id)))]).toEqual([null, 'Keep at least one category for spending.', 'Keep at least one category for income.']);
});

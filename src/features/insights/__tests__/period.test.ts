import { addDays, comparisonToDate, eachDay, periodRange, type Period, type Weekday } from '@/lib/dates';
import { canGoBack, canGoForward, compareWords, CUSTOM_MAX_DAYS, heatAnchor, makePeriod, periodWords, pickCustom, readCustom, step, trendBuckets, trendRange, trendUnit } from '../period';

const T = '2026-11-15';
const week = { kind: 'week', weekStartsOn: 1 } as const;
const cw = (p: Period, today: string, at: string) => compareWords(p, today, at, comparisonToDate(p, today, at).previous);

describe('custom dates', () => {
  test('nothing is chosen for the user', () => {
    expect(readCustom({ from: null, to: null })).toEqual({ ok: false, message: 'Choose the first and the last day.' });
    expect(readCustom({ from: T, to: null })).toMatchObject({ message: 'Choose the last day.' });
    expect(readCustom({ from: null, to: T })).toMatchObject({ message: 'Choose the first day.' });
    expect(makePeriod('custom', 1, { from: T, to: null })).toBeNull();
    expect(readCustom({ from: T, to: T })).toEqual({ ok: true, period: { kind: 'custom', from: T, to: T } });
  });
  test('a reversed choice clears the other end', () => {
    expect(pickCustom({ from: '2026-11-01', to: '2026-11-10' }, 'from', '2026-11-20')).toEqual({ from: '2026-11-20', to: null });
    expect(pickCustom({ from: '2026-11-05', to: '2026-11-10' }, 'to', '2026-11-01')).toEqual({ from: null, to: '2026-11-01' });
    expect(pickCustom({ from: null, to: '2026-11-10' }, 'from', '2026-11-10')).toEqual({ from: '2026-11-10', to: '2026-11-10' });
  });
  test('at most ten years', () => {
    expect(readCustom({ from: '2016-01-01', to: addDays('2016-01-01', CUSTOM_MAX_DAYS - 1) }).ok).toBe(true);
    expect(readCustom({ from: '2016-01-01', to: addDays('2016-01-01', CUSTOM_MAX_DAYS) })).toEqual({ ok: false, message: 'Choose ten years or less.' });
  });
});
describe('moving', () => {
  test('back leaves today, forward again follows today', () => {
    const back = step({ period: { kind: 'month' }, anchor: null }, T, -1);
    expect(back).toEqual({ period: { kind: 'month' }, anchor: '2026-10-01' });
    expect(step(back, T, 1)).toEqual({ period: { kind: 'month' }, anchor: null });
    expect(step({ period: week, anchor: null }, T, -1).anchor).toBe('2026-11-02');
  });
  test('custom moves by its own length', () => {
    expect(step({ period: { kind: 'custom', from: '2026-11-01', to: '2026-11-10' }, anchor: null }, T, -1).period).toEqual({ kind: 'custom', from: '2026-10-22', to: '2026-10-31' });
  });
  test('limits', () => {
    expect(canGoForward({ from: '2026-11-01', to: '2026-11-30' }, T)).toBe(false);
    expect(canGoForward({ from: '2026-11-14', to: '2026-11-14' }, T)).toBe(true);
    expect(canGoForward({ from: T, to: T }, T)).toBe(false);
    expect(canGoBack({ from: '1950-01-01', to: '1950-12-31' })).toBe(false);
    expect(canGoBack({ from: '1960-01-01', to: '1960-12-31' })).toBe(true);
  });
});
test('words for the period', () => {
  expect(periodWords({ kind: 'month' }, T, T)).toEqual({ when: 'this month', spending: "this month's spending", income: "this month's income" });
  expect(periodWords({ kind: 'day' }, T, T).spending).toBe("today's spending");
  expect(periodWords({ kind: 'day' }, T, '2026-11-03').spending).toBe('spending on 3 Nov 2026');
  expect(periodWords({ kind: 'month' }, T, '2026-10-01').when).toBe('in October 2026');
  expect(periodWords({ kind: 'quarter' }, T, '2026-07-01').when).toBe('in Q3 2026');
  expect(periodWords({ kind: 'year' }, T, '2025-07-01').when).toBe('in 2025');
  expect(periodWords(week, T, '2026-11-02').when).toBe('on 2 – 8 Nov 2026');
  expect(periodWords({ kind: 'custom', from: '2026-11-01', to: '2026-11-30' }, T, T).when).toBe('on 1 – 30 Nov 2026');
});
test('words for the comparison', () => {
  expect(cw({ kind: 'day' }, T, T)).toEqual({ from: 'yesterday', at: 'yesterday' });
  expect(cw({ kind: 'day' }, T, '2026-11-03')).toEqual({ from: '2 Nov 2026', at: 'on 2 Nov 2026' });
  expect(cw({ kind: 'month' }, T, T)).toEqual({ from: 'the same days last month', at: 'in the same days last month' });
  expect(cw({ kind: 'month' }, '2026-11-30', '2026-11-30')).toEqual({ from: 'last month', at: 'last month' });
  expect(cw({ kind: 'month' }, T, '2026-10-01')).toEqual({ from: 'September 2026', at: 'in September 2026' });
  expect(cw({ kind: 'year' }, T, '2025-01-01')).toEqual({ from: '2024', at: 'in 2024' });
  expect(cw(week, T, '2026-11-02').from).toBe('26 Oct – 1 Nov 2026');
  // Unfinished custom: the real compared days are named.
  expect(cw({ kind: 'custom', from: '2026-11-11', to: '2026-11-20' }, T, T).from).toBe('1 – 5 Nov 2026');
});
describe('trend', () => {
  const cases: [string, Period, string, string, number][] = [
    ['week', week, T, 'day', 7], ['month', { kind: 'month' }, T, 'week', 6], ['quarter', { kind: 'quarter' }, T, 'month', 3], ['year', { kind: 'year' }, T, 'month', 12],
    ['decade', { kind: 'custom', from: '2016-11-16', to: '2026-11-15' }, T, 'year', 11],
  ];
  test.each(cases)('%s', (_n, p, at, unit, count) => {
    const r = trendRange(p, periodRange(p, at)), b = trendBuckets(r, 1);
    expect([trendUnit(r), b.length]).toEqual([unit, count]);
  });
  test('a single day shows its last seven days', () => expect(trendRange({ kind: 'day' }, { from: T, to: T })).toEqual({ from: '2026-11-09', to: T }));
  test.each([0, 1, 6] as Weekday[])('buckets cover every day once, in order (week start %i)', (ws) => {
    for (const len of [1, 7, 8, 40, 63, 64, 200, 425, 426, 3660]) {
      const r = { from: '2025-01-30', to: addDays('2025-01-30', len - 1) }, b = trendBuckets(r, ws);
      expect(b[0]!.from).toBe(r.from); expect(b[b.length - 1]!.to).toBe(r.to);
      for (let i = 1; i < b.length; i++) expect(b[i]!.from).toBe(addDays(b[i - 1]!.to, 1));
      expect(b.length).toBeLessThanOrEqual(15);
      expect(b.reduce((n, x) => n + eachDay(x).length, 0)).toBe(len);
    }
  });
});
test('heatmap month', () => {
  expect(heatAnchor({ from: '2026-01-01', to: '2026-12-31' }, T)).toBe(T);
  expect(heatAnchor({ from: '2025-01-01', to: '2025-12-31' }, T)).toBe('2025-12-31');
});

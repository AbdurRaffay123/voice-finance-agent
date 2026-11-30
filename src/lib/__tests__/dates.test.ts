import {
  addDays, addMonths, comparisonToDate, dateParts, daysInMonth, diffDays, eachDay, formatDate, formatPeriod, formatRange, formatRelative,
  inRange, isLocalDate, makeDate, makeRange, type Period, periodRange, previousPeriod, previousSameLength, rangeLength, shiftPeriod,
  todayLocal, toLocalDate, weekdayOf,
} from '@/lib/dates';

const week: Period = { kind: 'week', weekStartsOn: 1 };
const [day, month, quarter, year] = (['day', 'month', 'quarter', 'year'] as const).map((kind): Period => ({ kind })) as [Period, Period, Period, Period];
const custom = (from: string, to: string): Period => ({ kind: 'custom', from, to });
const r = (from: string, to: string) => ({ from, to });

describe('todayLocal', () => {
  test.each([
    [0, 0, 0, '2026-12-01'], [0, 0, 4, '2026-11-30'], [3, 59, 4, '2026-11-30'], [4, 0, 4, '2026-12-01'], [23, 59, 4, '2026-12-01'],
    [22, 59, 23, '2026-11-30'], [23, 0, 23, '2026-12-01'],
  ])('%i:%i cutoff %i = %s', (h, m, cut, out) => expect(todayLocal(new Date(2026, 11, 1, h, m), cut)).toBe(out));

  test('crosses year and leap day', () => {
    expect(todayLocal(new Date(2027, 0, 1, 1), 4)).toBe('2026-12-31');
    expect(todayLocal(new Date(2028, 2, 1, 1), 4)).toBe('2028-02-29');
  });
  test('never shifts to UTC, at any hour of any day of a year', () => {
    for (let d = 0; d < 366; d++) for (const h of [0, 4, 12, 23]) {
      const at = new Date(2028, 0, 1 + d, h, 30);
      const want = `2028-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
      expect(toLocalDate(at)).toBe(want);
      expect(todayLocal(at, 0)).toBe(want);
      expect(addDays('2028-01-01', d)).toBe(want);
    }
  });
  test.each([-1, 24, 1.5, NaN])('bad cutoff %p', (c) => expect(() => todayLocal(new Date(), c)).toThrow('[DATE_CUTOFF]'));
  test('bad Date', () => expect(() => todayLocal(new Date(NaN), 0)).toThrow('[DATE_INVALID]'));
});

test.each([
  ['2026-12-01', true], ['2028-02-29', true], ['2026-02-29', false], ['1900-02-29', false], ['2000-02-29', true], ['2026-13-01', false],
  ['2026-00-10', false], ['2026-04-31', false], ['2026-01-00', false], ['0000-01-01', false], ['0001-01-01', true], ['2026-1-1', false],
  ['2026-12-01T00:00', false], ['', false], ['2026-12-01\n', false],
])('isLocalDate %p = %p', (s, ok) => expect(isLocalDate(s)).toBe(ok));

test('parts and make', () => {
  expect(dateParts('2026-12-01')).toEqual({ year: 2026, month: 12, day: 1 });
  expect(makeDate(2026, 2, 3)).toBe('2026-02-03');
  expect(() => dateParts('nope')).toThrow('[DATE_INVALID]');
  expect(() => makeDate(2026, 2, 30)).toThrow('[DATE_INVALID]');
  expect([daysInMonth(2028, 2), daysInMonth(2027, 2), daysInMonth(2026, 4), daysInMonth(2026, 12)]).toEqual([29, 28, 30, 31]);
});

describe('arithmetic', () => {
  test.each([
    ['2026-12-31', 1, '2027-01-01'], ['2026-01-01', -1, '2025-12-31'], ['2028-02-28', 1, '2028-02-29'], ['2026-02-28', 1, '2026-03-01'],
    ['2026-03-08', 1, '2026-03-09'], ['2026-03-28', 2, '2026-03-30'], ['2026-10-25', 1, '2026-10-26'], ['2026-12-01', 0, '2026-12-01'],
    ['1969-12-31', 1, '1970-01-01'], ['0099-12-31', 1, '0100-01-01'],
  ])('addDays %s %i = %s', (d, n, out) => expect(addDays(d, n)).toBe(out));
  test.each([
    ['2028-01-31', 1, '2028-02-29'], ['2026-01-31', 1, '2026-02-28'], ['2026-03-31', -1, '2026-02-28'], ['2026-11-30', 3, '2027-02-28'],
    ['2026-01-15', -1, '2025-12-15'], ['2026-06-15', -18, '2024-12-15'], ['2028-02-29', 12, '2029-02-28'],
  ])('addMonths %s %i = %s', (d, n, out) => expect(addMonths(d, n)).toBe(out));
  test('diffDays', () => {
    expect(diffDays('2026-01-01', '2027-01-01')).toBe(365);
    expect(diffDays('2026-12-02', '2026-12-01')).toBe(-1);
  });
  test('bounds and bad arguments', () => {
    expect(() => addDays('9999-12-31', 1)).toThrow('[DATE_OUT_OF_RANGE]');
    expect(() => addDays('0001-01-01', -1)).toThrow('[DATE_OUT_OF_RANGE]');
    expect(() => addDays('2026-01-01', Number.MAX_SAFE_INTEGER)).toThrow('[DATE_OUT_OF_RANGE]');
    expect(() => addMonths('9999-12-31', 1)).toThrow('[DATE_OUT_OF_RANGE]');
    expect(() => addDays('2026-01-01', 1.5)).toThrow('[DATE_ARGUMENT]');
    expect(() => addMonths('2026-01-01', NaN)).toThrow('[DATE_ARGUMENT]');
    expect(() => addDays('2026-02-30', 1)).toThrow('[DATE_INVALID]');
  });
  test.each([['2026-12-01', 2], ['2026-12-06', 0], ['2026-12-07', 1], ['1970-01-01', 4], ['1969-12-28', 0], ['1900-01-01', 1]])(
    'weekday %s = %i', (d, w) => expect(weekdayOf(d)).toBe(w));
});

describe('periodRange', () => {
  test.each<[Period, string, string, string]>([
    [day, '2026-12-01', '2026-12-01', '2026-12-01'],
    [week, '2026-12-01', '2026-11-30', '2026-12-06'], [week, '2026-11-30', '2026-11-30', '2026-12-06'], [week, '2026-12-06', '2026-11-30', '2026-12-06'],
    [{ kind: 'week', weekStartsOn: 0 }, '2026-12-01', '2026-11-29', '2026-12-05'], [{ kind: 'week', weekStartsOn: 0 }, '2026-12-06', '2026-12-06', '2026-12-12'],
    [{ kind: 'week', weekStartsOn: 6 }, '2026-12-04', '2026-11-28', '2026-12-04'], [{ kind: 'week', weekStartsOn: 6 }, '2026-12-05', '2026-12-05', '2026-12-11'],
    [month, '2028-02-10', '2028-02-01', '2028-02-29'], [month, '2026-12-31', '2026-12-01', '2026-12-31'],
    [quarter, '2026-01-01', '2026-01-01', '2026-03-31'], [quarter, '2026-06-30', '2026-04-01', '2026-06-30'],
    [quarter, '2026-08-15', '2026-07-01', '2026-09-30'], [quarter, '2026-12-01', '2026-10-01', '2026-12-31'],
    [year, '2026-12-01', '2026-01-01', '2026-12-31'], [custom('2026-01-05', '2026-01-09'), '2026-12-01', '2026-01-05', '2026-01-09'],
  ])('%j %s', (p, a, from, to) => expect(periodRange(p, a)).toEqual(r(from, to)));

  test('every anchor is inside its range, and all anchors of a range agree', () => {
    for (const p of [day, week, month, quarter, year]) {
      for (let i = 0; i < 800; i += 3) {
        const a = addDays('2027-01-01', i), range = periodRange(p, a);
        expect(inRange(a, range)).toBe(true);
        expect(periodRange(p, range.from)).toEqual(range);
        expect(periodRange(p, range.to)).toEqual(range);
        expect(addDays(previousPeriod(p, a).to, 1)).toBe(range.from);
        expect(shiftPeriod(p, a, 1).from).toBe(addDays(range.to, 1));
      }
    }
  });
  test('reversed or invalid input throws', () => {
    expect(() => periodRange(custom('2026-02-01', '2026-01-01'), '2026-01-01')).toThrow('[DATE_RANGE]');
    expect(() => periodRange(custom('2026-02-30', '2026-03-01'), '2026-01-01')).toThrow('[DATE_INVALID]');
    expect(() => periodRange(month, '')).toThrow('[DATE_INVALID]');
    expect(() => makeRange('2026-02-02', '2026-02-01')).toThrow('[DATE_RANGE]');
  });
});

describe('previous and shifted periods', () => {
  test.each<[Period, string, string, string]>([
    [day, '2026-03-01', '2026-02-28', '2026-02-28'], [week, '2026-01-01', '2025-12-22', '2025-12-28'], [month, '2026-03-31', '2026-02-01', '2026-02-28'],
    [month, '2026-01-31', '2025-12-01', '2025-12-31'], [quarter, '2026-02-01', '2025-10-01', '2025-12-31'], [year, '2028-02-29', '2027-01-01', '2027-12-31'],
    [custom('2026-03-01', '2026-03-10'), '2026-12-01', '2026-02-19', '2026-02-28'], [custom('2026-03-01', '2026-03-01'), '2026-12-01', '2026-02-28', '2026-02-28'],
    [custom('2026-03-01', '2026-03-31'), '2026-12-01', '2026-01-29', '2026-02-28'],
  ])('previous %j %s', (p, a, from, to) => expect(previousPeriod(p, a)).toEqual(r(from, to)));
  test('shift', () => {
    expect(shiftPeriod(month, '2026-01-31', 1)).toEqual(r('2026-02-01', '2026-02-28'));
    expect(shiftPeriod(quarter, '2026-12-01', -4)).toEqual(r('2025-10-01', '2025-12-31'));
    expect(shiftPeriod(week, '2026-12-01', 0)).toEqual(r('2026-11-30', '2026-12-06'));
    expect(shiftPeriod(custom('2026-01-01', '2026-01-10'), '2026-01-01', 2)).toEqual(r('2026-01-21', '2026-01-30'));
    expect(() => shiftPeriod(month, '2026-01-01', 0.5)).toThrow('[DATE_ARGUMENT]');
  });
  test('previousSameLength', () => {
    expect(previousSameLength(r('2026-03-01', '2026-03-31'))).toEqual(r('2026-01-29', '2026-02-28'));
    expect(() => previousSameLength(r('2026-03-02', '2026-03-01'))).toThrow('[DATE_RANGE]');
  });
  test('comparisonToDate compares equal elapsed days', () => {
    expect(comparisonToDate(month, '2026-12-05')).toEqual({ current: r('2026-12-01', '2026-12-05'), previous: r('2026-11-01', '2026-11-05') });
    expect(comparisonToDate(month, '2026-03-30')).toEqual({ current: r('2026-03-01', '2026-03-30'), previous: r('2026-02-01', '2026-02-28') });
    expect(comparisonToDate(month, '2026-03-31')).toEqual({ current: r('2026-03-01', '2026-03-31'), previous: r('2026-02-01', '2026-02-28') });
    expect(comparisonToDate(week, '2026-12-01')).toEqual({ current: r('2026-11-30', '2026-12-01'), previous: r('2026-11-23', '2026-11-24') });
    expect(comparisonToDate(day, '2026-12-01')).toEqual({ current: r('2026-12-01', '2026-12-01'), previous: r('2026-11-30', '2026-11-30') });
    expect(comparisonToDate(custom('2026-01-01', '2026-01-10'), '2026-12-01')).toEqual({ current: r('2026-01-01', '2026-01-10'), previous: r('2025-12-22', '2025-12-31') });
  });
  test.each([
    // the last day is not finished yet: same number of days, not the whole longer month
    [month, '2026-02-27', '2026-02-01', '2026-01-01', '2026-01-27'], [month, '2026-02-28', '2026-02-01', '2026-01-01', '2026-01-28'],
    [month, '2028-02-29', '2028-02-01', '2028-01-01', '2028-01-29'], [month, '2026-04-30', '2026-04-01', '2026-03-01', '2026-03-30'],
    [quarter, '2026-06-30', '2026-04-01', '2026-01-01', '2026-03-31'], [quarter, '2026-03-31', '2026-01-01', '2025-10-01', '2025-12-29'],
    [week, '2026-12-06', '2026-11-30', '2026-11-23', '2026-11-29'], [custom('2026-01-01', '2026-01-10'), '2026-01-10', '2026-01-01', '2025-12-22', '2025-12-31'],
    [custom('2026-01-01', '2026-01-10'), '2026-01-04', '2026-01-01', '2025-12-22', '2025-12-25'],
    // years count elapsed days too, so a leap day moves the end
    [year, '2028-03-01', '2028-01-01', '2027-01-01', '2027-03-02'], [year, '2028-12-31', '2028-01-01', '2027-01-01', '2027-12-31'], [year, '2029-12-31', '2029-01-01', '2028-01-01', '2028-12-30'],
  ])('%p on %s', (p, today, from, pFrom, pTo) => expect(comparisonToDate(p, today)).toEqual({ current: r(from, today), previous: r(pFrom, pTo) }));
  test('every day of 4 years: equal days, unless the previous period is shorter', () => {
    for (const d of eachDay(r('2026-01-01', '2029-12-31'))) for (const p of [month, quarter, year, week, day]) {
      const c = comparisonToDate(p, d), n = rangeLength(c.current);
      expect(c.current.to).toBe(d);
      if (rangeLength(c.previous) !== n) { expect(rangeLength(c.previous)).toBe(rangeLength(previousPeriod(p, d))); expect(rangeLength(c.previous)).toBeLessThan(n); }
    }
  });
  test('a finished or future period compares whole with whole', () => {
    expect(comparisonToDate(month, '2026-12-05', '2026-02-10')).toEqual({ current: r('2026-02-01', '2026-02-28'), previous: r('2026-01-01', '2026-01-31') });
    expect(comparisonToDate(month, '2026-03-01', '2026-02-28')).toEqual({ current: r('2026-02-01', '2026-02-28'), previous: r('2026-01-01', '2026-01-31') });
    expect(comparisonToDate(month, '2026-02-28', '2026-02-01').previous).toEqual(r('2026-01-01', '2026-01-28'));
    expect(comparisonToDate(month, '2026-12-05', '2027-01-05')).toEqual({ current: r('2027-01-01', '2027-01-31'), previous: r('2026-12-01', '2026-12-31') });
    expect(() => comparisonToDate(month, 'x', '2026-12-01')).toThrow('[DATE_INVALID]');
  });
});

test('ranges', () => {
  expect(rangeLength(r('2028-01-01', '2028-12-31'))).toBe(366);
  expect(eachDay(r('2026-02-27', '2026-03-02'))).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
  expect(() => eachDay(r('2026-03-02', '2026-03-01'))).toThrow('[DATE_RANGE]');
  expect([inRange('2026-01-01', r('2026-01-01', '2026-01-02')), inRange('2026-01-03', r('2026-01-01', '2026-01-02'))]).toEqual([true, false]);
});

test('formatting', () => {
  const d = '2026-12-01';
  expect((['short', 'medium', 'long', 'weekday', 'month'] as const).map((s) => formatDate(d, s)))
    .toEqual(['1 Dec', '1 Dec 2026', 'Tuesday, 1 December 2026', 'Tue', 'December 2026']);
  expect(formatRange(r(d, d))).toBe('1 Dec 2026');
  expect(formatRange(r('2026-12-01', '2026-12-07'))).toBe('1 – 7 Dec 2026');
  expect(formatRange(r('2026-11-30', '2026-12-06'))).toBe('30 Nov – 6 Dec 2026');
  expect(formatRange(r('2025-12-29', '2026-01-04'))).toBe('29 Dec 2025 – 4 Jan 2026');
  expect([day, week, month, quarter, year].map((p) => formatPeriod(p, d))).toEqual(['1 Dec 2026', '30 Nov – 6 Dec 2026', 'December 2026', 'Q4 2026', '2026']);
  expect([1, 4, 7, 10].map((m) => formatPeriod(quarter, makeDate(2026, m, 1)))).toEqual(['Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026']);
  expect([0, -1, 1, 2].map((n) => formatRelative(addDays(d, n), d))).toEqual(['Today', 'Yesterday', 'Tomorrow', '3 Dec 2026']);
  expect(() => formatDate('2026-02-30', 'short')).toThrow('[DATE_INVALID]');
});

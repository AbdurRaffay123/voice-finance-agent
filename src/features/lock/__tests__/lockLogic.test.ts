import { comeBack, leave, startState, TIMEOUTS, timeoutLabel, unlockProblem } from '../lockLogic';

const open = startState(false);
test('starts locked only when the lock is on', () => { expect([startState(true).phase, open.phase]).toEqual(['locked', 'open']); });
test('right away: any trip to the background locks', () => { expect(comeBack(leave(open, 1000, true), 1000, 0, null).phase).toBe('locked'); });
test('timeout counts from the first moment away', () => {
  const s = leave(leave(open, 1000, true), 50_000, true);
  expect(s).toEqual({ phase: 'covered', leftAt: 1000 });
  expect(comeBack(s, 30_999, 30, null).phase).toBe('open');
  expect(comeBack(s, 31_000, 30, null).phase).toBe('locked');
});
test('covered while only inactive (call, notification shade), and open again without a lock', () => {
  const s = leave(open, 1000, false);
  expect(s.phase).toBe('covered');
  expect(comeBack(s, 99_000_000, 0, null).phase).toBe('open');
  expect(leave(s, 2000, true).leftAt).toBe(2000);
});
test('a clock set back, or no chosen timeout, locks', () => {
  expect(comeBack(leave(open, 1000, true), 500, 300, null).phase).toBe('locked');
  expect(comeBack(leave(open, 1000, true), 1001, undefined, null).phase).toBe('locked');
});
test('an unlock after leaving counts, one before does not', () => {
  const s = leave(open, 1000, true);
  expect(comeBack(s, 5000, 0, 1500).phase).toBe('open');
  expect(comeBack(s, 5000, 0, 900).phase).toBe('locked');
});
test('a locked app stays locked through background and return', () => {
  const s = startState(true);
  expect(comeBack(leave(s, 1, true), 2, 300, null)).toEqual(s);
});
test('labels and plain words', () => {
  expect(TIMEOUTS.map((t) => timeoutLabel(t.value))).toEqual(TIMEOUTS.map((t) => t.label));
  expect([timeoutLabel(undefined), timeoutLabel(45)]).toEqual(['Right away', 'After 45 seconds']);
  expect(['user_cancel', 'app_cancel', 'system_cancel'].map(unlockProblem)).toEqual([null, null, null]);
  for (const c of ['not_enrolled', 'lockout', 'timeout', 'not_available', 'unable_to_process', 'new_code']) expect(unlockProblem(c)?.code).toMatch(/^LOCK_/);
});

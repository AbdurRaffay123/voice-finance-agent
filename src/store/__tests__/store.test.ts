import { LibError } from '@/lib/currency';
import { notifyAllChanged, notifyChanged, onChanged } from '../events';
import { startPager, startQuery, type PagedState, type QueryState } from '../query';
import { createSaveGuard } from '../saveGuard';
import { showToast, useToastStore } from '../toast';

const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

describe('events', () => {
  test('runs a listener once per notify and stops after unsubscribe', () => {
    const fn = jest.fn(), off = onChanged(['transactions', 'people'], fn);
    notifyChanged('transactions', 'people');
    notifyChanged('budgets');
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    notifyAllChanged();
    expect(fn).toHaveBeenCalledTimes(1);
  });
  test('one failing listener does not stop the next one', () => {
    const fn = jest.fn();
    const a = onChanged(['rates'], () => { throw new Error('x'); }), b = onChanged(['rates'], fn);
    expect(() => notifyChanged('rates')).not.toThrow();
    expect(fn).toHaveBeenCalled();
    a(); b();
  });
});

describe('startQuery', () => {
  test('loading, then data, then keeps data while refreshing', async () => {
    const seen: QueryState<number>[] = [];
    let n = 1;
    const q = startQuery(async () => n, (s) => seen.push(s));
    await tick();
    n = 2; q.refresh(); await tick();
    expect(seen).toEqual([{ status: 'loading' }, { status: 'ready', data: 1, refreshing: false }, { status: 'ready', data: 1, refreshing: true }, { status: 'ready', data: 2, refreshing: false }]);
  });
  test('a slow old answer never replaces a newer one', async () => {
    const a = deferred<string>(), b = deferred<string>(), list = [a, b];
    let last: QueryState<string> | null = null;
    const q = startQuery(() => list.shift()!.promise, (s) => { last = s; });
    await tick(); q.refresh(); await tick();
    b.resolve('new'); await tick();
    a.resolve('old'); await tick();
    expect(last).toEqual({ status: 'ready', data: 'new', refreshing: false });
  });
  test('errors keep the last good data as stale; a stopped query is silent', async () => {
    const seen: QueryState<number>[] = [], err = new LibError('X', 'y');
    let fail = false;
    const q = startQuery(() => { if (fail) throw err; return Promise.resolve(7); }, (s) => seen.push(s));
    await tick(); fail = true; q.refresh(); await tick();
    expect(seen.at(-1)).toEqual({ status: 'error', error: err, stale: 7 });
    const n = seen.length;
    q.refresh(); q.stop(); await tick(); q.refresh(); await tick();
    expect(seen.length).toBe(n + 1);
  });
});

describe('startPager', () => {
  const all = Array.from({ length: 7 }, (_, i) => i);
  const fetch = async (after: number | null) => {
    const from = after === null ? 0 : after + 1, rows = all.slice(from, from + 3);
    return { rows, next: from + 3 < all.length ? rows.at(-1)! : null };
  };
  const ready = (s: PagedState<number> | null) => { if (s?.status !== 'ready') throw new Error(`state is ${s?.status}`); return s; };
  test('reads pages in order, once per double call, and re-reads the open pages', async () => {
    let last: PagedState<number> | null = null;
    const spy = jest.fn(fetch), p = startPager(spy, (s) => { last = s; });
    await tick();
    p.loadMore(); p.loadMore(); await tick();
    expect(ready(last).rows).toEqual([0, 1, 2, 3, 4, 5]);
    expect(spy).toHaveBeenCalledTimes(2);
    p.refresh(); await tick();
    expect(ready(last).rows.length).toBe(6);
    p.loadMore(); await tick();
    expect(ready(last)).toMatchObject({ rows: all, hasMore: false });
    p.loadMore(); await tick();
    expect(spy).toHaveBeenCalledTimes(5);
  });
  test('a failed next page keeps the rows and can be tried again', async () => {
    let last: PagedState<number> | null = null, fail = false;
    const p = startPager(async (a: number | null) => { if (fail) throw new Error('boom'); return fetch(a); }, (s) => { last = s; });
    await tick(); fail = true; p.loadMore(); await tick();
    expect(ready(last)).toMatchObject({ rows: [0, 1, 2], hasMore: true, moreError: new Error('boom') });
    fail = false; p.loadMore(); await tick();
    expect(ready(last).rows.length).toBe(6);
  });
  test('a refresh during loadMore drops the old page', async () => {
    let last: PagedState<number> | null = null;
    const p = startPager(fetch, (s) => { last = s; });
    await tick(); p.loadMore(); p.refresh(); await tick();
    expect(ready(last).rows).toEqual([0, 1, 2]);
    p.loadMore(); await tick();
    expect(ready(last).rows.length).toBe(6);
  });
});

describe('createSaveGuard', () => {
  test('a double tap writes once, and a saved form stays shut until reset', async () => {
    const d = deferred<number>(), write = jest.fn(() => d.promise), g = createSaveGuard(true);
    const first = g.run(write);
    expect(await g.run(write)).toEqual({ ok: false, reason: 'busy' });
    d.resolve(5);
    expect(await first).toEqual({ ok: true, value: 5 });
    expect(await g.run(write)).toEqual({ ok: false, reason: 'done' });
    expect(write).toHaveBeenCalledTimes(1);
    g.reset();
    expect(await g.run(async () => 6)).toEqual({ ok: true, value: 6 });
  });
  test('a failed write reports the error and can be tried again', async () => {
    const g = createSaveGuard(true), error = new LibError('DB_CHECK', 'no');
    expect(await g.run(() => Promise.reject(error))).toEqual({ ok: false, reason: 'error', error });
    expect(g.state()).toBe('idle');
  });
  test('a failed follow-up never turns a save into a failure', async () => {
    const g = createSaveGuard(false), e = new Error('haptics');
    expect(await g.run(async () => 1, () => { throw e; })).toEqual({ ok: true, value: 1, afterError: e });
    expect(g.state()).toBe('idle');
  });
});

test('toast: the newest one shows, and an old timer cannot close it', () => {
  showToast({ message: 'a', tone: 'info' });
  const old = useToastStore.getState().current!;
  showToast({ message: 'b', tone: 'success', action: { label: 'Undo', onPress: () => undefined } });
  useToastStore.getState().dismiss(old.id);
  expect(useToastStore.getState().current).toMatchObject({ message: 'b', duration: 10_000 });
});

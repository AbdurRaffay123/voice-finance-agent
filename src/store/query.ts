import type { Page } from '@/db/sqldb';

export type QueryState<T> =
  | { status: 'loading' }
  /** `stale` is the last good data, when a refresh failed. */
  | { status: 'error'; error: unknown; stale?: T }
  | { status: 'ready'; data: T; refreshing: boolean };
export interface Query { refresh: () => void; stop: () => void }

/** Runs a load, keeps only the newest answer, and never shows empty data while loading. */
export function startQuery<T>(load: () => Promise<T>, onState: (s: QueryState<T>) => void): Query {
  let run = 0, good: { data: T } | null = null, stopped = false;
  const refresh = () => {
    if (stopped) return;
    const mine = ++run;
    onState(good ? { status: 'ready', data: good.data, refreshing: true } : { status: 'loading' });
    // Deferred, so a load that throws synchronously is reported the same way.
    void Promise.resolve().then(load).then(
      (data) => { if (mine === run && !stopped) { good = { data }; onState({ status: 'ready', data, refreshing: false }); } },
      (error: unknown) => { if (mine === run && !stopped) onState({ status: 'error', error, ...(good ? { stale: good.data } : {}) }); },
    );
  };
  refresh();
  return { refresh, stop: () => { stopped = true; } };
}

export type PagedState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; rows: T[]; hasMore: boolean; loadingMore: boolean; moreError: unknown; refreshing: boolean };
export interface Pager { refresh: () => void; loadMore: () => void; stop: () => void }

/** Cursor paging. A refresh re-reads as many pages as were open, so the list does not jump back to the top. */
export function startPager<T, C>(fetch: (after: C | null) => Promise<Page<T, C>>, onState: (s: PagedState<T>) => void): Pager {
  let run = 0, pages = 1, rows: T[] = [], next: C | null = null, ready = false, busy = false, stopped = false;
  const emit = (extra: { loadingMore?: boolean; moreError?: unknown; refreshing?: boolean } = {}) =>
    onState({ status: 'ready', rows, hasMore: next !== null, loadingMore: false, moreError: null, refreshing: false, ...extra });
  const refresh = () => {
    if (stopped) return;
    const mine = ++run, want = pages;
    busy = false;
    if (ready) emit({ refreshing: true }); else onState({ status: 'loading' });
    void (async () => {
      const got: T[] = [];
      let after: C | null = null, read = 0;
      do {
        const p: Page<T, C> = await fetch(after);
        if (mine !== run || stopped) return;
        got.push(...p.rows);
        after = p.next;
        read += 1;
      } while (after !== null && read < want);
      rows = got; next = after; pages = read; ready = true;
      emit();
    })().catch((error: unknown) => { if (mine === run && !stopped) { ready = false; onState({ status: 'error', error }); } });
  };
  const loadMore = () => {
    if (stopped || !ready || busy || next === null) return;
    const mine = run, after = next;
    busy = true;
    emit({ loadingMore: true });
    void Promise.resolve().then(() => fetch(after)).then(
      (p) => { if (mine !== run || stopped) return; rows = [...rows, ...p.rows]; next = p.next; pages += 1; busy = false; emit(); },
      (moreError: unknown) => { if (mine !== run || stopped) return; busy = false; emit({ moreError }); },
    );
  };
  refresh();
  return { refresh, loadMore, stop: () => { stopped = true; } };
}

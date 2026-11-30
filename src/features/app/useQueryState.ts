import { useCallback, useEffect, useRef, useState } from 'react';
import type { Page, SqlDb } from '@/db/sqldb';
import { LibError } from '@/lib/currency';
import { onChanged, type DataTopic } from '@/store/events';
import { startPager, startQuery, type PagedState, type Pager, type Query, type QueryState } from '@/store/query';
import { useDb } from './DbProvider';

type Load<T> = (db: SqlDb) => Promise<T>;
const LOADING = { status: 'loading' } as const;

/** A load rebuilt on every render would query forever. Seen as more than 25 starts in one second. */
function useRunawayGuard(): () => boolean {
  const starts = useRef<number[]>([]);
  return useCallback(() => {
    const now = Date.now();
    starts.current = [...starts.current.filter((t) => now - t < 1000), now];
    return starts.current.length > 25;
  }, []);
}
const unstable = () => new LibError('QUERY_UNSTABLE', 'The load function changes on every render. Wrap it in useCallback.');

/**
 * Reads from SQLite and re-reads when one of `topics` changes. `load` must be a module function or useCallback: a new load means new
 * inputs, so the state goes back to loading instead of showing the old answer. `topics` is read once per mount of each load.
 */
export function useQueryState<T>(load: Load<T>, topics: readonly DataTopic[]): QueryState<T> & { refresh: () => void } {
  const db = useDb();
  const [held, setHeld] = useState<{ load: Load<T>; db: SqlDb; state: QueryState<T> } | null>(null);
  const [broken, setBroken] = useState(false);
  const query = useRef<Query | null>(null);
  const runaway = useRunawayGuard();
  const key = topics.join(',');
  useEffect(() => {
    if (broken) return;
    const looping = runaway();
    const q = startQuery(() => (looping ? Promise.reject(unstable()) : load(db)), (state) => { if (looping) setBroken(true); else setHeld({ load, db, state }); });
    query.current = q;
    const off = onChanged(key.split(',') as DataTopic[], q.refresh);
    return () => { off(); q.stop(); };
  }, [db, load, key, runaway, broken]);
  const refresh = useCallback(() => query.current?.refresh(), []);
  const state: QueryState<T> = broken ? { status: 'error', error: unstable() } : held && held.load === load && held.db === db ? held.state : LOADING;
  return { ...state, refresh };
}

type Fetch<T, C> = (db: SqlDb, after: C | null) => Promise<Page<T, C>>;
/** Cursor-paged list for FlashList: pass loadMore to onEndReached. Same rules for `fetch` as for load above. */
export function usePagedQuery<T, C>(fetch: Fetch<T, C>, topics: readonly DataTopic[]): PagedState<T> & { refresh: () => void; loadMore: () => void } {
  const db = useDb();
  const [held, setHeld] = useState<{ fetch: Fetch<T, C>; db: SqlDb; state: PagedState<T> } | null>(null);
  const [broken, setBroken] = useState(false);
  const pager = useRef<Pager | null>(null);
  const runaway = useRunawayGuard();
  const key = topics.join(',');
  useEffect(() => {
    if (broken) return;
    const looping = runaway();
    const p = startPager<T, C>((after) => (looping ? Promise.reject(unstable()) : fetch(db, after)), (state) => { if (looping) setBroken(true); else setHeld({ fetch, db, state }); });
    pager.current = p;
    const off = onChanged(key.split(',') as DataTopic[], p.refresh);
    return () => { off(); p.stop(); };
  }, [db, fetch, key, runaway, broken]);
  const refresh = useCallback(() => pager.current?.refresh(), []);
  const loadMore = useCallback(() => pager.current?.loadMore(), []);
  const state: PagedState<T> = broken ? { status: 'error', error: unstable() } : held && held.fetch === fetch && held.db === db ? held.state : LOADING;
  return { ...state, refresh, loadMore };
}

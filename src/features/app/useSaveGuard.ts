import { useCallback, useEffect, useRef, useState } from 'react';
import { errorLine } from '@/components/errorInfo';
import { createSaveGuard, type SaveGuard, type SaveResult } from '@/store/saveGuard';
import { showToast } from '@/store/toast';
import { haptics } from './haptics';

interface Options { /** true for a form that saves once and closes; false for switches and lists that save again and again. */ once: boolean }
/**
 * The only way to run a write from a button. `run(write, after)`: write must resolve after the DB confirms; after (navigate, toast,
 * notifyChanged) runs only then. A second tap is ignored. A failed write is in `error` until the next try.
 */
export function useSaveGuard({ once }: Options) {
  const [state, setState] = useState<'idle' | 'saving' | 'done'>('idle');
  const [error, setError] = useState<unknown>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const guard = useRef<SaveGuard | null>(null);
  const get = useCallback(() => (guard.current ??= createSaveGuard(once, (s) => { if (alive.current) setState(s); })), [once]);
  const run = useCallback(async <T>(write: () => Promise<T>, after?: (value: T) => void | Promise<void>): Promise<SaveResult<T>> => {
    if (get().state() === 'idle') setError(null);
    const r = await get().run(write, after);
    if (r.ok) {
      haptics.success();
      if (r.afterError !== undefined) showToast({ tone: 'error', message: `Saved, but a step after it failed. ${errorLine(r.afterError)}` });
    } else if (r.reason === 'error') {
      haptics.error();
      if (alive.current) setError(r.error ?? new Error('Unknown problem.'));
      else showToast({ tone: 'error', message: `Not saved. ${errorLine(r.error)}` });
    }
    return r;
  }, [get]);
  const reset = useCallback(() => { setError(null); get().reset(); }, [get]);
  return { run, reset, error, clearError: useCallback(() => setError(null), []), saving: state === 'saving', done: state === 'done', /** For Button disabled. */ locked: state !== 'idle' };
}

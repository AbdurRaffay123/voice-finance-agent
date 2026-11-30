export type SaveResult<T> =
  | { ok: true; value: T; /** Set when a follow-up step failed. The save itself stands. */ afterError?: unknown }
  | { ok: false; reason: 'error'; error: unknown }
  /** Ignored: a save is already running, or this form was already saved. */
  | { ok: false; reason: 'busy' | 'done' };
export interface SaveGuard { run: <T>(write: () => Promise<T>, after?: (value: T) => void | Promise<void>) => Promise<SaveResult<T>>; reset: () => void; state: () => 'idle' | 'saving' | 'done' }

/** once: after a success the guard stays shut until reset(), so a second tap during navigation cannot save again. */
export function createSaveGuard(once: boolean, onState?: (s: 'idle' | 'saving' | 'done') => void): SaveGuard {
  let state: 'idle' | 'saving' | 'done' = 'idle';
  const set = (s: typeof state) => { state = s; onState?.(s); };
  return {
    state: () => state,
    reset: () => { if (state === 'done') set('idle'); },
    run: async (write, after) => {
      if (state !== 'idle') return { ok: false, reason: state === 'saving' ? 'busy' : 'done' };
      set('saving');
      let value: Awaited<ReturnType<typeof write>>;
      try { value = await write(); } catch (error) { set('idle'); return { ok: false, reason: 'error', error }; }
      let afterError: unknown;
      try { await after?.(value); } catch (e) { afterError = e ?? new Error('Unknown follow-up error'); }
      set(once ? 'done' : 'idle');
      return afterError === undefined ? { ok: true, value } : { ok: true, value, afterError };
    },
  };
}

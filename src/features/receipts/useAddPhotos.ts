import { useCallback, useRef, useState } from 'react';
import { showToast } from '@/store/toast';
import { haptics } from '@/features/app/haptics';
import type { PhotoSource } from './capture';
import { addMessage, type AddOutcome } from './paths';

/** Runs one camera or gallery session, with a busy state for the buttons and the result said in a toast. */
export function useAddPhotos(add: (source: PhotoSource) => Promise<AddOutcome>) {
  const [working, setWorking] = useState<PhotoSource | null>(null);
  const [error, setError] = useState<unknown>(null);
  const running = useRef(false);
  const start = useCallback(async (source: PhotoSource) => {
    if (running.current) return;
    running.current = true;
    setWorking(source);
    setError(null);
    try {
      const r = await add(source), m = addMessage(r);
      if (r.failures.length > 0) haptics.error(); else if (r.added > 0) haptics.success();
      if (m) showToast({ tone: m.tone, message: m.message });
    } catch (e) { haptics.error(); setError(e); } finally { running.current = false; setWorking(null); }
  }, [add]);
  return { start, working, error, clearError: useCallback(() => setError(null), []) };
}

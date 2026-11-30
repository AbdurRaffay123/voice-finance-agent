import { useSyncExternalStore } from 'react';
import type { RecSnapshot } from './recorderCore';
import { recorder } from './service';

/** Renders when the state or the shown second changes, not on every sound buffer. */
export const useRecorder = (): RecSnapshot => useSyncExternalStore(recorder.subscribe, recorder.get);

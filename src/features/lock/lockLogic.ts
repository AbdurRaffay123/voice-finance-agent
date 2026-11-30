export interface LockState { phase: 'open' | 'covered' | 'locked'; leftAt: number | null }
export const startState = (lockOn: boolean): LockState => ({ phase: lockOn ? 'locked' : 'open', leftAt: null });

/** The app goes out of sight: covered at once, so nothing shows in the app switcher or for a moment on return. Only real background starts the clock. */
export function leave(s: LockState, now: number, background: boolean): LockState {
  if (s.phase === 'locked') return s;
  return { phase: 'covered', leftAt: s.leftAt ?? (background ? now : null) };
}
/** timeoutSeconds undefined (never chosen) = the strictest. A clock set back locks. An unlock that happened after leaving counts. */
export function comeBack(s: LockState, now: number, timeoutSeconds: number | undefined, unlockedAt: number | null): LockState {
  if (s.phase !== 'covered') return s;
  if (s.leftAt === null || (unlockedAt !== null && unlockedAt >= s.leftAt)) return { phase: 'open', leftAt: null };
  const away = now - s.leftAt;
  return { phase: away < 0 || away >= (timeoutSeconds ?? 0) * 1000 ? 'locked' : 'open', leftAt: null };
}

/** Choices in Settings. None is chosen for the user. */
export const TIMEOUTS = [{ value: 0, label: 'Right away' }, { value: 30, label: 'After 30 seconds' }, { value: 60, label: 'After 1 minute' }, { value: 300, label: 'After 5 minutes' }] as const;
export function timeoutLabel(seconds: number | undefined): string {
  if (seconds === undefined) return 'Right away';
  return TIMEOUTS.find((t) => t.value === seconds)?.label ?? `After ${seconds} seconds`;
}
/** Plain words for the phone's answer. null = the user closed the question, which is not an error. */
export function unlockProblem(code: string): { code: string; message: string } | null {
  switch (code) {
    case 'user_cancel': case 'app_cancel': case 'system_cancel': return null;
    case 'not_enrolled': case 'passcode_not_set': return { code: 'LOCK_NO_SCREEN_LOCK', message: 'This phone has no PIN, pattern, password or fingerprint. Set a screen lock in the phone settings, then try again.' };
    case 'lockout': return { code: 'LOCK_TOO_MANY_TRIES', message: 'Too many wrong tries. Lock the phone, unlock it with its PIN, then try again.' };
    case 'timeout': return { code: 'LOCK_TIMEOUT', message: 'It took too long. Try again.' };
    case 'not_available': return { code: 'LOCK_NOT_AVAILABLE', message: 'The fingerprint or face reader is not available right now. Try again, or use the phone PIN.' };
    case 'authentication_failed': case 'unable_to_process': return { code: 'LOCK_NOT_RECOGNISED', message: 'The phone did not recognise you. Try again.' };
    default: return { code: 'LOCK_FAILED', message: `The phone could not unlock the app (${code}). Try again.` };
  }
}

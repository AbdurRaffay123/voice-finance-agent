import * as LocalAuthentication from 'expo-local-authentication';
import { LibError } from '@/lib/currency';
import { unlockProblem } from './lockLogic';

let running = false, unlockedAt: number | null = null;
const listeners = new Set<() => void>();
/** The phone's own question may put the app in the background; that must not lock it again. */
export const isAsking = (): boolean => running;
export const lastUnlock = (): number | null => unlockedAt;
export function onAsked(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** Fingerprint, face, or the phone's PIN, pattern or password. false = the user closed the question. */
export async function askOwner(promptMessage: string): Promise<boolean> {
  if (running) return false;
  running = true;
  try {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel: 'Cancel', disableDeviceFallback: false, biometricsSecurityLevel: 'weak', requireConfirmation: false });
    if (r.success) { unlockedAt = Date.now(); return true; }
    const p = unlockProblem(r.error);
    if (p === null) return false;
    throw new LibError(p.code, p.message);
  } catch (e) {
    throw e instanceof LibError ? e : new LibError('LOCK_FAILED', `The phone could not ask for your unlock. ${e instanceof Error ? e.message : ''}`.trim());
  } finally {
    running = false;
    for (const fn of listeners) fn();
  }
}
/** Whether this phone has any screen lock. */
export async function phoneHasLock(): Promise<boolean> {
  return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;
}

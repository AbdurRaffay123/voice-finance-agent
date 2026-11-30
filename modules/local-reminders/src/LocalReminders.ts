import { requireOptionalNativeModule } from 'expo';

/** Local notifications with the phone's own alarm clock service. No network, no Firebase. Times are inexact: some minutes late is normal. */
export interface ReminderPermission { granted: boolean; canAskAgain: boolean }
export interface ScheduledReminder { id: string; at: number }
interface NativeReminders {
  getPermissionsAsync: () => Promise<ReminderPermission>;
  requestPermissionsAsync: () => Promise<ReminderPermission>;
  scheduleAsync: (id: string, atMillis: number, title: string, body: string) => Promise<void>;
  cancelAsync: (id: string) => Promise<void>;
  listAsync: () => Promise<ScheduledReminder[]>;
}
const native = requireOptionalNativeModule<NativeReminders>('LocalReminders');
/** iOS has no native part yet. */
function need(): NativeReminders {
  if (!native) throw new Error('[REMINDER_UNSUPPORTED] This phone cannot show reminders in this version of the app.');
  return native;
}
/** expo errors carry their code apart from the text; the app shows "[CODE] text". */
async function coded<T>(work: (n: NativeReminders) => Promise<T>): Promise<T> {
  const n = need();
  try { return await work(n); } catch (e) {
    const code = typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string' && /^[A-Z0-9_]+$/.test(e.code) ? e.code : 'REMINDER_FAILED';
    const text = e instanceof Error ? e.message : String(e);
    throw new Error(text.startsWith('[') ? text : `[${code}] ${text}`, { cause: e });
  }
}

export const isSupported = (): boolean => native !== null;
export const getPermission = (): Promise<ReminderPermission> => coded((n) => n.getPermissionsAsync());
/** Shows the system question on Android 13 and newer. */
export const requestPermission = (): Promise<ReminderPermission> => coded((n) => n.requestPermissionsAsync());
/**
 * The same id again replaces the earlier one; a time in the past fires at once. The text is stored unencrypted on the phone and can show
 * on the lock screen, so it must never hold a name or an amount.
 */
export const schedule = (id: string, at: number, title: string, body: string): Promise<void> => coded((n) => n.scheduleAsync(id, at, title, body));
/** Nothing happens when it does not exist or has already fired. */
export const cancel = (id: string): Promise<void> => coded((n) => n.cancelAsync(id));
/** Set and not yet fired. */
export const list = (): Promise<ScheduledReminder[]> => coded((n) => n.listAsync());

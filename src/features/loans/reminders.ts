import { useEffect } from 'react';
import * as loans from '@/db/queries/loans';
import * as settings from '@/db/queries/settings';
import { allPages, type SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { LibError } from '@/lib/currency';
import { onChanged } from '@/store/events';
import * as LocalReminders from '../../../modules/local-reminders';
import { REMINDER_PREFIX, reminderDiff } from './loanLogic';

// The text is stored outside the encrypted database and may show on the lock screen: no name, no amount.
const TITLE = 'Loan reminder', BODY = 'You asked to be reminded about a loan. Open VoiceLedger to see it.';

let chain: Promise<unknown> = Promise.resolve();
async function sync(db: SqlDb): Promise<void> {
  if (!LocalReminders.isSupported()) return;
  const on = (await settings.get(db, 'loanReminders')) === true;
  const rows = on ? await allPages((after: loans.LoanCursor | null) => loans.openLoans(db, { hasReminder: true }, after, 200)) : [];
  const wanted = rows.flatMap((l) => (l.reminderAt === null ? [] : [{ id: REMINDER_PREFIX + l.id, at: l.reminderAt }]));
  const diff = reminderDiff(wanted, await LocalReminders.list(), Date.now());
  for (const id of diff.cancel) await LocalReminders.cancel(id);
  for (const r of diff.set) await LocalReminders.schedule(r.id, r.at, TITLE, BODY);
}
/** Makes the phone's alarms match the ledger: paid, deleted and changed loans included. The ledger is the only source of truth. */
export function syncLoanReminders(db: SqlDb): Promise<void> {
  const next = chain.then(() => sync(db));
  chain = next.catch(() => undefined);
  return next;
}
/** Mount once near the root of the app (inside DbProvider). Also catches up after a restore or a clock change. */
export function useReminderSync(): void {
  const db = useDb();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Background upkeep: a problem is shown where the user sets a reminder, and it is tried again on the next change or start.
    const later = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { syncLoanReminders(db).catch(() => undefined); }, 800); };
    later();
    const off = onChanged(['transactions', 'settings'], later);
    return () => { off(); if (timer) clearTimeout(timer); };
  }, [db]);
}
/** Throws with what to do when the phone may not show reminders. Call before saving one. */
export async function ensureReminderPermission(): Promise<void> {
  const p = await LocalReminders.requestPermission();
  if (p.granted) return;
  throw new LibError('REMINDER_DENIED', p.canAskAgain ? 'Notifications are not allowed. Save again and choose Allow, or choose No reminder.' : 'Notifications are not allowed. Turn them on for VoiceLedger in the phone settings, or choose No reminder.');
}

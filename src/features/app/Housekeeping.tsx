import { useEffect } from 'react';
import { errorLine } from '@/components/errorInfo';
import { useReminderSync } from '@/features/loans/reminders';
import { photoCount, recoverLostPhotos, sweepOrphanFiles } from '@/features/receipts';
import { useVoiceHousekeeping } from '@/features/voice';
import { showToast } from '@/store/toast';
import { useDb } from './DbProvider';

/** Once per start (and after a restore), behind the app lock. Draws nothing. Its own problems never stop the app; the next start tries again. */
export function Housekeeping() {
  const db = useDb();
  useReminderSync();
  useVoiceHousekeeping();
  useEffect(() => {
    // A photo Android kept from a camera session it cut off is the user's data, so both outcomes are said. Sweeping waits for it.
    recoverLostPhotos(db).then(
      (n) => { if (n > 0) showToast({ tone: 'info', message: `${photoCount(n)} saved in Receipts from a camera session that was cut off`, duration: 10_000 }); },
      (e: unknown) => showToast({ tone: 'error', message: `A photo from a camera session that was cut off could not be saved. ${errorLine(e)}`, duration: 10_000 }),
    ).then(() => sweepOrphanFiles(db)).catch(() => undefined);
  }, [db]);
  return null;
}

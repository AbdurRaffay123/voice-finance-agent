import { diffDays, toLocalDate, type LocalDate } from '@/lib/dates';

export const BACKUP_REMINDER_DAYS = 30;
export type BackupStatus = { kind: 'never' } | { kind: 'ok' | 'old'; days: number };
/** lastBackupAt undefined = never confirmed. A clock set back counts as today, never as a negative age. */
export function backupStatus(lastBackupAt: number | undefined, today: LocalDate): BackupStatus {
  if (lastBackupAt === undefined) return { kind: 'never' };
  const days = Math.max(0, diffDays(toLocalDate(new Date(lastBackupAt)), today));
  return { kind: days > BACKUP_REMINDER_DAYS ? 'old' : 'ok', days };
}
export function backupAge(s: BackupStatus): string {
  if (s.kind === 'never') return 'You have no backup yet';
  return s.days === 0 ? 'Last backup: today' : s.days === 1 ? 'Last backup: yesterday' : `Last backup: ${s.days} days ago`;
}
/** Shown only when there is something to lose. */
export const needsReminder = (s: BackupStatus, hasEntries: boolean): boolean => hasEntries && s.kind !== 'ok';

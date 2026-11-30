import { LibError } from '@/lib/currency';
import { isPhotoName } from './archive';

export const FileNames = {
  backup: (date: string): string => `VoiceLedger-${date}.vlbackup`,
  csv: (date: string): string => `VoiceLedger-${date}.csv`,
  backupMime: 'application/octet-stream',
  /** Flat name inside the staging folder; only the app's own photo names pass. */
  staged: (archiveName: string): string => {
    if (!isPhotoName(archiveName)) throw new LibError('BACKUP_ENTRY_NAME', 'The backup contains a file name the app does not accept.');
    return archiveName.slice('files/'.length);
  },
};
export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
export const countText = (n: number, one: string, many: string): string => `${String(n).replace(/\B(?=(\d{3})+$)/g, ',')} ${n === 1 ? one : many}`;
export function progressText(step: 'password' | 'entries' | 'photos' | 'check', done: number, total: number): string {
  const pct = total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0;
  switch (step) {
    case 'password': return 'Preparing the password';
    case 'entries': return `Copying your entries, ${pct}%`;
    case 'photos': return `Copying photo ${Math.min(done + 1, total)} of ${total}`;
    case 'check': return `Checking the file, ${pct}%`;
  }
}
export function summaryLine(s: { entries: number; photos: number; missingPhotos: number }): string {
  return `${countText(s.entries, 'entry', 'entries')}, ${countText(s.photos, 'photo file', 'photo files')}${s.missingPhotos > 0 ? `. ${countText(s.missingPhotos, 'photo file was', 'photo files were')} already missing on the phone that made it` : ''}`;
}

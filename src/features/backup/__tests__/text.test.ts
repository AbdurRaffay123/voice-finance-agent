import { LIMITS } from '@/lib/limits';
import { countText, FileNames, fileSize, progressText, summaryLine } from '../fileNames';
import { passwordProblem, repeatProblem } from '../password';

test('file names: only the app\'s own photo names reach the disk', () => {
  expect(FileNames.staged('files/000003.jpg')).toBe('000003.jpg');
  for (const n of ['../x.jpg', 'files/../x.jpg', 'meta.json', 'files/000003.jpg/..']) expect(() => FileNames.staged(n)).toThrow('[BACKUP_ENTRY_NAME]');
  expect([FileNames.backup('2026-12-01'), FileNames.csv('2026-12-01')]).toEqual(['VoiceLedger-2026-12-01.vlbackup', 'VoiceLedger-2026-12-01.csv']);
});
test('passwords', () => {
  expect(passwordProblem('')).toBe('Type a password.');
  expect(passwordProblem('x'.repeat(LIMITS.backupPasswordMin - 1))).toContain(String(LIMITS.backupPasswordMin));
  expect(passwordProblem('aaaaaaaaaa')).toContain('Too easy');
  expect(passwordProblem(' '.repeat(10))).toContain('spaces');
  expect(passwordProblem('green river 9')).toBeNull();
  expect([repeatProblem('a', 'b'), repeatProblem('a', 'a')]).toEqual(['The two passwords are not the same.', null]);
});
test('plain wording', () => {
  expect([countText(1, 'entry', 'entries'), countText(12345, 'entry', 'entries')]).toEqual(['1 entry', '12,345 entries']);
  expect([fileSize(10), fileSize(2048), fileSize(3.5 * 1024 * 1024)]).toEqual(['1 KB', '2 KB', '3.5 MB']);
  expect(summaryLine({ entries: 1, photos: 0, missingPhotos: 2 })).toBe('1 entry, 0 photo files. 2 photo files were already missing on the phone that made it');
  expect([progressText('password', 0, 1), progressText('entries', 5, 10), progressText('photos', 9, 10), progressText('check', 0, 0)]).toEqual(['Preparing the password', 'Copying your entries, 50%', 'Copying photo 10 of 10', 'Checking the file, 0%']);
});

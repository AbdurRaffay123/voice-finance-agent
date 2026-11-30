import { Directory, File, Paths } from 'expo-file-system';

const shareDir = () => new Directory(Paths.cache, 'vl-share');
export const stagingRoot = (): Directory => new Directory(Paths.document, 'restore-staging');
export const quietly = (f: () => void): void => { try { f(); } catch { /* housekeeping: the next sweep tries again */ } };
/** Files a running job uses. The sweep leaves them alone. */
export const inUse = new Set<string>();
const SHARED_FOR_MS = 15 * 60_000;

/** At start and on return: plain exports and unfinished restores must not stay behind. Files just shared stay 15 minutes, because the other app may still be reading. */
export function sweepTemp(now = Date.now()): void {
  quietly(() => {
    const d = shareDir();
    if (!d.exists) return;
    for (const f of d.list()) if (f instanceof File && !inUse.has(f.uri) && now - (f.lastModified ?? 0) > SHARED_FOR_MS) quietly(() => f.delete());
  });
  quietly(() => {
    const d = stagingRoot();
    if (!d.exists) return;
    for (const x of d.list()) if (![...inUse].some((u) => u.replace(/\/$/, '') === x.uri.replace(/\/$/, ''))) quietly(() => x.delete());
  });
}
export function freshShareFile(name: string): File {
  sweepTemp();
  const d = shareDir();
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  const f = new File(d, name);
  if (f.exists) f.delete();
  f.create();
  return f;
}

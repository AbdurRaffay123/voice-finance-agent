import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { LibError } from '@/lib/currency';
import { MODEL_FILE_MAX, MODEL_HEAD, readModel, type ModelInfo } from './model';

const dir = () => new Directory(Paths.document, 'models');
/** A new name per import: the speech service reloads when the path changes. */
const NAME = /^imported-\d+\.bin$/;
const imported = (): File[] => (dir().exists ? dir().list().filter((f): f is File => f instanceof File && NAME.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : -1)) : []);
const quietly = (f: () => void): void => { try { f(); } catch { /* the next import cleans up */ } };
async function inspect(f: File): Promise<ModelInfo> {
  const size = f.size, h = f.open(FileMode.ReadOnly);
  try { return readModel(await h.readBytes(MODEL_HEAD), size); } finally { h.close(); }
}
/** null = none imported, the built-in model is used. Throws when the stored file is damaged. */
export async function importedModel(): Promise<{ info: ModelInfo; uri: string } | null> {
  const [f] = imported();
  return f ? { info: await inspect(f), uri: f.uri } : null;
}
/** For the speech service: the file path to give initWhisper, or null for the built-in model. A damaged import falls back, never blocks recording. */
export async function importedModelPath(): Promise<string | null> {
  try { return (await importedModel())?.uri ?? null; } catch { return null; }
}
/** Checks the file, copies it in under another name, checks the copy, then swaps. null = the user closed the picker. Nothing is ever downloaded. */
export async function importModel(): Promise<ModelInfo | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  const picked = new File(a.uri), next = new File(dir(), 'next.bin');
  try {
    if (!picked.exists || picked.size > MODEL_FILE_MAX) throw new LibError('MODEL_SIZE', 'This file could not be read or is too large for a speech model.');
    const info = await inspect(picked);
    if (!dir().exists) dir().create({ intermediates: true, idempotent: true });
    if (next.exists) next.delete();
    await picked.move(next);
    const placed = await inspect(new File(dir(), 'next.bin'));
    if (placed.bytes !== info.bytes) throw new LibError('MODEL_SIZE', 'The model was not copied completely. Check the free space and try again.');
    const old = imported();
    await new File(dir(), 'next.bin').move(new File(dir(), `imported-${Date.now()}.bin`));
    for (const f of old) quietly(() => f.delete());
    return placed;
  } finally {
    quietly(() => { const f = new File(dir(), 'next.bin'); if (f.exists) f.delete(); });
    quietly(() => { const f = new File(a.uri); if (f.uri.startsWith(Paths.cache.uri) && f.exists) f.delete(); });
  }
}
export async function removeImported(): Promise<void> {
  for (const f of imported()) f.delete();
  if (imported().length > 0) throw new LibError('MODEL_REMOVE', 'The imported model could not be removed. Try again.');
}

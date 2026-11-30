import * as Crypto from 'expo-crypto';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { createCipheriv, createDecipheriv } from 'react-native-quick-crypto';
import { KEY_RE, singleFlight } from '@/db/connect';
import type { GcmModule } from '@/features/app/gcm';
import { LibError } from '@/lib/currency';
import { makeAead } from './aead';
import { wavBytes } from './pcm';
import { AUDIO_DIR, audioIdOf, audioPathFor, MAGIC, NONCE, openAll, sealFrame, type Aead } from './sealed';

const KEY_NAME = 'voiceledger.audiokey.v1';
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const gcm = { createCipheriv, createDecipheriv } as unknown as GcmModule;
const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string): Uint8Array => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
const tell = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Kept in the phone's secure store, never in the database. Shared while running: two first uses must not make two keys. */
const loadKey = singleFlight(async (): Promise<Uint8Array> => {
  const saved = await SecureStore.getItemAsync(KEY_NAME, options);
  if (saved !== null && KEY_RE.test(saved)) return unhex(saved);
  if (saved !== null) throw new LibError('AUDIO_KEY_BAD', 'The key for recordings on this phone is damaged.');
  const fresh = hex(Crypto.getRandomBytes(32));
  await SecureStore.setItemAsync(KEY_NAME, fresh, options);
  if ((await SecureStore.getItemAsync(KEY_NAME, options)) !== fresh) throw new LibError('AUDIO_KEY_STORE', 'The key for recordings could not be saved on this phone.');
  return unhex(fresh);
});
const aead = async (): Promise<Aead> => makeAead(gcm, await loadKey());

const dir = (): Directory => new Directory(Paths.document, AUDIO_DIR);
const fileOf = (path: string): File => new File(dir(), `${audioIdOf(path)}.vla`);
const replayDir = (): Directory => new Directory(Paths.cache, 'voice-replay');

/** Where the next frame goes. A failed write is simply written again at the same place. */
const open = new Map<string, { size: number; frames: number }>();

export async function createRecording(id: string): Promise<void> {
  await loadKey(); // before any sound exists that could not be stored
  const d = dir();
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  const f = fileOf(audioPathFor(id));
  f.create({ overwrite: false });
  await f.write(MAGIC);
  open.set(id, { size: MAGIC.length, frames: 0 });
}
export async function appendRecording(id: string, pcm: Int16Array): Promise<void> {
  const at = open.get(id);
  if (!at) throw new LibError('AUDIO_CLOSED', 'This recording is not open for writing.');
  const frame = sealFrame(await aead(), id, at.frames, Crypto.getRandomBytes(NONCE), new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));
  const h = fileOf(audioPathFor(id)).open(FileMode.ReadWrite);
  try {
    h.offset = at.size;
    await h.writeBytes(frame);
  } catch (e) { throw new LibError('AUDIO_WRITE', `The recording could not be stored: ${tell(e)}`); }
  finally { h.close(); }
  at.size += frame.length; at.frames += 1;
}
export async function readRecording(path: string): Promise<Int16Array> {
  const f = fileOf(path);
  if (!f.exists) throw new LibError('AUDIO_GONE', 'The sound of this recording is no longer on this phone.');
  const { plain } = await openAll(await aead(), audioIdOf(path), await f.bytes(), () => new Promise((ok) => { setTimeout(ok, 0); }));
  return new Int16Array(plain.buffer, plain.byteOffset, Math.floor(plain.length / 2));
}
/** True when the file is gone afterwards. */
export function deleteRecording(path: string): boolean {
  try {
    const f = fileOf(path);
    open.delete(audioIdOf(path));
    if (f.exists) f.delete();
    return !f.exists;
  } catch { return false; }
}
/** Bytes on disk; null when there is no file. */
export function recordingSize(path: string): number | null {
  const f = fileOf(path);
  return f.exists ? f.size : null;
}
export function listRecordings(): { path: string; modifiedAt: number | null }[] {
  const d = dir();
  if (!d.exists) return [];
  return d.list().filter((f): f is File => f instanceof File && f.name.endsWith('.vla')).map((f) => ({ path: `${AUDIO_DIR}/${f.name}`, modifiedAt: f.lastModified }));
}
/** A readable copy in the cache, only while it plays. Always followed by dropReplays. */
export async function makeReplay(path: string): Promise<string> {
  const pcm = await readRecording(path), d = replayDir();
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  const f = new File(d, `${audioIdOf(path)}.wav`);
  f.create({ overwrite: true });
  await f.write(wavBytes(pcm));
  return f.uri;
}
export function dropReplays(): void {
  try { const d = replayDir(); if (d.exists) d.delete(); } catch { /* tried again at the next launch */ }
}

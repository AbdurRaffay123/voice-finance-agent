import { TAG_LEN as TAG } from '@/features/app/gcm';
import { LibError } from '@/lib/currency';

/**
 * Encrypted recording file, safe to append to while recording: "VLA1", then frames of
 * [u32 little-endian plain length][12-byte nonce][AES-256-GCM ciphertext][16-byte tag].
 * Each frame is bound to its recording id and position, so frames cannot be swapped. A kill can only tear the last frame.
 */
export interface Aead { seal(nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array): Uint8Array; /** Throws when the tag is wrong. */ open(nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Uint8Array }
export const MAGIC = Uint8Array.from([0x56, 0x4c, 0x41, 0x31]);
export const NONCE = 12, HEAD = 4 + NONCE;
/** 16 s of sound. A longer frame can only be damage. */
export const FRAME_MAX = 512 * 1024;

export function frameAad(id: string, index: number): Uint8Array {
  const s = `voiceledger-audio:${id}:${index}`;
  return Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
}
export function sealFrame(aead: Aead, id: string, index: number, nonce: Uint8Array, plain: Uint8Array): Uint8Array {
  if (nonce.length !== NONCE) throw new LibError('AUDIO_NONCE', `Expected ${NONCE} random bytes, got ${nonce.length}.`);
  if (plain.length === 0 || plain.length > FRAME_MAX) throw new LibError('AUDIO_FRAME', `A frame of ${plain.length} bytes cannot be stored.`);
  const body = aead.seal(nonce, frameAad(id, index), plain), out = new Uint8Array(HEAD + body.length);
  new DataView(out.buffer).setUint32(0, plain.length, true);
  out.set(nonce, 4); out.set(body, HEAD);
  return out;
}
/** Whole recording. `torn` = the last frame was cut off by a kill and left out. */
export async function openAll(aead: Aead, id: string, file: Uint8Array, pause: () => Promise<void> = async () => undefined): Promise<{ plain: Uint8Array; torn: boolean }> {
  if (file.length < MAGIC.length || MAGIC.some((b, i) => file[i] !== b)) throw new LibError('AUDIO_FORMAT', 'This recording file is not in the expected format.');
  const view = new DataView(file.buffer, file.byteOffset, file.length), parts: Uint8Array[] = [];
  let at = MAGIC.length, torn = false, size = 0;
  for (let index = 0; at < file.length; index++) {
    const len = at + HEAD <= file.length ? view.getUint32(at, true) : 0;
    const end = at + HEAD + len + TAG;
    if (at + HEAD > file.length || (len > 0 && len <= FRAME_MAX && end > file.length)) { torn = true; break; }
    if (len === 0 || len > FRAME_MAX) {
      // Space the phone reserved but never filled after a power cut.
      if (index > 0 && file.subarray(at).every((b) => b === 0)) { torn = true; break; }
      throw new LibError('AUDIO_DAMAGED', 'A part of this recording is damaged.');
    }
    let plain: Uint8Array;
    try { plain = aead.open(file.subarray(at + 4, at + HEAD), frameAad(id, index), file.subarray(at + HEAD, end)); }
    catch {
      if (index > 0 && end === file.length) { torn = true; break; }
      if (index === 0) throw new LibError('AUDIO_KEY', 'This recording cannot be opened with the key on this phone.');
      throw new LibError('AUDIO_DAMAGED', 'A part of this recording is damaged.');
    }
    parts.push(plain); size += plain.length; at = end;
    if (index % 8 === 7) await pause();
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return { plain: out, torn };
}
/** True when not one whole frame was written, so there is no sound to recover. */
export const isEmptyRecording = (fileSize: number): boolean => fileSize <= MAGIC.length + HEAD + TAG;

/** Only names this app makes: the row id plus .vla, inside the recordings folder. */
export const AUDIO_DIR = 'recordings';
export const audioPathFor = (id: string): string => `${AUDIO_DIR}/${id}.vla`;
export function audioIdOf(path: string): string {
  const m = /^recordings\/([0-9a-zA-Z-]{1,64})\.vla$/.exec(path);
  if (!m) throw new LibError('AUDIO_PATH', 'This recording has an unexpected file name.');
  return m[1]!;
}

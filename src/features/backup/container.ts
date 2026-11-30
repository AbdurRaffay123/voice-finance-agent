import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import { concat, TAG_LEN, utf8, type BackupCrypto, type ScryptParams } from './crypto';

/**
 * .vlbackup, version 1. All numbers are big-endian.
 *   0  8  "VLBACKUP"          8  1 version   9  1 key method (1 = scrypt)   10 1 cipher (1 = AES-256-GCM)
 *   11 1  log2 N              12 1 r         13 1 p                         14 2 zero
 *   16 4  part size           20 32 salt     52 8 nonce prefix              60 16 password check
 *   76    parts: ciphertext + 16-byte tag. Every part is full except the last.
 * Part nonce = prefix + part number. Associated data = the whole header + part number + 1 for the last part, so changed headers and
 * parts that are changed, moved, repeated, dropped or added all fail.
 */
export const MAGIC = 'VLBACKUP';
export const FORMAT_VERSION = 1;
export const HEADER_LEN = 76;
const CHECK_AT = 60, CHECK_LEN = 16;
/** 64 MB of memory per guess, twice over. Readers accept only the ranges below, so a hostile file cannot exhaust the phone. */
export const SCRYPT: ScryptParams = { log2N: 16, r: 8, p: 2 };
const MIN_LOG2N = 15, MAX_LOG2N = 17, MAX_P = 4;
export const CHUNK = 256 * 1024;
const MIN_CHUNK = 1024, MAX_CHUNK = 1024 * 1024;
export const MAX_FILE_BYTES = 4 * 1024 ** 3;

export interface ByteSource { size: number; /** Exactly `length` bytes, or fewer only at the end. */ read(offset: number, length: number): Promise<Uint8Array> }
export type ByteSink = (bytes: Uint8Array) => Promise<void>;

export function checkPassword(password: string): void {
  if (password.length < LIMITS.backupPasswordMin) throw new LibError('BACKUP_PASSWORD_SHORT', `The password needs at least ${LIMITS.backupPasswordMin} characters.`);
  if (password.length > LIMITS.backupPasswordMax) throw new LibError('BACKUP_PASSWORD_LONG', `The password can have at most ${LIMITS.backupPasswordMax} characters.`);
}
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]!), 0) === 0;

async function keys(c: BackupCrypto, password: string, salt: Uint8Array, params: ScryptParams): Promise<{ key: Uint8Array; check: Uint8Array }> {
  const okm = await c.deriveKey(password, salt, params);
  const h = c.sha256();
  h.update(utf8('VLBACKUP password check'));
  h.update(okm.subarray(32));
  const hex = h.hex();
  return { key: okm.slice(0, 32), check: Uint8Array.from({ length: CHECK_LEN }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16)) };
}
function nonceAt(header: Uint8Array, index: number): Uint8Array {
  const n = new Uint8Array(12);
  n.set(header.subarray(52, 60));
  new DataView(n.buffer).setUint32(8, index);
  return n;
}
function aadAt(header: Uint8Array, index: number, last: boolean): Uint8Array {
  const a = new Uint8Array(HEADER_LEN + 5);
  a.set(header);
  new DataView(a.buffer).setUint32(HEADER_LEN, index);
  a[HEADER_LEN + 4] = last ? 1 : 0;
  return a;
}

export interface Opened { header: Uint8Array; key: Uint8Array; chunk: number }
export interface Encryptor { write(b: Uint8Array): Promise<void>; /** Seals the last part. A file without it never opens. */ end(): Promise<void>; opened: Opened }

export async function createEncryptor(c: BackupCrypto, password: string, sink: ByteSink, opts: { params?: ScryptParams; chunk?: number } = {}): Promise<Encryptor> {
  checkPassword(password);
  const params = opts.params ?? SCRYPT, chunk = opts.chunk ?? CHUNK;
  const header = new Uint8Array(HEADER_LEN), v = new DataView(header.buffer);
  header.set(utf8(MAGIC));
  header.set([FORMAT_VERSION, 1, 1, params.log2N, params.r, params.p], 8);
  v.setUint32(16, chunk);
  header.set(c.random(32), 20);
  header.set(c.random(8), 52);
  const { key, check } = await keys(c, password, header.subarray(20, 52), params);
  header.set(check, CHECK_AT);
  readHeader(header); // what is written can be read
  await sink(header);
  let held: Uint8Array[] = [], size = 0, index = 0, total = HEADER_LEN, ended = false;
  const emit = async (plain: Uint8Array, last: boolean) => {
    const sealed = c.seal(key, nonceAt(header, index), aadAt(header, index, last), plain);
    index += 1;
    total += sealed.length;
    if (total > MAX_FILE_BYTES) throw new LibError('BACKUP_TOO_LARGE', 'The backup would be larger than 4 GB.');
    await sink(sealed);
  };
  return {
    opened: { header, key, chunk },
    write: async (b) => {
      if (ended) throw new LibError('BACKUP_ENDED', 'The backup was already closed.');
      held.push(b.slice());
      size += b.length;
      if (size <= chunk) return;
      let all = concat(held);
      while (all.length > chunk) { await emit(all.subarray(0, chunk), false); all = all.subarray(chunk); }
      held = [all.slice()];
      size = all.length;
    },
    end: async () => {
      if (ended) throw new LibError('BACKUP_ENDED', 'The backup was already closed.');
      ended = true;
      await emit(concat(held), true);
    },
  };
}

/** Checks everything that can be checked without the password. */
export function readHeader(h: Uint8Array): { params: ScryptParams; chunk: number; salt: Uint8Array; check: Uint8Array } {
  if (h.length < HEADER_LEN || !same(h.subarray(0, 8), utf8(MAGIC))) throw new LibError('BACKUP_NOT_A_BACKUP', 'This file is not a VoiceLedger backup. Choose a file that ends in .vlbackup.');
  if (h[8]! > FORMAT_VERSION) throw new LibError('BACKUP_VERSION', 'This backup was made by a newer version of the app. Update the app, then restore again.');
  const params = { log2N: h[11]!, r: h[12]!, p: h[13]! }, v = new DataView(h.buffer, h.byteOffset, h.byteLength), chunk = v.getUint32(16);
  if (h[8] !== FORMAT_VERSION || h[9] !== 1 || h[10] !== 1 || v.getUint16(14) !== 0 || params.log2N < MIN_LOG2N || params.log2N > MAX_LOG2N || params.r !== 8
    || params.p < 1 || params.p > MAX_P || chunk < MIN_CHUNK || chunk > MAX_CHUNK) {
    throw new LibError('BACKUP_HEADER', 'The start of this backup is damaged. Use another copy of the file.');
  }
  return { params, chunk, salt: h.slice(20, 52), check: h.slice(CHECK_AT, CHECK_AT + CHECK_LEN) };
}
function checkSize(size: number): void {
  if (size > MAX_FILE_BYTES) throw new LibError('BACKUP_TOO_LARGE', 'This file is larger than 4 GB, so it is not a valid backup.');
}
async function exactly(src: ByteSource, offset: number, length: number): Promise<Uint8Array> {
  const b = await src.read(offset, length);
  if (b.length !== length) throw new LibError('BACKUP_TRUNCATED', 'The backup file ends too early. Copy the file again, or use another backup.');
  return b;
}
export async function unlock(c: BackupCrypto, src: ByteSource, password: string): Promise<Opened> {
  checkSize(src.size);
  const header = Uint8Array.from(await src.read(0, Math.min(HEADER_LEN, src.size)));
  const { params, chunk, salt, check } = readHeader(header);
  if (src.size < HEADER_LEN + TAG_LEN) throw new LibError('BACKUP_TRUNCATED', 'The backup file ends too early. Copy the file again, or use another backup.');
  const k = await keys(c, password, salt, params);
  if (!same(k.check, check)) throw new LibError('BACKUP_PASSWORD_WRONG', 'The password is not right for this backup. Check capital letters and try again. Nothing was changed.');
  return { header, key: k.key, chunk };
}

export interface ChunkReader { next(): Promise<Uint8Array | null>; readonly parts: number }
/** Parts in order. null only after the authenticated last part, so a cut file can never look complete. */
export function openChunks(c: BackupCrypto, src: ByteSource, o: Opened): ChunkReader {
  checkSize(src.size);
  const body = src.size - HEADER_LEN, full = o.chunk + TAG_LEN;
  const parts = Math.max(1, Math.ceil(body / full)), lastSize = body - (parts - 1) * full;
  if (lastSize < TAG_LEN || (parts > 1 && lastSize === TAG_LEN)) throw new LibError('BACKUP_TRUNCATED', 'The backup file ends too early. Copy the file again, or use another backup.');
  let i = 0;
  return {
    parts,
    next: async () => {
      if (i >= parts) return null;
      const last = i === parts - 1;
      const sealed = await exactly(src, HEADER_LEN + i * full, last ? lastSize : full);
      const plain = c.open(o.key, nonceAt(o.header, i), aadAt(o.header, i, last), sealed);
      if (plain === null) throw new LibError('BACKUP_DAMAGED', `The backup was changed, cut short or damaged (part ${i + 1} of ${parts}). Nothing was restored. Use another copy of the file.`);
      i += 1;
      return plain;
    },
  };
}

import * as nodeCrypto from 'node:crypto';
import { createArchive } from '../archive';
import { createEncryptor, type ByteSource } from '../container';
import { concat, makeCrypto, type CryptoModule } from '../crypto';

export const crypto = makeCrypto(nodeCrypto as unknown as CryptoModule);
export const KDF = { log2N: 15, r: 8, p: 1 };
export const PASSWORD = 'correct horse';
export function memory() {
  const parts: Uint8Array[] = [];
  return { sink: async (b: Uint8Array) => { parts.push(b.slice()); }, bytes: () => concat(parts) };
}
export const source = (b: Uint8Array): ByteSource => ({ size: b.length, read: async (o, n) => b.subarray(o, o + n) });
export const bytes = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 251);
/** Bytes sealed as a container, whatever they are. */
export async function seal(plain: Uint8Array, chunk = 1024, password = PASSWORD): Promise<Uint8Array> {
  const m = memory(), e = await createEncryptor(crypto, password, m.sink, { params: KDF, chunk });
  await e.write(plain);
  await e.end();
  return m.bytes();
}
/** A valid archive of any entries, before encryption. */
export async function archiveOf(entries: readonly (readonly [string, Uint8Array])[]): Promise<Uint8Array> {
  const m = memory(), a = createArchive(crypto, m.sink);
  for (const [n, b] of entries) await a.add(n, b);
  await a.finish();
  return m.bytes();
}
/** One raw entry, no rules applied. */
export function rawEntry(name: string, data: Uint8Array, size = data.length): Uint8Array {
  const n = new TextEncoder().encode(name), h = new Uint8Array(6 + n.length), v = new DataView(h.buffer);
  v.setUint16(0, n.length); h.set(n, 2); v.setUint32(2 + n.length, size);
  return concat([h, data]);
}

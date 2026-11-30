import { createEncryptor, HEADER_LEN, MAX_FILE_BYTES, openChunks, readHeader, SCRYPT, unlock } from '../container';
import { concat, TAG_LEN } from '../crypto';
import { bytes, crypto, KDF, memory, PASSWORD, seal, source } from './helpers';

const CHUNK = 1024, FULL = CHUNK + TAG_LEN;
async function read(file: Uint8Array, password = PASSWORD): Promise<Uint8Array> {
  const src = source(file), r = openChunks(crypto, src, await unlock(crypto, src, password)), out: Uint8Array[] = [];
  for (let b = await r.next(); b; b = await r.next()) out.push(b);
  return concat(out);
}
const part = (f: Uint8Array, i: number) => f.subarray(HEADER_LEN + i * FULL, HEADER_LEN + (i + 1) * FULL);
const flip = (f: Uint8Array, at: number) => { const c = f.slice(); c[at] = c[at]! ^ 1; return c; };
let file: Uint8Array;
const plain = bytes(CHUNK * 3 + 100);
beforeAll(async () => { file = await seal(plain); });

test.each([0, 1, CHUNK - 1, CHUNK, CHUNK + 1, CHUNK * 3, CHUNK * 3 + 100])('%i bytes come back exactly', async (n) => {
  const p = bytes(n);
  expect(await read(await seal(p))).toEqual(p);
});
test('many small and big writes give the same content', async () => {
  const m = memory(), e = await createEncryptor(crypto, PASSWORD, m.sink, { params: KDF, chunk: CHUNK });
  for (const [a, b] of [[0, 3], [3, 3], [3, 2500], [2500, plain.length]] as const) await e.write(plain.subarray(a, b));
  await e.end();
  expect(await read(m.bytes())).toEqual(plain);
  await expect(e.write(plain)).rejects.toThrow('[BACKUP_ENDED]');
});
test('the default key work is at least 2^15 and two backups never share salt, key or bytes', async () => {
  expect(SCRYPT.log2N).toBeGreaterThanOrEqual(15);
  const other = await seal(plain);
  expect(other.subarray(20, HEADER_LEN)).not.toEqual(file.subarray(20, HEADER_LEN));
  expect(other.subarray(HEADER_LEN, HEADER_LEN + 64)).not.toEqual(file.subarray(HEADER_LEN, HEADER_LEN + 64));
});
test('wrong password', async () => { await expect(read(file, 'correct horsf')).rejects.toThrow('[BACKUP_PASSWORD_WRONG]'); });
test('the same password typed as other code points opens it', async () => {
  expect(await read(await seal(plain, CHUNK, 'cafe\u0301 1234'), 'caf\u00e9 1234')).toEqual(plain);
});
test('password length limits', async () => {
  await expect(seal(plain, CHUNK, '1234567')).rejects.toThrow('[BACKUP_PASSWORD_SHORT]');
  await expect(seal(plain, CHUNK, 'x'.repeat(129))).rejects.toThrow('[BACKUP_PASSWORD_LONG]');
});
test('every changed byte in the body is found', async () => {
  for (const at of [HEADER_LEN, HEADER_LEN + CHUNK, HEADER_LEN + FULL + 5, file.length - 1]) await expect(read(flip(file, at))).rejects.toThrow('[BACKUP_DAMAGED]');
});
test('every changed byte in the header is refused', async () => {
  for (let at = 0; at < HEADER_LEN; at++) await expect(read(flip(file, at))).rejects.toThrow(/^\[BACKUP_(NOT_A_BACKUP|VERSION|HEADER|PASSWORD_WRONG|DAMAGED|TRUNCATED)\]/);
}, 60_000);
test('the header is authenticated even when the key is right', async () => {
  const src = source(file), o = await unlock(crypto, src, PASSWORD);
  await expect(openChunks(crypto, src, { ...o, header: flip(o.header, 14) }).next()).rejects.toThrow('[BACKUP_DAMAGED]');
});
test('cut anywhere: inside a part, exactly between parts, inside the header', async () => {
  for (const n of [file.length - 1, HEADER_LEN + FULL * 3, HEADER_LEN + FULL * 2, HEADER_LEN + FULL, HEADER_LEN + FULL + 3, HEADER_LEN + TAG_LEN, HEADER_LEN + 3, HEADER_LEN]) {
    await expect(read(file.subarray(0, n))).rejects.toThrow(/^\[BACKUP_(DAMAGED|TRUNCATED)\]/);
  }
  await expect(read(file.subarray(0, 40))).rejects.toThrow('[BACKUP_NOT_A_BACKUP]');
  await expect(read(new Uint8Array(0))).rejects.toThrow('[BACKUP_NOT_A_BACKUP]');
});
test('parts moved, repeated, dropped or taken from another backup', async () => {
  const h = file.subarray(0, HEADER_LEN), [a, b, c, d] = [0, 1, 2, 3].map((i) => part(file, i)) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
  const other = await seal(plain);
  for (const parts of [[h, b, a, c, d], [h, a, a, c, d], [h, a, c, d], [h, a, b, c, d, d], [h, a, part(other, 1), c, d], [h, a, b, d, c]]) {
    await expect(read(concat(parts))).rejects.toThrow(/^\[BACKUP_(DAMAGED|TRUNCATED)\]/);
  }
});
test('extra bytes at the end', async () => {
  for (const n of [1, 16, 17, FULL]) await expect(read(concat([file, new Uint8Array(n)]))).rejects.toThrow(/^\[BACKUP_(DAMAGED|TRUNCATED)\]/);
});
test('a file that shrinks while it is read', async () => {
  const src = source(file), o = await unlock(crypto, src, PASSWORD);
  await expect(openChunks(crypto, { size: file.length, read: async (at, n) => file.subarray(at, at + n - 1) }, o).next()).rejects.toThrow('[BACKUP_TRUNCATED]');
});
test('oversized file and hostile key settings are refused before any work', async () => {
  const spy = jest.fn();
  const c = { ...crypto, deriveKey: spy };
  await expect(unlock(c, { size: MAX_FILE_BYTES + 1, read: async () => file }, PASSWORD)).rejects.toThrow('[BACKUP_TOO_LARGE]');
  const set = (at: number, v: number) => { const f = file.slice(); f[at] = v; return f; };
  for (const f of [set(11, 30), set(11, 14), set(12, 255), set(13, 0), set(13, 200), set(16, 255), set(9, 2), set(10, 9)]) await expect(unlock(c, source(f), PASSWORD)).rejects.toThrow('[BACKUP_HEADER]');
  expect(() => readHeader(set(8, 2))).toThrow('[BACKUP_VERSION]');
  expect(spy).not.toHaveBeenCalled();
});

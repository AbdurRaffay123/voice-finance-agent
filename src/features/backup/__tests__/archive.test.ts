import { createArchive, entryKind, ENTRY_LIMITS, readArchive } from '../archive';
import { concat, utf8 } from '../crypto';
import { archiveOf, bytes, crypto, memory, rawEntry } from './helpers';

const chunks = (b: Uint8Array, n = 100) => { let at = 0; return { parts: 1, next: async () => { if (at >= b.length) return null; const x = b.subarray(at, at + n); at += n; return x; } }; };
const none = { meta: async () => undefined, rows: async () => undefined, photo: async () => null };
const read = (b: Uint8Array, n?: number) => readArchive(crypto, chunks(b, n), none);
const meta = ['meta.json', utf8('{}')] as const;
const page = ['rows/people/000000.json', utf8('[[1]]')] as const;
const manifest = (entries: unknown) => rawEntry('manifest.json', utf8(JSON.stringify({ entries })));

test.each([1, 7, 100, 100_000])('read in pieces of %i bytes', async (n) => {
  const photo = bytes(5000), got: Uint8Array[] = [], rows: unknown[] = [];
  const b = await archiveOf([meta, page, ['files/000000.jpg', photo]]);
  const r = await readArchive(crypto, chunks(b, n), { meta: async () => undefined, rows: async (name, j) => { rows.push([name, j]); }, photo: async () => ({ write: async (x) => { got.push(x.slice()); }, close: async () => undefined }) });
  expect(concat(got)).toEqual(photo);
  expect(rows).toEqual([['rows/people/000000.json', [[1]]]]);
  expect(r.entries).toBe(3);
});
test('only known names: no path can leave the folder', async () => {
  for (const n of ['../x.jpg', 'files/../../a.jpg', 'files/000000.exe', '/etc/passwd', 'files\\000000.jpg', 'files/1.jpg', 'rows/People/000000.json', 'rows/people/0.json', 'C:/a', '', 'files/000000.jpg/', 'files/000000.jpg\n', 'Meta.json']) {
    expect(() => entryKind(n)).toThrow('[BACKUP_ENTRY_NAME]');
    if (n) await expect(read(concat([await archiveOf([meta]).then((b) => b.subarray(0, 6 + 9 + 2)), rawEntry(n, bytes(3))]))).rejects.toThrow('[BACKUP_ENTRY_NAME]');
  }
});
test('limits on size, name length and count', async () => {
  const start = rawEntry(...meta);
  await expect(read(concat([start, rawEntry('files/000000.jpg', bytes(10), ENTRY_LIMITS.photo + 1)]))).rejects.toThrow('[BACKUP_ENTRY_SIZE]');
  await expect(read(concat([start, rawEntry('rows/people/000000.json', bytes(10), ENTRY_LIMITS.rowsPage + 1)]))).rejects.toThrow('[BACKUP_ENTRY_SIZE]');
  await expect(read(concat([start, new Uint8Array([255, 255]), bytes(70_000)]))).rejects.toThrow('[BACKUP_ENTRY_NAME]');
  await expect(read(concat([start, rawEntry('files/000000.jpg', bytes(10), 5000)]))).rejects.toThrow('[BACKUP_CONTENT]');
  await expect(createArchive(crypto, memory().sink).addStream('files/000000.jpg', ENTRY_LIMITS.photo + 1, async () => null)).rejects.toThrow('[BACKUP_ENTRY_SIZE]');
});
test('order, repeats and data after the end', async () => {
  const ok = await archiveOf([meta, page]);
  await expect(read(await archiveOf([page]))).rejects.toThrow('[BACKUP_ORDER]');
  await expect(read(concat([rawEntry(...meta), rawEntry(...meta)]))).rejects.toThrow('[BACKUP_ENTRY_TWICE]');
  await expect(read(concat([rawEntry(...meta), rawEntry(...page), rawEntry(...page)]))).rejects.toThrow('[BACKUP_ENTRY_TWICE]');
  await expect(read(concat([ok, rawEntry('files/000001.jpg', bytes(2))]))).rejects.toThrow('[BACKUP_EXTRA]');
  await expect(read(new Uint8Array(0))).rejects.toThrow('[BACKUP_MANIFEST]');
});
test('manifest must match exactly', async () => {
  const sha = (b: Uint8Array) => { const h = crypto.sha256(); h.update(b); return h.hex(); };
  const m = { name: meta[0], size: 2, sha256: sha(meta[1]) }, p = { name: page[0], size: page[1].length, sha256: sha(page[1]) };
  const body = concat([rawEntry(...meta), rawEntry(...page)]);
  await expect(read(concat([body, manifest([m, p])]))).resolves.toMatchObject({ entries: 2 });
  await expect(read(body)).rejects.toThrow('[BACKUP_MANIFEST]');
  for (const e of [[m], [m, p, { ...p, name: 'rows/people/000001.json' }], [m, m]]) await expect(read(concat([body, manifest(e)]))).rejects.toThrow('[BACKUP_MANIFEST]');
  for (const e of [[m, { ...p, sha256: sha(bytes(1)) }], [m, { ...p, size: 4 }], [m, { ...p, name: 'rows/people/000001.json' }]]) await expect(read(concat([body, manifest(e)]))).rejects.toThrow('[BACKUP_HASH]');
  for (const e of ['x', [{ ...m, extra: 1 }], [{ ...m, sha256: 'zz' }]]) await expect(read(concat([body, manifest(e)]))).rejects.toThrow('[BACKUP_MANIFEST]');
  await expect(read(concat([rawEntry('meta.json', utf8('{')), manifest([])]))).rejects.toThrow('[BACKUP_CONTENT]');
  await expect(read(concat([rawEntry('meta.json', new Uint8Array([0xff, 0xfe])), manifest([])]))).rejects.toThrow('[BACKUP_CONTENT]');
});
test('a photo that changes while it is copied stops the backup', async () => {
  for (const n of [9, 11]) {
    let left: Uint8Array | null = bytes(n);
    await expect(createArchive(crypto, memory().sink).addStream('files/000000.jpg', 10, async () => { const x = left; left = null; return x; })).rejects.toThrow('[BACKUP_PHOTO_CHANGED]');
  }
});

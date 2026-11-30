import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addCat, addPerson, migrations, openRaw, openTest, tx } from '@/db/__tests__/nodeDb';
import * as attachments from '@/db/queries/attachments';
import * as batches from '@/db/queries/batches';
import * as learned from '@/db/queries/learned';
import * as rates from '@/db/queries/rates';
import * as settings from '@/db/queries/settings';
import * as txq from '@/db/queries/transactions';
import { migrate } from '@/db/migrate';
import { makeDb, type SqlDb } from '@/db/sqldb';
import { openChunks, unlock } from '../container';
import { concat, utf8 } from '../crypto';
import { createBackup, prepareRestore, verifyBackup, type PhotoSource } from '../engine';
import { CHECKED_TABLES, createStage, DEVICE_SETTINGS, makeMeta, replaceAll, zMeta } from '../rows';
import { archiveOf, bytes, crypto, KDF, memory, PASSWORD, seal, source } from './helpers';

const NOW = 1_800_000_000_000;
const files = (m: Record<string, Uint8Array>): PhotoSource => ({
  size: (p) => m[p]?.length ?? null,
  open: (p) => { let at = 0; return { next: async () => { const b = m[p]!; if (at >= b.length) return null; const x = b.subarray(at, at + 700); at += 700; return x; }, close: () => undefined }; },
});
const PHOTOS = { 'receipts/a.jpg': bytes(3000), 'receipts/a-thumb.jpg': bytes(200, 2) };
async function seeded(): Promise<SqlDb> {
  const { db } = await openTest();
  await addCat(db, 'food'); await addCat(db, 'lunch', { parentId: 'food', keywords: ['biryani', 'کھانا'] });
  await addPerson(db, 'ali', 'Ali', ['bhai']);
  await batches.createDraft(db, { id: 'b1', transcript: 'spent five hundred', audioPath: 'audio/b1.wav', audioExpiresAt: 5, parserVersion: '1', draftJson: null }, 1);
  await txq.insertMany(db, [tx('t1', { categoryId: 'lunch', note: 'quote "x" \u0627 \n {}[]' }), tx('t2', { type: 'loan_given', personId: 'ali', amountMinor: 100_000_000_000_000, dueDate: '2026-12-31' }), tx('t3', { type: 'repayment_in', personId: 'ali' })], 10);
  await db.run("insert into loan_allocations (id, repayment_id, loan_id, amount_minor, created_at) values ('l1','t3','t2',1000,1)", []);
  await txq.softDelete(db, ['t1'], 20);
  await attachments.addMany(db, [{ id: 'a', filePath: 'receipts/a.jpg', thumbPath: 'receipts/a-thumb.jpg', mime: 'image/jpeg', sizeBytes: 3000, sha256: 'a'.repeat(64) }], { transactionId: 't2' }, 5);
  await rates.set(db, { id: 'r1', fromCurrency: 'USD', toCurrency: 'PKR', rateDecimal: '278.5', effectiveFrom: '2026-01-01' }, 1);
  await learned.upsert(db, { id: 'w1', term: 'tailor', kind: 'category', targetId: 'food' }, 1);
  await db.run("insert into budgets (id, category_id, amount_minor, currency, created_at, updated_at) values ('g1','food',5000,'PKR',1,1)", []);
  await settings.set(db, 'baseCurrency', 'PKR'); await settings.set(db, 'onboardingDone', true);
  await settings.set(db, 'appLockEnabled', true); await settings.set(db, 'lockTimeoutSeconds', 60); await settings.set(db, 'lastBackupAt', 7);
  return db;
}
async function backup(db: SqlDb, photos: PhotoSource = files(PHOTOS)) {
  const m = memory();
  const r = await createBackup({ db, crypto, password: PASSWORD, sink: m.sink, photos, now: NOW, kdf: KDF, chunk: 1024 });
  return { ...r, file: m.bytes() };
}
const prepare = (file: Uint8Array, got: Record<string, Uint8Array> = {}, password = PASSWORD) => prepareRestore({
  source: source(file), crypto, password, openStage: async () => openRaw().raw, migrations,
  photoSink: async (name) => { const parts: Uint8Array[] = []; return { write: async (b) => { parts.push(b.slice()); }, close: async () => { got[name] = concat(parts); } }; },
});
const swap = (db: SqlDb, p: Awaited<ReturnType<typeof prepare>>, now = NOW) => replaceAll(db, p.stage, { newPath: (n) => `receipts/new-${n.slice(6)}`, now });
const TABLES = ['attachments', 'budgets', 'categories', 'exchange_rates', 'learned_terms', 'loan_allocations', 'people', 'settings', 'transactions', 'voice_batches'];
const dump = async (db: SqlDb) => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await db.all<Record<string, unknown>>(`select * from ${t} order by 1`, [])] as const)));

test('every table has its own row check', async () => {
  const { db } = await openTest();
  const names = (await db.all<{ name: string }>("select name from sqlite_master where type='table' and name not like '\\_\\_%' escape '\\' and name not like 'sqlite%' order by name", [])).map((r) => r.name);
  expect(names).toEqual(TABLES);
  expect([...CHECKED_TABLES].sort()).toEqual(TABLES);
});
test('full round trip into another phone', async () => {
  const from = await seeded(), before = await dump(from), { file, summary, opened } = await backup(from);
  expect(summary).toEqual({ createdAt: NOW, entries: 3, photos: 2, missingPhotos: 0 });
  expect(await verifyBackup({ source: source(file), crypto, opened })).toEqual(summary);
  const got: Record<string, Uint8Array> = {}, p = await prepare(file, got);
  expect(p.summary).toEqual(summary);
  expect(Object.values(got)).toEqual(expect.arrayContaining(Object.values(PHOTOS)));

  const { db: to } = await openTest();
  await addCat(to, 'old'); await txq.insertMany(to, [tx('gone', { categoryId: 'old' })], 1);
  await batches.createDraft(to, { id: 'bx', transcript: '', audioPath: 'audio/bx.wav', audioExpiresAt: 5, parserVersion: '1', draftJson: null }, 1);
  await attachments.addMany(to, [{ id: 'z', filePath: 'receipts/z.jpg', thumbPath: 'receipts/z-thumb.jpg', mime: 'image/jpeg', sizeBytes: 1, sha256: 'b'.repeat(64) }], 'standalone', 5);
  await settings.set(to, 'appLockEnabled', false); await settings.set(to, 'hideInAppSwitcher', true); await settings.set(to, 'theme', 'dark');
  const r = await swap(to, p);
  expect(r.oldPhotos.sort()).toEqual(['receipts/z-thumb.jpg', 'receipts/z.jpg']);
  expect(r.oldAudio).toEqual(['audio/bx.wav']);
  const after = await dump(to);
  for (const t of TABLES.filter((x) => !['settings', 'attachments', 'voice_batches'].includes(x))) expect(after[t]).toEqual(before[t]);
  expect(after.attachments).toEqual([{ ...before.attachments![0]!, file_path: expect.stringMatching(/^receipts\/new-00000[01]\.jpg$/), thumb_path: expect.stringMatching(/^receipts\/new-00000[01]\.jpg$/) }]);
  expect(after.voice_batches).toEqual([{ ...before.voice_batches![0]!, audio_path: null, audio_expires_at: null, audio_deleted_at: NOW }]);
  expect(await settings.getAll(to)).toEqual({ baseCurrency: 'PKR', onboardingDone: true, appLockEnabled: false, hideInAppSwitcher: true, lastBackupAt: NOW });
});
test('the settings of a phone never travel, and nothing readable is in the file', async () => {
  const db = await seeded(), { file } = await backup(db);
  const src = source(file), o = await unlock(crypto, src, PASSWORD), r = openChunks(crypto, src, o), out: Uint8Array[] = [];
  for (let b = await r.next(); b; b = await r.next()) out.push(b);
  const plain = Buffer.from(concat(out)).toString('latin1');
  expect(plain).toContain('spent five hundred');
  for (const k of [...DEVICE_SETTINGS, 'dbkey', 'audio/b1.wav']) expect(plain).not.toContain(k);
  expect(Buffer.from(file).toString('latin1')).not.toMatch(/spent five|baseCurrency|Ali|biryani/);
});
test('wrong password, tampering and cutting stop before the stage is usable', async () => {
  const { file } = await backup(await seeded());
  await expect(prepare(file, {}, 'another one')).rejects.toThrow('[BACKUP_PASSWORD_WRONG]');
  const f = file.slice(); f[f.length >> 1] = f[f.length >> 1]! ^ 8;
  await expect(prepare(f)).rejects.toThrow('[BACKUP_DAMAGED]');
  await expect(prepare(file.subarray(0, file.length - 1200))).rejects.toThrow(/BACKUP_(DAMAGED|TRUNCATED)/);
});
test('a missing photo is named, kept as a row and reported', async () => {
  const { file, summary } = await backup(await seeded(), files({ 'receipts/a-thumb.jpg': PHOTOS['receipts/a-thumb.jpg'] }));
  expect(summary).toMatchObject({ photos: 1, missingPhotos: 1 });
  const p = await prepare(file), { db } = await openTest();
  await swap(db, p);
  expect((await db.all('select 1 from attachments', [])).length).toBe(1);
});
test('an empty ledger can be backed up and restored', async () => {
  const { db } = await openTest(), { file } = await backup(db), { db: to } = await openTest();
  await swap(to, await prepare(file));
  expect(await settings.get(to, 'lastBackupAt')).toBe(NOW);
});
test('a problem inside the swap rolls everything back', async () => {
  const { file } = await backup(await seeded()), p = await prepare(file);
  const to = await seeded(), before = await dump(to);
  let n = 0;
  await expect(replaceAll(to, p.stage, { newPath: () => { if (++n === 2) throw new Error('disk'); return 'receipts/x.jpg'; }, now: NOW })).rejects.toThrow('disk');
  expect(await dump(to)).toEqual(before);
  // Rows that break a column rule or a link, put into the stage behind the checks.
  await p.stage.raw.exec("PRAGMA foreign_keys=OFF; update transactions set person_id = 'nobody' where id = 't2'");
  await expect(swap(to, p)).rejects.toThrow(/BACKUP_LINKS|DB_FOREIGN_KEY/);
  expect(await dump(to)).toEqual(before);
  await p.stage.raw.exec("PRAGMA ignore_check_constraints=ON; update transactions set person_id = 'ali', amount_minor = -5 where id = 't2'");
  await expect(swap(to, p)).rejects.toThrow('[DB_CHECK]');
  expect(await dump(to)).toEqual(before);
  await to.run("update people set notes = 'still writable'", []);
});

/** A correctly encrypted and hashed backup with hostile content: what a person who knows the password could build. */
async function forged(change: (e: Map<string, unknown>) => void, extra: [string, Uint8Array][] = []) {
  const db = await seeded(), entries = new Map<string, unknown>();
  const { file } = await backup(db), src = source(file), r = openChunks(crypto, src, await unlock(crypto, src, PASSWORD)), out: Uint8Array[] = [];
  for (let b = await r.next(); b; b = await r.next()) out.push(b);
  const all = concat(out), v = new DataView(all.buffer), photos: [string, Uint8Array][] = [];
  for (let at = 0; at < all.length;) {
    const n = v.getUint16(at), name = Buffer.from(all.subarray(at + 2, at + 2 + n)).toString(), size = v.getUint32(at + 2 + n), data = all.subarray(at + 6 + n, at + 6 + n + size);
    at += 6 + n + size;
    if (name.startsWith('files/')) photos.push([name, data]); else if (name !== 'manifest.json') entries.set(name, JSON.parse(Buffer.from(data).toString()));
  }
  change(entries);
  return seal(await archiveOf([...[...entries].map(([n, j]) => [n, utf8(JSON.stringify(j))] as const), ...photos, ...extra]));
}
type Any = any;
const cell = (table: string, col: string, value: unknown, row = 0) => (e: Map<string, unknown>) => {
  const cols = (e.get('meta.json') as Any).tables[table].columns as string[];
  (e.get(`rows/${table}/000000.json`) as Any)[row][cols.indexOf(col)] = value;
};
test('a forged copy without changes is accepted (the cases below fail for their own reason)', async () => { await expect(prepare(await forged(() => undefined))).resolves.toBeTruthy(); });
test.each([
  ['amount not whole', cell('transactions', 'amount_minor', 1.5), 'BACKUP_ROW_INVALID'],
  ['amount as text', cell('transactions', 'amount_minor', '100'), 'BACKUP_ROW_INVALID'],
  ['amount negative', cell('transactions', 'amount_minor', -1), 'BACKUP_ROW_INVALID'],
  ['amount over the limit', cell('transactions', 'amount_minor', 100_000_000_000_001), 'BACKUP_ROW_INVALID'],
  ['unknown type', cell('transactions', 'type', 'gift'), 'BACKUP_ROW_INVALID'],
  ['unknown currency', cell('transactions', 'currency', 'ZZZ'), 'BACKUP_ROW_INVALID'],
  ['impossible date', cell('transactions', 'date', '2026-02-30'), 'BACKUP_ROW_INVALID'],
  ['note too long', cell('transactions', 'note', 'x'.repeat(501)), 'BACKUP_ROW_INVALID'],
  ['same id twice', cell('transactions', 'id', 't1', 1), 'BACKUP_ROW_INVALID'],
  ['missing person', cell('transactions', 'person_id', 'ghost', 1), 'BACKUP_LINKS'],
  ['object as value', cell('people', 'name', { a: 1 }), 'BACKUP_ROW_INVALID'],
  ['aliases not a list', cell('people', 'aliases_json', '{"a":1}'), 'DB_BAD_JSON'],
  ['color is not a color', cell('categories', 'color', 'red'), 'BACKUP_ROW_INVALID'],
  ['path outside the backup', cell('attachments', 'file_path', '../../databases/voiceledger.db'), 'BACKUP_ROW_INVALID'],
  ['photo of another name', cell('attachments', 'thumb_path', 'files/000099.jpg'), 'BACKUP_ROW_INVALID'],
  ['audio path', cell('voice_batches', 'audio_path', '/sdcard/x.wav'), 'BACKUP_ROW_INVALID'],
  ['rate zero', cell('exchange_rates', 'rate_decimal', '0'), 'BACKUP_ROW_INVALID'],
  ['budget for nothing', cell('budgets', 'category_id', 'ghost'), 'BACKUP_LINKS'],
  ['bad setting', cell('settings', 'value', '"ZZZ"'), 'BACKUP_ROW_INVALID'],
  ['newer schema', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).schemaWhen += 1e12; }, 'BACKUP_NEWER'],
  ['unknown schema', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).schemaWhen -= 1; }, 'BACKUP_SCHEMA'],
  ['unknown table', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).tables.evil = { columns: ['a'], rows: 0 }; }, 'BACKUP_SCHEMA'],
  ['unknown column', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).tables.people.columns.push('x'); }, 'BACKUP_SCHEMA'],
  ['fewer rows than said', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).tables.people.rows = 5; }, 'BACKUP_COUNT'],
  ['more rows than said', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).tables.people.rows = 0; }, 'BACKUP_COUNT'],
  ['fewer photos than said', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).photos = 9; }, 'BACKUP_COUNT'],
  ['more photos than said', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).photos = 1; }, 'BACKUP_COUNT'],
  ['missing list with a path', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).missing = ['../a']; }, 'BACKUP_META'],
  ['another app', (e: Map<string, unknown>) => { (e.get('meta.json') as Any).app = 'Other'; }, 'BACKUP_META'],
  ['a page left out', (e: Map<string, unknown>) => { e.delete('rows/people/000000.json'); }, 'BACKUP_COUNT'],
  ['a page out of order', (e: Map<string, unknown>) => { e.set('rows/people/000002.json', [[1]]); }, 'BACKUP_ORDER'],
  ['rows of an unknown table', (e: Map<string, unknown>) => { e.set('rows/evil/000000.json', [[1]]); }, 'BACKUP_ORDER'],
  ['a row too short', (e: Map<string, unknown>) => { (e.get('rows/people/000000.json') as Any)[0].pop(); }, 'BACKUP_ROW_INVALID'],
])('forged: %s', async (_n, change, code) => { await expect(prepare(await forged(change))).rejects.toThrow(`[${code}]`); });
test('a forged backup cannot switch the app lock off', async () => {
  const file = await forged((e) => { (e.get('rows/settings/000000.json') as Any).push(['appLockEnabled', 'false'], ['surprise', '1']); (e.get('meta.json') as Any).tables.settings.rows += 2; });
  const { db } = await openTest();
  await settings.set(db, 'appLockEnabled', true);
  await swap(db, await prepare(file));
  expect(await settings.get(db, 'appLockEnabled')).toBe(true);
  expect(await db.all("select 1 from settings where key = 'surprise'", [])).toEqual([]);
});
test('a backup from an older version goes through the migrations', async () => {
  const set = { journal: { entries: [...migrations.journal.entries, { idx: 1, when: migrations.journal.entries[0]!.when + 1, tag: '0001_more' }] }, migrations: { ...migrations.migrations, m0001: "ALTER TABLE people ADD COLUMN city text DEFAULT 'none'" } };
  const { file } = await backup(await seeded());
  const p = await prepareRestore({ source: source(file), crypto, password: PASSWORD, openStage: async () => openRaw().raw, migrations: set, photoSink: async () => ({ write: async () => undefined, close: async () => undefined }) });
  const o = openRaw(); await o.raw.exec('PRAGMA foreign_keys=ON'); await migrate(o.raw, set);
  const db = makeDb(o.raw);
  await swap(db, p);
  expect(await db.all('select name, city from people', [])).toEqual([{ name: 'Ali', city: 'none' }]);
  const { db: old } = await openTest();
  await expect(swap(old, p)).rejects.toThrow('[BACKUP_SCHEMA]');
});
test('5,000 entries keep their count and their exact total', async () => {
  const { db } = await openTest();
  await addCat(db, 'c');
  await txq.insertMany(db, Array.from({ length: 5000 }, (_, i) => tx(`x${i}`, { categoryId: 'c', amountMinor: i + 1 })), 1);
  const { file } = await backup(db), { db: to } = await openTest();
  await swap(to, await prepare(file));
  expect(await to.all('select count(*) as n, sum(amount_minor) as s from transactions', [])).toEqual([{ n: 5000, s: (5000 * 5001) / 2 }]);
}, 30_000);
test('meta and stage refuse nonsense', async () => {
  for (const m of [null, 1, {}, [], { app: 'VoiceLedger' }]) await expect(createStage(openRaw().raw, migrations, m)).rejects.toThrow('[BACKUP_META]');
  const { db } = await openTest();
  expect(zMeta.safeParse(await makeMeta(db, { createdAt: 1, photos: 0, missing: [] })).success).toBe(true);
});
test('no network, no logging, no plain Math.random in the backup code', () => {
  for (const f of ['crypto', 'container', 'archive', 'rows', 'engine', 'csvExport', 'reminder']) expect(readFileSync(join(__dirname, `../${f}.ts`), 'utf8')).not.toMatch(/fetch\(|https?:|XMLHttpRequest|console\.|Math\.random/);
});

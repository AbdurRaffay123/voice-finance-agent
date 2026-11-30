import { LIMITS, MAX_AMOUNT_MINOR } from '@/lib/limits';
import { migrate, type MigrationSet } from '../migrate';
import * as attachments from '../queries/attachments';
import * as categories from '../queries/categories';
import * as people from '../queries/people';
import * as transactions from '../queries/transactions';
import { IDS_MAX, makeDb, type SqlDb } from '../sqldb';
import { zTx } from '../validate';
import { addCat, addPerson, cat, day, migrations, openRaw, openTest, tx } from './nodeDb';

const TABLES = ['attachments', 'budgets', 'categories', 'exchange_rates', 'learned_terms', 'loan_allocations', 'people', 'settings', 'transactions', 'voice_batches'];
const row: Record<string, Record<string, string | number | null>> = {
  categories: { id: 'c', name: 'Food', icon: 'x', color: 'x', kind: 'expense', keywords_json: '[]', sort_order: 0, created_at: 1, updated_at: 1 },
  people: { id: 'p', name: 'Ali', aliases_json: '[]', phone: null, notes: null, created_at: 1, updated_at: 1 },
  voice_batches: { id: 'b', transcript: 't', parser_version: '1', status: 'draft', created_at: 1, updated_at: 1 },
  transactions: { id: 't', type: 'expense', amount_minor: 1, currency: 'PKR', source_name: null, date: '2026-01-01', note: null, person_id: null, category_id: null, origin: 'manual', created_at: 1, updated_at: 1 },
  learned_terms: { id: 'l', term: 'x', kind: 'category', category_id: 'c1', person_id: null, created_at: 1 },
  exchange_rates: { id: 'r', from_currency: 'USD', to_currency: 'PKR', rate_decimal: '278.5', effective_from: '2026-01-01', created_at: 1, updated_at: 1 },
  attachments: { id: 'a', transaction_id: null, draft_batch_id: null, draft_entry_id: null, file_path: 'f', thumb_path: 't', mime: 'image/jpeg', size_bytes: 1, sha256: 'x', created_at: 1 },
  budgets: { id: 'g', category_id: 'c1', amount_minor: 1, currency: 'PKR', created_at: 1, updated_at: 1 },
  loan_allocations: { id: 'a', repayment_id: 'r1', loan_id: 'l1', amount_minor: 1, created_at: 1 },
};
const insert = (db: SqlDb, table: string, o: Record<string, string | number | null>) => {
  const r = { ...row[table], ...o }, k = Object.keys(r);
  return db.run(`insert into ${table} (${k.join(',')}) values (${k.map(() => '?').join(',')})`, Object.values(r));
};

describe('migrations', () => {
  test('apply to an empty database, then do nothing', async () => {
    const { raw, db } = await openTest();
    const names = (await db.all<{ name: string }>("select name from sqlite_master where type='table' and name not like '\\_%' escape '\\' and name not like 'sqlite%' order by name", [])).map((r) => r.name);
    expect(names).toEqual(TABLES);
    expect(await migrate(raw, migrations)).toBe(0);
    expect(await db.all('PRAGMA foreign_keys', [])).toEqual([{ foreign_keys: 1 }]);
    expect(await db.all('PRAGMA integrity_check', [])).toEqual([{ integrity_check: 'ok' }]);
  });
  const next = (sql: string): MigrationSet => ({ journal: { entries: [...migrations.journal.entries, { idx: 99, when: 9e12, tag: '0099_next' }] }, migrations: { ...migrations.migrations, m0099: sql } });
  const create = /CREATE TABLE `transactions` \([\s\S]*?\n\);/.exec(migrations.migrations.m0000!)![0];
  test('a drizzle-style table rebuild keeps child rows of a seeded database', async () => {
    const { raw, db } = await openTest();
    await transactions.insertMany(db, [tx('t1')], 5);
    await attachments.addMany(db, [{ id: 'a1', filePath: 'f', thumbPath: 'th', mime: 'image/jpeg', sizeBytes: 1, sha256: 'a'.repeat(64) }], { transactionId: 't1' }, 5);
    const rebuild = ['PRAGMA foreign_keys=OFF;', create.replace('`transactions`', '`__new_transactions`').replaceAll('"transactions".', '"__new_transactions".'),
      'INSERT INTO `__new_transactions` SELECT * FROM `transactions`;', 'DROP TABLE `transactions`;', 'ALTER TABLE `__new_transactions` RENAME TO `transactions`;', 'PRAGMA foreign_keys=ON;'].join('--> statement-breakpoint\n');
    expect(await migrate(raw, next(rebuild))).toBe(1);
    expect(await attachments.forTransaction(db, 't1')).toHaveLength(1);
    expect(await db.all('PRAGMA foreign_keys', [])).toEqual([{ foreign_keys: 1 }]);
  });
  test('a failing or link-breaking migration changes nothing', async () => {
    const { raw, db } = await openTest();
    await addCat(db, 'c1'); await transactions.insertMany(db, [tx('t1', { categoryId: 'c1' })], 5);
    await expect(migrate(raw, next('DELETE FROM `categories`;'))).rejects.toThrow('[MIGRATION_FK]');
    await expect(migrate(raw, next('ALTER TABLE `people` ADD `x` text;--> statement-breakpoint\nBROKEN;'))).rejects.toThrow('[MIGRATION_FAILED]');
    expect(await categories.get(db, 'c1')).toBeDefined();
    expect(await db.all("select 1 from pragma_table_info('people') where name='x'", [])).toEqual([]);
    expect(await db.all('PRAGMA foreign_keys', [])).toEqual([{ foreign_keys: 1 }]);
  });
  test('a migration that would be skipped is an error, and nothing runs', async () => {
    const e0 = migrations.journal.entries[0]!, set = (idx: number, when: number): MigrationSet => ({ journal: { entries: [{ idx, when, tag: '0001_x' }, ...migrations.journal.entries] }, migrations: { ...migrations.migrations, m0001: 'create table zz(a)' } });
    for (const [idx, when] of [[1, e0.when - 1], [1, e0.when], [0, e0.when + 1]] as const) {
      await expect(migrate((await openTest()).raw, set(idx, when))).rejects.toThrow('[MIGRATION_ORDER]');
      const empty = openRaw();
      await expect(migrate(empty.raw, set(idx, when))).rejects.toThrow('[MIGRATION_ORDER]');
      expect(await empty.raw.all('select name from sqlite_master', [])).toEqual([]);
    }
    expect(await migrate(openRaw().raw, set(1, e0.when + 1))).toBe(2); // any order in the file is fine
  });
  test('a failed rollback of a migration is reported with the first error', async () => {
    const { raw } = await openTest();
    const bad = { ...raw, exec: (s: string) => (s === 'ROLLBACK' ? Promise.reject(new Error('disk gone')) : raw.exec(s)) };
    await expect(migrate(bad, next('BROKEN;'))).rejects.toThrow(/^\[MIGRATION_ROLLBACK\] 0099_next: .*syntax error.*; the rollback also failed: disk gone/);
  });
  test('data from a newer app is refused; a missing migration is named', async () => {
    const { raw } = await openTest();
    await migrate(raw, next('SELECT 1;'));
    await expect(migrate(raw, migrations)).rejects.toThrow('[DB_NEWER]');
    const empty = openRaw();
    await expect(migrate(empty.raw, { ...migrations, migrations: {} })).rejects.toThrow('[MIGRATION_MISSING]');
  });
});

describe('CHECK and key constraints', () => {
  const bad: [string, string, Record<string, string | number | null>, string][] = [
    ['zero amount', 'transactions', { amount_minor: 0 }, 'DB_CHECK'], ['negative amount', 'transactions', { amount_minor: -5 }, 'DB_CHECK'],
    ['amount over the cap', 'transactions', { amount_minor: MAX_AMOUNT_MINOR + 1 }, 'DB_CHECK'], ['currency of 2', 'transactions', { currency: 'PK' }, 'DB_CHECK'],
    ['date text', 'transactions', { date: 'yesterday' }, 'DB_CHECK'], ['timestamp as date', 'transactions', { date: '2026-01-01T00:00' }, 'DB_CHECK'],
    ['loan without person', 'transactions', { type: 'loan_given' }, 'DB_CHECK'], ['repayment without person', 'transactions', { type: 'repayment_out' }, 'DB_CHECK'],
    ['unknown person', 'transactions', { person_id: 'nobody' }, 'DB_FOREIGN_KEY'], ['unknown category', 'transactions', { category_id: 'nothing' }, 'DB_FOREIGN_KEY'],
    ['null amount', 'transactions', { amount_minor: null }, 'DB_NOT_NULL'], ['zero budget', 'budgets', { amount_minor: 0 }, 'DB_CHECK'],
    ['zero allocation', 'loan_allocations', { amount_minor: 0 }, 'DB_CHECK'], ['empty category name', 'categories', { name: '' }, 'DB_CHECK'],
    ['empty person name', 'people', { name: '' }, 'DB_CHECK'], ['empty learned term', 'learned_terms', { term: '' }, 'DB_CHECK'],
    ['unknown type', 'transactions', { type: 'gift', person_id: 'p1' }, 'DB_CHECK'], ['unknown origin', 'transactions', { origin: 'import' }, 'DB_CHECK'],
    ['fractional amount', 'transactions', { amount_minor: '1.5' }, 'DB_CHECK'], ['text amount', 'transactions', { amount_minor: 'ten' }, 'DB_CHECK'],
    ['date that does not exist', 'transactions', { date: '2026-02-30' }, 'DB_CHECK'], ['month 13', 'transactions', { date: '2026-13-01' }, 'DB_CHECK'], ['date now', 'transactions', { date: 'now' }, 'DB_CHECK'],
    ['due date text', 'transactions', { type: 'loan_given', person_id: 'p1', due_date: 'soon' }, 'DB_CHECK'], ['due date 31 Apr', 'transactions', { type: 'loan_given', person_id: 'p1', due_date: '2026-04-31' }, 'DB_CHECK'],
    ['unknown category kind', 'categories', { kind: 'loan' }, 'DB_CHECK'], ['unknown batch status', 'voice_batches', { status: 'done' }, 'DB_CHECK'],
    ['unknown learned kind', 'learned_terms', { kind: 'place' }, 'DB_CHECK'], ['learned without target', 'learned_terms', { category_id: null }, 'DB_CHECK'],
    ['learned with the wrong target', 'learned_terms', { kind: 'person' }, 'DB_CHECK'], ['learned with two targets', 'learned_terms', { person_id: 'p1' }, 'DB_CHECK'],
    ['fractional budget', 'budgets', { amount_minor: '1.5' }, 'DB_CHECK'], ['budget over the cap', 'budgets', { amount_minor: MAX_AMOUNT_MINOR + 1 }, 'DB_CHECK'], ['budget currency', 'budgets', { currency: 'RUPEE' }, 'DB_CHECK'],
    ['fractional allocation', 'loan_allocations', { amount_minor: '1.5' }, 'DB_CHECK'], ['allocation over the cap', 'loan_allocations', { amount_minor: MAX_AMOUNT_MINOR + 1 }, 'DB_CHECK'],
    ['rate date', 'exchange_rates', { effective_from: '2026-1-1' }, 'DB_CHECK'], ['rate date 29 Feb', 'exchange_rates', { effective_from: '2026-02-29' }, 'DB_CHECK'],
    ['rate from currency', 'exchange_rates', { from_currency: 'US' }, 'DB_CHECK'], ['rate to currency', 'exchange_rates', { to_currency: 'PKRS' }, 'DB_CHECK'], ['rate to itself', 'exchange_rates', { to_currency: 'USD' }, 'DB_CHECK'],
    ...['', '0', '0.00', '-1', '1e3', '.5', '1.', '1.2.3', '1,5', 'x', `${'1'.repeat(13)}.${'1'.repeat(12)}`].map((v): [string, string, Record<string, string>, string] => [`rate "${v}"`, 'exchange_rates', { rate_decimal: v }, 'DB_CHECK']),
    ['draft photo without entry', 'attachments', { draft_batch_id: 'bd' }, 'DB_CHECK'], ['draft entry without batch', 'attachments', { draft_entry_id: 'e' }, 'DB_CHECK'],
    ['photo of an entry and a draft', 'attachments', { transaction_id: 'l1', draft_batch_id: 'bd', draft_entry_id: 'e' }, 'DB_CHECK'],
    ['photo of no size', 'attachments', { size_bytes: 0 }, 'DB_CHECK'], ['fractional photo size', 'attachments', { size_bytes: '1.5' }, 'DB_CHECK'],
  ];
  test.each(bad)('%s is rejected', async (_n, table, o, code) => {
    const { db } = await openTest();
    await addCat(db, 'c1'); await addPerson(db, 'p1');
    await transactions.insertMany(db, [tx('l1', { type: 'loan_given', personId: 'p1' }), tx('r1', { type: 'repayment_in', personId: 'p1' })], 1);
    await insert(db, 'voice_batches', { id: 'bd' });
    await insert(db, table, {}); await db.run(`delete from ${table} where id = ?`, [row[table]!.id!]); // the base row is good
    await expect(insert(db, table, o)).rejects.toThrow(`[${code}]`);
  });
  test('good edge values pass', async () => {
    const { db } = await openTest();
    await addPerson(db, 'p1'); await insert(db, 'voice_batches', { id: 'bd' });
    await insert(db, 'transactions', { date: '2028-02-29' });
    await insert(db, 'transactions', { id: 't2', type: 'loan_given', person_id: 'p1', due_date: '2026-12-31' });
    await insert(db, 'attachments', { draft_batch_id: 'bd', draft_entry_id: 'e' });
    for (const [i, v] of ['1', '0.0036', `${'9'.repeat(12)}.${'9'.repeat(12)}`].entries()) await insert(db, 'exchange_rates', { id: `r${i}`, effective_from: day(i), rate_decimal: v });
    for (const [i, v] of ['draft', 'saved', 'undone'].entries()) await insert(db, 'voice_batches', { id: `s${i}`, status: v });
    await expect(db.run("delete from voice_batches where id = 'bd'", [])).rejects.toThrow('[DB_FOREIGN_KEY]'); // its photo would lose its place
  });
  test('photo queries use the photo indexes', async () => {
    const { db } = await openTest();
    const plan = async (sql: string) => (await db.all<{ detail: string }>(`explain query plan ${sql}`, [])).map((r) => r.detail).join(' | ');
    expect(await plan("select 1 from attachments where draft_batch_id = 'x' and deleted_at is null")).toContain('att_draft');
    expect(await plan('select 1 from attachments where deleted_at is not null order by deleted_at desc limit 5')).toContain('att_deleted');
    expect(await plan("select count(*) from attachments where transaction_id = 'x' and deleted_at is null")).toContain('att_tx');
    expect(await plan("select 1 from loan_allocations where loan_id = 'x'")).toContain('alloc_loan');
  });
  test('what the columns do not check, the query layer does', async () => {
    const { db } = await openTest();
    for (const o of [{ type: 'gift' }, { amountMinor: 1.5 }, { amountMinor: NaN }, { date: '2026-02-30' }, { currency: 'ZZZ' }, { origin: 'import' }, { dueDate: '2026-01-01' }, { extra: 1 }]) {
      await expect(transactions.insertMany(db, [tx('x', o as never)], 1)).rejects.toThrow('[DB_INVALID]');
    }
    expect((await db.all('select 1 from transactions', []))).toEqual([]);
  });
});

describe('limit parity', () => {
  const columns: [keyof typeof LIMITS, string, string][] = [
    ['note', 'transactions', 'note'], ['sourceName', 'transactions', 'source_name'], ['personName', 'people', 'name'], ['phone', 'people', 'phone'],
    ['personNotes', 'people', 'notes'], ['categoryName', 'categories', 'name'], ['learnedTerm', 'learned_terms', 'term'], ['transcript', 'voice_batches', 'transcript'],
  ];
  test.each(columns)('%s: the column accepts max and refuses max+1', async (key, table, col) => {
    const { db } = await openTest(), max = LIMITS[key];
    await addCat(db, 'c1');
    await insert(db, table, { [col]: 'x'.repeat(max) });
    await expect(insert(db, table, { id: 'other', [col]: 'x'.repeat(max + 1) })).rejects.toThrow('[DB_CHECK]');
  });
  test('amount cap: column and query layer agree', async () => {
    const { db } = await openTest();
    await insert(db, 'transactions', { amount_minor: MAX_AMOUNT_MINOR });
    expect(zTx.safeParse(tx('a', { amountMinor: MAX_AMOUNT_MINOR })).success).toBe(true);
    expect(zTx.safeParse(tx('a', { amountMinor: MAX_AMOUNT_MINOR + 1 })).success).toBe(false);
  });
  const list = (n: number, len: number) => Array.from({ length: n }, () => 'x'.repeat(len));
  test('JSON lists (no CHECK possible): aliases and keywords', async () => {
    const { db } = await openTest();
    const person = (aliases: string[]) => people.create(db, { id: `p${Math.random()}`, name: 'A', aliases, phone: null, notes: null }, 1);
    await person(list(LIMITS.aliasesMax, LIMITS.alias));
    await expect(person(list(LIMITS.aliasesMax + 1, 1))).rejects.toThrow('[DB_INVALID]');
    await expect(person(list(1, LIMITS.alias + 1))).rejects.toThrow('[DB_INVALID]');
    await categories.create(db, cat('c1', { keywords: list(LIMITS.keywordsMax, LIMITS.keyword) }), 1);
    await expect(categories.create(db, cat('c2', { keywords: list(LIMITS.keywordsMax + 1, 1) }), 1)).rejects.toThrow('[DB_INVALID]');
    await expect(categories.create(db, cat('c3', { keywords: list(1, LIMITS.keyword + 1) }), 1)).rejects.toThrow('[DB_INVALID]');
  });
  test('search, page and id-list limits', async () => {
    const { db } = await openTest();
    await transactions.list(db, { search: 'x'.repeat(LIMITS.search) }, null, 10);
    await expect(transactions.list(db, { search: 'x'.repeat(LIMITS.search + 1) }, null, 10)).rejects.toThrow('[SEARCH_TOO_LONG]');
    await expect(transactions.list(db, {}, null, 201)).rejects.toThrow('[PAGE_LIMIT]');
    await expect(transactions.softDelete(db, list(IDS_MAX + 1, 1), 1)).rejects.toThrow('[TOO_MANY_IDS]');
  });
  test('every limit is either a column, a list checked here, or has no stored text', () => {
    const covered = [...columns.map((c) => c[0]), 'alias', 'aliasesMax', 'keyword', 'keywordsMax', 'search', 'attachmentsPerEntry'];
    const notStored = ['recordingSeconds', 'backupPasswordMin', 'backupPasswordMax'];
    expect([...covered, ...notStored].sort()).toEqual(Object.keys(LIMITS).sort());
  });
});

describe('SqlDb', () => {
  test('rolls back, nests with savepoints, keeps outside statements out, and closes its handle', async () => {
    const { db } = await openTest();
    const put = (d: SqlDb, k: string) => d.run('insert into settings values (?, ?)', [k, '1']);
    const keys = async () => (await db.all<{ key: string }>('select key from settings order by key', [])).map((r) => r.key);
    await expect(db.tx(async (t) => { await put(t, 'a'); throw new Error('stop'); })).rejects.toThrow('stop');
    expect(await keys()).toEqual([]);
    await db.tx(async (t) => {
      await put(t, 'a');
      await expect(t.tx(async (u) => { await put(u, 'b'); await put(u, 'b'); })).rejects.toThrow('[DB_UNIQUE]');
      await t.tx((u) => put(u, 'c'));
    });
    expect(await keys()).toEqual(['a', 'c']);
    let leaked: SqlDb | undefined;
    const failing = db.tx(async (t) => { leaked = t; await put(t, 'd'); await new Promise((r) => setTimeout(r, 20)); throw new Error('late'); });
    const outside = put(db, 'e'); // queued behind the transaction, so its rollback cannot take it along
    await expect(failing).rejects.toThrow('late'); await outside;
    expect(await keys()).toEqual(['a', 'c', 'e']);
    await expect(leaked!.all('select 1', [])).rejects.toThrow('[TX_CLOSED]');
    await expect(db.all('select ?', [0.5])).rejects.toThrow('[DB_PARAM]');
    await expect(db.all('select ?', [undefined as never])).rejects.toThrow('[DB_PARAM]');
  });
  describe('a rollback that fails', () => {
    const put = (d: SqlDb, k: string) => d.run('insert into settings values (?, ?)', [k, '1']);
    const faulty = async (fail: (sql: string) => boolean) => {
      const { raw, native } = await openTest(); let broke = 0;
      const db = makeDb({ ...raw, exec: (s) => (fail(s) ? Promise.reject(new Error('io')) : raw.exec(s)) }, () => { broke += 1; });
      return { db, native, broke: () => broke };
    };
    test('blocks every later call and keeps the first error', async () => {
      let once = true;
      const { db, broke } = await faulty((s) => s === 'ROLLBACK' && once && !(once = false));
      const failing = db.tx(async (t) => { await put(t, 'a'); throw new Error('first'); }), queued = put(db, 'b');
      const [x, y] = await Promise.allSettled([failing, queued]);
      expect([(x as PromiseRejectedResult).reason.message, (y as PromiseRejectedResult).reason.code]).toEqual(['[DB_ERROR] first', 'DB_BROKEN']);
      await expect(put(db, 'c')).rejects.toThrow('[DB_BROKEN]');
      await expect(db.all('select 1', [])).rejects.toThrow('[DB_BROKEN]');
      await expect(db.tx(async () => 1)).rejects.toThrow('[DB_BROKEN]');
      expect(broke()).toBe(1);
    });
    test('inside a nested change: the outer one cannot commit', async () => {
      const { db, native, broke } = await faulty((s) => s.startsWith('ROLLBACK TO'));
      await expect(db.tx(async (t) => { await put(t, 'a'); await t.tx(async (u) => { await put(u, 'b'); throw new Error('inner'); }).catch(() => undefined); })).rejects.toThrow('[DB_BROKEN]');
      expect(native.prepare('select count(*) as n from settings').get()).toEqual({ n: 0 });
      expect(broke()).toBe(1);
    });
    test('is harmless when SQLite already rolled back itself', async () => {
      const { db, broke } = await faulty(() => false);
      await expect(db.tx(async (t) => { await put(t, 'a'); await t.run('rollback', []); throw new Error('full'); })).rejects.toThrow('full');
      await put(db, 'b');
      expect([await db.all('select key from settings', []), broke()]).toEqual([[{ key: 'b' }], 0]);
    });
  });
  test('the raw handle and makeDb agree on an unmigrated database', async () => {
    await expect(makeDb(openRaw().raw).all('select * from transactions', [])).rejects.toThrow('[DB_ERROR]');
  });
});

import * as insights from '../queries/insights';
import * as people from '../queries/people';
import * as loans from '../queries/loans';
import * as q from '../queries/transactions';
import { type SqlDb, type SqlParam } from '../sqldb';
import { addCat, addPerson, day, openTest, rng } from './nodeDb';

/** 50,000 rows over about 2.7 years. Timings are node:sqlite on this machine, unencrypted: they show the plan, not phone speed. */
const N = 50000;
let db: SqlDb;
const plan = async (sql: string, params: readonly SqlParam[]) => (await db.all<{ detail: string }>(`explain query plan ${sql}`, params)).map((r) => r.detail).join(' | ');
const log: string[] = [];
async function timed<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const t = performance.now(), out = await fn();
  log.push(`${name}: ${(performance.now() - t).toFixed(1)} ms`);
  return out;
}
beforeAll(async () => {
  const o = await openTest(), r = rng(7);
  db = o.db;
  for (const c of ['a', 'b', 'c']) await addCat(db, c);
  await addCat(db, 'a1', { parentId: 'a' });
  for (let i = 0; i < 20; i += 1) await addPerson(db, `p${i}`);
  const ins = o.native.prepare(`insert into transactions (id, type, amount_minor, currency, category_id, person_id, date, note, origin, created_at, updated_at) values (?,?,?,?,?,?,?,?,'manual',?,?)`);
  o.native.exec('BEGIN');
  for (let i = 0; i < N; i += 1) {
    const loan = r.chance(0.04);
    ins.run(`t${i}`, loan ? r.pick(['loan_given', 'repayment_in', 'loan_taken', 'repayment_out']) : r.chance(0.9) ? 'expense' : 'income', r.int(1, 1e7), 'PKR', loan ? null : r.pick(['a', 'a1', 'b', 'c']), loan ? `p${r.int(0, 19)}` : null, day(r.int(0, 999)), `note ${i}`, i, i);
  }
  o.native.exec('COMMIT');
}, 120000);
afterAll(() => { process.stdout.write(`\n[perf, ${N} rows]\n${log.map((l) => `  ${l}`).join('\n')}\n`); });

test('the main list walks tx_date, not the whole table', async () => {
  const first = q.listSql({}, null, 50), p1 = await plan(first.sql, first.params);
  const deep = q.listSql({}, { date: day(500), createdAt: 1, id: 'x' }, 50), p2 = await plan(deep.sql, deep.params);
  log.push(`plan first page: ${p1}`, `plan deep page: ${p2}`);
  expect(p1).toMatch(/USING INDEX tx_date/);
  expect(p2).toMatch(/SEARCH transactions .*USING INDEX tx_date \(date<\?\)|SEARCH t USING INDEX tx_date \(date<\?\)/);
  expect(p1 + p2).not.toMatch(/tx_deleted/);
  expect((await timed('list first page (50)', () => q.list(db, {}, null, 50))).rows).toHaveLength(50);
  await timed('list deep page (50)', () => q.list(db, {}, { date: day(500), createdAt: 1, id: 'x' }, 50));
});
test('filters use their own index', async () => {
  for (const [f, index] of [[{ categoryIds: ['b'] }, 'tx_category'], [{ personId: 'p1' }, 'tx_person'], [{ types: ['income'] }, 'tx_type'], [{ from: day(10), to: day(40) }, 'tx_date']] as const) {
    const { sql, params } = q.listSql(f, null, 50);
    const p = await plan(sql, params);
    expect(p).toContain(`INDEX ${index}`);
    log.push(`plan ${JSON.stringify(f)}: ${p.split(' | SCAN t')[0]}`);
    await timed(`list ${JSON.stringify(f)}`, () => q.list(db, f, null, 50));
  }
});
test('heavy reads, timed', async () => {
  await timed('search that matches nothing (full scan)', () => q.list(db, { search: 'zzzz' }, null, 50));
  await timed('page through 20 x 50', async () => { let a: q.TxCursor | null = null; for (let i = 0; i < 20; i += 1) a = (await q.list(db, {}, a, 50)).next; });
  const R = { from: day(0), to: day(364) };
  await timed('totalsByCategory, 1 year', () => insights.totalsByCategory(db, R));
  await timed('dailySeries, 1 year', () => insights.dailySeries(db, R));
  await timed('totalsByType, 1 month', () => insights.totalsByType(db, { from: day(100), to: day(130) }));
  await timed('amountStats, all rows', () => insights.amountStats(db));
  await timed('balances', () => people.balances(db, { includeSettled: true }));
  await timed('openLoans (50)', () => loans.openLoans(db, {}, null, 50));
  await timed('person history (50)', () => people.history(db, 'p1', null, 50));
  await timed('duplicates', () => q.findDuplicates(db, { amountMinor: 5, currency: 'PKR', categoryId: 'a', date: day(5), excludeIds: [] }));
});
test('insights over a short range do not scan every row', async () => {
  let seen = '';
  const spy: SqlDb = { ...db, all: async <T>(sql: string, params: readonly SqlParam[]) => { seen = await plan(sql, params); return db.all<T>(sql, params); } };
  await insights.totalsByType(spy, { from: day(100), to: day(130) });
  log.push(`plan totalsByType: ${seen}`);
  expect(seen).toContain('INDEX tx_type (type=? AND date>? AND date<?)');
});

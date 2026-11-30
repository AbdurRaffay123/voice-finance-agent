import { addCat, addPerson, openTest, tx } from '@/db/__tests__/nodeDb';
import * as txq from '@/db/queries/transactions';
import { exportCsv, CSV_HEADERS } from '../csvExport';
import { backupAge, backupStatus, needsReminder } from '../reminder';

test('CSV: one header, every live entry once, exact amounts, formulas escaped, Trash left out', async () => {
  const { db } = await openTest();
  await addCat(db, 'Home'); await addCat(db, 'Paint', { parentId: 'Home' }); await addPerson(db, 'p', 'Ali');
  await txq.insertMany(db, [...Array.from({ length: 450 }, (_, i) => tx(`t${i}`)), tx('f', { categoryId: 'Paint', note: '=1+1, "x"', amountMinor: 150 }), tx('l', { type: 'loan_taken', personId: 'p', currency: 'JPY', amountMinor: 700 }), tx('gone')], 1);
  await txq.softDelete(db, ['gone'], 2);
  let out = '';
  expect(await exportCsv(db, async (t) => { out += t; })).toBe(452);
  const lines = out.split('\r\n');
  expect(lines[0]).toBe(`\ufeff${CSV_HEADERS.join(',')}`);
  expect(lines.length).toBe(454);
  expect(out).toContain(`Spent,out,1.50,PKR,Home,Paint,,,"'=1+1, ""x"""`);
  expect(out).toContain('You borrowed,in,700,JPY,,,Ali');
  expect(out).not.toContain('gone');
  expect(new Set(lines.slice(1, -1).map((l) => l.split(',').at(-1))).size).toBe(452);
});
test('CSV of an empty ledger is only the header', async () => {
  let out = '';
  expect(await exportCsv((await openTest()).db, async (t) => { out += t; })).toBe(0);
  expect(out.split('\r\n')).toHaveLength(2);
});
test('reminder after 30 days, only with entries', () => {
  const at = (d: string) => new Date(`${d}T09:00:00`).getTime();
  expect(backupStatus(undefined, '2026-12-01')).toEqual({ kind: 'never' });
  expect(backupStatus(at('2026-11-01'), '2026-12-01')).toEqual({ kind: 'ok', days: 30 });
  expect(backupStatus(at('2026-10-31'), '2026-12-01')).toEqual({ kind: 'old', days: 31 });
  expect(backupStatus(at('2026-12-05'), '2026-12-01')).toEqual({ kind: 'ok', days: 0 });
  expect([backupAge({ kind: 'never' }), backupAge({ kind: 'ok', days: 0 }), backupAge({ kind: 'ok', days: 1 }), backupAge({ kind: 'old', days: 40 })]).toEqual(['You have no backup yet', 'Last backup: today', 'Last backup: yesterday', 'Last backup: 40 days ago']);
  expect([needsReminder({ kind: 'never' }, false), needsReminder({ kind: 'never' }, true), needsReminder({ kind: 'old', days: 31 }, true), needsReminder({ kind: 'ok', days: 3 }, true)]).toEqual([false, true, true, false]);
});

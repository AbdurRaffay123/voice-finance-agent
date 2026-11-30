import { closeDb, getDb } from '../client';

/** expo modules are replaced by node:sqlite: this checks the open/reopen rules, not SQLCipher or the phone. */
const mockLog: string[] = [];
let mockFailRollback = false;
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => {
    const { openRaw } = jest.requireActual<typeof import('./nodeDb')>('./nodeDb'), { raw, native } = openRaw();
    mockLog.push('open');
    return {
      getAllAsync: async (s: string, p: never[]) => (s === 'PRAGMA cipher_version' ? [{ cipher_version: '4' }] : s === 'PRAGMA journal_mode=WAL' ? [{ journal_mode: 'wal' }] : raw.all(s, p)),
      runAsync: (s: string, p: never[]) => raw.run(s, p),
      execAsync: async (s: string) => { if (mockFailRollback && s === 'ROLLBACK') { mockFailRollback = false; throw new Error('io'); } return raw.exec(s); },
      closeAsync: async () => { await new Promise((r) => setTimeout(r, 10)); mockLog.push('close'); native.close(); },
    };
  },
}));
jest.mock('../keys', () => ({ DB_NAME: 'x.db', getDbKey: async () => 'ab'.repeat(32) }));
jest.mock('../migrations/migrations', () => ({ __esModule: true, get default() { return jest.requireActual<typeof import('./nodeDb')>('./nodeDb').migrations; } }));

const put = (k: string) => getDb().then((d) => d.run('insert into settings values (?, ?)', [k, '1']));
test('one connection; after a failed rollback the next getDb closes it and opens a new one', async () => {
  const [a, b] = await Promise.all([getDb(), getDb()]);
  expect([a === b, mockLog]).toEqual([true, ['open']]);
  await put('a');
  mockFailRollback = true;
  await expect(a.tx(async (t) => { await t.run('delete from settings', []); throw new Error('first'); })).rejects.toThrow('first');
  await expect(a.all('select 1', [])).rejects.toThrow('[DB_BROKEN]');
  const c = await getDb();
  expect([c === a, mockLog]).toEqual([false, ['open', 'close', 'open']]);
  await put('b');
  await closeDb();
  expect(mockLog).toEqual(['open', 'close', 'open', 'close']);
});

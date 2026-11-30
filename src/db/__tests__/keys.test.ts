import { getDbKey } from '../keys';

let mockStored: string | null = null, mockNext = 1;
const mockWait = () => new Promise<void>((r) => setTimeout(r, 2));
jest.mock('expo-crypto', () => ({ getRandomBytesAsync: async (n: number) => { const v = mockNext++; await mockWait(); return new Uint8Array(n).fill(v); } }));
jest.mock('expo-file-system', () => ({ File: class { exists = false; } }));
jest.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, getItemAsync: async () => { const v = mockStored; await mockWait(); return v; }, setItemAsync: async (_k: string, v: string) => { await mockWait(); mockStored = v; } }));
jest.mock('expo-sqlite', () => ({ defaultDatabaseDirectory: '/data/' }));

test('getDbKey called twice on first start gives the one stored key', async () => {
  const [a, b] = await Promise.all([getDbKey(), getDbKey()]);
  expect([a, b, await getDbKey()]).toEqual([mockStored, mockStored, mockStored]);
  expect(a).toBe('01'.repeat(32));
});

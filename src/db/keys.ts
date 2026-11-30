import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { defaultDatabaseDirectory } from 'expo-sqlite';
import { resolveKey, singleFlight } from './connect';

export const DB_NAME = 'voiceledger.db';
const KEY_NAME = 'voiceledger.dbkey.v1';
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export function dbFileExists(): boolean {
  const dir = String(defaultDatabaseDirectory).replace(/\/+$/, '');
  return new File(`${dir.startsWith('file:') ? '' : 'file://'}${dir}/${DB_NAME}`).exists;
}
/** Shared while running: two first starts at once must not make two keys. */
export const getDbKey: () => Promise<string> = singleFlight(() => resolveKey({
  get: () => SecureStore.getItemAsync(KEY_NAME, options), set: (hex) => SecureStore.setItemAsync(KEY_NAME, hex, options),
  random: (n) => Crypto.getRandomBytesAsync(n), dbExists: dbFileExists,
}));

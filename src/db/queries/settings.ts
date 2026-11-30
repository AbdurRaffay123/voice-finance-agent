import { z } from 'zod';
import { LibError } from '@/lib/currency';
import type { SqlDb } from '../sqldb';
import { valid, zCurrency, zStamp } from '../validate';

/** Every key and its type. Values are stored as JSON. The PIN hash and the database key live in the secure store, never here. */
export const SETTINGS = {
  baseCurrency: zCurrency, theme: z.enum(['system', 'light', 'dark']), onboardingDone: z.boolean(),
  appLockEnabled: z.boolean(), lockTimeoutSeconds: z.number().int().min(0).max(3600), hideInAppSwitcher: z.boolean(),
  audioRetentionDays: z.number().int().min(0).max(365), weekStartsOn: z.number().int().min(0).max(6), dayCutoffHour: z.number().int().min(0).max(23),
  lastBackupAt: zStamp, loanReminders: z.boolean(), budgetAlerts: z.boolean(), haptics: z.boolean(),
} as const;
export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]>;

function decode<K extends SettingKey>(key: K, text: string): SettingValue<K> {
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw new LibError('SETTING_INVALID', `Setting ${key} is not valid JSON.`); }
  const r = SETTINGS[key].safeParse(v);
  if (!r.success) throw new LibError('SETTING_INVALID', `Setting ${key} has a value this app does not accept.`);
  return r.data as SettingValue<K>;
}
/** undefined = never set; the caller decides what that means. */
export async function get<K extends SettingKey>(db: SqlDb, key: K): Promise<SettingValue<K> | undefined> {
  const [r] = await db.all<{ value: string }>('select value from settings where key = ?', [key]);
  return r && decode(key, r.value);
}
export async function getAll(db: SqlDb): Promise<{ [K in SettingKey]?: SettingValue<K> }> {
  const rows = await db.all<{ key: string; value: string }>('select key, value from settings where key in (select value from json_each(?))', [JSON.stringify(Object.keys(SETTINGS))]);
  return Object.fromEntries(rows.map((r) => [r.key, decode(r.key as SettingKey, r.value)]));
}
export async function set<K extends SettingKey>(db: SqlDb, key: K, value: SettingValue<K>): Promise<void> {
  if (!(key in SETTINGS)) throw new LibError('SETTING_UNKNOWN', `There is no setting ${key}.`);
  const v = valid<unknown>(SETTINGS[key], value, `Setting ${key}`);
  await db.run('insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value', [key, JSON.stringify(v)]);
}
export async function unset(db: SqlDb, key: SettingKey): Promise<void> {
  await db.run('delete from settings where key = ?', [key]);
}

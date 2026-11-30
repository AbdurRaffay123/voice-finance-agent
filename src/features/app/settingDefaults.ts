import type { SettingKey, SettingValue } from '@/db/queries/settings';

export type Settings = { [K in SettingKey]?: SettingValue<K> };
/** Display preferences only. Currency, app lock and backups are choices and have no default. */
export const SETTING_DEFAULTS = { theme: 'system', haptics: true, weekStartsOn: 1, dayCutoffHour: 0, audioRetentionDays: 7 } as const satisfies Settings;
export type DefaultKey = keyof typeof SETTING_DEFAULTS;
export const settingOr = <K extends DefaultKey>(s: Settings, key: K): SettingValue<K> => (s[key] ?? SETTING_DEFAULTS[key]) as SettingValue<K>;

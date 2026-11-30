import { SETTINGS } from '@/db/queries/settings';
import { SETTING_DEFAULTS, settingOr, type DefaultKey } from '../settingDefaults';

test('defaults are valid settings and cover display preferences only', () => {
  for (const k of Object.keys(SETTING_DEFAULTS) as DefaultKey[]) expect(SETTINGS[k].safeParse(SETTING_DEFAULTS[k]).success).toBe(true);
  for (const k of ['baseCurrency', 'appLockEnabled', 'lockTimeoutSeconds', 'onboardingDone', 'lastBackupAt']) expect(k in SETTING_DEFAULTS).toBe(false);
});
test('a stored value always wins, also 0 and false', () => {
  expect(settingOr({ haptics: false, weekStartsOn: 0, audioRetentionDays: 0 }, 'haptics')).toBe(false);
  expect(settingOr({ weekStartsOn: 0 }, 'weekStartsOn')).toBe(0);
  expect(settingOr({ audioRetentionDays: 0 }, 'audioRetentionDays')).toBe(0);
  expect(settingOr({}, 'theme')).toBe('system');
});

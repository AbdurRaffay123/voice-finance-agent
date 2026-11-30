import { useState } from 'react';
import { View } from 'react-native';
import { AppText } from '@/components/AppText';
import { Card } from '@/components/Card';
import { Icon } from '@/components/Icon';
import { BottomSheet } from '@/components/BottomSheet';
import { ListRow, SwitchRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { SaveError } from '@/components/States';
import { useSettings } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { askOwner, phoneHasLock } from '@/features/lock/auth';
import { timeoutLabel, TIMEOUTS } from '@/features/lock/lockLogic';
import { LibError } from '@/lib/currency';
import { showToast } from '@/store/toast';
import { OptionSheet } from './OptionSheet';

/** Turning the lock on asks two things: the phone unlock (proof that it works) and how soon to lock. The time has no default. */
export function LockSetupSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { set } = useSettings();
  const save = useSaveGuard({ once: false });
  const choose = (seconds: number) => {
    void save.run(async () => {
      if (!(await phoneHasLock())) throw new LibError('LOCK_NO_SCREEN_LOCK', 'This phone has no PIN, pattern, password or fingerprint. Set a screen lock in the phone settings, then try again.');
      if (!(await askOwner('Turn on the app lock'))) return false;
      await set('lockTimeoutSeconds', seconds);
      await set('appLockEnabled', true);
      return true;
    }, (ok) => { if (ok) { showToast({ tone: 'success', message: 'App lock is on.' }); onClose(); } });
  };
  return (
    <BottomSheet open={open} onClose={() => { save.clearError(); onClose(); }} title="When should it lock?" dismissable={!save.saving}>
      <AppText>Choose how long after you leave the app. Then unlock once with your fingerprint, face or phone PIN.</AppText>
      <View>{TIMEOUTS.map((t) => <ListRow key={t.value} title={t.label} subtitle={t.value === 0 ? 'Also after the camera or the share screen' : undefined} onPress={() => choose(t.value)} right={<View />} />)}</View>
      <SaveError error={save.error} />
    </BottomSheet>
  );
}
export function SecurityScreen() {
  const { settings, set } = useSettings();
  const [sheet, setSheet] = useState<'setup' | 'time' | null>(null);
  const save = useSaveGuard({ once: false });
  const on = settings.appLockEnabled === true, hide = settings.hideInAppSwitcher !== false;
  const toggle = (v: boolean) => {
    save.clearError();
    if (v) { setSheet('setup'); return; }
    void save.run(async () => { if (!(await askOwner('Turn off the app lock'))) return false; await set('appLockEnabled', false); return true; }, (ok) => { if (ok) showToast({ tone: 'info', message: 'App lock is off.' }); });
  };
  const toggleHide = (v: boolean) => { void save.run(() => set('hideInAppSwitcher', v)); };
  return (
    <Screen title="Lock and privacy" back>
      <Card>
        <SwitchRow title="App lock" subtitle="Fingerprint, face or phone PIN to open the app" value={on} saving={save.saving} onChange={toggle} testID="lock-switch" />
        {on ? <><View className="h-px bg-line" /><ListRow icon="hourglass" title="Lock when I leave" subtitle={timeoutLabel(settings.lockTimeoutSeconds)} onPress={() => setSheet('time')} /></> : null}
      </Card>
      <Card>
        <SwitchRow title="Block screenshots" subtitle="Also hides your data in the list of recent apps" value={hide} saving={save.saving} onChange={toggleHide} testID="screenshots-switch" />
      </Card>
      <SaveError error={save.error} />
      <View className="flex-row gap-2"><Icon name="info" size={20} tone="inkMuted" /><AppText tone="inkMuted" className="shrink">The lock uses the security of this phone. Anyone who knows the phone PIN can open the app.</AppText></View>
      <LockSetupSheet open={sheet === 'setup'} onClose={() => setSheet(null)} />
      <OptionSheet open={sheet === 'time'} onClose={() => setSheet(null)} title="Lock when I leave" settingKey="lockTimeoutSeconds" value={settings.lockTimeoutSeconds} options={TIMEOUTS} guard={() => askOwner('Change the app lock')} />
    </Screen>
  );
}

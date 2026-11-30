import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { Card, SectionHeader } from '@/components/Card';
import { describeError } from '@/components/errorInfo';
import { ListRow, SwitchRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { SegmentedControl } from '@/components/SegmentedControl';
import { SaveError } from '@/components/States';
import { openPhoneSettings } from '@/features/app/phoneSettings';
import { useSettings, useSetting } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { getCurrency } from '@/lib/currency';
import { ensureReminderPermission } from '@/features/loans/reminders';
import { CUTOFF_HOURS, cutoffSentence, dayName, hourLabel, retentionLabel, THEME_LABEL, WEEK_STARTS } from './text';
import { OptionSheet } from './OptionSheet';

const Line = () => <View className="h-px bg-line" />;

export function SettingsHome() {
  const { settings } = useSettings();
  const base = settings.baseCurrency, theme = useSetting('theme'), audio = useSetting('audioRetentionDays'), week = useSetting('weekStartsOn');
  return (
    <Screen title="Settings" back>
      <Card>
        <ListRow icon="coins" title="Main currency" subtitle={base === undefined ? 'Not chosen' : `${getCurrency(base).name}, ${base}`} onPress={() => router.push('/settings/currency')} />
        <Line />
        <ListRow icon="arrow-left-right" title="Exchange rates" subtitle="For entries in other currencies" onPress={() => router.push('/settings/rates')} />
      </Card>
      <Card>
        <ListRow icon="mic" title="Voice" subtitle={`Sound: ${retentionLabel(audio).toLowerCase()}`} onPress={() => router.push('/settings/voice')} />
        <Line />
        <ListRow icon="book-open" title="Learned words" subtitle="What the app learned from your corrections" onPress={() => router.push('/settings/learned-words')} />
      </Card>
      <Card>
        <ListRow icon="lock" title="Lock and privacy" subtitle={settings.appLockEnabled === true ? 'App lock is on' : 'App lock is off'} onPress={() => router.push('/settings/security')} />
        <Line />
        <ListRow icon="shield-check" title="Backup" subtitle="Save, restore or export your data" onPress={() => router.push('/backup')} />
      </Card>
      <Card>
        <ListRow icon="sun" title="Look and dates" subtitle={`${THEME_LABEL[theme]}, week starts on ${dayName(week)}`} onPress={() => router.push('/settings/appearance')} />
        <Line />
        <ListRow icon="bell" title="Reminders" subtitle={settings.loanReminders === true ? 'Loan reminders are on' : 'Loan reminders are off'} onPress={() => router.push('/settings/reminders')} />
        <Line />
        <ListRow icon="info" title="About and privacy" onPress={() => router.push('/settings/about')} />
      </Card>
    </Screen>
  );
}

export function AppearanceScreen() {
  const { set } = useSettings();
  const theme = useSetting('theme'), haptics = useSetting('haptics'), week = useSetting('weekStartsOn'), cutoff = useSetting('dayCutoffHour');
  const save = useSaveGuard({ once: false });
  const [sheet, setSheet] = useState<'week' | 'cutoff' | null>(null);
  return (
    <Screen title="Look and dates" back>
      <SectionHeader title="Colors" />
      <SegmentedControl label="Colors" value={theme} disabled={save.saving} onChange={(v) => { void save.run(() => set('theme', v)); }}
        options={[{ value: 'system', label: THEME_LABEL.system, icon: 'monitor-smartphone' }, { value: 'light', label: THEME_LABEL.light, icon: 'sun' }, { value: 'dark', label: THEME_LABEL.dark, icon: 'moon' }]} />
      <Card>
        <SwitchRow title="Vibration" subtitle="A short buzz when you tap and save" value={haptics} saving={save.saving} onChange={(v) => { void save.run(() => set('haptics', v)); }} />
        <Line />
        <ListRow icon="calendar" title="Week starts on" subtitle={dayName(week)} onPress={() => setSheet('week')} />
        <Line />
        <ListRow icon="moon" title="A new day starts at" subtitle={cutoffSentence(cutoff)} onPress={() => setSheet('cutoff')} />
      </Card>
      <SaveError error={save.error} />
      <OptionSheet open={sheet === 'week'} onClose={() => setSheet(null)} title="Week starts on" settingKey="weekStartsOn" value={week} options={WEEK_STARTS} />
      <OptionSheet open={sheet === 'cutoff'} onClose={() => setSheet(null)} title="A new day starts at" note="If you record after midnight, choose a later hour so the entry counts for the day you mean. Saved entries do not change."
        settingKey="dayCutoffHour" value={cutoff} options={CUTOFF_HOURS.map((h) => ({ value: h, label: hourLabel(h) }))} />
    </Screen>
  );
}

export function RemindersScreen() {
  const { settings, set } = useSettings();
  const save = useSaveGuard({ once: false });
  const on = settings.loanReminders === true;
  const change = (v: boolean) => { void save.run(async () => { if (v) await ensureReminderPermission(); await set('loanReminders', v); }); };
  return (
    <Screen title="Reminders" back>
      <Card>
        <SwitchRow title="Loan reminders" subtitle="This phone tells you on the day you chose for a loan. The message shows no name and no amount." value={on} saving={save.saving} onChange={change} />
      </Card>
      <SaveError error={save.error} />
      {save.error !== null && describeError(save.error).code === 'REMINDER_DENIED' ? <Button label="Open phone settings" icon="settings" kind="secondary" onPress={openPhoneSettings} /> : null}
      <Card>
        <AppText weight="semibold">Backup reminder</AppText>
        <AppText className="pt-1">If your last backup is more than 30 days old, a note shows on the More screen. It cannot be turned off.</AppText>
      </Card>
    </Screen>
  );
}

const PROMISES: readonly (readonly [string, string])[] = [
  ['Only on this phone', 'Your entries, recordings and photos stay here. The app has no account and no server.'],
  ['Works without internet', 'Speech becomes text on the phone. The release version of the app is built without the internet permission.'],
  ['Locked storage', 'Entries and recordings are encrypted with keys that stay in this phone. Photos are in the app\'s private folder.'],
  ['No tracking', 'No ads, no statistics, no error reports to anyone.'],
  ['You decide about copies', 'A file leaves the app only when you make a backup or an export and choose where it goes.'],
];
export function AboutScreen({ version }: { version: string | null }) {
  return (
    <Screen title="About and privacy" back>
      <Card>
        <AppText size="title">VoiceLedger</AppText>
        {version ? <AppText tone="inkMuted">{`Version ${version}`}</AppText> : null}
      </Card>
      {PROMISES.map(([t, d]) => <Card key={t}><AppText weight="semibold">{t}</AppText><AppText className="pt-1">{d}</AppText></Card>)}
    </Screen>
  );
}

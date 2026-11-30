import { View } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { SaveError } from '@/components/States';
import { useSettings } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import type { SettingKey, SettingValue } from '@/db/queries/settings';

/** One setting, chosen from a short list. Closes only after the database has stored the choice. */
export function OptionSheet<K extends SettingKey>({ open, onClose, title, note, settingKey, value, options, guard }: {
  open: boolean; onClose: () => void; title: string; note?: string; settingKey: K; value: SettingValue<K> | undefined; options: readonly { value: SettingValue<K>; label: string; detail?: string }[];
  /** Runs before the write, e.g. asking for the phone unlock. false stops quietly. */ guard?: () => Promise<boolean>;
}) {
  const { set } = useSettings();
  const save = useSaveGuard({ once: false });
  const choose = (v: SettingValue<K>) => {
    if (v === value) { onClose(); return; }
    void save.run(async () => { if (guard && !(await guard())) return false; await set(settingKey, v); return true; }, (ok) => { if (ok) onClose(); });
  };
  return (
    <BottomSheet open={open} onClose={() => { save.clearError(); onClose(); }} title={title} dismissable={!save.saving}>
      {note ? <AppText>{note}</AppText> : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={title}>
        {options.map((o) => (
          <ListRow key={String(o.value)} title={o.label} subtitle={o.detail} label={`${o.label}${o.value === value ? ', selected' : ''}`} onPress={() => choose(o.value)}
            right={o.value === value ? <Icon name="check" tone="primary" /> : <View />} />
        ))}
      </View>
      <SaveError error={save.error} />
    </BottomSheet>
  );
}

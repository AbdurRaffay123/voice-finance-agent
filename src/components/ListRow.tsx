import type { ReactElement } from 'react';
import { Pressable, Switch, View } from 'react-native';
import { haptics } from '@/features/app/haptics';
import { useTheme } from '@/theme/useTheme';
import { AppText } from './AppText';
import { cls } from './cls';
import { Icon } from './Icon';
import type { UiIconName } from './iconNames';

export interface ListRowProps { title: string; subtitle?: string; icon?: UiIconName; /** Replaces icon, e.g. CategoryIcon or PersonAvatar. */ left?: ReactElement; right?: ReactElement; onPress?: () => void; onLongPress?: () => void; danger?: boolean; /** Full spoken text; title and subtitle by default. */ label?: string; testID?: string }
export function ListRow({ title, subtitle, icon, left, right, onPress, onLongPress, danger = false, label, testID }: ListRowProps) {
  const body = (
    <>
      {left ?? (icon ? <View className="h-11 w-11 items-center justify-center rounded-full bg-surface-alt"><Icon name={icon} size={22} tone={danger ? 'danger' : 'ink'} /></View> : null)}
      <View className="flex-1">
        <AppText weight="medium" tone={danger ? 'danger' : 'ink'} numberOfLines={2}>{title}</AppText>
        {subtitle ? <AppText tone="inkMuted" numberOfLines={2}>{subtitle}</AppText> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-right" size={20} tone="inkMuted" /> : null)}
    </>
  );
  const box = 'min-h-[64px] w-full flex-row items-center gap-3 py-2';
  if (!onPress && !onLongPress) return <View testID={testID} className={box}>{body}</View>;
  return (
    <Pressable testID={testID} onPress={onPress && (() => { haptics.tap(); onPress(); })} onLongPress={onLongPress} accessibilityRole="button" accessibilityLabel={label ?? (subtitle ? `${title}, ${subtitle}` : title)}
      className={cls(box, 'active:opacity-70')}>{body}</Pressable>
  );
}

export interface SwitchRowProps { title: string; subtitle?: string; value: boolean; /** Start a save (useSaveGuard); pass saving while it runs. */ onChange: (v: boolean) => void; saving?: boolean; testID?: string }
export function SwitchRow({ title, subtitle, value, onChange, saving = false, testID }: SwitchRowProps) {
  const { colors } = useTheme();
  return (
    <View className="min-h-[64px] w-full flex-row items-center gap-3 py-2">
      <View className="flex-1">
        <AppText weight="medium">{title}</AppText>
        {subtitle ? <AppText tone="inkMuted">{subtitle}</AppText> : null}
      </View>
      <View className="min-h-target min-w-target items-center justify-center">
        <Switch testID={testID} value={value} disabled={saving} onValueChange={(v) => { haptics.tap(); onChange(v); }} accessibilityLabel={title} accessibilityState={{ checked: value, busy: saving, disabled: saving }}
          trackColor={{ false: colors.lineStrong, true: colors.primary }} thumbColor={colors.surface} />
      </View>
    </View>
  );
}

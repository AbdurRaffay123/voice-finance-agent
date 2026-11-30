import { Pressable, View } from 'react-native';
import { haptics } from '@/features/app/haptics';
import { AppText } from './AppText';
import { cls } from './cls';
import { Icon } from './Icon';
import type { UiIconName } from './iconNames';

export interface ChipProps { label: string; onPress: () => void; icon?: UiIconName; selected?: boolean; /** Amber: the app is not sure about this value. Adds "check this" for screen readers and a warning icon. */ unsure?: boolean; disabled?: boolean; testID?: string }
export function Chip({ label, onPress, icon, selected = false, unsure = false, disabled = false, testID }: ChipProps) {
  const tone = unsure ? 'warning' : selected ? 'primary' : 'ink';
  const shown: UiIconName | undefined = unsure ? 'triangle-alert' : selected ? 'check' : icon;
  return (
    <Pressable testID={testID} disabled={disabled} onPress={() => { haptics.tap(); onPress(); }} accessibilityRole="button" accessibilityState={{ selected, disabled }}
      accessibilityLabel={unsure ? `${label}, please check this` : label}
      className={cls('min-h-target flex-row items-center gap-2 rounded-full border px-4 py-2 active:opacity-80',
        unsure ? 'border-warning bg-warning-soft' : selected ? 'border-primary bg-primary-soft' : 'border-line-strong bg-surface', disabled && 'opacity-50')}>
      {shown ? <Icon name={shown} size={20} tone={tone} /> : null}
      <AppText tone={tone} weight="medium" className="shrink">{label}</AppText>
    </Pressable>
  );
}

export type BadgeTone = 'neutral' | 'primary' | 'income' | 'expense' | 'owedToMe' | 'iOwe' | 'warning' | 'danger';
const BADGE: Record<BadgeTone, { box: string; tone: 'ink' | 'primary' | 'income' | 'expense' | 'owedToMe' | 'iOwe' | 'warning' | 'danger' }> = {
  neutral: { box: 'bg-surface-alt', tone: 'ink' }, primary: { box: 'bg-primary-soft', tone: 'primary' }, income: { box: 'bg-income-soft', tone: 'income' },
  expense: { box: 'bg-expense-soft', tone: 'expense' }, owedToMe: { box: 'bg-owed-to-me-soft', tone: 'owedToMe' }, iOwe: { box: 'bg-i-owe-soft', tone: 'iOwe' },
  warning: { box: 'bg-warning-soft', tone: 'warning' }, danger: { box: 'bg-danger-soft', tone: 'danger' },
};
export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: BadgeTone; icon?: UiIconName }) {
  return (
    <View className={cls('flex-row items-center gap-1 self-start rounded-full px-3 py-1', BADGE[tone].box)}>
      {icon ? <Icon name={icon} size={16} tone={BADGE[tone].tone} /> : null}
      <AppText size="caption" tone={BADGE[tone].tone}>{label}</AppText>
    </View>
  );
}

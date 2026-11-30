import { ActivityIndicator, Pressable, View } from 'react-native';
import { haptics } from '@/features/app/haptics';
import { useTheme } from '@/theme/useTheme';
import type { ColorName } from '@/theme/tokens';
import { AppText } from './AppText';
import { cls } from './cls';
import { Icon } from './Icon';
import type { UiIconName } from './iconNames';

export type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';
const LOOK: Record<ButtonKind, { box: string; tone: ColorName }> = {
  primary: { box: 'bg-primary', tone: 'onPrimary' }, secondary: { box: 'bg-surface border border-line-strong', tone: 'ink' },
  ghost: { box: 'bg-transparent', tone: 'primary' }, danger: { box: 'bg-danger', tone: 'onDanger' },
};
export interface ButtonProps {
  label: string; onPress: () => void; kind?: ButtonKind; icon?: UiIconName;
  /** Shows a spinner, says "busy" to screen readers and ignores taps. */
  saving?: boolean; disabled?: boolean; /** Full width by default. */ inline?: boolean; hint?: string; testID?: string;
}
export function Button({ label, onPress, kind = 'primary', icon, saving = false, disabled = false, inline = false, hint, testID }: ButtonProps) {
  const { colors } = useTheme();
  const look = LOOK[kind], off = disabled || saving;
  return (
    <Pressable testID={testID} disabled={off} onPress={() => { haptics.press(); onPress(); }} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled: off, busy: saving }}
      className={cls('min-h-[52px] flex-row items-center justify-center rounded-full px-4 py-3 active:opacity-80', look.box, inline ? 'self-start' : 'w-full', disabled && !saving && 'opacity-50')}>
      {saving ? <ActivityIndicator color={colors[look.tone]} /> : icon ? <Icon name={icon} size={22} tone={look.tone} /> : null}
      {saving || icon ? <View className="w-2" /> : null}
      <AppText tone={look.tone} weight="semibold" className="shrink text-center">{label}</AppText>
    </Pressable>
  );
}

export interface IconButtonProps { icon: UiIconName; /** Always required. Shown under the icon when showLabel, and read aloud. */ label: string; onPress: () => void; showLabel?: boolean; tone?: ColorName; disabled?: boolean; selected?: boolean; testID?: string }
export function IconButton({ icon, label, onPress, showLabel = false, tone = 'ink', disabled = false, selected, testID }: IconButtonProps) {
  return (
    <Pressable testID={testID} disabled={disabled} onPress={() => { haptics.tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      className={cls('min-h-target min-w-target items-center justify-center rounded-md p-1 active:bg-surface-alt', selected && 'bg-primary-soft', disabled && 'opacity-50')}>
      <Icon name={icon} tone={selected ? 'primary' : tone} />
      {showLabel ? <AppText weight="medium" tone={selected ? 'primary' : tone} className="text-center">{label}</AppText> : null}
    </Pressable>
  );
}

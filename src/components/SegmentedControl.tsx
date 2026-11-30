import { Pressable, View } from 'react-native';
import { haptics } from '@/features/app/haptics';
import { AppText } from './AppText';
import { cls } from './cls';
import { Icon } from './Icon';
import type { UiIconName } from './iconNames';

export interface Segment<T extends string> { value: T; label: string; icon?: UiIconName }
export interface SegmentedControlProps<T extends string> { label: string; options: readonly Segment<T>[]; /** null = not chosen yet. */ value: T | null; onChange: (v: T) => void; disabled?: boolean }
/** 2 to 5 choices. Wraps to more lines at large font sizes instead of cutting words. */
export function SegmentedControl<T extends string>({ label, options, value, onChange, disabled = false }: SegmentedControlProps<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="w-full flex-row flex-wrap gap-1 rounded-lg bg-surface-alt p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} disabled={disabled} onPress={() => { if (!on) { haptics.tap(); onChange(o.value); } }} accessibilityRole="radio" accessibilityLabel={o.label} accessibilityState={{ checked: on, disabled }}
            className={cls('min-h-target grow flex-row items-center justify-center gap-1 rounded-md px-2 py-2', on ? 'border-2 border-primary bg-surface' : 'border-2 border-transparent', disabled && 'opacity-50')}>
            {o.icon ? <Icon name={o.icon} size={18} tone={on ? 'primary' : 'inkMuted'} /> : null}
            <AppText weight={on ? 'semibold' : 'medium'} tone={on ? 'primary' : 'inkMuted'}>{o.label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

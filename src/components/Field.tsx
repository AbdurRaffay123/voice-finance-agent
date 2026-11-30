import { BottomSheetTextInput, useBottomSheetInternal } from '@gorhom/bottom-sheet';
import { useState, type ReactElement } from 'react';
import { Pressable, TextInput, View, type TextInputProps } from 'react-native';
import { haptics } from '@/features/app/haptics';
import { FONTS, TYPE } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';
import { AppText } from './AppText';
import { cls } from './cls';
import { Icon } from './Icon';

type Passed = Pick<TextInputProps, 'placeholder' | 'keyboardType' | 'autoCapitalize' | 'autoCorrect' | 'autoComplete' | 'autoFocus' | 'secureTextEntry' | 'returnKeyType'
  | 'onSubmitEditing' | 'onBlur' | 'multiline' | 'editable' | 'testID' | 'textContentType' | 'selectTextOnFocus'>;
export interface FieldProps extends Passed {
  label: string; value: string; onChangeText: (t: string) => void;
  /** Required: LIMITS.x from src/lib/limits.ts (AMOUNT_INPUT_MAX for amounts). */
  maxLength: number;
  /** Form message in plain words, e.g. "Enter a name." */ error?: string; help?: string; /** Amber, with a reason: the app is not sure. */ unsure?: string;
  /** Hides the visible label; it is still read aloud. */ hideLabel?: boolean;
}
/** Text box. Works on screens and inside BottomSheet (it moves the sheet above the keyboard by itself). */
export function Field({ label, value, onChangeText, maxLength, error, help, unsure, hideLabel = false, multiline = false, editable = true, onBlur, ...rest }: FieldProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const inSheet = useBottomSheetInternal(true) !== null;
  const left = maxLength - value.length;
  const near = left <= Math.max(5, Math.round(maxLength * 0.1));
  const border = error ? colors.danger : unsure ? colors.warning : focused ? colors.primary : colors.lineStrong;
  const note = error ?? unsure ?? help;
  const Input = inSheet ? BottomSheetTextInput : TextInput;
  return (
    <View className="w-full gap-1">
      {hideLabel ? null : <AppText weight="medium">{label}</AppText>}
      <Input {...rest} value={value} onChangeText={onChangeText} maxLength={maxLength} multiline={multiline} editable={editable}
        onFocus={() => setFocused(true)} onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        accessibilityLabel={label} accessibilityHint={note} aria-invalid={Boolean(error)} placeholderTextColor={colors.inkMuted} selectionColor={colors.primary}
        style={{
          minHeight: multiline ? 104 : 52, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: focused || error || unsure ? 2 : 1, borderColor: border,
          backgroundColor: unsure && !error ? colors.warningSoft : colors.surface, color: colors.ink, fontFamily: FONTS.regular, fontSize: TYPE.body.size,
          textAlignVertical: multiline ? 'top' : 'center', opacity: editable ? 1 : 0.6,
        }} />
      <View className="flex-row justify-between gap-2">
        {note ? (
          <View className="shrink flex-row items-center gap-1" accessibilityLiveRegion="polite">
            {error || unsure ? <Icon name="circle-alert" size={18} tone={error ? 'danger' : 'warning'} /> : null}
            <AppText tone={error ? 'danger' : unsure ? 'warning' : 'inkMuted'} className="shrink">{note}</AppText>
          </View>
        ) : <View />}
        {near ? <AppText tone={left === 0 ? 'danger' : 'inkMuted'}>{left === 0 ? 'Limit reached' : `${left} left`}</AppText> : null}
      </View>
    </View>
  );
}

/** A field that opens a picker. Looks like Field. `value` null shows the placeholder: nothing is chosen yet. */
export interface PickFieldProps { label: string; value: string | null; placeholder: string; onPress: () => void; /** An element such as <Icon/>: text would crash here. */ icon?: ReactElement; error?: string; unsure?: string; disabled?: boolean; testID?: string }
export function PickField({ label, value, placeholder, onPress, icon, error, unsure, disabled = false, testID }: PickFieldProps) {
  const note = error ?? unsure;
  return (
    <View className="w-full gap-1">
      <AppText weight="medium">{label}</AppText>
      <Pressable testID={testID} disabled={disabled} onPress={() => { haptics.tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`${label}: ${value ?? 'not chosen'}`} accessibilityHint={note}
        accessibilityState={{ disabled }}
        className={cls('min-h-[52px] flex-row items-center gap-3 rounded-md px-4 py-3 active:opacity-80', error ? 'border-2 border-danger bg-surface' : unsure ? 'border-2 border-warning bg-warning-soft' : 'border border-line-strong bg-surface', disabled && 'opacity-50')}>
        {icon}
        <AppText tone={value === null ? 'inkMuted' : 'ink'} className="flex-1">{value ?? placeholder}</AppText>
        <Icon name="chevron-down" size={20} tone="inkMuted" />
      </Pressable>
      {note ? (
        <View className="flex-row items-center gap-1" accessibilityLiveRegion="polite">
          <Icon name="circle-alert" size={18} tone={error ? 'danger' : 'warning'} />
          <AppText tone={error ? 'danger' : 'warning'} className="shrink">{note}</AppText>
        </View>
      ) : null}
    </View>
  );
}

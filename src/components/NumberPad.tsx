import { Pressable, View } from 'react-native';
import { haptics } from '@/features/app/haptics';
import { getCurrency } from '@/lib/currency';
import type { MoneyTone } from '@/theme/tokens';
import { AppText } from './AppText';
import { Icon } from './Icon';
import { PAD_KEYS, pressKey, typedAmount, type PadKey } from './padLogic';

export interface NumberPadProps { /** Raw typed text, e.g. "1500.5". Read it with readAmount(text, currency). */ value: string; onChange: (v: string) => void; currency: string; disabled?: boolean }
export function NumberPad({ value, onChange, currency, disabled = false }: NumberPadProps) {
  const noDecimals = getCurrency(currency).exponent === 0;
  const press = (k: PadKey | 'clear') => { haptics.tap(); const next = pressKey(value, k, currency); if (next !== value) onChange(next); };
  const spoken = (k: PadKey) => (k === 'back' ? 'Delete last digit' : k === '.' ? 'Decimal point' : k);
  return (
    <View className="flex-row flex-wrap">
      {PAD_KEYS.map((k) => {
        const off = disabled || (k === '.' && noDecimals);
        return (
          <View key={k} className="w-1/3 p-1">
            <Pressable testID={`pad-${k}`} disabled={off} onPress={() => press(k)} onLongPress={k === 'back' ? () => press('clear') : undefined} accessibilityRole="button" accessibilityLabel={spoken(k)}
              accessibilityHint={k === 'back' ? 'Hold to clear' : undefined} accessibilityState={{ disabled: off }}
              className={`h-14 items-center justify-center rounded-md bg-surface active:bg-surface-alt ${off ? 'opacity-30' : ''}`}>
              {k === 'back' ? <Icon name="delete" size={26} /> : <AppText size="heading" weight="medium" maxFontSizeMultiplier={1.3}>{k}</AppText>}
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

/** The big number above the pad. */
export function AmountDisplay({ value, currency, tone, error }: { value: string; currency: string; tone: MoneyTone; error?: string }) {
  const text = typedAmount(value, currency);
  return (
    <View className="items-center gap-1 py-2">
      <View accessible accessibilityLabel={`Amount ${text}`} accessibilityLiveRegion="polite" className="w-full">
        <AppText size="hero" tone={value === '' ? 'inkMuted' : tone === 'neutral' ? 'ink' : tone} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} className="text-center">{text}</AppText>
      </View>
      {error ? <View className="flex-row items-center gap-1" accessibilityLiveRegion="polite"><Icon name="circle-alert" size={18} tone="danger" /><AppText tone="danger" className="shrink">{error}</AppText></View> : null}
    </View>
  );
}

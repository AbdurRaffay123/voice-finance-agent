import { View } from 'react-native';
import { formatMoney } from '@/lib/money';
import type { ColorName, MoneyTone, TypeName } from '@/theme/tokens';
import type { EntryType } from '@/types/parser';
import { AppText } from './AppText';
import { ENTRY_META } from './entryMeta';
import { Icon } from './Icon';
import type { UiIconName } from './iconNames';

const TONE: Record<MoneyTone, ColorName> = { income: 'income', expense: 'expense', owedToMe: 'owedToMe', iOwe: 'iOwe', neutral: 'ink' };
/** Money meaning never rests on color alone: each tone has its own icon and spoken word. */
export const MONEY_META: Record<MoneyTone, { icon: UiIconName | null; word: string }> = {
  income: { icon: 'arrow-down-left', word: 'Received' }, expense: { icon: 'arrow-up-right', word: 'Spent' },
  owedToMe: { icon: 'hand-coins', word: 'Owed to you' }, iOwe: { icon: 'landmark', word: 'You owe' }, neutral: { icon: null, word: '' },
};
export interface AmountTextProps {
  minor: number; currency: string; tone: MoneyTone;
  /** auto: formatMoney's minus for negatives. plus/minus: forced mark in front of the size. none: size only. */
  mark?: 'auto' | 'plus' | 'minus' | 'none';
  size?: TypeName; compact?: boolean; showIcon?: boolean; /** "about", for totals that used exchange rates. */ approx?: boolean;
  /** Replaces the spoken text. */ label?: string; className?: string;
}
/** The only way to show money. Shrinks to one line instead of wrapping or cutting a number. */
export function AmountText({ minor, currency, tone, mark = 'auto', size = 'body', compact = false, showIcon = false, approx = false, label, className }: AmountTextProps) {
  const forced = mark === 'plus' || mark === 'minus';
  const body = formatMoney(minor, currency, { compact, sign: mark === 'auto' ? 'auto' : 'never' });
  const text = `${approx ? 'about ' : ''}${forced && minor !== 0 ? (mark === 'plus' ? '+' : '-') : ''}${body}`;
  const spoken = label ?? [MONEY_META[tone].word, approx ? 'about' : '', formatMoney(minor, currency, { sign: mark === 'auto' ? 'auto' : 'never' })].filter(Boolean).join(' ');
  const icon = MONEY_META[tone].icon;
  return (
    <View className={`flex-row items-center gap-1 ${className ?? ''}`} accessible accessibilityLabel={spoken}>
      {showIcon && icon ? <Icon name={icon} size={size === 'hero' || size === 'amount' ? 28 : 20} tone={TONE[tone]} /> : null}
      <AppText size={size} weight="semibold" tone={TONE[tone]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} className="shrink">{text}</AppText>
    </View>
  );
}

export interface EntryAmountProps { type: EntryType; minor: number; currency: string; size?: TypeName; showIcon?: boolean }
/** Amount of one entry, with the type's color and sign. */
export function EntryAmount({ type, minor, currency, size, showIcon }: EntryAmountProps) {
  const m = ENTRY_META[type];
  return <AmountText minor={minor} currency={currency} tone={m.tone} mark={m.sign === '+' ? 'plus' : 'minus'} size={size} showIcon={showIcon} label={`${m.label} ${formatMoney(minor, currency)}`} />;
}

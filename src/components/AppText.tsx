import { Text, type TextProps } from 'react-native';
import { cls } from './cls';
import type { ColorName, FontName, TypeName } from '@/theme/tokens';

const TONE: Record<ColorName, string> = {
  bg: 'text-bg', surface: 'text-surface', surfaceAlt: 'text-surface-alt', line: 'text-line', lineStrong: 'text-line-strong', ink: 'text-ink', inkMuted: 'text-ink-muted',
  primary: 'text-primary', onPrimary: 'text-on-primary', primarySoft: 'text-primary-soft', income: 'text-income', incomeSoft: 'text-income-soft', expense: 'text-expense',
  expenseSoft: 'text-expense-soft', owedToMe: 'text-owed-to-me', owedToMeSoft: 'text-owed-to-me-soft', iOwe: 'text-i-owe', iOweSoft: 'text-i-owe-soft',
  warning: 'text-warning', warningSoft: 'text-warning-soft', danger: 'text-danger', onDanger: 'text-on-danger', dangerSoft: 'text-danger-soft',
};
const SIZE: Record<TypeName, string> = { caption: 'text-caption', body: 'text-body', title: 'text-title', heading: 'text-heading', amount: 'text-amount', hero: 'text-hero' };
const FONT: Record<FontName, string> = { regular: 'font-sans', medium: 'font-medium', semibold: 'font-semibold', bold: 'font-bold' };
const AUTO: Record<TypeName, FontName> = { caption: 'medium', body: 'regular', title: 'semibold', heading: 'bold', amount: 'bold', hero: 'bold' };

export interface AppTextProps extends Omit<TextProps, 'style'> { size?: TypeName; tone?: ColorName; weight?: FontName; /** Layout only (margins, flex, alignment). Never color or size. */ className?: string }
/** Every text in the app. Follows the phone's font size. */
export function AppText({ size = 'body', tone = 'ink', weight, className, ...rest }: AppTextProps) {
  return <Text {...rest} className={cls(SIZE[size], TONE[tone], FONT[weight ?? AUTO[size]], className)} />;
}

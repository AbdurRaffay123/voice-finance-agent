import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { haptics } from '@/features/app/haptics';
import { AppText } from './AppText';
import { cls } from './cls';

export type CardTone = 'plain' | 'primary' | 'income' | 'expense' | 'owedToMe' | 'iOwe' | 'warning' | 'danger';
const TONE: Record<CardTone, string> = {
  plain: 'bg-surface border border-line', primary: 'bg-primary-soft', income: 'bg-income-soft', expense: 'bg-expense-soft', owedToMe: 'bg-owed-to-me-soft',
  iOwe: 'bg-i-owe-soft', warning: 'bg-warning-soft border border-warning', danger: 'bg-danger-soft',
};
export interface CardProps { children: ReactNode; tone?: CardTone; /** Needs label: the whole card is then one button. */ onPress?: () => void; label?: string; className?: string; testID?: string }
export function Card({ children, tone = 'plain', onPress, label, className, testID }: CardProps) {
  const box = cls('rounded-lg p-4', TONE[tone], className);
  if (!onPress) return <View testID={testID} className={box}>{children}</View>;
  return (
    <Pressable testID={testID} onPress={() => { haptics.tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={label} className={cls(box, 'min-h-target active:opacity-80')}>
      {children}
    </Pressable>
  );
}

export interface SectionHeaderProps { title: string; actionLabel?: string; onAction?: () => void; /** Right-hand text, e.g. a day total. */ right?: ReactNode }
export function SectionHeader({ title, actionLabel, onAction, right }: SectionHeaderProps) {
  return (
    <View className="min-h-target flex-row items-center justify-between gap-4">
      <AppText size="title" accessibilityRole="header" className="shrink">{title}</AppText>
      {right}
      {actionLabel && onAction ? (
        <Pressable onPress={() => { haptics.tap(); onAction(); }} accessibilityRole="button" accessibilityLabel={`${actionLabel}, ${title}`} className="min-h-target justify-center px-2 active:opacity-70">
          <AppText tone="primary" weight="semibold">{actionLabel}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

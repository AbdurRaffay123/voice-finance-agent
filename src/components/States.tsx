import { useEffect, type ReactNode } from 'react';
import { View, type DimensionValue } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/theme/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { describeError } from './errorInfo';
import { Icon } from './Icon';
import type { UiIconName } from './iconNames';

/** A grey block while real data loads. Never show 0 or "none yet" in its place. */
export function Skeleton({ height = 20, width = '100%', round = 8 }: { height?: number; width?: DimensionValue; round?: number }) {
  const { colors } = useTheme();
  const still = useReducedMotion();
  const o = useSharedValue(1);
  useEffect(() => {
    if (still) return;
    o.value = withRepeat(withTiming(0.45, { duration: 800 }), -1, true);
    return () => cancelAnimation(o);
  }, [o, still]);
  const anim = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ height, width, borderRadius: round, backgroundColor: colors.surfaceAlt }, anim]} />;
}
/** Ready-made loading shapes. Read aloud once as "Loading". */
export function SkeletonList({ rows = 5 }: { rows?: number }) {
  return (
    <View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} className="gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} className="flex-row items-center gap-3 py-2">
          <Skeleton width={44} height={44} round={22} />
          <View className="flex-1 gap-2"><Skeleton width="60%" /><Skeleton width="35%" height={16} /></View>
          <Skeleton width={84} />
        </View>
      ))}
    </View>
  );
}
export function SkeletonCard({ lines = 2 }: { lines?: number }) {
  return (
    <View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} className="gap-3 rounded-lg border border-line bg-surface p-4">
      <Skeleton width="45%" height={18} />
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} height={i === 0 ? 36 : 18} width={i === 0 ? '70%' : '90%'} />)}
    </View>
  );
}

export interface EmptyStateProps { icon: UiIconName; title: string; /** What to do, e.g. "Tap the mic and tell me what you spent today." */ message: string; actionLabel?: string; onAction?: () => void }
export function EmptyState({ icon, title, message, actionLabel, onAction }: EmptyStateProps) {
  return (
    <View className="items-center gap-3 px-4 py-8">
      <View className="h-20 w-20 items-center justify-center rounded-full bg-primary-soft"><Icon name={icon} size={36} tone="primary" /></View>
      <AppText size="title" className="text-center">{title}</AppText>
      <AppText tone="inkMuted" className="text-center">{message}</AppText>
      {actionLabel && onAction ? <View className="w-full pt-2"><Button label={actionLabel} onPress={onAction} /></View> : null}
    </View>
  );
}

export interface ErrorStateProps { error: unknown; onRetry?: () => void; title?: string; /** Small box for inside a card or form. */ compact?: boolean; children?: ReactNode }
/** The shared error box: real [CODE] message, what to do next, and Try again. */
export function ErrorState({ error, onRetry, title = 'Something went wrong', compact = false, children }: ErrorStateProps) {
  const e = describeError(error);
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" className="w-full gap-3 rounded-lg border border-danger bg-danger-soft p-4">
      <View className="flex-row items-center gap-2">
        <Icon name="circle-alert" tone="danger" />
        <AppText size={compact ? 'body' : 'title'} weight="semibold" tone="danger" className="shrink">{title}</AppText>
      </View>
      <AppText selectable>{`[${e.code}] ${e.message}`}</AppText>
      <AppText>{e.hint}</AppText>
      {onRetry ? <Button label="Try again" icon="refresh-cw" kind="secondary" onPress={onRetry} /> : null}
      {children}
    </View>
  );
}
/** Under a form's save button, from useSaveGuard().error. Shows nothing when there is no error. */
export function SaveError({ error }: { error: unknown }) {
  return error === null || error === undefined ? null : <ErrorState compact title="Not saved" error={error} />;
}

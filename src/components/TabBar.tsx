import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { haptics } from '@/features/app/haptics';
import { AppText } from './AppText';
import { Icon } from './Icon';
import type { UiIconName } from './iconNames';

const ICONS: Record<string, UiIconName> = { index: 'house', transactions: 'list', insights: 'chart-pie', more: 'ellipsis' };

/** Home, Transactions, big Mic, Insights, More. Recording is one tap from every tab. */
export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const tabs = state.routes.map((route, i) => {
    const on = i === state.index, label = descriptors[route.key]?.options.title ?? route.name;
    return (
      <Pressable key={route.key} testID={`tab-${route.name}`} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }}
        onPress={() => {
          haptics.tap();
          const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!on && !e.defaultPrevented) navigateToTab(route.key);
        }}
        className="min-h-[60px] shrink grow items-center justify-center gap-1 px-1 active:opacity-70">
        <View className={`h-8 w-12 items-center justify-center rounded-full ${on ? 'bg-primary-soft' : 'bg-transparent'}`}><Icon name={ICONS[route.name] ?? 'circle-help'} size={24} tone={on ? 'primary' : 'inkMuted'} /></View>
        <AppText size="caption" weight={on ? 'bold' : 'medium'} tone={on ? 'primary' : 'inkMuted'} numberOfLines={1} maxFontSizeMultiplier={1.15}>{label}</AppText>
      </Pressable>
    );
  });
  const half = Math.ceil(tabs.length / 2);
  return (
    <View accessibilityRole="tablist" className="flex-row items-end border-t border-line bg-surface px-1" style={{ paddingBottom: insets.bottom }}>
      {tabs.slice(0, half)}
      <View className="items-center px-1 pb-2">
        <Pressable testID="tab-mic" accessibilityRole="button" accessibilityLabel="Record with the mic" accessibilityHint="Opens voice recording" onPress={() => { haptics.strong(); router.push('/voice/record'); }}
          className="-mt-6 h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-surface bg-primary active:opacity-80" style={{ elevation: 4 }}>
          <Icon name="mic" size={34} tone="onPrimary" />
        </Pressable>
      </View>
      {tabs.slice(half)}
    </View>
  );
}

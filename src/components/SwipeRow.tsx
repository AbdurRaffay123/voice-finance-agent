import { useRef, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { haptics } from '@/features/app/haptics';
import { AppText } from './AppText';
import { cls } from './cls';
import { Icon } from './Icon';
import type { UiIconName } from './iconNames';

export interface SwipeAction { key: string; label: string; icon: UiIconName; tone: 'neutral' | 'danger'; onPress: () => void }
/** Swipe left for actions. Screen readers get the same actions from their menu, so every action must also exist on the row's own screen or sheet. */
export function SwipeRow({ actions, children, enabled = true }: { actions: readonly SwipeAction[]; children: ReactNode; enabled?: boolean }) {
  const ref = useRef<SwipeableMethods>(null);
  const act = (a: SwipeAction) => { haptics.press(); ref.current?.close(); a.onPress(); };
  return (
    <View accessibilityActions={actions.map((a) => ({ name: a.key, label: a.label }))}
      onAccessibilityAction={(e) => { const a = actions.find((x) => x.key === e.nativeEvent.actionName); if (a) act(a); }}>
      <Swipeable ref={ref} enabled={enabled} friction={1.5} rightThreshold={40} overshootRight={false}
        renderRightActions={() => (
          <View className="flex-row">
            {actions.map((a) => (
              <Pressable key={a.key} onPress={() => act(a)} accessibilityRole="button" accessibilityLabel={a.label}
                className={cls('w-[84px] items-center justify-center gap-1 px-1 active:opacity-80', a.tone === 'danger' ? 'bg-danger' : 'bg-surface-alt')}>
                <Icon name={a.icon} size={22} tone={a.tone === 'danger' ? 'onDanger' : 'ink'} />
                <AppText weight="medium" maxFontSizeMultiplier={1.3} tone={a.tone === 'danger' ? 'onDanger' : 'ink'} numberOfLines={1}>{a.label}</AppText>
              </Pressable>
            ))}
          </View>
        )}>
        <View className="bg-bg">{children}</View>
      </Swipeable>
    </View>
  );
}

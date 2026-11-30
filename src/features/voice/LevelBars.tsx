import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '@/theme/useTheme';
import { recorder } from './service';

const COUNT = 25, HEIGHT = 88, MIN = 6;
function Bar({ levels, at, color, still }: { levels: SharedValue<number[]>; at: number; color: string; still: boolean }) {
  const style = useAnimatedStyle(() => {
    const h = MIN + (levels.value[at] ?? 0) * (HEIGHT - MIN);
    return { height: still ? h : withTiming(h, { duration: 90 }) };
  });
  return <Animated.View style={[{ flex: 1, borderRadius: 4, backgroundColor: color }, style]} />;
}
/** Live loudness, newest on the right. Runs on the UI thread. Paused: grey and flat. */
export function LevelBars({ live }: { live: boolean }) {
  const { colors } = useTheme();
  const still = useReducedMotion();
  const levels = useSharedValue<number[]>(Array.from({ length: COUNT }, () => 0));
  useEffect(() => {
    if (!live) { levels.value = Array.from({ length: COUNT }, () => 0); return; }
    let last = Array.from({ length: COUNT }, () => 0);
    return recorder.onLevel((h) => { last = [...last.slice(1), h]; levels.value = last; });
  }, [levels, live]);
  return (
    <View className="w-full flex-row items-center gap-1" style={{ height: HEIGHT }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {Array.from({ length: COUNT }, (_, i) => <Bar key={i} levels={levels} at={i} color={live ? colors.primary : colors.lineStrong} still={still} />)}
    </View>
  );
}

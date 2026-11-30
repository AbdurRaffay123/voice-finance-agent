import { View } from 'react-native';
import { inkOn } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';
import { AppText } from './AppText';
import { categoryIconName, Icon } from './Icon';

/** null icon/color = the entry has no category. */
export function CategoryIcon({ icon, color, size = 44 }: { icon: string | null; color: string | null; size?: number }) {
  const { colors } = useTheme();
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: color ?? colors.surfaceAlt }}>
      <Icon name={icon === null ? 'circle-help' : categoryIconName(icon)} size={Math.round(size / 2)} color={color ? inkOn(color) : colors.inkMuted} />
    </View>
  );
}

/** First letters of the first and last word; works for any script. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean), first = words[0], last = words.length > 1 ? words[words.length - 1] : undefined;
  return [first, last].map((w) => (w ? [...w][0]! : '')).join('').toUpperCase() || '?';
}
export function PersonAvatar({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden className="items-center justify-center bg-primary-soft" style={{ width: size, height: size, borderRadius: size / 2 }}>
      <AppText weight="semibold" tone="primary" maxFontSizeMultiplier={1.2}>{initials(name)}</AppText>
    </View>
  );
}

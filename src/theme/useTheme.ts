import { useColorScheme } from 'nativewind';
import { COLORS, type ColorTokens, type Scheme } from './tokens';

/** Colors as plain values, for icons, Skia and libraries that take no className. Works without any provider. */
export function useTheme(): { scheme: Scheme; colors: Readonly<ColorTokens> } {
  const scheme: Scheme = useColorScheme().colorScheme === 'dark' ? 'dark' : 'light';
  return { scheme, colors: COLORS[scheme] };
}

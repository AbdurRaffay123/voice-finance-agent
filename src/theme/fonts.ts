import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { FONTS } from './tokens';

/** Bundled font files, keyed by the names in FONTS. */
export const FONT_FILES = {
  [FONTS.regular]: Inter_400Regular, [FONTS.medium]: Inter_500Medium, [FONTS.semibold]: Inter_600SemiBold, [FONTS.bold]: Inter_700Bold,
};

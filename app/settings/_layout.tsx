import { Stack } from 'expo-router';
import { useTheme } from '@/theme/useTheme';

export default function SettingsLayout() {
  const { colors } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}

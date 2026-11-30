import '../global.css';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useFonts } from '@expo-google-fonts/inter/useFonts';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RouteError } from '@/components/Gate';
import { ToastHost } from '@/components/Toast';
import { AppLock } from '@/features/app/AppLockSlot';
import { DbProvider } from '@/features/app/DbProvider';
import { Housekeeping } from '@/features/app/Housekeeping';
import { ROUTES } from '@/features/app/routes';
import { SettingsProvider, useIsReady } from '@/features/app/SettingsProvider';
import { FONT_FILES } from '@/theme/fonts';
import { useTheme } from '@/theme/useTheme';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
export const unstable_settings = { anchor: '(tabs)' };
export { RouteError as ErrorBoundary };

function Navigator() {
  const { colors } = useTheme();
  const { hasCurrency, onboarded } = useIsReady();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Protected guard={onboarded} redirectTo="/onboarding">
        {ROUTES.main.map((name) => <Stack.Screen key={name} name={name} />)}
      </Stack.Protected>
      {/* Open during onboarding too, for the guided first recording. */}
      <Stack.Protected guard={hasCurrency} redirectTo="/onboarding">
        {ROUTES.voice.map((name) => <Stack.Screen key={name} name={name} options={{ animation: 'slide_from_bottom' }} />)}
      </Stack.Protected>
      <Stack.Protected guard={!onboarded} redirectTo="/">
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const { colors, scheme } = useTheme();
  const [loaded, fontError] = useFonts(FONT_FILES);
  const ready = loaded || fontError !== null; // without Inter the phone's own font is used
  useEffect(() => { if (ready) void SplashScreen.hideAsync().catch(() => undefined); }, [ready]);
  useEffect(() => { void SystemUI.setBackgroundColorAsync(colors.bg).catch(() => undefined); }, [colors.bg]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <DbProvider>
          <SettingsProvider>
            <AppLock>
              <Housekeeping />
              <BottomSheetModalProvider>
                <Navigator />
              </BottomSheetModalProvider>
              <ToastHost />
            </AppLock>
          </SettingsProvider>
        </DbProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

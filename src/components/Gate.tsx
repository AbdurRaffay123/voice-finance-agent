import type { ReactNode } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/useTheme';
import { AppText } from './AppText';
import { ErrorState } from './States';

/** Full screens shown before the app is usable. No provider is needed. */
export function GateLoading({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-bg p-6" accessible accessibilityLabel={label} accessibilityState={{ busy: true }}>
      <ActivityIndicator size="large" color={colors.primary} />
      <AppText tone="inkMuted" className="text-center">{label}</AppText>
    </View>
  );
}
export function GateError({ title, error, onRetry, children }: { title: string; error: unknown; onRetry?: () => void; children?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', padding: 16 }}>
        <ErrorState title={title} error={error} onRetry={onRetry}>{children}</ErrorState>
      </ScrollView>
    </SafeAreaView>
  );
}
/** For expo-router's ErrorBoundary export. */
export function RouteError({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  return <GateError title="This screen stopped working" error={error} onRetry={() => { void retry(); }} />;
}

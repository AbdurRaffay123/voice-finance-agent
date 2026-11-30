import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/useTheme';
import { AppText } from './AppText';
import { IconButton } from './Button';

export interface ScreenProps {
  title?: string;
  /** true adds Back. A function replaces the default (e.g. "discard changes?"). */
  back?: boolean | (() => void);
  /** Icon buttons on the right of the title. */ right?: ReactNode;
  /** Primary actions, fixed at the bottom above the keyboard. */ footer?: ReactNode;
  /** false when the child is a list (FlashList) that scrolls by itself. */ scroll?: boolean;
  /** Pull to refresh (scroll screens only). */ onRefresh?: () => void; refreshing?: boolean;
  /** Tab screens: the tab bar already covers the bottom edge. */ inTabs?: boolean;
  children: ReactNode;
}
export const goBack = (): void => { if (router.canGoBack()) router.back(); else router.replace('/'); };

export function Screen({ title, back = false, right, footer, scroll = true, onRefresh, refreshing = false, inTabs = false, children }: ScreenProps) {
  const { colors } = useTheme();
  return (
    <SafeAreaView edges={inTabs ? ['top'] : ['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.bg }}>
      {title || back || right ? (
        <View className="min-h-[56px] flex-row items-center gap-1 px-2">
          {back ? <IconButton icon="chevron-left" label="Back" onPress={typeof back === 'function' ? back : goBack} /> : <View className="w-2" />}
          <AppText size="heading" accessibilityRole="header" numberOfLines={2} className="flex-1">{title ?? ''}</AppText>
          {right}
        </View>
      ) : null}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        {scroll ? (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16, flexGrow: 1 }} keyboardShouldPersistTaps="handled"
            refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} progressBackgroundColor={colors.surface} /> : undefined}>
            {children}
          </ScrollView>
        ) : <View style={{ flex: 1 }}>{children}</View>}
        {footer ? <View className="gap-2 border-t border-line bg-bg px-4 py-3">{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

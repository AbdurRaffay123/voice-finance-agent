import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showToast, useToastStore, type ToastItem } from '@/store/toast';
import { AppText } from './AppText';
import { cls } from './cls';
import { errorLine } from './errorInfo';
import { Icon } from './Icon';
import type { UiIconName } from './iconNames';

const ICON: Record<ToastItem['tone'], UiIconName> = { success: 'circle-check', error: 'circle-alert', info: 'info' };

function Bar({ toast }: { toast: ToastItem }) {
  const dismiss = useToastStore((s) => s.dismiss);
  const still = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const used = useRef(false);
  useEffect(() => { AccessibilityInfo.announceForAccessibility(toast.action ? `${toast.message}. ${toast.action.label} is available.` : toast.message); }, [toast]);
  useEffect(() => {
    if (busy) return;
    const t = setTimeout(() => dismiss(toast.id), toast.duration);
    return () => clearTimeout(t);
  }, [busy, dismiss, toast]);
  const act = async () => {
    if (used.current || !toast.action) return;
    used.current = true;
    setBusy(true);
    try { await toast.action.onPress(); dismiss(toast.id); }
    catch (e) { showToast({ tone: 'error', message: `${toast.action.label} did not work. ${errorLine(e)}` }); }
  };
  return (
    <Animated.View entering={still ? undefined : FadeIn.duration(160)} exiting={still ? undefined : FadeOut.duration(160)}>
      <View className={cls('flex-row items-center gap-3 rounded-lg border-2 bg-surface px-4 py-2', toast.tone === 'error' ? 'border-danger' : toast.tone === 'success' ? 'border-income' : 'border-line-strong')} style={{ elevation: 6 }}>
        <Icon name={ICON[toast.tone]} tone={toast.tone === 'error' ? 'danger' : toast.tone === 'success' ? 'income' : 'ink'} />
        <AppText className="flex-1 py-2">{toast.message}</AppText>
        {toast.action ? (
          <Pressable testID="toast-action" disabled={busy} onPress={() => { void act(); }} accessibilityRole="button" accessibilityLabel={toast.action.label} accessibilityState={{ busy, disabled: busy }}
            className={cls('min-h-target min-w-target items-center justify-center rounded-md px-3 active:bg-primary-soft', busy && 'opacity-50')}>
            <AppText tone="primary" weight="bold">{toast.action.label}</AppText>
          </Pressable>
        ) : (
          <Pressable onPress={() => dismiss(toast.id)} accessibilityRole="button" accessibilityLabel="Dismiss message" className="min-h-target min-w-target items-center justify-center"><Icon name="x" size={20} tone="inkMuted" /></Pressable>
        )}
      </View>
    </Animated.View>
  );
}

/** Mounted once in the root layout, above every screen and sheet. */
export function ToastHost() {
  const toast = useToastStore((s) => s.current);
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 92 }}>
      {toast ? <Bar key={toast.id} toast={toast} /> : null}
    </View>
  );
}

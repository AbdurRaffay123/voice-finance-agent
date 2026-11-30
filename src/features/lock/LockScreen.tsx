import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { ErrorState } from '@/components/States';
import { useTheme } from '@/theme/useTheme';
import { askOwner } from './auth';

/** Asks once by itself; after that the button asks again. */
export function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const { colors } = useTheme();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false), alive = useRef(true);
  const ask = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setAsking(true);
    setError(null);
    try { if (await askOwner('Unlock VoiceLedger')) onUnlocked(); } catch (e) { if (alive.current) setError(e); } finally {
      busy.current = false;
      if (alive.current) setAsking(false);
    }
  }, [onUnlocked]);
  useEffect(() => {
    alive.current = true;
    const first = setTimeout(() => { void ask(); }, 250);
    const back = BackHandler.addEventListener('hardwareBackPress', () => { BackHandler.exitApp(); return true; });
    return () => { alive.current = false; clearTimeout(first); back.remove(); };
  }, [ask]);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} accessibilityViewIsModal>
      <View className="flex-1 items-center justify-center gap-4 p-6">
        <View className="h-24 w-24 items-center justify-center rounded-full bg-primary-soft"><Icon name="lock" size={44} tone="primary" /></View>
        <AppText size="heading" accessibilityRole="header" className="text-center">VoiceLedger is locked</AppText>
        <AppText tone="inkMuted" className="text-center">Use your fingerprint, face or phone PIN.</AppText>
      </View>
      <View className="gap-3 p-4">
        {error !== null ? <ErrorState compact title="Not unlocked" error={error} /> : null}
        <Button label="Unlock" icon="lock-open" saving={asking} onPress={() => { void ask(); }} testID="unlock" />
      </View>
    </SafeAreaView>
  );
}

import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Keyboard, Platform, StyleSheet, View } from 'react-native';
import { errorLine } from '@/components/errorInfo';
import { useSettings } from '@/features/app/SettingsProvider';
import { sweepTemp } from '@/features/backup/temp';
import { showToast } from '@/store/toast';
import { useTheme } from '@/theme/useTheme';
import { isAsking, lastUnlock, onAsked } from './auth';
import { LockScreen } from './LockScreen';
import { comeBack, leave, startState, type LockState } from './lockLogic';

const KEY = 'voiceledger';
/** On unless the user turned it off. On Android one flag blocks screenshots and blanks the app switcher. */
function useScreenPrivacy(on: boolean): void {
  useEffect(() => {
    const apply = async () => {
      if (on) { await ScreenCapture.preventScreenCaptureAsync(KEY); if (Platform.OS === 'ios') await ScreenCapture.enableAppSwitcherProtectionAsync(); }
      else { await ScreenCapture.allowScreenCaptureAsync(KEY); if (Platform.OS === 'ios') await ScreenCapture.disableAppSwitcherProtectionAsync(); }
    };
    apply().catch((e: unknown) => showToast({ tone: 'error', message: `Screenshot blocking could not be ${on ? 'turned on' : 'turned off'}. ${errorLine(e)}` }));
  }, [on]);
}

export function AppLock({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const { colors } = useTheme();
  const lockOn = settings.appLockEnabled === true, timeout = settings.lockTimeoutSeconds;
  useScreenPrivacy(settings.hideInAppSwitcher !== false);
  // A ref decides, so events that arrive before the next render still see the newest state.
  const state = useRef<LockState>(startState(lockOn));
  const [phase, setPhase] = useState<LockState['phase']>(startState(lockOn).phase);
  const [opened, setOpened] = useState(!lockOn);
  const to = useCallback((next: LockState) => {
    state.current = next;
    if (next.phase === 'locked') Keyboard.dismiss();
    if (next.phase === 'open') setOpened(true);
    setPhase(next.phase);
  }, []);
  useEffect(() => { sweepTemp(); }, []);
  useEffect(() => {
    const back = () => {
      if (isAsking() || AppState.currentState !== 'active') return; // decided when the phone's own question ends
      to(comeBack(state.current, Date.now(), timeout, lastUnlock()));
    };
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') { sweepTemp(); back(); } else if (lockOn) to(leave(state.current, Date.now(), s === 'background'));
    });
    const off = onAsked(back);
    return () => { sub.remove(); off(); };
  }, [lockOn, timeout, to]);
  const unlocked = useCallback(() => to({ phase: 'open', leftAt: null }), [to]);
  const shut = lockOn && phase !== 'open';
  return (
    <View style={{ flex: 1 }}>
      {opened || !lockOn ? (
        <View style={{ flex: 1 }} pointerEvents={shut ? 'none' : 'auto'} importantForAccessibility={shut ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={shut}>{children}</View>
      ) : null}
      {shut ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, zIndex: 1000, elevation: 1000 }]}>
          {phase === 'locked' ? <LockScreen onUnlocked={unlocked} /> : null}
        </View>
      ) : null}
    </View>
  );
}

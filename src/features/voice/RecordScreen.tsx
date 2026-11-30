import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, BackHandler, View } from 'react-native';
import { AppText, Badge, BottomSheet, Button, Card, EmptyState, ErrorState, goBack, Icon, SaveError, Screen, SkeletonCard } from '@/components';
import { haptics } from '@/features/app/haptics';
import { openPhoneSettings } from '@/features/app/phoneSettings';
import { useBaseCurrency, useIsReady } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { LIMITS } from '@/lib/limits';
import { showToast } from '@/store/toast';
import { LevelBars } from './LevelBars';
import { spokenUnit } from './prompt';
import { clock, pauseText } from './recorderCore';
import { askMic, micAccess, recorder, type MicAccess } from './service';
import { useRecorder } from './useRecorder';

const LOUD = { quiet: 'I can hardly hear you. Hold the phone closer or speak louder.', silent: 'No sound is coming from the microphone. A call or another app may be using it.' } as const;
const CAP_MS = LIMITS.recordingSeconds * 1000;

export function RecordScreen() {
  const s = useRecorder();
  const unit = spokenUnit(useBaseCurrency());
  const { onboarded } = useIsReady();
  const [access, setAccess] = useState<MicAccess | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [leaving, setLeaving] = useState(false);
  const act = useSaveGuard({ once: false }), finish = useSaveGuard({ once: true }), drop = useSaveGuard({ once: true }), keep = useSaveGuard({ once: true });
  const busy = useRef(false);

  /** Asks, then starts. One at a time: a second tap while the microphone opens does nothing. */
  const begin = useCallback(async (ask: boolean) => {
    if (busy.current) return;
    busy.current = true;
    setProblem(null);
    try {
      const a = ask ? await askMic() : await micAccess();
      setAccess(a);
      if (a === 'granted' && recorder.get().status === 'idle') { await recorder.start(); haptics.strong(); }
    } catch (e) { setProblem(e); } finally { busy.current = false; }
  }, []);
  // Opening this screen is the tap that starts. A recording that was left paused is shown again instead.
  useEffect(() => {
    void Promise.resolve().then(() => begin(false));
    return () => { if (recorder.get().status === 'listening') void recorder.pause('user').catch(() => undefined); };
  }, [begin]);
  // Back from the phone's settings: only look again, never start by itself.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void micAccess().then(setAccess).catch(setProblem); });
    return () => sub.remove();
  }, []);
  const live = s.status === 'listening', paused = s.status === 'paused';
  // The screen must stay on while recording: Android pauses the app, and so the recording, when it turns off.
  useEffect(() => {
    if (!live) return;
    void activateKeepAwakeAsync('recording').catch(() => undefined);
    return () => { void deactivateKeepAwake('recording').catch(() => undefined); };
  }, [live]);
  useEffect(() => { if (live) AccessibilityInfo.announceForAccessibility('Listening'); else if (paused) AccessibilityInfo.announceForAccessibility('Paused'); }, [live, paused]);

  const back = useCallback(() => {
    const now = recorder.get();
    if (now.status === 'idle') { goBack(); return; }
    if (now.status === 'starting' || now.status === 'finishing') return;
    if (now.status === 'listening') void recorder.pause('user').catch(() => undefined);
    setLeaving(true);
  }, []);
  useFocusEffect(useCallback(() => {
    if (leaving) return; // the open sheet handles Back itself
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  }, [back, leaving]));

  const pauseOrResume = () => { haptics.strong(); void act.run(() => (live ? recorder.pause('user') : recorder.resume())); };
  const done = () => { void finish.run(() => recorder.stop(), ({ id }) => router.replace({ pathname: '/voice/review', params: { batchId: id } })); };
  const remove = () => { void drop.run(() => recorder.cancel(), () => { setLeaving(false); showToast({ tone: 'info', message: 'Recording deleted' }); goBack(); }); };
  const later = () => { void keep.run(() => recorder.leave(), () => { setLeaving(false); showToast({ tone: 'info', message: 'Kept as an unsaved recording. Open it from Home.' }); goBack(); }); };
  const working = finish.saving || drop.saving || keep.saving;

  if (s.status === 'idle' && !finish.locked && !drop.locked && !keep.locked) {
    const blocked = access === 'blocked';
    return (
      <Screen title="Record" back footer={problem !== null ? <Button label="Try again" icon="refresh-cw" onPress={() => { void begin(true); }} /> : access === null ? undefined : (
        <>
          {blocked ? <Button label="Open phone settings" icon="settings" onPress={openPhoneSettings} />
            : <Button testID="mic-start" label={access === 'ask' ? 'Allow the microphone' : 'Start recording'} icon="mic" onPress={() => { void begin(true); }} />}
          {onboarded ? <Button label="Type it instead" icon="keyboard" kind="secondary" onPress={() => router.replace('/entry/new')} /> : null}
        </>
      )}>
        {problem !== null ? <ErrorState title="Recording did not start" error={problem} />
          : access === null ? <SkeletonCard lines={3} />
            : blocked ? <EmptyState icon="mic" title="The microphone is switched off" message="In the phone settings for VoiceLedger, open Permissions, then Microphone, and choose Allow. Then come back here." />
              : access === 'ask' ? <EmptyState icon="mic" title="May I use the microphone?" message="I turn what you say into entries. The sound stays on this phone and never goes to the internet." />
                : <EmptyState icon="mic" title="Ready" message="Tap Start recording and tell me what you spent, received, lent or borrowed." />}
      </Screen>
    );
  }
  const left = CAP_MS - s.ms, warn = live && s.loudness !== 'ok' ? LOUD[s.loudness] : null;
  return (
    <Screen title="Record" back={back} footer={s.status === 'idle' ? undefined : (
      <>
        <SaveError error={finish.error ?? act.error} />
        <View className="flex-row gap-3">
          <View className="flex-1">
            <Button testID="rec-pause" label={paused ? 'Resume' : 'Pause'} icon={paused ? 'mic' : 'pause'} kind="secondary" saving={act.saving}
              disabled={working || s.pause === 'limit' || (!live && !paused)} onPress={pauseOrResume} />
          </View>
          <View className="flex-1"><Button testID="rec-done" label="Done" icon="check" saving={finish.saving} disabled={finish.locked || act.saving || s.ms < 500 || (!live && !paused)} onPress={done} /></View>
        </View>
        <Button testID="rec-cancel" label="Cancel" icon="x" kind="ghost" disabled={working || act.saving || (!live && !paused)} onPress={back} />
      </>
    )}>
      <View className="grow items-center justify-center gap-6">
        <View accessibilityLiveRegion="polite">
          {live ? <Badge label="Listening" tone="primary" icon="mic" /> : paused ? <Badge label="Paused" tone="warning" icon="pause" /> : <Badge label={s.status === 'starting' ? 'Starting the microphone' : 'One moment'} icon="hourglass" />}
        </View>
        <View accessible accessibilityLabel={`Recorded ${Math.floor(s.ms / 60000)} minutes ${Math.floor(s.ms / 1000) % 60} seconds`}>
          <AppText size="hero" tone={live ? 'ink' : 'inkMuted'} testID="rec-clock">{clock(s.ms)}</AppText>
        </View>
        <LevelBars live={live} />
        {warn ? (
          <View className="flex-row items-center gap-2" accessibilityLiveRegion="assertive"><Icon name="triangle-alert" tone="warning" /><AppText tone="warning" weight="medium" className="shrink">{warn}</AppText></View>
        ) : null}
        {live && left <= 60000 ? <AppText tone="warning" accessibilityLiveRegion="polite">{`${Math.max(1, Math.ceil(left / 1000))} seconds left in this recording`}</AppText> : null}
        {paused ? <Card tone={s.pause === 'error' ? 'danger' : 'warning'} className="w-full"><AppText>{pauseText(s)}</AppText></Card> : (
          <View className="gap-2">
            <AppText tone="inkMuted" className="text-center">Say everything from today, one after another. For example:</AppText>
            <AppText className="text-center">{`“I spent 500 ${unit} on groceries and 1,200 on fuel. I lent Ali 5,000.”`}</AppText>
          </View>
        )}
      </View>
      <BottomSheet open={leaving} onClose={() => setLeaving(false)} title="Stop this recording?" dismissable={!working}
        footer={(
          <>
            <Button label="Go back to recording" icon="mic" disabled={working} onPress={() => setLeaving(false)} />
            <Button label="Keep it for later" icon="archive" kind="secondary" saving={keep.saving} disabled={working || s.ms < 500} onPress={later} />
            <Button testID="rec-delete" label="Delete the recording" icon="trash-2" kind="danger" saving={drop.saving} disabled={working} onPress={remove} />
          </>
        )}>
        <AppText>{`It is paused at ${clock(s.ms)}. Nothing has been saved to your ledger. Deleting cannot be undone.`}</AppText>
        <SaveError error={drop.error ?? keep.error} />
      </BottomSheet>
    </Screen>
  );
}

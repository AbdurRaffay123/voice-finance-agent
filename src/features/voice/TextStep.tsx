import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { AppText, Button, ErrorState, describeError, goBack, Icon, SaveError, Screen } from '@/components';
import { useDb } from '@/features/app/DbProvider';
import { useBaseCurrency, useSetting } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { DiscardSheet } from './DiscardSheet';
import { skipText } from './flow';
import { cancelText, textJob, type TextJob } from './service';

const NONE = () => null, NO_SUB = () => () => undefined;
/** Sound to text. The recording is already safe on the phone; leaving, stopping or a crash loses nothing. */
export function TextStep({ batchId }: { batchId: string }) {
  const db = useDb();
  const baseCurrency = useBaseCurrency(), retentionDays = useSetting('audioRetentionDays');
  const [job, setJob] = useState<TextJob | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [deleting, setDeleting] = useState(false);
  const skip = useSaveGuard({ once: true });
  const percent = useSyncExternalStore(job?.onPercent ?? NO_SUB, job?.percent ?? NONE);
  const start = useCallback(() => {
    const j = textJob(db, batchId, { baseCurrency, retentionDays });
    setError(null);
    setJob(j);
    // The review opens by itself: it reads the draft again when 'batches' changes.
    j.promise.then(() => notifyChanged('batches'), (e: unknown) => { setJob((now) => (now === j ? null : now)); setError(e ?? new Error('Unknown problem.')); });
  }, [db, batchId, baseCurrency, retentionDays]);
  useEffect(() => { void Promise.resolve().then(start); }, [start]);
  const stop = () => { void cancelText(batchId).catch(setError); };
  const later = () => { showToast({ tone: 'info', message: 'Kept as an unsaved recording. Open it from Home.' }); goBack(); };
  const type = () => { void skip.run(() => skipText(db, batchId, Date.now(), retentionDays), () => notifyChanged('batches')); };
  const stopped = error !== null && describeError(error).code === 'TRANSCRIBE_CANCELLED';
  if (error !== null) {
    return (
      <Screen title={stopped ? 'Stopped' : 'Not turned into text'} back={later} footer={(
        <>
          <SaveError error={skip.error} />
          <Button label={stopped ? 'Turn it into text' : 'Try again'} icon="refresh-cw" disabled={skip.locked} onPress={start} />
          <Button label="Type the entries instead" icon="keyboard" kind="secondary" saving={skip.saving} disabled={skip.locked} onPress={type} />
          <Button label="Keep it for later" icon="archive" kind="secondary" disabled={skip.locked} onPress={later} />
          <Button label="Delete the recording" icon="trash-2" kind="ghost" disabled={skip.locked} onPress={() => setDeleting(true)} />
        </>
      )}>
        {stopped ? <AppText>Your recording is still saved on this phone. What do you want to do?</AppText> : (
          <><AppText weight="semibold">Your recording is safe on this phone.</AppText><ErrorState title="It could not be turned into text" error={error} /></>
        )}
        <DiscardSheet open={deleting} batchId={batchId} photos={0} onClose={() => setDeleting(false)} onGone={() => { setDeleting(false); goBack(); }} />
      </Screen>
    );
  }
  const text = percent === null ? 'Getting ready to listen to your recording' : 'Turning your voice into text';
  return (
    <Screen title="One moment" back={later} footer={<Button label="Stop" icon="square" kind="secondary" onPress={stop} testID="text-stop" />}>
      <View className="grow items-center justify-center gap-6">
        <View className="h-20 w-20 items-center justify-center rounded-full bg-primary-soft"><Icon name="audio-lines" size={40} tone="primary" /></View>
        <AppText size="title" className="text-center" accessibilityLiveRegion="polite">{text}</AppText>
        {percent === null ? null : <AppText size="hero" testID="text-percent">{`${percent}%`}</AppText>}
        <View className="h-3 w-full overflow-hidden rounded-full bg-surface-alt" accessible accessibilityRole="progressbar" accessibilityLabel={text} accessibilityValue={{ min: 0, max: 100, now: percent ?? 0 }}>
          <View className="h-3 rounded-full bg-primary" style={{ width: `${percent ?? 2}%` }} />
        </View>
        <AppText tone="inkMuted" className="text-center">This happens on your phone, without internet. Your recording is already safe, so you can also go back and finish later.</AppText>
      </View>
    </Screen>
  );
}

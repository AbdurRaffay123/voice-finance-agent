import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { ListRow, SwitchRow } from '@/components/ListRow';
import { ErrorState } from '@/components/States';
import { useDbControl } from '@/features/app/DbProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { formatDate, toLocalDate } from '@/lib/dates';
import { LIMITS } from '@/lib/limits';
import { notifyAllChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { applyRestore, checkBackup, dropPicked, pickBackup, type PickedBackup, type ReadyRestore } from './device';
import type { Progress, Summary } from './engine';
import { fileSize, progressText, summaryLine } from './fileNames';

/** A failed restore takes this screen down before the error can be shown, so it is kept for the next time it opens. */
let failed: unknown = null;

/** Choose a file, check it fully, then replace everything. Works inside a sheet and on the "cannot open" screen (recover), which has no toasts. */
export function RestoreFlow({ recover = false, onBusy, onCancel }: { recover?: boolean; onBusy?: (busy: boolean) => void; onCancel?: () => void }) {
  const { runClosed } = useDbControl();
  const [picked, setPicked] = useState<PickedBackup | null>(null);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [ready, setReady] = useState<ReadyRestore | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [oldError, setOldError] = useState<unknown>(recover ? failed : null);
  const pick = useSaveGuard({ once: false }), check = useSaveGuard({ once: false }), apply = useSaveGuard({ once: true });
  const held = useRef<{ picked: PickedBackup | null; ready: ReadyRestore | null; applying: boolean; alive: boolean }>({ picked: null, ready: null, applying: false, alive: true });
  useEffect(() => {
    const h = held.current;
    h.alive = true;
    return () => { h.alive = false; if (h.applying) return; h.ready?.discard(); if (h.picked) dropPicked(h.picked); };
  }, []);
  const busy = pick.saving || check.saving || apply.saving;
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);

  const forget = () => {
    const h = held.current;
    h.ready?.discard();
    h.ready = null;
    setReady(null);
    setPassword('');
  };
  const choose = () => {
    failed = null;
    setOldError(null);
    void pick.run(pickBackup, (p) => {
      if (!p) return;
      forget();
      check.clearError();
      if (held.current.picked) dropPicked(held.current.picked);
      held.current.picked = p;
      setPicked(p);
    });
  };
  const onProgress: Progress = (s, d, t) => { if (held.current.alive) setProgress(progressText(s, d, t)); };
  const runCheck = () => {
    if (!picked) return;
    void check.run(() => checkBackup(picked, password, onProgress), (r) => {
      if (!held.current.alive) { r.discard(); return; }
      held.current.ready = r;
      setReady(r);
      setPassword('');
    });
  };
  const runApply = () => {
    if (!ready) return;
    held.current.applying = true;
    void apply.run(async () => {
      let out: Summary | null = null;
      try { await runClosed('Restoring your backup', async () => { out = await applyRestore(ready, recover); }); }
      catch (e) { failed = e; held.current.applying = false; throw e; }
      return out as Summary | null;
    }, (s) => {
      if (picked) dropPicked(picked);
      notifyAllChanged();
      if (s) showToast({ tone: 'success', message: `Restored: ${summaryLine(s)}.`, duration: 10_000 });
    });
  };

  if (ready) {
    const s = ready.summary;
    return (
      <View className="gap-4">
        <Card>
          <View className="flex-row items-center gap-2"><Icon name="circle-check" tone="income" /><AppText size="title" className="shrink">This backup is complete</AppText></View>
          <AppText className="pt-2">{`Made on ${formatDate(toLocalDate(new Date(s.createdAt)), 'long')}`}</AppText>
          <AppText>{summaryLine(s)}</AppText>
          <AppText tone="inkMuted" className="pt-2">Voice recordings are never in a backup. Their text is.</AppText>
        </Card>
        <Card tone="warning">
          <View className="flex-row items-center gap-2"><Icon name="triangle-alert" tone="warning" /><AppText size="title" tone="warning" className="shrink">Everything is replaced</AppText></View>
          <AppText className="pt-2">{recover ? 'The ledger that cannot be opened is set aside and this backup takes its place.' : 'All entries, people, categories, photos and recordings on this phone are removed and this backup takes their place. This cannot be undone. Make a backup of this phone first if you are not sure.'}</AppText>
          <AppText className="pt-2">Your app lock and screenshot settings stay as they are.</AppText>
        </Card>
        <Button label="Replace everything" kind="danger" icon="archive-restore" saving={apply.saving} disabled={apply.locked} onPress={runApply} testID="restore-apply" />
        <Button label="Keep what is on this phone" kind="secondary" disabled={apply.locked} onPress={() => { forget(); onCancel?.(); }} />
        {apply.error !== null ? <ErrorState compact title="Not restored" error={apply.error} /> : null}
      </View>
    );
  }
  return (
    <View className="gap-4">
      {oldError !== null ? <ErrorState compact title="The last try did not work. Your data was not changed" error={oldError} /> : null}
      <AppText>Choose a file that ends in .vlbackup. It is checked completely before anything on this phone changes.</AppText>
      {picked ? <Card><ListRow icon="file-text" title={picked.name} subtitle={fileSize(picked.size)} /></Card> : null}
      <Button label={picked ? 'Choose another file' : 'Choose a backup file'} kind={picked ? 'secondary' : 'primary'} icon="download" saving={pick.saving} disabled={busy} onPress={choose} testID="restore-choose" />
      {pick.error !== null ? <ErrorState compact title="The file could not be read" error={pick.error} /> : null}
      {picked ? (
        <>
          <Field label="Backup password" value={password} onChangeText={setPassword} maxLength={LIMITS.backupPasswordMax} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} autoComplete="off" editable={!check.saving}
            help="The password you typed when you made this backup." testID="restore-password" />
          <SwitchRow title="Show the password" value={show} onChange={setShow} />
          {check.saving && progress ? <AppText accessibilityLiveRegion="polite">{progress}</AppText> : null}
          {check.error !== null ? <ErrorState compact title="Not restored. Nothing was changed" error={check.error} /> : null}
          <Button label="Check this backup" icon="shield-check" saving={check.saving} disabled={busy || password.length === 0} onPress={runCheck} testID="restore-check" />
        </>
      ) : null}
    </View>
  );
}

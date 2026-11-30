import { useCallback, useEffect, useState } from 'react';
import { AppText } from '@/components/AppText';
import { ConfirmSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { Card, SectionHeader } from '@/components/Card';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { ErrorState, SaveError, SkeletonCard } from '@/components/States';
import { useSetting } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { showToast } from '@/store/toast';
import { BUNDLED, type ModelInfo } from './model';
import { importedModel, importModel, removeImported } from './modelStore';
import { OptionSheet } from './OptionSheet';
import { modelTitle, RETENTION_DAYS, retentionLabel } from './text';

type State = { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; info: ModelInfo | null };
export function VoiceSettingsScreen() {
  const days = useSetting('audioRetentionDays');
  const [sheet, setSheet] = useState<'days' | 'import' | 'remove' | null>(null);
  const [state, setState] = useState<State>({ status: 'loading' });
  const save = useSaveGuard({ once: false });
  const load = useCallback(() => importedModel().then((m): State => ({ status: 'ready', info: m?.info ?? null }), (error: unknown): State => ({ status: 'error', error })), []);
  const refresh = useCallback(() => { void load().then(setState); }, [load]);
  useEffect(() => { let on = true; void load().then((s) => { if (on) setState(s); }); return () => { on = false; }; }, [load]);
  const close = () => setSheet(null);
  const doImport = () => { void save.run(importModel, (m) => { refresh(); if (m) { close(); showToast({ tone: 'success', message: `${m.name} is used from the next recording.` }); } }); };
  const doRemove = () => { void save.run(removeImported, () => { refresh(); close(); showToast({ tone: 'success', message: 'Removed. The built-in model is used again.' }); }); };
  const shown = state.status === 'ready' ? state.info ?? BUNDLED : null;
  return (
    <Screen title="Voice" back>
      <Card>
        <ListRow icon="history" title="Sound of recordings" subtitle={`${retentionLabel(days)}. The text always stays.`} onPress={() => setSheet('days')} />
      </Card>
      <SectionHeader title="Speech model" />
      {state.status === 'loading' ? <SkeletonCard lines={1} /> : state.status === 'error' ? (
        <ErrorState title="The imported model cannot be used" error={state.error} onRetry={refresh}><Button label="Remove it and use the built-in one" kind="secondary" onPress={() => setSheet('remove')} /></ErrorState>
      ) : shown ? (
        <Card>
          <AppText weight="semibold">{modelTitle(shown)}</AppText>
          <AppText>{shown.about}</AppText>
          <AppText tone="inkMuted" className="pt-1">{state.info ? 'You imported this file.' : 'Built into the app. Nothing to download.'}</AppText>
        </Card>
      ) : null}
      <Card>
        <ListRow icon="download" title="Import another model" subtitle="A whisper file for English, ending in .bin" onPress={() => { save.clearError(); setSheet('import'); }} />
        {state.status === 'ready' && state.info ? <ListRow icon="trash-2" danger title="Remove the imported model" onPress={() => { save.clearError(); setSheet('remove'); }} /> : null}
      </Card>
      <OptionSheet open={sheet === 'days'} onClose={close} title="Sound of recordings" note="Counted from when the recording became text. The text stays, so mistakes can still be traced." settingKey="audioRetentionDays" value={days} options={RETENTION_DAYS.map((d) => ({ value: d, label: retentionLabel(d) }))} />
      <ConfirmSheet open={sheet === 'import'} title="Import a speech model" message="The app does not download anything. Get a ggml whisper model on another device, copy it to this phone, then choose it here. Accepted: tiny.en, base.en and small.en. The file is checked before it is used. Only import files you trust."
        confirmLabel="Choose the file" saving={save.saving} onConfirm={doImport} onCancel={close}><SaveError error={save.error} /></ConfirmSheet>
      <ConfirmSheet open={sheet === 'remove'} title="Remove the imported model?" message="The built-in model is used again. Your entries do not change." confirmLabel="Remove" danger saving={save.saving} onConfirm={doRemove} onCancel={close}><SaveError error={save.error} /></ConfirmSheet>
    </Screen>
  );
}

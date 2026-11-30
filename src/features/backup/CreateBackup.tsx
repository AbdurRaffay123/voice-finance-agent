import { useState } from 'react';
import { View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { SwitchRow } from '@/components/ListRow';
import { ErrorState, SaveError } from '@/components/States';
import { useDb } from '@/features/app/DbProvider';
import { useSettings } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { LIMITS } from '@/lib/limits';
import { showToast } from '@/store/toast';
import { makeBackupFile, shareFile, type MadeBackup } from './device';
import { fileSize, progressText, summaryLine } from './fileNames';
import { passwordProblem, repeatProblem } from './password';

/** Password, then the file, then the share sheet, then "did you save it?": only a yes counts as a backup. */
export function CreateBackup({ onClose, onBusy }: { onClose: () => void; onBusy: (b: boolean) => void }) {
  const db = useDb();
  const { set } = useSettings();
  const [password, setPassword] = useState(''), [repeat, setRepeat] = useState(''), [show, setShow] = useState(false), [tried, setTried] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [made, setMade] = useState<MadeBackup | null>(null), [shared, setShared] = useState(false);
  const make = useSaveGuard({ once: false }), share = useSaveGuard({ once: false }), confirm = useSaveGuard({ once: true });
  const problem = passwordProblem(password), problem2 = repeatProblem(password, repeat);

  const create = () => {
    setTried(true);
    if (problem || problem2) return;
    onBusy(true);
    void make.run(() => makeBackupFile(db, password, (s, d, t) => setProgress(progressText(s, d, t))), (m) => {
      setMade(m);
      setPassword('');
      setRepeat('');
    }).finally(() => onBusy(false));
  };
  const send = () => { if (made) void share.run(() => shareFile(made, 'Save your backup'), () => setShared(true)); };
  const saved = () => {
    if (!made) return;
    void confirm.run(() => set('lastBackupAt', made.summary.createdAt), () => { showToast({ tone: 'success', message: 'Backup date noted.' }); onClose(); });
  };

  if (made) {
    return (
      <View className="gap-4">
        <Card>
          <View className="flex-row items-center gap-2"><Icon name="circle-check" tone="income" /><AppText size="title" className="shrink">Your backup file is ready and checked</AppText></View>
          <AppText className="pt-2">{`${made.name}, ${fileSize(made.bytes)}`}</AppText>
          <AppText>{summaryLine(made.summary)}</AppText>
        </Card>
        {shared ? <AppText size="title">Did you save the file somewhere safe?</AppText> : <AppText>It is not saved yet. Choose where it goes: a drive, another phone, or a message to yourself.</AppText>}
        <Button label={shared ? 'Choose a place again' : 'Choose where to save it'} icon="share-2" kind={shared ? 'secondary' : 'primary'} saving={share.saving} disabled={confirm.saving} onPress={send} testID="backup-share" />
        {share.error !== null ? <ErrorState compact title="Not shared" error={share.error} /> : null}
        {shared ? (
          <>
            <Button label="Yes, it is saved" icon="check" saving={confirm.saving} disabled={confirm.locked} onPress={saved} testID="backup-saved" />
            <Button label="No, not yet" kind="ghost" disabled={confirm.locked} onPress={onClose} />
            <SaveError error={confirm.error} />
          </>
        ) : null}
      </View>
    );
  }
  return (
    <View className="gap-4">
      <AppText>Everything goes into one locked file: entries, people, categories, settings and photos. Voice recordings stay on this phone; their text is included.</AppText>
      <Field label="New backup password" value={password} onChangeText={setPassword} maxLength={LIMITS.backupPasswordMax} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} autoComplete="off" editable={!make.saving}
        error={tried ? problem ?? undefined : undefined} help={`At least ${LIMITS.backupPasswordMin} characters. A few words together are easy to remember.`} testID="backup-password" />
      <Field label="Same password again" value={repeat} onChangeText={setRepeat} maxLength={LIMITS.backupPasswordMax} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} autoComplete="off" editable={!make.saving}
        error={tried ? problem2 ?? undefined : undefined} testID="backup-password-again" />
      <SwitchRow title="Show the password" value={show} onChange={setShow} />
      <Card tone="warning">
        <View className="flex-row items-center gap-2"><Icon name="triangle-alert" tone="warning" /><AppText weight="semibold" tone="warning" className="shrink">Do not forget this password</AppText></View>
        <AppText className="pt-1">Without it nobody can open the backup, not even you. It is not stored anywhere.</AppText>
      </Card>
      {make.saving && progress ? <AppText accessibilityLiveRegion="polite">{progress}</AppText> : null}
      {make.error !== null ? <ErrorState compact title="No backup was made" error={make.error} /> : null}
      <Button label="Create backup file" icon="lock" saving={make.saving} disabled={make.locked} onPress={create} testID="backup-create" />
    </View>
  );
}
export function CreateBackupSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return <BottomSheet open={open} onClose={onClose} title="Make a backup" height="tall" dismissable={!busy}>{open ? <CreateBackup onClose={onClose} onBusy={setBusy} /> : null}</BottomSheet>;
}

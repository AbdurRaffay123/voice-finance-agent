import { useState } from 'react';
import { View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BottomSheet, ConfirmSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { ErrorState } from '@/components/States';
import { useDb } from '@/features/app/DbProvider';
import { useSettings } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useToday } from '@/features/app/useToday';
import { formatDate, toLocalDate } from '@/lib/dates';
import { CreateBackupSheet } from './CreateBackup';
import { makeCsvFile, shareFile } from './device';
import { backupAge, backupStatus } from './reminder';
import { RestoreFlow } from './RestoreFlow';

export function RestoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return <BottomSheet open={open} onClose={onClose} title="Restore a backup" height="tall" dismissable={!busy}>{open ? <RestoreFlow onBusy={setBusy} onCancel={onClose} /> : null}</BottomSheet>;
}
export function BackupScreen() {
  const db = useDb();
  const { settings } = useSettings();
  const today = useToday();
  const [sheet, setSheet] = useState<'create' | 'restore' | 'csv' | null>(null);
  const csv = useSaveGuard({ once: false });
  const at = settings.lastBackupAt, s = backupStatus(at, today), good = s.kind === 'ok';
  const close = () => setSheet(null);
  const exportCsv = () => { void csv.run(async () => { const f = await makeCsvFile(db); await shareFile(f, 'Save the spreadsheet file'); }, close); };
  return (
    <Screen title="Backup" back footer={<Button label="Make a backup" icon="shield-check" onPress={() => setSheet('create')} testID="backup-start" />}>
      <Card tone={good ? 'plain' : 'warning'}>
        <View className="flex-row items-center gap-3">
          <Icon name={good ? 'circle-check' : 'triangle-alert'} size={32} tone={good ? 'income' : 'warning'} />
          <AppText size="heading" className="flex-1">{backupAge(s)}</AppText>
        </View>
        <AppText className="pt-2">{at !== undefined ? `Made on ${formatDate(toLocalDate(new Date(at)), 'long')}.` : 'Your entries are only on this phone. If it is lost or broken, they are gone.'}</AppText>
        {s.kind === 'old' ? <AppText className="pt-1">That is more than 30 days ago. Make a new one.</AppText> : null}
      </Card>
      <Card>
        <ListRow icon="archive-restore" title="Restore a backup" subtitle="Replace this phone's data with a .vlbackup file" onPress={() => setSheet('restore')} testID="backup-restore" />
        <View className="h-px bg-line" />
        <ListRow icon="file-text" title="Export to a spreadsheet" subtitle="A CSV file that anyone can read" onPress={() => { csv.clearError(); setSheet('csv'); }} testID="backup-csv" />
      </Card>
      <AppText tone="inkMuted">Nothing is sent anywhere by the app. You choose where each file goes.</AppText>
      <CreateBackupSheet open={sheet === 'create'} onClose={close} />
      <RestoreSheet open={sheet === 'restore'} onClose={close} />
      <ConfirmSheet open={sheet === 'csv'} title="This file is not locked" message="The spreadsheet file has no password. Anyone who gets it can read every entry: amounts, names and notes. For a safe copy, make a backup instead." confirmLabel="Export anyway"
        saving={csv.saving} onConfirm={exportCsv} onCancel={close}>
        {csv.error !== null ? <ErrorState compact title="Not exported" error={csv.error} /> : null}
      </ConfirmSheet>
    </Screen>
  );
}

import { router } from 'expo-router';
import { View } from 'react-native';
import { AppText } from '@/components/AppText';
import { Card } from '@/components/Card';
import { Icon } from '@/components/Icon';
import type { SqlDb } from '@/db/sqldb';
import { useSettings } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useToday } from '@/features/app/useToday';
import { backupAge, backupStatus, needsReminder } from './reminder';

const hasEntries = async (db: SqlDb) => (await db.all('select 1 from transactions limit 1', [])).length > 0;
const TOPICS = ['transactions'] as const;
/** Gentle: shows only with entries and no backup for 30 days. Nothing while loading. */
export function BackupReminder() {
  const { settings } = useSettings();
  const today = useToday();
  const q = useQueryState(hasEntries, TOPICS);
  const s = backupStatus(settings.lastBackupAt, today);
  if (q.status !== 'ready' || !needsReminder(s, q.data)) return null;
  return (
    <Card tone="warning" onPress={() => router.push('/backup')} label={`${backupAge(s)}. Make a backup`}>
      <View className="flex-row items-center gap-3">
        <Icon name="shield-check" tone="warning" />
        <View className="flex-1"><AppText weight="semibold" tone="warning">{backupAge(s)}</AppText><AppText>If this phone is lost, your entries are lost too. Make a backup.</AppText></View>
        <Icon name="chevron-right" tone="warning" />
      </View>
    </Card>
  );
}

import { router, type Href } from 'expo-router';
import { Fragment } from 'react';
import { View } from 'react-native';
import { Card } from '@/components/Card';
import type { UiIconName } from '@/components/iconNames';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { useSettings } from '@/features/app/SettingsProvider';
import { useToday } from '@/features/app/useToday';
import { BackupReminder } from '@/features/backup/BackupReminder';
import { backupAge, backupStatus } from '@/features/backup/reminder';

interface Item { icon: UiIconName; title: string; subtitle: string; to: Href }
const MONEY: readonly Item[] = [
  { icon: 'hand-coins', title: 'Loans', subtitle: 'Who owes you and whom you owe', to: '/loans' },
  { icon: 'users', title: 'People', subtitle: 'Names, history and balances', to: '/people' },
  { icon: 'target', title: 'Budgets', subtitle: 'Monthly limits by category', to: '/budgets' },
];
const KEEP: readonly Item[] = [
  { icon: 'tags', title: 'Categories', subtitle: 'Names, icons and voice words', to: '/categories' },
  { icon: 'receipt', title: 'Receipts', subtitle: 'Photos without an entry', to: '/receipts' },
  { icon: 'search', title: 'Search', subtitle: 'Find any entry', to: '/search' },
  { icon: 'trash-2', title: 'Trash', subtitle: 'Bring back deleted entries', to: '/trash' },
];
function Group({ items }: { items: readonly Item[] }) {
  return <Card>{items.map((i, n) => <Fragment key={i.title}>{n > 0 ? <View className="h-px bg-line" /> : null}<ListRow icon={i.icon} title={i.title} subtitle={i.subtitle} onPress={() => router.push(i.to)} testID={`more-${i.title.toLowerCase()}`} /></Fragment>)}</Card>;
}
export function MoreScreen() {
  const { settings } = useSettings();
  const today = useToday();
  return (
    <Screen title="More" inTabs>
      <BackupReminder />
      <Group items={MONEY} />
      <Group items={KEEP} />
      <Group items={[
        { icon: 'shield-check', title: 'Backup', subtitle: backupAge(backupStatus(settings.lastBackupAt, today)), to: '/backup' },
        { icon: 'settings', title: 'Settings', subtitle: 'Currency, lock, voice and more', to: '/settings' },
      ]} />
    </Screen>
  );
}

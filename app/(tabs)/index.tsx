import { View } from 'react-native';
import { IconButton, RouteError, Screen } from '@/components';
import { useToday } from '@/features/app/useToday';
import { HomeMoneyCards, HomeOwedCards, HomeRecent } from '@/features/transactions/HomeCards';
import { openSearch } from '@/features/transactions/nav';
import { QuickAdd } from '@/features/transactions/QuickAdd';
import { ResumeRecordingCard } from '@/features/voice';
import { formatDate } from '@/lib/dates';

export { RouteError as ErrorBoundary };
export default function Home() {
  const today = useToday();
  return (
    <Screen inTabs title={`${formatDate(today, 'weekday')}, ${formatDate(today, 'short')}`} right={<IconButton icon="search" label="Search" showLabel onPress={() => openSearch()} />} footer={<QuickAdd />}>
      <ResumeRecordingCard />
      <HomeMoneyCards today={today} />
      <HomeOwedCards />
      <View><HomeRecent today={today} /></View>
    </Screen>
  );
}

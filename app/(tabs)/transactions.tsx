import { View } from 'react-native';
import { Button, EmptyState, ErrorState, IconButton, RouteError, Screen } from '@/components';
import type { TxFilter } from '@/db/queries/transactions';
import { EntryList, openTrash } from '@/features/transactions/EntryList';
import { addEntry, openSearch } from '@/features/transactions/nav';
import { useDeleteEntry } from '@/features/transactions/useDeleteEntry';

export { RouteError as ErrorBoundary };
const ALL: TxFilter = {};
export default function Transactions() {
  const { remove, error } = useDeleteEntry();
  return (
    <Screen inTabs title="Transactions" scroll={false} right={<IconButton icon="trash-2" label="Trash" showLabel onPress={openTrash} />}
      footer={<>
        {error !== null ? <ErrorState compact title="Not moved to Trash" error={error} /> : null}
        <View className="flex-row gap-2">
          <View className="flex-1"><Button label="Search" icon="search" kind="secondary" onPress={() => openSearch()} /></View>
          <View className="flex-1"><Button label="Add" icon="plus" testID="add-entry" hint="Add an entry by hand" onPress={() => addEntry()} /></View>
        </View>
      </>}>
      <EntryList filter={ALL} onDelete={remove} empty={<EmptyState icon="mic" title="No entries yet" message="Tap the mic and tell me what you spent today, or tap Add to type it." />} />
    </Screen>
  );
}

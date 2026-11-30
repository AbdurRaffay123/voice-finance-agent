import { BottomSheetFlatList } from '@gorhom/bottom-sheet';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AppText, BottomSheet, Button, EmptyState, EntryRow, entrySentence, ErrorState, Field, Icon, SaveError, SkeletonList } from '@/components';
import * as attachments from '@/db/queries/attachments';
import * as tx from '@/db/queries/transactions';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { usePagedQuery } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useToday } from '@/features/app/useToday';
import { formatRelative } from '@/lib/dates';
import { LIMITS } from '@/lib/limits';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { photoCount } from './paths';

/** Links cannot be undone in one tap, so it takes two steps: choose the entry, then confirm it. */
export function LinkSheet({ ids, open, onClose, onLinked }: { ids: readonly string[]; open: boolean; onClose: () => void; onLinked: () => void }) {
  const db = useDb();
  const [chosen, setChosen] = useState<tx.TxListRow | null>(null);
  const { run, saving, error, clearError } = useSaveGuard({ once: false });
  const close = useCallback(() => { setChosen(null); clearError(); onClose(); }, [onClose, clearError]);
  const save = (row: tx.TxListRow) => {
    void run(() => attachments.link(db, ids, row.id), () => {
      notifyChanged('attachments', 'transactions');
      showToast({ tone: 'success', message: `${photoCount(ids.length)} added to the entry` });
      setChosen(null);
      onLinked();
    });
  };
  return (
    <BottomSheet open={open} onClose={close} title="Choose an entry" height="tall" scroll={false} dismissable={!saving}
      footer={chosen ? (
        <>
          <View className="flex-row items-center gap-2"><Icon name="circle-check" tone="primary" /><AppText className="flex-1" numberOfLines={3}>{entrySentence(chosen)}</AppText></View>
          <SaveError error={error} />
          <Button label={`Add ${photoCount(ids.length)} to this entry`} icon="link" saving={saving} onPress={() => save(chosen)} />
        </>
      ) : undefined}>
      {open ? <EntryList chosenId={chosen?.id ?? null} onChoose={(r) => { clearError(); setChosen(r); }} /> : null}
    </BottomSheet>
  );
}
function EntryList({ chosenId, onChoose }: { chosenId: string | null; onChoose: (r: tx.TxListRow) => void }) {
  const today = useToday();
  const [text, setText] = useState('');
  const search = text.trim();
  const fetch = useCallback((db: SqlDb, after: tx.TxCursor | null) => tx.list(db, search ? { search } : {}, after, 30), [search]);
  const q = usePagedQuery(fetch, ['transactions']);
  return (
    <>
      <View className="px-4 pb-2"><Field label="Search entries" hideLabel placeholder="Search note, category or person" value={text} onChangeText={setText} maxLength={LIMITS.search} autoCorrect={false} /></View>
      {q.status === 'loading' ? <View className="px-4"><SkeletonList rows={5} /></View> : q.status === 'error' ? <View className="px-4"><ErrorState error={q.error} onRetry={q.refresh} /></View> : (
        <BottomSheetFlatList data={q.rows} keyExtractor={(r: tx.TxListRow) => r.id} keyboardShouldPersistTaps="handled" onEndReached={q.loadMore} onEndReachedThreshold={0.5}
          ListEmptyComponent={search ? <EmptyState icon="search" title="No entry found" message="Try another word." /> : <EmptyState icon="list" title="No entries yet" message="Record an entry first. Then come back and link this photo." />}
          ListFooterComponent={q.moreError ? <View className="px-4"><ErrorState compact error={q.moreError} onRetry={q.loadMore} /></View> : q.loadingMore ? <View className="px-4"><SkeletonList rows={2} /></View> : undefined}
          renderItem={({ item }: { item: tx.TxListRow }) => (
            <View className={item.id === chosenId ? 'border-l-4 border-primary bg-primary-soft' : ''}>
              <EntryRow row={item} extra={formatRelative(item.date, today)} onPress={() => onChoose(item)} />
              {item.id === chosenId ? <View accessible accessibilityLabel="Chosen entry" className="flex-row items-center gap-1 px-4 pb-2"><Icon name="check" size={18} tone="primary" /><AppText tone="primary" weight="medium">Chosen</AppText></View> : null}
            </View>
          )} />
      )}
    </>
  );
}

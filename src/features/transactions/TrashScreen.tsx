import { FlashList } from '@shopify/flash-list';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AppText, BottomSheet, Button, ConfirmSheet, EmptyState, entrySentence, EntryRow, ErrorState, ListRow, SaveError, Screen, SegmentedControl, SkeletonList } from '@/components';
import * as attachments from '@/db/queries/attachments';
import * as trash from '@/db/queries/trash';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { usePagedQuery, useQueryState } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { deleteFiles, PhotoPreview } from '@/features/receipts';
import { formatDate, toLocalDate } from '@/lib/dates';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { emptyTrash, purgeOne, trashWords, type TrashKind } from './trashData';
import { restoreEntries } from './useDeleteEntry';

const TOPICS = ['transactions', 'attachments', 'categories', 'people'] as const;
const PAGE = 50;
interface Picked { kind: TrashKind; id: string; text: string }
const deletedOn = (at: number): string => `Deleted ${formatDate(toLocalDate(new Date(at)), 'medium')}`;
const fetchEntries = (db: SqlDb, after: trash.TrashCursor | null) => trash.listTransactions(db, after, PAGE);
const fetchPhotos = (db: SqlDb, after: trash.TrashCursor | null) => trash.listAttachments(db, after, PAGE);
const changed = () => notifyChanged('transactions', 'attachments', 'batches');
const leftNote = (n: number): string => (n === 0 ? '' : ` ${n} photo ${n === 1 ? 'file is' : 'files are'} still on the phone and will be removed later.`);

function Entries({ onPick }: { onPick: (p: Picked) => void }) {
  const q = usePagedQuery(fetchEntries, TOPICS);
  if (q.status === 'loading') return <View className="px-4"><SkeletonList rows={6} /></View>;
  if (q.status === 'error') return <View className="p-4"><ErrorState title="Trash could not be read" error={q.error} onRetry={q.refresh} /></View>;
  return (
    <FlashList data={q.rows} keyExtractor={(r) => r.id} onEndReached={q.loadMore} onEndReachedThreshold={0.6}
      ListEmptyComponent={<EmptyState icon="trash-2" title="No entries in Trash" message="Entries you delete wait here until you restore them or delete them for good." />}
      ListFooterComponent={q.moreError ? <View className="p-4"><ErrorState compact error={q.moreError} onRetry={q.loadMore} /></View> : q.loadingMore ? <View className="px-4"><SkeletonList rows={2} /></View> : null}
      renderItem={({ item }) => <EntryRow row={item} extra={deletedOn(item.deletedAt)} hint="Restore or delete for good" onPress={() => onPick({ kind: 'entries', id: item.id, text: entrySentence(item) })} />} />
  );
}
function Photos({ onPick }: { onPick: (p: Picked) => void }) {
  const q = usePagedQuery(fetchPhotos, TOPICS);
  if (q.status === 'loading') return <View className="px-4"><SkeletonList rows={6} /></View>;
  if (q.status === 'error') return <View className="p-4"><ErrorState title="Trash could not be read" error={q.error} onRetry={q.refresh} /></View>;
  return (
    <FlashList data={q.rows} keyExtractor={(r) => r.id} onEndReached={q.loadMore} onEndReachedThreshold={0.6} contentContainerStyle={{ paddingHorizontal: 16 }}
      ListEmptyComponent={<EmptyState icon="images" title="No photos in Trash" message="Photos of a deleted entry stay with that entry. Only photos you deleted one by one are listed here." />}
      ListFooterComponent={q.moreError ? <ErrorState compact error={q.moreError} onRetry={q.loadMore} /> : q.loadingMore ? <SkeletonList rows={2} /> : null}
      renderItem={({ item }) => (
        <ListRow left={<View className="h-14 w-14 overflow-hidden rounded-md bg-surface-alt"><PhotoPreview path={item.thumbPath} small /></View>} title={item.transactionId === null ? 'Receipt without an entry' : 'Photo of an entry'} subtitle={deletedOn(item.deletedAt)}
          onPress={() => onPick({ kind: 'photos', id: item.id, text: `Photo, ${deletedOn(item.deletedAt).toLowerCase()}` })} />
      )} />
  );
}
export function TrashScreen() {
  const db = useDb();
  const [kind, setKind] = useState<TrashKind>('entries');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [sheet, setSheet] = useState<'row' | 'purge' | 'empty' | null>(null);
  const counts = useQueryState(trash.counts, TOPICS);
  const c = counts.status === 'ready' ? counts.data : null, some = c !== null && c.transactions + c.attachments > 0;
  const { run, saving, error, clearError } = useSaveGuard({ once: false });
  const pick = useCallback((p: Picked) => { setPicked(p); setSheet('row'); clearError(); }, [clearError]);
  const close = useCallback(() => setSheet(null), []);

  const restore = () => {
    if (picked === null) return;
    void run(() => (picked.kind === 'entries' ? restoreEntries(db, [picked.id]) : attachments.restore(db, [picked.id])), (n) => {
      changed();
      setSheet(null);
      showToast({ tone: n === 0 ? 'info' : 'success', message: n === 0 ? 'It was already restored' : picked.kind === 'entries' ? 'Entry restored' : 'Photo restored' });
    });
  };
  const purge = () => {
    if (picked === null) return;
    void run(() => purgeOne(db, picked.kind, picked.id, deleteFiles), (r) => {
      changed();
      setSheet(null);
      showToast({ tone: r.purged === 0 ? 'info' : 'success', message: r.purged === 0 ? 'It was no longer in Trash' : `Deleted for good.${leftNote(r.leftFiles)}` });
    });
  };
  // A failure half way keeps what was already deleted out of the lists, so they are read again either way.
  const empty = async () => {
    await run(() => emptyTrash(db, Date.now(), deleteFiles), (r) => {
      setSheet(null);
      showToast({ tone: 'success', message: `Deleted for good: ${trashWords(r)}.${leftNote(r.leftFiles)}` });
    });
    changed();
  };
  return (
    <Screen title="Trash" back scroll={false} footer={some ? <>
      {sheet === null ? <SaveError error={error} /> : null}
      <Button testID="trash-empty" label="Empty Trash" icon="trash-2" kind="danger" disabled={saving} onPress={() => { clearError(); setSheet('empty'); }} />
    </> : undefined}>
      <View className="px-4 pb-2">
        <SegmentedControl label="What to show" value={kind} onChange={setKind}
          options={[{ value: 'entries', label: c === null ? 'Entries' : `Entries (${c.transactions})`, icon: 'list' }, { value: 'photos', label: c === null ? 'Photos' : `Photos (${c.attachments})`, icon: 'images' }]} />
        {counts.status === 'error' ? <ErrorState compact title="Trash could not be counted" error={counts.error} onRetry={counts.refresh} /> : null}
      </View>
      <View className="flex-1">{kind === 'entries' ? <Entries onPick={pick} /> : <Photos onPick={pick} />}</View>
      <BottomSheet open={sheet === 'row'} onClose={close} title="In Trash" dismissable={!saving} footer={<>
        <SaveError error={error} />
        <Button testID="trash-restore" label="Restore" icon="archive-restore" saving={saving} onPress={restore} />
        <Button testID="trash-purge" label="Delete for good" icon="trash-2" kind="ghost" disabled={saving} onPress={() => { clearError(); setSheet('purge'); }} />
      </>}>
        <AppText>{picked?.text ?? ''}</AppText>
      </BottomSheet>
      <ConfirmSheet open={sheet === 'purge'} title="Delete for good?" message={picked?.kind === 'entries' ? 'This entry and its photos will be deleted from this phone. This cannot be undone.' : 'This photo will be deleted from this phone. This cannot be undone.'}
        confirmLabel="Delete for good" danger saving={saving} onConfirm={purge} onCancel={close}>
        <AppText weight="medium">{picked?.text ?? ''}</AppText>
        <SaveError error={error} />
      </ConfirmSheet>
      <ConfirmSheet open={sheet === 'empty'} title="Empty Trash?" message={`${c === null ? 'Everything in Trash' : trashWords(c)} will be deleted from this phone, with all photos. This cannot be undone.`}
        confirmLabel="Delete everything for good" danger saving={saving} onConfirm={() => { void empty(); }} onCancel={close}>
        <SaveError error={error} />
      </ConfirmSheet>
    </Screen>
  );
}

import { FlashList } from '@shopify/flash-list';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, ConfirmSheet, EmptyState, ErrorState, IconButton, SaveError, Screen, Skeleton } from '@/components';
import * as attachments from '@/db/queries/attachments';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { haptics } from '@/features/app/haptics';
import { usePagedQuery } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useToday } from '@/features/app/useToday';
import { formatRelative, toLocalDate } from '@/lib/dates';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { AddPhotoButtons } from './AddPhotoButtons';
import { addPhotos, type PhotoSource } from './capture';
import { LinkSheet } from './LinkSheet';
import { photoCount } from './paths';
import { PhotoViewer } from './PhotoViewer';
import { Thumb } from './Thumb';

const fetch = (db: SqlDb, after: attachments.AttachmentCursor | null) => attachments.listStandalone(db, after, 60);
const NONE: readonly string[] = [];

/** Photos that do not belong to an entry yet. */
export function ReceiptsScreen() {
  const db = useDb();
  const today = useToday();
  const q = usePagedQuery(fetch, ['attachments', 'transactions', 'batches']);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<readonly string[] | null>(null);
  const [linking, setLinking] = useState<readonly string[]>(NONE);
  const [deleting, setDeleting] = useState<readonly string[]>(NONE);
  const { run, saving, error, clearError } = useSaveGuard({ once: false });
  const add = useCallback((s: PhotoSource) => addPhotos(db, 'standalone', s), [db]);
  const closeViewer = useCallback(() => setOpenId(null), []);
  const closeLink = useCallback(() => setLinking(NONE), []);

  const rows = q.status === 'ready' ? q.rows : [];
  const picked = selected === null ? null : selected.filter((id) => rows.some((r) => r.id === id));
  const toggle = (id: string) => setSelected((s) => (s === null ? [id] : s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const remove = (ids: readonly string[]) => {
    void run(() => attachments.softDelete(db, ids, Date.now()), () => {
      notifyChanged('attachments');
      setDeleting(NONE);
      setSelected(null);
      showToast({ tone: 'success', message: `${photoCount(ids.length)} moved to Trash`, action: { label: 'Undo', onPress: async () => { await attachments.restore(db, ids); notifyChanged('attachments'); } } });
    });
  };
  const footer = picked !== null ? (
    <>
      <AppText tone="inkMuted" accessibilityLiveRegion="polite">{picked.length === 0 ? 'Tap the photos you want' : `${photoCount(picked.length)} chosen`}</AppText>
      <Button label="Link to an entry" icon="link" disabled={picked.length === 0} onPress={() => setLinking(picked)} />
      <View className="flex-row gap-2">
        <View className="flex-1"><Button label="Delete" icon="trash-2" kind="secondary" disabled={picked.length === 0} onPress={() => { clearError(); setDeleting(picked); }} /></View>
        <View className="flex-1"><Button label="Cancel" kind="ghost" onPress={() => setSelected(null)} /></View>
      </View>
    </>
  ) : <AddPhotoButtons add={add} primary />;

  return (
    <Screen title="Receipts" back scroll={false} footer={footer}
      right={rows.length > 0 && picked === null ? <IconButton icon="circle-check" label="Choose several" showLabel onPress={() => setSelected([])} /> : undefined}>
      {q.status === 'loading' ? (
        <View accessible accessibilityLabel="Loading receipts" accessibilityState={{ busy: true }} className="flex-row flex-wrap p-3">
          {Array.from({ length: 9 }, (_, i) => <View key={i} className="aspect-square w-1/3 p-1"><Skeleton height={104} round={12} /></View>)}
        </View>
      ) : q.status === 'error' ? <View className="p-4"><ErrorState error={q.error} onRetry={q.refresh} /></View> : (
        <FlashList data={q.rows} numColumns={3} keyExtractor={(r) => r.id} extraData={picked} contentContainerStyle={{ padding: 12 }} onEndReached={q.loadMore} onEndReachedThreshold={0.5}
          ListHeaderComponent={q.rows.length > 0 ? <View className="px-1 pb-3"><AppText tone="inkMuted">These photos are not linked to an entry yet. Tap one to see it or link it.</AppText></View> : null}
          ListEmptyComponent={<EmptyState icon="receipt-text" title="No receipts waiting" message="Take a photo of a receipt now and link it to an entry later. Photos of an entry are shown on that entry." />}
          ListFooterComponent={q.moreError ? <ErrorState compact error={q.moreError} onRetry={q.loadMore} /> : q.loadingMore ? <Skeleton height={104} round={12} /> : null}
          renderItem={({ item }) => (
            <View className="p-1">
              <Thumb path={item.thumbPath} label={`Receipt added ${formatRelative(toLocalDate(new Date(item.createdAt)), today)}`} selected={picked === null ? undefined : picked.includes(item.id)}
                onPress={() => (picked === null ? setOpenId(item.id) : toggle(item.id))} onLongPress={() => { haptics.press(); toggle(item.id); }} />
            </View>
          )} />
      )}
      <PhotoViewer photos={rows} openId={openId} onChange={setOpenId} onClose={closeViewer} actions={(p) => (
        <>
          <IconButton icon="link" label="Link to an entry" showLabel onPress={() => { setOpenId(null); setLinking([p.id]); }} />
          <IconButton icon="trash-2" label="Delete" showLabel tone="danger" disabled={saving} onPress={() => { setOpenId(null); clearError(); setDeleting([p.id]); }} />
        </>
      )} />
      <LinkSheet ids={linking} open={linking.length > 0} onClose={closeLink} onLinked={() => { setLinking(NONE); setSelected(null); }} />
      <ConfirmSheet open={deleting.length > 0} title={deleting.length > 1 ? 'Delete these photos?' : 'Delete this photo?'} message="You can restore it from Trash." confirmLabel="Move to Trash" danger saving={saving} onConfirm={() => remove(deleting)} onCancel={() => setDeleting(NONE)}>
        <SaveError error={error} />
      </ConfirmSheet>
    </Screen>
  );
}

import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AppText, ConfirmSheet, ErrorState, IconButton, Skeleton } from '@/components';
import * as attachments from '@/db/queries/attachments';
import { allPages, type SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { LIMITS } from '@/lib/limits';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { AddPhotoButtons } from './AddPhotoButtons';
import { addPhotos, type PhotoSource } from './capture';
import { photoCount } from './paths';
import { PhotoViewer } from './PhotoViewer';
import { Thumb } from './Thumb';
import type { PendingPhotos } from './usePendingPhotos';

type SavedTarget = Exclude<attachments.AttachmentTarget, 'standalone'>;
export type AttachmentGridProps = { title?: string; /** Hides the add and delete actions. */ readOnly?: boolean } & (
  | { target: SavedTarget; pending?: undefined } | { pending: PendingPhotos; target?: undefined });

interface Shown { id: string; filePath: string; thumbPath: string }
interface GridProps { title: string; photos: readonly Shown[]; readOnly: boolean; add: (s: PhotoSource) => ReturnType<typeof addPhotos> | ReturnType<PendingPhotos['add']>; onDelete: (id: string) => void; deleting?: boolean }

function Grid({ title, photos, readOnly, add, onDelete, deleting = false }: GridProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const close = useCallback(() => setOpenId(null), []);
  const left = LIMITS.attachmentsPerEntry - photos.length;
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <AppText weight="medium" accessibilityRole="header">{title}</AppText>
        <AppText tone="inkMuted">{photos.length === 0 ? 'None yet' : photoCount(photos.length)}</AppText>
      </View>
      {photos.length > 0 ? (
        <View className="-m-1 flex-row flex-wrap">
          {photos.map((p, i) => <View key={p.id} className="w-1/3 p-1"><Thumb testID={`photo-${i}`} path={p.thumbPath} label={`Photo ${i + 1} of ${photos.length}. Open`} onPress={() => setOpenId(p.id)} /></View>)}
        </View>
      ) : null}
      {readOnly ? null : left > 0 ? <AddPhotoButtons add={add as (s: PhotoSource) => ReturnType<PendingPhotos['add']>} />
        : <AppText tone="inkMuted">{`This entry has ${LIMITS.attachmentsPerEntry} photos, the most allowed. Delete one to add another.`}</AppText>}
      <PhotoViewer photos={photos} openId={openId} onChange={setOpenId} onClose={close}
        actions={readOnly ? undefined : (p) => <IconButton icon="trash-2" label="Delete" showLabel tone="danger" disabled={deleting} onPress={() => { setOpenId(null); onDelete(p.id); }} />} />
    </View>
  );
}

function SavedGrid({ target, title, readOnly }: { target: SavedTarget; title: string; readOnly: boolean }) {
  const db = useDb();
  const txId = 'transactionId' in target ? target.transactionId : null;
  const batchId = 'draftBatchId' in target ? target.draftBatchId : null, entryId = 'draftEntryId' in target ? target.draftEntryId : null;
  const load = useCallback(async (d: SqlDb): Promise<attachments.Attachment[]> => {
    if (txId !== null) return attachments.forTransaction(d, txId);
    const all = await allPages((after: attachments.AttachmentCursor | null) => attachments.forDraft(d, batchId ?? '', after, 200));
    return all.filter((a) => a.draftEntryId === entryId);
  }, [txId, batchId, entryId]);
  const q = useQueryState(load, ['attachments']);
  const { run, saving, error } = useSaveGuard({ once: false });
  const add = useCallback((s: PhotoSource) => addPhotos(db, txId !== null ? { transactionId: txId } : { draftBatchId: batchId ?? '', draftEntryId: entryId ?? '' }, s), [db, txId, batchId, entryId]);
  const remove = (id: string) => {
    void run(() => attachments.softDelete(db, [id], Date.now()), () => {
      notifyChanged('attachments', 'transactions');
      showToast({ tone: 'success', message: 'Photo moved to Trash', action: { label: 'Undo', onPress: async () => { await attachments.restore(db, [id]); notifyChanged('attachments', 'transactions'); } } });
    });
  };
  if (q.status === 'loading') return <View accessible accessibilityLabel="Loading photos" accessibilityState={{ busy: true }} className="gap-3"><Skeleton width="40%" /><Skeleton height={104} width={104} round={12} /></View>;
  if (q.status === 'error') return <ErrorState compact title="Photos could not be read" error={q.error} onRetry={q.refresh} />;
  return (
    <View className="gap-3">
      <Grid title={title} photos={q.data} readOnly={readOnly} add={add} onDelete={remove} deleting={saving} />
      {error !== null ? <ErrorState compact title="Photo not deleted" error={error} /> : null}
    </View>
  );
}
/** A pending photo is not in the DB, so deleting it cannot be undone: ask first. */
function PendingGrid({ pending, title, readOnly }: { pending: PendingPhotos; title: string; readOnly: boolean }) {
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <>
      <Grid title={title} photos={pending.photos} readOnly={readOnly} add={pending.add} onDelete={setAsking} />
      <ConfirmSheet open={asking !== null} title="Delete this photo?" message="The entry is not saved yet, so this cannot be undone. A gallery picture stays in your gallery." confirmLabel="Delete photo" danger
        onConfirm={() => { if (asking !== null) pending.remove(asking); setAsking(null); }} onCancel={() => setAsking(null)} />
    </>
  );
}
/** Photos of one entry: thumbnails, add, full-screen view, delete. For a saved entry, a voice draft, or (pending) a new entry. */
export function AttachmentGrid({ title = 'Receipts', readOnly = false, ...p }: AttachmentGridProps) {
  return p.target ? <SavedGrid target={p.target} title={title} readOnly={readOnly} /> : <PendingGrid pending={p.pending} title={title} readOnly={readOnly} />;
}

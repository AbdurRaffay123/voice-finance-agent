import { AppText, BottomSheet, Button, SaveError } from '@/components';
import { useDb } from '@/features/app/DbProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { notifyChanged } from '@/store/events';
import { discardDraft } from './flow';
import { fileOps } from './service';

export interface DiscardSheetProps { open: boolean; batchId: string; /** Photos added on the review sheet. */ photos: number; onClose: () => void; /** After the database confirmed. */ onGone: () => void }
/** Deletes an unsaved recording. With photos the user chooses what happens to them. */
export function DiscardSheet({ open, batchId, photos, onClose, onGone }: DiscardSheetProps) {
  const db = useDb();
  const all = useSaveGuard({ once: true }), some = useSaveGuard({ once: true });
  const busy = all.locked || some.locked;
  const go = (g: typeof all, keep: 'delete' | 'keep') => {
    void g.run(() => discardDraft(db, batchId, keep, fileOps), () => { notifyChanged('batches', 'attachments'); onGone(); });
  };
  const n = photos === 1 ? 'the photo' : `the ${photos} photos`;
  return (
    <BottomSheet open={open} onClose={onClose} title="Delete this recording?" dismissable={!busy}
      footer={(
        <>
          <Button label="Do not delete" disabled={busy} onPress={onClose} />
          {photos > 0 ? <Button label={`Delete, but keep ${n}`} icon="images" kind="secondary" saving={some.saving} disabled={busy} onPress={() => go(some, 'keep')} /> : null}
          <Button testID="discard-all" label={photos > 0 ? `Delete with ${n}` : 'Delete the recording'} icon="trash-2" kind="danger" saving={all.saving} disabled={busy} onPress={() => go(all, 'delete')} />
        </>
      )}>
      <AppText>{`The sound, the text and the entries you see here are removed. Nothing from it is in your ledger. This cannot be undone.${photos > 0 ? ' Kept photos go to Receipts.' : ''}`}</AppText>
      <SaveError error={all.error ?? some.error} />
    </BottomSheet>
  );
}

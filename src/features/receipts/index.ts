/**
 * Receipts contract for the voice, entry, trash and backup screens. Import only from '@/features/receipts'.
 *
 * 1. Entry that is already saved, or a voice draft (photos are stored in the DB at once):
 *      <AttachmentGrid target={{ transactionId }} />
 *      <AttachmentGrid target={{ draftBatchId, draftEntryId }} />     // batches.saveBatch moves them to the saved entry
 * 2. New entry that is not in the DB yet (photos wait in memory, files are already on disk):
 *      const pending = usePendingPhotos();
 *      <AttachmentGrid pending={pending} />
 *      run(async () => { await tx.insertMany(...); await pending.attach(t, entryId); }, () => pending.release())   // attach inside the transaction, release after it
 *      Leaving without saving: nothing to do, the hook removes the files.
 * 3. Own button: await addPhotos(db, target, 'camera' | 'gallery'). It calls notifyChanged('attachments', 'transactions') itself.
 * 4. Trash: after transactions.purge / attachments.purge / trash.empty resolve: const left = deleteFiles(result.files)
 * 5. Backup: row.filePath and row.thumbPath are relative; absolute = receiptUri(path). RECEIPTS_DIR is the folder under Paths.document.
 */
export { addPhotos, attachPrepared, discardPrepared, preparePhotos, recoverLostPhotos, type AddPhotosResult, type PhotoSource, type PreparedPhotos } from './capture';
export { PhotoPreview } from './Thumb';
export { AttachmentGrid, type AttachmentGridProps } from './AttachmentGrid';
export { usePendingPhotos, type PendingPhotos } from './usePendingPhotos';
export { PhotoViewer, type PhotoViewerProps, type ViewerPhoto } from './PhotoViewer';
export { deleteFiles, receiptUri, sweepOrphanFiles } from './files';
export { photoCount, RECEIPTS_DIR } from './paths';
export type { AttachmentTarget } from '@/db/queries/attachments';

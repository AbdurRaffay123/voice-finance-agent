import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import type { NewAttachment } from '@/db/validate';
import { attachPrepared, discardPrepared, discardUnsaved, preparePhotos, type PhotoSource } from './capture';
import type { AddOutcome } from './paths';

export interface PendingPhotos {
  photos: readonly NewAttachment[];
  add: (source: PhotoSource) => Promise<AddOutcome>;
  remove: (id: string) => void;
  /** Inside the save, after the entry row exists (pass the transaction). Safe to repeat. */
  attach: (db: SqlDb, transactionId: string) => Promise<void>;
  /** After the save is committed: the files belong to the entry now. */
  release: () => void;
}
/** A save that was already running when the screen went away gets this long to finish first. */
const GRACE_MS = 3000;
/** Photos for an entry that is not saved yet. Leaving the screen without saving deletes them. */
export function usePendingPhotos(): PendingPhotos {
  const db = useDb();
  const [photos, setPhotos] = useState<readonly NewAttachment[]>([]);
  const held = useRef<readonly NewAttachment[]>([]);
  const alive = useRef(true);
  // Once handed to a save, the files may belong to the entry: removing one from the form then leaves its files to sweepOrphanFiles.
  const attached = useRef(false);
  const put = useCallback((next: readonly NewAttachment[]) => { held.current = next; if (alive.current) setPhotos(next); }, []);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const left = held.current;
      held.current = [];
      // The app lock can take the screen down in the middle of a save: the database decides what was really left unsaved.
      if (left.length > 0) setTimeout(() => { discardUnsaved(db, left).catch(() => undefined); }, GRACE_MS);
    };
  }, [db]);
  const add = useCallback(async (source: PhotoSource): Promise<AddOutcome> => {
    return preparePhotos(source, held.current.length, (p) => { if (alive.current) put([...held.current, p]); else discardPrepared([p]); });
  }, [put]);
  const remove = useCallback((id: string) => {
    if (!attached.current) discardPrepared(held.current.filter((p) => p.id === id));
    put(held.current.filter((p) => p.id !== id));
  }, [put]);
  const attach = useCallback(async (db: SqlDb, transactionId: string) => {
    attached.current = attached.current || held.current.length > 0;
    await attachPrepared(db, held.current, transactionId);
  }, []);
  const release = useCallback(() => { held.current = []; }, []);
  return useMemo(() => ({ photos, add, remove, attach, release }), [photos, add, remove, attach, release]);
}

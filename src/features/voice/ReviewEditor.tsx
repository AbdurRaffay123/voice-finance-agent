import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, View } from 'react-native';
import { AppText, BottomSheet, Button, Card, ConfirmSheet, EmptyState, ErrorState, Field as TextBox, IconButton, SaveError, Screen, SectionHeader } from '@/components';
import * as batches from '@/db/queries/batches';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { haptics } from '@/features/app/haptics';
import { makeId } from '@/features/app/ids';
import { useToday } from '@/features/app/useToday';
import { useQueryState } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { parse } from '@/features/parser';
import { AttachmentGrid } from '@/features/receipts';
import { LIMITS } from '@/lib/limits';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { DiscardSheet } from './DiscardSheet';
import { EntryCard, type CardActions } from './EntryCard';
import { FieldSheets, type Editing } from './FieldSheets';
import { autosave, confirmSave, findRepeats, photoCounts, type Known, type Repeat } from './flow';
import { Replay } from './Replay';
import {
  acceptCard, addManual, applyParse, blockedText, blockers, chunkToEntry, choosePerson, confirmPerson, editCard, EMPTY_REVIEW, innerDuplicates, keepDuplicate, lessons, manualCard,
  removeCard, restoreCard, setChunk, shownCards, toggleForget, type Draft, type Review, type Shown,
} from './review';

const PARSE_MS = 500, STORE_MS = 800, REPEAT_MS = 500;
export interface ReviewEditorProps { batchId: string; batch: batches.Batch; draft: Draft & { unreadable: boolean }; known: Known; onLeave: () => void; onRecordAgain: () => void }
const NO_PHOTOS: ReadonlyMap<string, number> = new Map();

/** The review sheet: one look, one tap to save. Nothing reaches the ledger before Confirm & Save All. */
export function ReviewEditor({ batchId, batch, draft, known, onLeave, onRecordAgain }: ReviewEditorProps) {
  const db = useDb();
  const today = useToday();
  const { ctx, look } = known;
  const [review, setReview] = useState<Review>(() => {
    const was = draft.review ?? EMPTY_REVIEW, text = draft.review?.transcript ?? batch.transcript;
    return applyParse(was, text, parse(text, ctx), makeId, () => true);
  });
  const [text, setText] = useState(review.transcript);
  const [editingText, setEditingText] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [photosFor, setPhotosFor] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<'leave' | 'again' | null>(null);
  const [ask, setAsk] = useState(0);
  const [repeats, setRepeats] = useState<ReadonlyMap<string, Repeat>>(new Map());
  const [repeatError, setRepeatError] = useState<unknown>(null);
  const [parseError, setParseError] = useState<unknown>(null);
  const [storeError, setStoreError] = useState<unknown>(null);
  const { run, reset, saving, locked, error } = useSaveGuard({ once: true });

  const loadPhotos = useCallback((d: SqlDb) => photoCounts(d, batchId), [batchId]);
  const photoQ = useQueryState(loadPhotos, ['attachments']);
  const photos = photoQ.status === 'ready' ? photoQ.data : photoQ.status === 'error' ? photoQ.stale : undefined;
  const photoRef = useRef(photos);
  useEffect(() => { photoRef.current = photos; }, [photos]);

  // Text changes are read again after a short pause; cards the user worked on are kept (see applyParse).
  const lastCtx = useRef(ctx);
  useEffect(() => {
    if (text === review.transcript && lastCtx.current === ctx) return;
    const t = setTimeout(() => {
      lastCtx.current = ctx;
      try {
        const result = parse(text, ctx), counts = photoRef.current;
        setReview((r) => applyParse(r, text, result, makeId, (id) => (counts === undefined ? true : (counts.get(id) ?? 0) > 0)));
        setParseError(null);
      } catch (e) { setParseError(e); }
    }, text === review.transcript ? 0 : PARSE_MS);
    return () => clearTimeout(t);
  }, [text, ctx, review.transcript]);
  const stale = text !== review.transcript;

  // Every change is stored in the draft, so a kill loses nothing.
  const finished = useRef(false), stored = useRef<Review>(review), latest = useRef(review);
  const typed = useRef(text), lastKnown = useRef(ctx);
  useEffect(() => { typed.current = text; lastKnown.current = ctx; }, [text, ctx]);
  /** `leaving`: words typed a moment ago were not read yet, so they are read now and kept too. */
  const store = useCallback(async (leaving: boolean) => {
    if (leaving && typed.current !== latest.current.transcript) {
      const counts = photoRef.current, t = typed.current;
      try { latest.current = applyParse(latest.current, t, parse(t, lastKnown.current), makeId, (id) => (counts === undefined ? true : (counts.get(id) ?? 0) > 0)); } catch { /* the screen shows why the text cannot be read */ }
    }
    const r = latest.current;
    if (finished.current || stored.current === r) return;
    try { await autosave(db, batchId, r, draft.cut, Date.now()); stored.current = r; setStoreError(null); }
    catch (e) { if (!finished.current) setStoreError(e); }
  }, [db, batchId, draft.cut]);
  useEffect(() => {
    latest.current = review;
    const t = setTimeout(() => { void store(false); }, STORE_MS);
    return () => clearTimeout(t);
  }, [review, store]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background') void store(true); });
    return () => { sub.remove(); void store(true); };
  }, [store]);

  useEffect(() => {
    let on = true;
    const t = setTimeout(() => { findRepeats(db, review, look).then((m) => { if (on) { setRepeats(m); setRepeatError(null); } }, (e: unknown) => { if (on) setRepeatError(e); }); }, REPEAT_MS);
    return () => { on = false; clearTimeout(t); };
  }, [db, review, look]);

  const leave = useCallback(() => { void store(true); showToast({ tone: 'info', message: 'Kept as an unsaved recording. Open it from Home.' }); onLeave(); }, [store, onLeave]);
  const sheetOpen = editing !== null || photosFor !== null || deleting !== null || ask > 0;
  useEffect(() => {
    if (sheetOpen) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (!saving) leave(); return true; });
    return () => sub.remove();
  }, [sheetOpen, saving, leave]);

  const { check, ready } = useMemo(() => shownCards(review, look), [review, look]);
  const inner = useMemo(() => innerDuplicates(review, look), [review, look]);
  const blocked = useMemo(() => blockedText(blockers(review, look)), [review, look]);
  const total = check.length + ready.length, current = editing ? [...check, ...ready].find((s) => s.card.id === editing.id) : undefined;

  const on = useMemo<CardActions>(() => ({
    edit: (id, field) => setEditing({ id, field }), accept: (id) => setReview((r) => acceptCard(r, id, look)), photos: setPhotosFor,
    confirmPerson: (name) => setReview((r) => confirmPerson(r, name)), keepBoth: (id) => setReview((r) => keepDuplicate(r, id)), forget: (id, term) => setReview((r) => toggleForget(r, id, term)),
    remove: (id) => {
      setReview((r) => removeCard(r, id));
      showToast({ tone: 'info', message: 'Entry removed', action: { label: 'Undo', onPress: () => setReview((r) => restoreCard(r, id)) } });
    },
  }), [look]);
  const add = () => { const c = manualCard(makeId(), ctx.today, ctx.baseCurrency); setReview((r) => addManual(r, c)); setEditing({ id: c.id, field: 'type' }); };
  const closeField = useCallback(() => setEditing(null), []), closePhotos = useCallback(() => setPhotosFor(null), []);

  const save = async (evenIfRepeated: boolean) => {
    const r = await run(async () => {
      if (!evenIfRepeated) {
        // Asked again now: the live warning may still be on its way.
        const n = (await findRepeats(db, review, look)).size + innerDuplicates(review, look).size;
        if (n > 0) return { repeated: n, saved: 0, unlinkedPhotos: 0 };
      }
      const done = await confirmSave(db, batchId, review, look, draft.cut, makeId, Date.now());
      finished.current = true;
      return { repeated: 0, ...done };
    }, (v) => {
      if (v.repeated > 0) return;
      setAsk(0);
      const kept = v.unlinkedPhotos > 0 ? ` ${v.unlinkedPhotos === 1 ? '1 photo is' : `${v.unlinkedPhotos} photos are`} in Receipts.` : '';
      showToast({ tone: 'success', message: `${v.saved === 1 ? '1 entry' : `${v.saved} entries`} saved.${kept}`, action: { label: 'Undo', onPress: () => undo(db, batchId) } });
      onLeave();
      notifyChanged('transactions', 'people', 'learned', 'attachments', 'batches');
    });
    if (r.ok && r.value.repeated > 0) { haptics.warning(); reset(); setAsk(r.value.repeated); }
  };

  const draw = (s: Shown) => (
    <EntryCard key={s.card.id} shown={s} today={today} on={on} category={s.resolved.values.categoryId === null ? undefined : look.categories.get(s.resolved.values.categoryId)}
      heard={s.card.span === null || s.card.stray || s.card.origin === 'manual' ? null : review.transcript.slice(s.card.span[0], s.card.span[1])}
      repeat={s.card.keepDuplicate ? null : repeats.get(s.card.id) ?? (inner.has(s.card.id) ? 'inner' : null)} taught={lessons(s.card, review.transcript, look)} photoCount={(photos ?? NO_PHOTOS).get(s.card.id) ?? 0} />
  );
  const open = review.chunks.map((c, i) => ({ c, i })).filter((x) => x.c.state === 'open'), dismissed = review.chunks.map((c, i) => ({ c, i })).filter((x) => x.c.state === 'dismissed');
  const noWords = review.transcript.trim() === '' && total === 0;
  return (
    <Screen title="Review" back={saving ? () => undefined : leave} right={<IconButton icon="trash-2" label="Delete" showLabel tone="danger" disabled={locked} onPress={() => setDeleting('leave')} />}
      footer={(
        <>
          <SaveError error={ask > 0 ? null : error} />
          {blocked !== null ? <AppText tone={noWords ? 'inkMuted' : 'warning'} weight="medium" accessibilityLiveRegion="polite">{blocked}</AppText> : null}
          <Button testID="confirm-save" label={stale ? 'Reading your changes' : total > 0 ? `Confirm & Save All (${total})` : 'Confirm & Save All'} icon="check" saving={saving} disabled={locked || stale || blocked !== null || parseError !== null}
            onPress={() => { void save(false); }} />
        </>
      )}>
      {storeError !== null ? <ErrorState compact title="Your latest changes are not stored yet" error={storeError} onRetry={() => { void store(false); }} /> : null}
      {draft.unreadable ? <Card tone="warning"><AppText>Earlier changes to these cards could not be read, so the text was read again. Please check every entry.</AppText></Card> : null}

      <Card className="gap-3">
        <AppText size="title" accessibilityRole="header">What you said</AppText>
        {editingText ? (
          <TextBox label="What you said" hideLabel multiline value={text} onChangeText={setText} maxLength={LIMITS.transcript} help="Fix a wrong word. The entries below follow; your own changes to them stay." testID="review-transcript" />
        ) : <AppText numberOfLines={6}>{text.trim() === '' ? 'No words.' : text}</AppText>}
        {draft.cut ? <AppText tone="warning" weight="medium">The text was too long, so the end is missing. Play the recording to check, and add what is missing by hand.</AppText> : null}
        {parseError !== null ? <ErrorState compact title="The text could not be read" error={parseError} /> : null}
        <Button label={editingText ? 'Done with the text' : 'Edit the text'} icon={editingText ? 'check' : 'pencil'} kind="secondary" onPress={() => setEditingText((e) => !e)} testID="review-edit-text" />
        <Replay path={batch.audioPath} />
      </Card>

      {noWords ? <EmptyState icon="mic" title="I heard no words" message="Record again a bit closer to the phone, type the text above, or add entries by hand." actionLabel="Record again" onAction={() => setDeleting('again')} /> : null}
      {open.length > 0 ? <SectionHeader title="I did not understand" /> : null}
      {open.map(({ c, i }) => (
        <Card key={`${i}:${c.text}`} tone="warning" className="gap-3" testID={`review-chunk-${i}`}>
          <AppText>{`“${c.text}”`}</AppText>
          <Button label="Make it an entry" icon="plus" onPress={() => { const id = makeId(); setReview((r) => chunkToEntry(r, i, id, ctx.today, ctx.baseCurrency)); setEditing({ id, field: 'type' }); }} />
          <Button label="Not an entry" icon="x" kind="secondary" onPress={() => setReview((r) => setChunk(r, i, 'dismissed'))} testID={`review-dismiss-${i}`} />
        </Card>
      ))}
      {check.length > 0 ? <SectionHeader title={`Please check (${check.length})`} /> : null}
      {check.map(draw)}
      {ready.length > 0 ? <SectionHeader title={`Ready (${ready.length})`} /> : null}
      {ready.map(draw)}
      <Button label="Add an entry by hand" icon="plus" kind="secondary" onPress={add} testID="review-add" />
      {dismissed.length > 0 ? <SectionHeader title="Not entries" /> : null}
      {dismissed.map(({ c, i }) => (
        <View key={`${i}:${c.text}`} className="gap-2">
          <AppText tone="inkMuted">{`“${c.text}”`}</AppText>
          <Button label="Bring back" icon="rotate-ccw" kind="ghost" inline onPress={() => setReview((r) => setChunk(r, i, 'open'))} />
        </View>
      ))}
      {repeatError !== null ? <ErrorState compact title="Repeats could not be checked" error={repeatError} /> : null}

      <FieldSheets editing={editing} current={current?.resolved ?? null} baseCurrency={ctx.baseCurrency} onClose={closeField}
        onEdit={(id, e) => setReview((r) => editCard(r, id, e))} onPerson={(id, p) => setReview((r) => choosePerson(r, id, p, look))} />
      <BottomSheet open={photosFor !== null} onClose={closePhotos} title="Photos of this entry">
        {photosFor !== null ? <AttachmentGrid target={{ draftBatchId: batchId, draftEntryId: photosFor }} /> : null}
      </BottomSheet>
      <ConfirmSheet open={ask > 0} title={ask === 1 ? '1 entry looks like a repeat' : `${ask} entries look like repeats`} message="The same amount, category and date are already there. Save anyway?" confirmLabel="Save anyway"
        cancelLabel="Let me look" saving={saving} onConfirm={() => { void save(true); }} onCancel={() => setAsk(0)}>
        <SaveError error={error} />
      </ConfirmSheet>
      <DiscardSheet open={deleting !== null} batchId={batchId} photos={[...(photos ?? NO_PHOTOS).values()].reduce((a, b) => a + b, 0)} onClose={() => setDeleting(null)}
        onGone={() => { finished.current = true; const again = deleting === 'again'; setDeleting(null); if (again) onRecordAgain(); else onLeave(); }} />
    </Screen>
  );
}
/** Brings the ledger back to before the save. The entries stay in Trash, and Redo is offered at once. */
async function undo(db: SqlDb, batchId: string): Promise<void> {
  const n = await batches.undoBatch(db, batchId, Date.now());
  notifyChanged('transactions', 'attachments', 'batches');
  showToast({ tone: 'info', message: n === 1 ? '1 entry removed again' : `${n} entries removed again`, action: { label: 'Redo', onPress: async () => {
    await batches.redoBatch(db, batchId, Date.now());
    notifyChanged('transactions', 'attachments', 'batches');
    showToast({ tone: 'success', message: 'Saved again' });
  } } });
}

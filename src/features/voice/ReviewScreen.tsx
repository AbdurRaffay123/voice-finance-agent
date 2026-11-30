import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppText, ErrorState, goBack, Screen, SkeletonCard } from '@/components';
import type { SqlDb } from '@/db/sqldb';
import { useBaseCurrency, useSetting } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { LibError } from '@/lib/currency';
import { todayLocal } from '@/lib/dates';
import { loadKnown, needDraft } from './flow';
import { ReviewEditor } from './ReviewEditor';
import { TextStep } from './TextStep';
import { useRecorder } from './useRecorder';

const DRAFT_TOPICS = ['batches'] as const, KNOWN_TOPICS = ['categories', 'people', 'learned'] as const;
const Waiting = ({ text }: { text: string }) => <Screen title="Review" back><AppText size="title" accessibilityLiveRegion="polite">{text}</AppText><SkeletonCard lines={3} /><SkeletonCard lines={3} /></Screen>;

export function ReviewScreen() {
  const { batchId } = useLocalSearchParams<{ batchId?: string }>();
  const active = useRecorder().id;
  if (typeof batchId !== 'string' || batchId === '') return <Screen title="Review" back><ErrorState error={new LibError('REVIEW_NO_ID', 'No recording was chosen.')} /></Screen>;
  if (active === batchId) return <Redirect href="/voice/record" />; // still being recorded
  return <Loaded key={batchId} batchId={batchId} />;
}
function Loaded({ batchId }: { batchId: string }) {
  const load = useCallback((db: SqlDb) => needDraft(db, batchId), [batchId]);
  const q = useQueryState(load, DRAFT_TOPICS);
  // After saving or deleting, the draft is gone while this screen is closing: keep showing the last state, not an error.
  const data = q.status === 'ready' ? q.data : q.status === 'error' ? q.stale : undefined;
  if (data) return data.draft.stage === 'audio' ? <TextStep batchId={batchId} /> : <Known batchId={batchId} data={data} />;
  if (q.status === 'error') return <Screen title="Review" back><ErrorState title="This recording cannot be opened" error={q.error} onRetry={q.refresh} /></Screen>;
  return <Waiting text="Opening your recording" />;
}
function Known({ batchId, data }: { batchId: string; data: Awaited<ReturnType<typeof needDraft>> }) {
  const baseCurrency = useBaseCurrency(), cutoff = useSetting('dayCutoffHour');
  // "Today" in the recording is the day it was made, also when it is finished later.
  const [first] = useState(data);
  const spokenOn = todayLocal(new Date(first.batch.createdAt), cutoff);
  const load = useCallback((db: SqlDb) => loadKnown(db, spokenOn, baseCurrency), [spokenOn, baseCurrency]);
  const q = useQueryState(load, KNOWN_TOPICS);
  const known = q.status === 'ready' ? q.data : q.status === 'error' ? q.stale : undefined;
  if (known) return <ReviewEditor batchId={batchId} batch={first.batch} draft={first.draft} known={known} onLeave={goBack} onRecordAgain={() => router.replace('/voice/record')} />;
  if (q.status === 'error') return <Screen title="Review" back><ErrorState title="Your categories and people could not be read" error={q.error} onRetry={q.refresh} /></Screen>;
  return <Waiting text="Finding your entries" />;
}

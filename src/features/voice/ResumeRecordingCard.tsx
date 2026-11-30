import { router } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { View } from 'react-native';
import { AppText, Card, ErrorState, Icon } from '@/components';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useToday } from '@/features/app/useToday';
import { formatRelative, toLocalDate } from '@/lib/dates';
import { listDrafts } from './flow';
import { cleanUpOnce } from './service';
import { useRecorder } from './useRecorder';

const TOPICS = ['batches'] as const;
/** Once per launch: expired sound, empty recordings and leftover files. Mounted in app/Housekeeping. */
export function useVoiceHousekeeping(): void {
  const db = useDb();
  useEffect(() => { void cleanUpOnce(db); }, [db]);
}
/** For Home. Shows nothing when there is no unsaved recording. */
export function ResumeRecordingCard() {
  const today = useToday();
  const { id: activeId, ms } = useRecorder();
  const load = useCallback((db: SqlDb) => listDrafts(db, activeId), [activeId]);
  const q = useQueryState(load, TOPICS);
  if (q.status === 'error') return <ErrorState compact title="Unsaved recordings could not be checked" error={q.error} onRetry={q.refresh} />;
  if (q.status === 'loading') return null;
  return (
    <>
      {activeId !== null && ms > 0 ? <Row title="A recording is paused" text="Tap to continue it." onPress={() => router.push('/voice/record')} /> : null}
      {q.data.drafts.map((b) => {
        const text = b.transcript.trim();
        return <Row key={b.id} testID={`resume-${b.id}`} title={`Unsaved recording, ${formatRelative(toLocalDate(new Date(b.createdAt)), today)}`} text={text === '' ? 'Tap to finish it.' : text}
          onPress={() => router.push({ pathname: '/voice/review', params: { batchId: b.id } })} />;
      })}
      {q.data.more ? <AppText tone="inkMuted">There are more unsaved recordings. They appear when these are done.</AppText> : null}
    </>
  );
}
function Row({ title, text, onPress, testID }: { title: string; text: string; onPress: () => void; testID?: string }) {
  return (
    <Card tone="warning" testID={testID} onPress={onPress} label={`${title}. ${text}`}>
      <View className="flex-row items-center gap-3">
        <Icon name="audio-lines" tone="warning" size={28} />
        <View className="flex-1">
          <AppText weight="semibold">{title}</AppText>
          <AppText tone="inkMuted" numberOfLines={2}>{text}</AppText>
        </View>
        <Icon name="chevron-right" tone="inkMuted" />
      </View>
    </Card>
  );
}

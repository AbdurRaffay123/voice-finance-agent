import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppText, Button, Card, EmptyState, ErrorState, goBack, RouteError, SaveError, Screen, SkeletonCard } from '@/components';
import * as batches from '@/db/queries/batches';
import * as categories from '@/db/queries/categories';
import * as people from '@/db/queries/people';
import * as tx from '@/db/queries/transactions';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { EntryForm } from '@/features/transactions/EntryForm';
import { valuesFromTx, type EntryValues } from '@/features/transactions/entryModel';
import { restoreEntries } from '@/features/transactions/useDeleteEntry';
import { showToast } from '@/store/toast';

export { RouteError as ErrorBoundary };
const NONE = [] as const;
interface Loaded { tx: tx.Tx; initial: EntryValues; transcript: string | null }

function InTrash({ id, onRestored }: { id: string; onRestored: () => void }) {
  const db = useDb();
  const { run, saving, locked, error } = useSaveGuard({ once: true });
  const restore = () => { void run(() => restoreEntries(db, [id]), () => { showToast({ tone: 'success', message: 'Entry restored' }); onRestored(); }); };
  return (
    <Screen title="Entry" back footer={<><SaveError error={error} /><Button label="Restore this entry" icon="archive-restore" saving={saving} disabled={locked} onPress={restore} /></>}>
      <EmptyState icon="trash-2" title="This entry is in Trash" message="It is not counted in your totals. Restore it to see or change it." />
    </Screen>
  );
}
function Transcript({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Card onPress={() => setOpen(!open)} label={`What you said: ${text}`}>
      <AppText weight="medium">What you said</AppText>
      <AppText tone="inkMuted" numberOfLines={open ? undefined : 3}>{text}</AppText>
    </Card>
  );
}
export default function EditEntry() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async (db: SqlDb): Promise<Loaded | 'gone'> => {
    const t = await tx.get(db, id);
    if (!t) return 'gone';
    const category = t.categoryId === null ? null : (await categories.get(db, t.categoryId)) ?? null, person = t.personId === null ? null : (await people.get(db, t.personId)) ?? null;
    const batch = t.batchId === null ? undefined : await batches.get(db, t.batchId);
    return { tx: t, initial: valuesFromTx(t, category, person), transcript: batch?.transcript.trim() || null };
  }, [id]);
  // No topics: the form must not change under the user's fingers while photos are added.
  const q = useQueryState(load, NONE);
  if (q.status === 'loading') return <Screen title="Edit entry" back><SkeletonCard lines={2} /><SkeletonCard lines={3} /></Screen>;
  if (q.status === 'error') return <Screen title="Edit entry" back><ErrorState error={q.error} onRetry={q.refresh} /></Screen>;
  if (q.data === 'gone') return <Screen title="Entry" back><EmptyState icon="search" title="Entry not found" message="It was deleted permanently, so it cannot be opened." actionLabel="Go back" onAction={goBack} /></Screen>;
  const d = q.data;
  if (d.tx.deletedAt !== null) return <InTrash key={id} id={id} onRestored={q.refresh} />;
  return <EntryForm key={id} tx={d.tx} initial={d.initial}>{d.transcript ? <Transcript text={d.transcript} /> : null}</EntryForm>;
}

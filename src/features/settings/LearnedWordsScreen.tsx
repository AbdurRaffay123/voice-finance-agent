import { FlashList } from '@shopify/flash-list';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { BottomSheet, ConfirmSheet } from '@/components/BottomSheet';
import { Field, PickField } from '@/components/Field';
import { ListRow } from '@/components/ListRow';
import { CategoryPicker, PersonPicker } from '@/components/Pickers';
import { Screen } from '@/components/Screen';
import { SegmentedControl } from '@/components/SegmentedControl';
import { EmptyState, ErrorState, SaveError, SkeletonList } from '@/components/States';
import * as learned from '@/db/queries/learned';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { makeId } from '@/features/app/ids';
import { usePagedQuery } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { LIMITS } from '@/lib/limits';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';

const TOPICS = ['learned', 'categories', 'people'] as const;
const fetch = (db: SqlDb, after: learned.LearnedCursor | null) => learned.list(db, after, 50);
type Target = { kind: 'category'; id: string; name: string; group: 'expense' | 'income' } | { kind: 'person'; id: string; name: string };

function AddWord({ onClose }: { onClose: () => void }) {
  const db = useDb();
  const [id] = useState(makeId);
  const [word, setWord] = useState(''), [kind, setKind] = useState<'expense' | 'income' | 'person' | null>(null), [target, setTarget] = useState<Target | null>(null);
  const [picking, setPicking] = useState(false), [tried, setTried] = useState(false);
  const save = useSaveGuard({ once: true });
  const wordError = learned.normalTerm(word) === '' ? 'Type the word you say.' : undefined;
  const submit = () => {
    setTried(true);
    if (wordError || !target) return;
    void save.run(() => learned.upsert(db, { id, term: word, kind: target.kind, targetId: target.id }, Date.now()), () => { notifyChanged('learned'); showToast({ tone: 'success', message: 'Word saved.' }); onClose(); });
  };
  return (
    <View className="gap-4">
      <Field label="When I say" value={word} onChangeText={setWord} maxLength={LIMITS.learnedTerm} autoCapitalize="none" placeholder="For example tailor" error={tried ? wordError : undefined} help="If the word was learned before, the new meaning replaces the old one." />
      <SegmentedControl label="It means" value={kind} onChange={(k) => { setKind(k); setTarget(null); }} options={[{ value: 'expense', label: 'Spending' }, { value: 'income', label: 'Income' }, { value: 'person', label: 'Person' }]} />
      {kind ? <PickField label={kind === 'person' ? 'Person' : 'Category'} value={target?.name ?? null} placeholder={kind === 'person' ? 'Choose a person' : 'Choose a category'} onPress={() => setPicking(true)} error={tried && !target ? 'Choose one.' : undefined} /> : null}
      <SaveError error={save.error} />
      <Button label="Save word" saving={save.saving} disabled={save.locked || kind === null} onPress={submit} />
      {kind === 'expense' || kind === 'income' ? <CategoryPicker open={picking} onClose={() => setPicking(false)} kind={kind} value={target?.id ?? null} onSelect={(c) => setTarget({ kind: 'category', id: c.id, name: c.name, group: kind })} /> : null}
      {kind === 'person' ? <PersonPicker open={picking} onClose={() => setPicking(false)} value={target?.id ?? null} allowNew={false} onSelect={(p) => { if (p.kind === 'existing') setTarget({ kind: 'person', id: p.id, name: p.name }); }} /> : null}
    </View>
  );
}
export function LearnedWordsScreen() {
  const db = useDb(), q = usePagedQuery(fetch, TOPICS);
  const [adding, setAdding] = useState(false), [gone, setGone] = useState<learned.LearnedRow | null>(null);
  const del = useSaveGuard({ once: false });
  const remove = () => {
    if (!gone) return;
    const w = gone;
    void del.run(() => learned.remove(db, w.id), () => {
      notifyChanged('learned');
      setGone(null);
      showToast({ tone: 'success', message: `"${w.term}" forgotten.`, action: { label: 'Undo', onPress: async () => { await learned.upsert(db, { id: w.id, term: w.term, kind: w.kind, targetId: w.targetId }, Date.now()); notifyChanged('learned'); } } });
    });
  };
  return (
    <Screen title="Learned words" back scroll={false} footer={<Button label="Add a word" icon="plus" onPress={() => setAdding(true)} />}>
      {q.status === 'loading' ? <View className="p-4"><SkeletonList rows={5} /></View> : q.status === 'error' ? <View className="p-4"><ErrorState error={q.error} onRetry={q.refresh} /></View> : (
        <FlashList data={q.rows} keyExtractor={(r) => r.id} contentContainerStyle={{ padding: 16 }} onEndReached={q.loadMore} onEndReachedThreshold={0.5}
          ListEmptyComponent={<EmptyState icon="sparkles" title="Nothing learned yet" message="When you correct a category or a person after recording, the app remembers the word here." />}
          ListFooterComponent={q.moreError ? <ErrorState compact error={q.moreError} onRetry={q.loadMore} /> : q.loadingMore ? <SkeletonList rows={2} /> : undefined}
          renderItem={({ item: w }) => <ListRow icon={w.kind === 'person' ? 'user' : 'tag'} title={`"${w.term}"`} subtitle={`means ${w.targetName} (${w.kind === 'person' ? 'person' : 'category'})`} right={<IconButton icon="trash-2" label="Forget" showLabel onPress={() => { del.clearError(); setGone(w); }} />} />} />
      )}
      <BottomSheet open={adding} onClose={() => setAdding(false)} title="Add a word" height="tall">{adding ? <AddWord onClose={() => setAdding(false)} /> : null}</BottomSheet>
      <ConfirmSheet open={gone !== null} title={`Forget "${gone?.term ?? ''}"?`} message="The app will not use this word any more. Saved entries do not change." confirmLabel="Forget" danger saving={del.saving} onConfirm={remove} onCancel={() => setGone(null)}><SaveError error={del.error} /></ConfirmSheet>
    </Screen>
  );
}

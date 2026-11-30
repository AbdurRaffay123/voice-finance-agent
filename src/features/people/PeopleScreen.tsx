import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { AmountText, balanceSentence, balanceTone, Badge, Button, EmptyState, ErrorState, Field, ListRow, PersonAvatar, Screen, Skeleton, SkeletonList, SwitchRow } from '@/components';
import * as peopleQ from '@/db/queries/people';
import type { SqlDb } from '@/db/sqldb';
import { useBaseCurrency } from '@/features/app/SettingsProvider';
import { usePagedQuery, useQueryState } from '@/features/app/useQueryState';
import { baseFirst } from '@/features/loans/loanLogic';
import { LIMITS } from '@/lib/limits';
import { PersonSheet } from './PersonSheet';

const loadBalances = (db: SqlDb) => peopleQ.balances(db, { includeSettled: false });

export function PeopleScreen() {
  const base = useBaseCurrency();
  const [text, setText] = useState('');
  const [archived, setArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const closeAdd = useCallback(() => setAdding(false), []);
  const search = text.trim();
  const fetch = useCallback((db: SqlDb, after: peopleQ.PersonCursor | null) => peopleQ.list(db, { includeArchived: archived, ...(search ? { search } : {}) }, after, 50), [archived, search]);
  const q = usePagedQuery(fetch, ['people']);
  const b = useQueryState(loadBalances, ['transactions', 'people']);
  const byPerson = useMemo(() => {
    const m = new Map<string, peopleQ.Balance[]>();
    if (b.status === 'ready') for (const row of b.data) m.set(row.personId, [...(m.get(row.personId) ?? []), row]);
    return m;
  }, [b]);
  const open = (id: string) => router.push({ pathname: '/people/[id]', params: { id } });
  return (
    <Screen title="People" back scroll={false} footer={<Button testID="people-add" label="Add person" icon="user-plus" onPress={() => setAdding(true)} />}>
      <View className="px-4 pt-2"><Field label="Search people" hideLabel placeholder="Search by name" value={text} onChangeText={setText} maxLength={LIMITS.search} autoCorrect={false} /></View>
      {b.status === 'error' ? <View className="px-4 pb-2"><ErrorState compact title="Balances could not be read" error={b.error} onRetry={b.refresh} /></View> : null}
      <FlashList data={q.status === 'ready' ? q.rows : []} extraData={byPerson} keyExtractor={(p) => p.id} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }} keyboardShouldPersistTaps="handled" onEndReached={q.loadMore} onEndReachedThreshold={0.5}
        ListHeaderComponent={<SwitchRow title="Show archived people" value={archived} onChange={setArchived} />}
        ListEmptyComponent={q.status === 'loading' ? <SkeletonList rows={6} /> : q.status === 'error' ? <ErrorState error={q.error} onRetry={q.refresh} />
          : search ? <EmptyState icon="search" title="No one found" message="Check the spelling, or add this person." /> : <EmptyState icon="users" title="No people yet" message="Tap Add person. People you name in a recording are added when you confirm it." />}
        ListFooterComponent={q.status === 'ready' && q.moreError ? <ErrorState compact error={q.moreError} onRetry={q.loadMore} /> : q.status === 'ready' && q.loadingMore ? <SkeletonList rows={2} /> : null}
        renderItem={({ item: p }) => {
          const rows = baseFirst(byPerson.get(p.id) ?? [], base), first = rows[0];
          const sub = first ? (rows.length > 1 ? `${first.balanceMinor > 0 ? 'owes you' : 'you owe'}, and ${rows.length - 1} more currency` : first.balanceMinor > 0 ? 'owes you' : 'you owe') : p.aliases.length > 0 ? `Also ${p.aliases.join(', ')}` : undefined;
          return (
            <ListRow testID={`person-${p.id}`} title={p.name} subtitle={sub} left={<PersonAvatar name={p.name} />} onPress={() => open(p.id)}
              label={[p.name, p.archivedAt !== null ? 'archived' : '', ...rows.map((r) => balanceSentence(p.name, r.balanceMinor, r.currency))].filter(Boolean).join(', ')}
              right={b.status === 'loading' ? <Skeleton width={84} /> : p.archivedAt !== null ? <Badge label="Archived" icon="archive" />
                : first ? <View className="max-w-[45%]"><AmountText minor={Math.abs(first.balanceMinor)} currency={first.currency} tone={balanceTone(first.balanceMinor)} mark="none" showIcon /></View> : undefined} />
          );
        }} />
      <PersonSheet open={adding} onClose={closeAdd} onSaved={open} />
    </Screen>
  );
}

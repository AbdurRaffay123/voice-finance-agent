import { FlashList } from '@shopify/flash-list';
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, CategoryIcon, EmptyState, ErrorState, ListRow, Screen, SegmentedControl, SkeletonList, SwitchRow } from '@/components';
import * as categories from '@/db/queries/categories';
import { allPages, type SqlDb } from '@/db/sqldb';
import { useQueryState } from '@/features/app/useQueryState';
import { categoryRows } from './categoryLogic';
import { CategorySheet } from './CategorySheet';

const load = (db: SqlDb) => allPages((after: categories.CategoryCursor | null) => categories.list(db, { includeArchived: true }, after, 200));
const KINDS = [{ value: 'expense', label: 'Spending', icon: 'arrow-up-right' }, { value: 'income', label: 'Income', icon: 'arrow-down-left' }] as const;
type Edit = { kind: 'add' } | { kind: 'child'; parent: categories.Category } | { kind: 'edit'; category: categories.Category };

export function CategoriesScreen() {
  const q = useQueryState(load, ['categories']);
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [archived, setArchived] = useState(false);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [held, setHeld] = useState<Edit>({ kind: 'add' }); // the sheet keeps its content while it slides away
  if (edit !== null && edit !== held) setHeld(edit);
  const close = useCallback(() => setEdit(null), []);
  const rows = useMemo(() => (q.status === 'ready' ? categoryRows(q.data, kind, archived) : []), [q, kind, archived]);
  return (
    <Screen title="Categories" back scroll={false} footer={<Button testID="categories-add" label="Add category" icon="plus" disabled={q.status !== 'ready'} onPress={() => setEdit({ kind: 'add' })} />}>
      <View className="px-4 pt-2"><SegmentedControl label="Kind" options={KINDS} value={kind} onChange={setKind} /></View>
      <FlashList data={rows} keyExtractor={(r) => r.category.id} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
        ListHeaderComponent={<SwitchRow title="Show archived categories" value={archived} onChange={setArchived} />}
        ListEmptyComponent={q.status === 'loading' ? <SkeletonList rows={8} /> : q.status === 'error' ? <ErrorState error={q.error} onRetry={q.refresh} />
          : <EmptyState icon="tag" title="No categories" message="Tap Add category to make one." />}
        renderItem={({ item: { category: c, level, children } }) => (
          <View className={level === 1 ? 'pl-8' : ''}>
            <ListRow testID={`category-row-${c.id}`} title={c.name} left={<CategoryIcon icon={c.icon} color={c.color} size={level === 1 ? 36 : 44} />}
              subtitle={[children > 0 ? `${children} ${children === 1 ? 'subcategory' : 'subcategories'}` : '', c.keywords.length > 0 ? `${c.keywords.length} voice ${c.keywords.length === 1 ? 'word' : 'words'}` : 'No voice words'].filter(Boolean).join(' · ')}
              label={`${c.name}${level === 1 ? ', subcategory' : ''}${c.archivedAt !== null ? ', archived' : ''}`} right={c.archivedAt !== null ? <Badge label="Archived" icon="archive" /> : undefined} onPress={() => setEdit({ kind: 'edit', category: c })} />
          </View>
        )} />
      {q.status === 'ready' ? (
        <CategorySheet open={edit !== null} onClose={close} all={q.data} kind={held.kind === 'edit' ? held.category.kind : held.kind === 'child' ? held.parent.kind : kind}
          category={held.kind === 'edit' ? held.category : undefined} parent={held.kind === 'child' ? held.parent : undefined} onAddChild={(parent) => setEdit({ kind: 'child', parent })} />
      ) : null}
    </Screen>
  );
}

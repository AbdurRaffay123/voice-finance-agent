import { BottomSheetFlatList } from '@gorhom/bottom-sheet';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import * as categoryQ from '@/db/queries/categories';
import * as peopleQ from '@/db/queries/people';
import { allPages, type SqlDb } from '@/db/sqldb';
import { haptics } from '@/features/app/haptics';
import { usePagedQuery, useQueryState } from '@/features/app/useQueryState';
import { CURRENCIES, type Currency } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import { AppText } from './AppText';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
import { CategoryIcon, PersonAvatar } from './CategoryIcon';
import { Chip } from './Chip';
import { cls } from './cls';
import { Field } from './Field';
import { Icon } from './Icon';
import { ListRow } from './ListRow';
import { matchCurrencies, sameName } from './pickerLogic';
import { EmptyState, ErrorState, SkeletonList } from './States';

const LIST = { paddingHorizontal: 16, paddingBottom: 16 } as const;

export interface CurrencyPickerProps { open: boolean; onClose: () => void; title?: string; /** null = not chosen. */ value: string | null; onSelect: (code: string) => void; /** Shown first, e.g. the main currency and ones used before. */ first?: readonly string[] }
function CurrencyBody({ value, onSelect, onClose, first }: Pick<CurrencyPickerProps, 'value' | 'onSelect' | 'onClose' | 'first'>) {
  const [text, setText] = useState('');
  const rows = useMemo(() => matchCurrencies(CURRENCIES, text, first ?? []), [text, first]);
  return (
    <>
      <View className="px-4 pb-2"><Field label="Search currency" hideLabel placeholder="Search, for example rupee or USD" value={text} onChangeText={setText} maxLength={LIMITS.search} autoCorrect={false} /></View>
      <BottomSheetFlatList data={rows} keyExtractor={(c: Currency) => c.code} contentContainerStyle={LIST} keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<EmptyState icon="search" title="No currency found" message="Check the spelling, or search by its 3-letter code." />}
        renderItem={({ item: c }: { item: Currency }) => (
          <ListRow title={c.name} subtitle={c.symbol === c.code ? c.code : `${c.code} · ${c.symbol}`} onPress={() => { onSelect(c.code); onClose(); }}
            label={`${c.name}, ${c.code}${c.code === value ? ', selected' : ''}`} right={c.code === value ? <Icon name="check" tone="primary" /> : <View />} />
        )} />
    </>
  );
}
export function CurrencyPicker({ open, title = 'Choose a currency', ...rest }: CurrencyPickerProps) {
  return <BottomSheet open={open} onClose={rest.onClose} title={title} height="tall" scroll={false}>{open ? <CurrencyBody {...rest} /> : null}</BottomSheet>;
}

export interface CategoryPickerProps {
  open: boolean; onClose: () => void; title?: string; kind: 'expense' | 'income'; /** null = not chosen. */ value: string | null;
  onSelect: (category: categoryQ.Category) => void; /** Shows "No category". */ onClear?: () => void;
}
const loadCategories = (kind: 'expense' | 'income') => (db: SqlDb) =>
  allPages((after: categoryQ.CategoryCursor | null) => categoryQ.list(db, { includeArchived: false, kind }, after, 200));
/** Two: at 360dp three columns would cut words such as Entertainment. */
const COLUMNS = 2;
const CATEGORY_TOPICS = ['categories'] as const, PEOPLE_TOPICS = ['people'] as const;
function CategoryBody({ kind, value, onSelect, onClose, onClear }: Omit<CategoryPickerProps, 'open' | 'title'>) {
  const load = useMemo(() => loadCategories(kind), [kind]);
  const q = useQueryState(load, CATEGORY_TOPICS);
  // Opens on the parent of the chosen subcategory; null after the user closes it.
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  if (q.status === 'loading') return <SkeletonList rows={6} />;
  if (q.status === 'error') return <ErrorState error={q.error} onRetry={q.refresh} />;
  const all = q.data, tops = all.filter((c) => c.parentId === null);
  if (all.length === 0) return <EmptyState icon="tag" title="No categories" message="Add one in More, Categories." />;
  const expanded = openId === undefined ? all.find((c) => c.id === value)?.parentId ?? null : openId;
  const choose = (c: categoryQ.Category) => { haptics.tap(); onSelect(c); onClose(); };
  const rows: categoryQ.Category[][] = [];
  tops.forEach((c, i) => { if (i % COLUMNS === 0) rows.push([]); rows[rows.length - 1]!.push(c); });
  return (
    <View className="gap-2">
      {onClear ? <Chip label="No category" icon="circle-help" selected={value === null} onPress={() => { onClear(); onClose(); }} /> : null}
      {rows.map((row) => {
        const parent = row.find((c) => c.id === expanded), kids = parent ? all.filter((c) => c.parentId === parent.id) : [];
        return (
          <View key={row[0]!.id} className="gap-2">
            <View className="flex-row gap-2">
              {row.map((c) => {
                const subs = all.filter((x) => x.parentId === c.id).length, on = c.id === value || all.some((x) => x.id === value && x.parentId === c.id);
                return (
                  <Pressable key={c.id} testID={`category-${c.id}`} onPress={() => { if (subs > 0 && expanded !== c.id) { haptics.tap(); setOpenId(c.id); } else choose(c); }} accessibilityRole="button"
                    accessibilityLabel={subs > 0 ? `${c.name}, ${subs} subcategories` : c.name} accessibilityState={{ selected: on, expanded: subs > 0 ? expanded === c.id : undefined }}
                    className={cls('min-h-[96px] flex-1 items-center justify-center gap-1 rounded-md border-2 p-2 active:opacity-80', on ? 'border-primary bg-primary-soft' : 'border-transparent bg-surface')}>
                    <CategoryIcon icon={c.icon} color={c.color} size={40} />
                    <View className="flex-row items-center">
                      {on ? <Icon name="check" size={16} tone="primary" /> : null}
                      <AppText className="shrink text-center" numberOfLines={2} weight={on ? 'semibold' : 'regular'} maxFontSizeMultiplier={1.3}>{c.name}</AppText>
                      {subs > 0 ? <Icon name={expanded === c.id ? 'chevron-up' : 'chevron-down'} size={16} tone="inkMuted" /> : null}
                    </View>
                  </Pressable>
                );
              })}
              {Array.from({ length: COLUMNS - row.length }, (_, i) => <View key={i} className="flex-1" />)}
            </View>
            {parent && kids.length > 0 ? (
              <View className="flex-row flex-wrap gap-2 rounded-md bg-surface-alt p-3">
                <Chip label={`All ${parent.name}`} selected={value === parent.id} onPress={() => choose(parent)} />
                {kids.map((k) => <Chip key={k.id} label={k.name} selected={value === k.id} onPress={() => choose(k)} />)}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
export function CategoryPicker({ open, title = 'Choose a category', ...rest }: CategoryPickerProps) {
  return <BottomSheet open={open} onClose={rest.onClose} title={title} height="tall">{open ? <CategoryBody {...rest} /> : null}</BottomSheet>;
}

export type PickedPerson = { kind: 'existing'; id: string; name: string } | { kind: 'new'; name: string };
export interface PersonPickerProps { open: boolean; onClose: () => void; title?: string; /** Chosen person id; null = not chosen. */ value: string | null; onSelect: (p: PickedPerson) => void; /** Offers "Add <typed name>". The caller saves the person together with the entry. */ allowNew: boolean }
function PersonBody({ value, onSelect, onClose, allowNew }: Omit<PersonPickerProps, 'open' | 'title'>) {
  const [text, setText] = useState('');
  const search = text.trim();
  const fetch = useCallback((db: SqlDb, after: peopleQ.PersonCursor | null) => peopleQ.list(db, { includeArchived: false, ...(search ? { search } : {}) }, after, 50), [search]);
  const q = usePagedQuery(fetch, PEOPLE_TOPICS);
  const choose = (p: PickedPerson) => { onSelect(p); onClose(); };
  const isNew = allowNew && search.length > 0 && search.length <= LIMITS.personName && q.status === 'ready' && !q.rows.some((p) => sameName(p.name, search));
  return (
    <>
      <View className="gap-2 px-4 pb-2">
        <Field label={allowNew ? 'Search or type a new name' : 'Search by name'} hideLabel placeholder={allowNew ? 'Search or type a new name' : 'Search by name'} value={text} onChangeText={setText}
          maxLength={LIMITS.personName} autoCapitalize="words" autoCorrect={false} />
        {isNew ? <Button label={`Add ${search}`} icon="user-plus" kind="secondary" onPress={() => choose({ kind: 'new', name: search })} /> : null}
      </View>
      {q.status === 'loading' ? <View className="px-4"><SkeletonList rows={5} /></View>
        : q.status === 'error' ? <View className="px-4"><ErrorState error={q.error} onRetry={q.refresh} /></View> : (
          <BottomSheetFlatList data={q.rows} keyExtractor={(p: peopleQ.Person) => p.id} contentContainerStyle={LIST} keyboardShouldPersistTaps="handled" onEndReached={q.loadMore} onEndReachedThreshold={0.5}
            ListEmptyComponent={search ? (isNew ? undefined : <EmptyState icon="search" title="No one found" message="Check the spelling." />)
              : <EmptyState icon="users" title="No people yet" message={allowNew ? 'Type a name above to add the first person.' : 'Add people in More, People.'} />}
            ListFooterComponent={q.moreError ? <ErrorState compact error={q.moreError} onRetry={q.loadMore} /> : q.loadingMore ? <SkeletonList rows={2} /> : undefined}
            renderItem={({ item: p }: { item: peopleQ.Person }) => (
              <ListRow title={p.name} subtitle={p.aliases.length > 0 ? `Also ${p.aliases.join(', ')}` : undefined} left={<PersonAvatar name={p.name} />} label={`${p.name}${p.id === value ? ', selected' : ''}`}
                onPress={() => choose({ kind: 'existing', id: p.id, name: p.name })} right={p.id === value ? <Icon name="check" tone="primary" /> : <View />} />
            )} />
        )}
    </>
  );
}
export function PersonPicker({ open, title = 'Choose a person', ...rest }: PersonPickerProps) {
  return <BottomSheet open={open} onClose={rest.onClose} title={title} height="tall" scroll={false}>{open ? <PersonBody {...rest} /> : null}</BottomSheet>;
}

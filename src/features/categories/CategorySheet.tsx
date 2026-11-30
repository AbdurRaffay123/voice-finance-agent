import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Pressable, View } from 'react-native';
import { AppText, BottomSheet, Button, CATEGORY_COLORS, CategoryIcon, Chip, ConfirmSheet, Field, Icon, SaveError } from '@/components';
import * as categories from '@/db/queries/categories';
import { useDb } from '@/features/app/DbProvider';
import { haptics } from '@/features/app/haptics';
import { makeId } from '@/features/app/ids';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useSession } from '@/features/loans/useSession';
import { TagEditor } from '@/features/people/TagEditor';
import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { inkOn } from '@/theme/tokens';
import { categoryNameClash, categorySchema, colorName, emptyCategory, fromCategory, ICON_CHOICES, iconLabel, nextSortOrder, offered, parentChoices, sharedKeywords, sharedText, type CategoryForm } from './categoryLogic';

export interface CategorySheetProps {
  open: boolean; onClose: () => void; kind: 'expense' | 'income'; /** Every category, archived included. */ all: readonly categories.Category[];
  /** undefined = add. */ category?: categories.Category; /** For a new subcategory. */ parent?: categories.Category; /** "Add subcategory" inside an edited main category. */ onAddChild?: (parent: categories.Category) => void;
}
export function CategorySheet(p: CategorySheetProps) {
  const session = useSession(p.open);
  // Going from a category to its new subcategory keeps the sheet open, so the target is part of the key too.
  return <CategoryBody key={`${session}:${p.category?.id ?? ''}:${p.parent?.id ?? ''}`} {...p} />;
}
function CategoryBody({ open, onClose, kind, all, category, parent, onAddChild }: CategorySheetProps) {
  const db = useDb();
  const [id] = useState(() => category?.id ?? makeId());
  const { control, handleSubmit, setError } = useForm<CategoryForm>({ resolver: zodResolver(categorySchema), defaultValues: category ? fromCategory(category) : emptyCategory(parent ?? null) });
  const { run, saving, error, locked, clearError } = useSaveGuard({ once: true });
  const side = useSaveGuard({ once: true });
  const [asking, setAsking] = useState(false);
  const off = locked || side.locked;
  const [icon, color, keywords] = useWatch({ control, name: ['icon', 'color', 'keywords'] });
  const shared = useMemo(() => sharedKeywords(all, id, keywords), [all, id, keywords]);
  const sharedSet = useMemo(() => new Set(shared.map((s) => s.word)), [shared]);
  const parents = parentChoices(all, category?.id ?? null, kind);
  const archived = category !== undefined && category.archivedAt !== null;
  const hasChildren = category !== undefined && all.some((c) => c.parentId === category.id);

  const submit = handleSubmit(async (f) => {
    if (f.keywordDraft.trim() !== '') { setError('keywordDraft', { message: `Tap Add to keep “${f.keywordDraft.trim()}”, or clear it.` }); return; }
    const data = { name: f.name.trim().replace(/\s+/g, ' '), parentId: f.parentId, icon: f.icon, color: f.color, keywords: f.keywords };
    const clash = categoryNameClash(all, id, { ...data, kind });
    if (clash !== null) { setError('name', { message: clash }); return; }
    clearError();
    await run(async () => {
      if (category) { await categories.update(db, id, data, Date.now()); return; }
      await categories.create(db, { id, ...data, kind, sortOrder: nextSortOrder(all) }, Date.now());
    }, () => {
      notifyChanged('categories', 'transactions', 'budgets');
      showToast({ tone: 'success', message: category ? `${data.name} saved` : `${data.name} added` });
      onClose();
    });
  }, () => haptics.warning());
  const archive = () => {
    if (!category) return;
    void side.run(async () => {
      const n = await (archived ? categories.unarchive : categories.archive)(db, category.id, Date.now());
      if (n === 0) throw new LibError('CATEGORY_CHANGED', 'This category was already changed. Close this and open it again.');
    }, () => {
      notifyChanged('categories', 'transactions');
      onClose();
      const again = archived ? categories.archive : categories.unarchive;
      showToast({ tone: 'success', message: archived ? `${category.name} is active again` : `${category.name} archived. Its entries stay.`,
        action: { label: 'Undo', onPress: async () => { await again(db, category.id, Date.now()); notifyChanged('categories', 'transactions'); } } });
    });
  };
  const remove = () => {
    if (!category) return;
    void side.run(() => categories.remove(db, category.id), () => {
      notifyChanged('categories', 'budgets', 'learned');
      setAsking(false);
      onClose();
      showToast({ tone: 'success', message: `${category.name} deleted` });
    });
  };
  return (
    <>
      <BottomSheet open={open} onClose={onClose} title={category ? 'Edit category' : parent ? `New under ${parent.name}` : kind === 'expense' ? 'New spending category' : 'New income category'} height="tall" dismissable={!saving && !side.saving}
        footer={<><SaveError error={error ?? side.error} /><Button testID="category-save" label={category ? 'Save' : 'Add category'} icon="check" saving={saving} disabled={off} onPress={() => { void submit(); }} /></>}>
        <View className="items-center"><CategoryIcon icon={icon === '' ? null : icon} color={color === '' ? null : color} size={64} /></View>
        <Controller control={control} name="name" render={({ field, fieldState }) => (
          <Field label="Name" placeholder="For example Pets" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} maxLength={LIMITS.categoryName} error={fieldState.error?.message} autoCapitalize="words" editable={!off} testID="category-name" />)} />
        <Controller control={control} name="keywords" render={({ field }) => (
          <Controller control={control} name="keywordDraft" render={({ field: draft, fieldState }) => (
            <TagEditor label="Voice words" help="When you say one of these words, this category is chosen." placeholder="For example vet" what="word" lower max={LIMITS.keywordsMax} each={LIMITS.keyword}
              value={field.value} onChange={field.onChange} draft={draft.value} onDraft={draft.onChange} unsure={fieldState.error?.message ?? sharedText(shared)} warnTags={sharedSet} disabled={off} testID="category-word" />)} />)} />
        {hasChildren ? <AppText tone="inkMuted">It has subcategories, so it stays a main category.</AppText> : (
          <Controller control={control} name="parentId" render={({ field }) => (
            <View className="gap-2">
              <AppText weight="medium">Part of</AppText>
              <View className="flex-row flex-wrap gap-2">
                <Chip label="Main category" selected={field.value === null} disabled={off} onPress={() => field.onChange(null)} />
                {parents.map((p) => <Chip key={p.id} label={p.name} selected={field.value === p.id} disabled={off} onPress={() => field.onChange(p.id)} />)}
              </View>
            </View>)} />
        )}
        <Controller control={control} name="color" render={({ field, fieldState }) => (
          <View className="gap-2">
            <AppText weight="medium">Color</AppText>
            <View accessibilityRole="radiogroup" accessibilityLabel="Color" className="flex-row flex-wrap">
              {offered(CATEGORY_COLORS, category?.color ?? null).map((c) => (
                <Pressable key={c} disabled={off} onPress={() => { haptics.tap(); field.onChange(c); }} accessibilityRole="radio" accessibilityLabel={colorName(c)} accessibilityState={{ checked: field.value === c, disabled: off }}
                  className={`h-14 w-14 items-center justify-center rounded-full border-2 ${field.value === c ? 'border-ink' : 'border-transparent'}`}>
                  <View className="h-11 w-11 items-center justify-center rounded-full" style={{ backgroundColor: c }}>{field.value === c ? <Icon name="check" size={22} color={inkOn(c)} /> : null}</View>
                </Pressable>
              ))}
            </View>
            {fieldState.error ? <AppText tone="danger">{fieldState.error.message}</AppText> : field.value ? <AppText tone="inkMuted">{colorName(field.value)}</AppText> : null}
          </View>)} />
        <Controller control={control} name="icon" render={({ field, fieldState }) => (
          <View className="gap-2">
            <AppText weight="medium">Icon</AppText>
            {fieldState.error ? <AppText tone="danger">{fieldState.error.message}</AppText> : null}
            <View accessibilityRole="radiogroup" accessibilityLabel="Icon" className="flex-row flex-wrap">
              {offered(ICON_CHOICES, category?.icon ?? null).map((n) => (
                <Pressable key={n} disabled={off} onPress={() => { haptics.tap(); field.onChange(n); }} accessibilityRole="radio" accessibilityLabel={iconLabel(n)} accessibilityState={{ checked: field.value === n, disabled: off }}
                  className={`h-14 w-14 items-center justify-center rounded-md border-2 ${field.value === n ? 'border-primary bg-primary-soft' : 'border-transparent'}`}>
                  <CategoryIcon icon={n} color={color === '' ? null : color} size={40} />
                </Pressable>
              ))}
            </View>
          </View>)} />
        {category ? (
          <View className="gap-2 pt-4">
            {category.parentId === null && !archived && onAddChild ? <Button label="Add subcategory" icon="plus" kind="secondary" disabled={off} onPress={() => onAddChild(category)} /> : null}
            <Button label={archived ? 'Make active again' : 'Archive category'} icon={archived ? 'archive-restore' : 'archive'} kind="secondary" saving={side.saving && !asking} disabled={off} onPress={archive} />
            {archived ? null : <AppText tone="inkMuted">Archived categories are not offered any more. Their entries and totals stay.</AppText>}
            <Button label="Delete category" icon="trash-2" kind="ghost" disabled={off} onPress={() => setAsking(true)} />
          </View>
        ) : null}
      </BottomSheet>
      {category ? (
        <ConfirmSheet open={asking} title={`Delete ${category.name}?`} message="This cannot be undone. Its voice words, learned words and budget are deleted too. A category with entries cannot be deleted: archive it instead." confirmLabel="Delete" danger
          saving={side.saving} onConfirm={remove} onCancel={() => setAsking(false)}><SaveError error={side.error} /></ConfirmSheet>
      ) : null}
    </>
  );
}

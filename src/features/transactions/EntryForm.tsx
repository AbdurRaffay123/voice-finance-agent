import { zodResolver } from '@hookform/resolvers/zod';
import { usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { View } from 'react-native';
import {
  AmountDisplay, AppText, BottomSheet, Button, Card, CategoryIcon, CategoryPicker, Chip, ConfirmSheet, CurrencyPicker, DatePicker, ENTRY_META, entrySentence, ErrorState, Field, goBack, Icon, NumberPad,
  PersonAvatar, PersonPicker, PickField, readAmount, SaveError, Screen,
} from '@/components';
import { softDelete, type Tx } from '@/db/queries/transactions';
import { useDb } from '@/features/app/DbProvider';
import { makeId } from '@/features/app/ids';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useToday } from '@/features/app/useToday';
import { AttachmentGrid, usePendingPhotos } from '@/features/receipts';
import { formatDate, formatRelative, toLocalDate } from '@/lib/dates';
import { LIMITS } from '@/lib/limits';
import { formatMoney } from '@/lib/money';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { ENTRY_TYPES, type EntryType } from '@/types/parser';
import { changeType, entrySchema, hasDueDate, nextPick, personLabel, toFields, type EntryValues } from './entryModel';
import { DuplicateEntry, saveEdit, saveNew, undoEdit } from './saveEntry';
import { TypeList } from './TypeList';
import { useDeleteEntry } from './useDeleteEntry';
import { useUsedCurrencies } from './useUsedCurrencies';

type Step = 'type' | 'amount' | 'details';
type Sheet = 'type' | 'currency' | 'category' | 'person' | 'date' | 'due' | 'leave' | 'duplicate' | null;
export interface EntryFormProps {
  /** null = a new entry. */ tx: Tx | null; initial: EntryValues; /** Kinds offered first. */ types?: readonly EntryType[];
  /** Shown under the fields, e.g. what was said. */ children?: ReactNode;
}
/** Amount, then category or person, then Save. The same form edits a saved entry. */
export function EntryForm({ tx, initial, types = ENTRY_TYPES, children }: EntryFormProps) {
  const db = useDb(), today = useToday(), photos = usePendingPhotos();
  const [id] = useState(() => tx?.id ?? makeId());
  const [step, setStep] = useState<Step>(tx ? 'details' : initial.type === null ? 'type' : 'amount');
  const [sheet, setSheet] = useState<Sheet>(null);
  const currencies = useUsedCurrencies(sheet === 'currency');
  const [left, setLeft] = useState(false);
  const [leave, setLeave] = useState<{ repeat: () => void } | null>(null);
  const [same, setSame] = useState<readonly Tx[]>([]);
  const close = useCallback(() => setSheet(null), []);

  const { control, handleSubmit, setValue, setError, clearErrors, getValues, formState } = useForm<EntryValues>({ defaultValues: initial, resolver: zodResolver(entrySchema) });
  const v = useWatch({ control }) as EntryValues;
  const { errors, isDirty, isSubmitted } = formState;
  const put = useCallback(<K extends 'type' | 'amountText' | 'currency' | 'category' | 'person' | 'date' | 'dueDate'>(key: K, value: EntryValues[K]) => {
    (setValue as (k: string, x: unknown, o: object) => void)(key, value, { shouldDirty: true, shouldValidate: isSubmitted });
    if (key === 'currency' || key === 'amountText') clearErrors('amountText');
  }, [setValue, isSubmitted, clearErrors]);

  const guard = useSaveGuard({ once: true });
  const del = useDeleteEntry(() => setLeft(true));
  const busy = guard.locked || del.saving;
  const changed = isDirty || photos.photos.length > 0;
  // Leaving goes through one place: header Back, the phone's Back and gestures.
  const inner = tx ? step !== 'details' : step === 'details';
  usePreventRemove(!left && (changed || busy || inner), ({ repeat }) => {
    if (busy) return;
    if (inner) { setStep(tx ? 'details' : 'amount'); return; }
    setLeave({ repeat });
    setSheet('leave');
  });
  useEffect(() => { if (left) (leave ? leave.repeat : goBack)(); }, [left, leave]);

  const save = (allowDuplicate: boolean) => handleSubmit(async (values) => {
    const fields = toFields(values, tx?.reminderAt ?? null);
    const done = (message: string, undo: () => Promise<unknown>) => {
      notifyChanged('transactions', 'attachments', ...(values.person?.isNew ? ['people' as const] : []));
      showToast({ tone: 'success', message, action: { label: 'Undo', onPress: async () => { await undo(); } } });
      setLeave(null);
      setLeft(true);
    };
    if (tx) {
      await guard.run(() => saveEdit(db, id, fields, values.person, Date.now()), (before) => done('Changes saved', async () => { await undoEdit(db, before, Date.now()); notifyChanged('transactions'); }));
      return;
    }
    const r = await guard.run(
      () => saveNew(db, { row: { ...fields, id, batchId: null, origin: 'manual' }, person: values.person, allowDuplicate, attach: (t) => photos.attach(t, id) }, Date.now()),
      () => {
        photos.release(); // the rows are committed: leaving this screen must not delete the files
        done(`Saved: ${ENTRY_META[fields.type].label} ${formatMoney(fields.amountMinor, fields.currency)}`, async () => { await softDelete(db, [id], Date.now()); notifyChanged('transactions', 'attachments'); });
      });
    if (!r.ok && r.reason === 'error' && r.error instanceof DuplicateEntry) { guard.clearError(); setSame(r.error.matches); setSheet('duplicate'); }
  }, (bad) => { setSheet(null); setStep(bad.type ? 'type' : bad.amountText ? 'amount' : 'details'); })();

  const pickType = (t: EntryType) => {
    const first = v.type === null;
    const n = changeType(getValues(), t);
    put('type', n.type);
    put('category', n.category);
    put('dueDate', n.dueDate);
    setSheet(null);
    if (first || step === 'type') setStep(v.amountText === '' ? 'amount' : 'details');
  };
  const afterAmount = () => {
    const r = readAmount(v.amountText, v.currency);
    if (!r.ok) { setError('amountText', { message: r.message }); return; }
    setStep('details');
    setSheet(nextPick(v));
  };

  const meta = v.type === null ? null : ENTRY_META[v.type];
  const tone = meta?.tone ?? 'neutral';
  const title = tx ? 'Edit entry' : 'Add entry';
  const next = nextPick(v);

  const body = () => {
    if (step === 'type' || meta === null || v.type === null) {
      return (
        <Screen title={title} back>
          <View className="flex-1 justify-end gap-3">
            <AppText size="title" accessibilityRole="header">What happened?</AppText>
            {errors.type ? <AppText tone="danger">{errors.type.message}</AppText> : null}
            <TypeList types={types} value={v.type} onSelect={pickType} />
          </View>
        </Screen>
      );
    }
    if (step === 'amount') {
      return (
        <Screen title={title} back footer={<>
          <NumberPad value={v.amountText} onChange={(t) => put('amountText', t)} currency={v.currency} disabled={busy} />
          <Button testID="amount-next" label={tx || next === null ? 'Done' : next === 'category' ? 'Next: category' : 'Next: person'} onPress={afterAmount} />
        </>}>
          <View className="flex-1 justify-end gap-3">
            <View className="flex-row flex-wrap justify-center gap-2">
              <Chip label={meta.label} icon={meta.icon} onPress={() => setSheet('type')} />
              <Chip testID="entry-currency" label={v.currency} icon="coins" onPress={() => setSheet('currency')} />
            </View>
            <AmountDisplay value={v.amountText} currency={v.currency} tone={tone} error={errors.amountText?.message} />
          </View>
        </Screen>
      );
    }
    const amount = readAmount(v.amountText, v.currency);
    return (
      <Screen title={title} back footer={<>
        <SaveError error={guard.error} />
        {del.error !== null ? <ErrorState compact title="Not moved to Trash" error={del.error} /> : null}
        <Button testID="entry-save" label={tx ? 'Save changes' : 'Save'} icon="check" saving={guard.saving} disabled={busy || (tx !== null && !isDirty)} onPress={() => { void save(false); }} />
      </>}>
        <Card label={`Change amount. ${meta.label} ${amount.ok ? formatMoney(amount.minor, v.currency) : 'no amount yet'}`} onPress={() => setStep('amount')} testID="entry-amount">
          <AppText tone="inkMuted" className="text-center">{meta.label}</AppText>
          <AmountDisplay value={v.amountText} currency={v.currency} tone={tone} error={errors.amountText?.message} />
          <AppText tone="primary" weight="semibold" className="text-center">Change amount</AppText>
        </Card>
        {meta.categoryKind === null ? null : (
          <PickField testID="entry-category" label="Category" value={v.category === null ? null : v.category === 'none' ? 'No category' : v.category.name} placeholder="Choose a category" error={errors.category?.message}
            icon={v.category !== null && v.category !== 'none' ? <CategoryIcon icon={v.category.icon} color={v.category.color} size={32} /> : <Icon name="tag" tone="inkMuted" />} onPress={() => setSheet('category')} disabled={busy} />
        )}
        {meta.categoryKind === 'income' || v.sourceName !== '' ? (
          <Controller control={control} name="sourceName" render={({ field }) => (
            <Field testID="entry-source" label="Who paid you? (optional)" placeholder="Company or client" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} maxLength={LIMITS.sourceName} error={errors.sourceName?.message} editable={!busy} autoCapitalize="words" />
          )} />
        ) : null}
        <View className="gap-2">
          <PickField testID="entry-person" label={personLabel(v.type)} value={v.person === null ? null : v.person.isNew ? `${v.person.name} (new)` : v.person.name} placeholder="Choose a person" error={errors.person?.message}
            icon={v.person ? <PersonAvatar name={v.person.name} size={32} /> : <Icon name="user" tone="inkMuted" />} onPress={() => setSheet('person')} disabled={busy} />
          {v.person && !meta.needsPerson ? <View className="self-start"><Chip label="Remove person" icon="x" onPress={() => put('person', null)} disabled={busy} /></View> : null}
        </View>
        <View className="gap-1">
          <PickField testID="entry-date" label="Date" value={dateText(v.date, today)} placeholder="Choose a date" error={errors.date?.message} icon={<Icon name="calendar" tone="inkMuted" />} onPress={() => setSheet('date')} disabled={busy} />
          {v.date > today ? <View className="flex-row items-center gap-1"><Icon name="triangle-alert" size={18} tone="warning" /><AppText tone="warning" className="shrink">This date is in the future.</AppText></View> : null}
        </View>
        {hasDueDate(v.type) ? (
          <View className="gap-2">
            <PickField testID="entry-due" label="Pay back by (optional)" value={v.dueDate === null ? null : formatDate(v.dueDate, 'long')} placeholder="No due date" error={errors.dueDate?.message} icon={<Icon name="hourglass" tone="inkMuted" />} onPress={() => setSheet('due')} disabled={busy} />
            {v.dueDate !== null ? <View className="self-start"><Chip label="Remove due date" icon="x" onPress={() => put('dueDate', null)} disabled={busy} /></View> : null}
            {tx?.reminderAt != null && v.dueDate !== tx.dueDate ? (
              <AppText tone="warning">{v.dueDate === null ? 'Without a due date its reminder is removed too.' : `Its reminder stays on ${formatDate(toLocalDate(new Date(tx.reminderAt)), 'medium')}. Change it in Loans.`}</AppText>
            ) : null}
          </View>
        ) : null}
        <Controller control={control} name="note" render={({ field }) => (
          <Field testID="entry-note" label="Note (optional)" placeholder="For example: lunch with the team" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} maxLength={LIMITS.note} error={errors.note?.message} editable={!busy} multiline />
        )} />
        <PickField label="Kind of entry" value={meta.label} placeholder="Choose" icon={<Icon name={meta.icon} tone={tone === 'neutral' ? 'ink' : tone} />} onPress={() => setSheet('type')} disabled={busy} />
        {tx ? <AttachmentGrid target={{ transactionId: id }} /> : <AttachmentGrid pending={photos} />}
        {children}
        {tx ? <Button testID="entry-delete" label="Move to Trash" icon="trash-2" kind="ghost" saving={del.saving} disabled={busy} onPress={() => del.remove({ id, type: tx.type, categoryName: initial.category && initial.category !== 'none' ? initial.category.name : null, personName: initial.person?.name ?? null, sourceName: tx.sourceName })} /> : null}
      </Screen>
    );
  };

  return (
    <>
      {body()}
      <BottomSheet open={sheet === 'type'} onClose={close} title="Kind of entry"><TypeList types={ENTRY_TYPES} value={v.type} onSelect={pickType} /></BottomSheet>
      <CurrencyPicker open={sheet === 'currency'} onClose={close} value={v.currency} first={currencies.codes} onSelect={(c) => put('currency', c)} />
      {meta !== null && meta.categoryKind !== null ? (
        <CategoryPicker open={sheet === 'category'} onClose={close} kind={meta.categoryKind} value={v.category === null ? null : v.category === 'none' ? null : v.category.id}
          onSelect={(c) => put('category', { id: c.id, name: c.name, icon: c.icon, color: c.color })} onClear={() => put('category', 'none')} />
      ) : null}
      <PersonPicker open={sheet === 'person'} onClose={close} title={v.type ? personLabel(v.type).replace(' (optional)', '') : undefined} value={v.person?.id ?? null} allowNew
        onSelect={(p) => put('person', p.kind === 'new' ? { id: makeId(), name: p.name, isNew: true } : { id: p.id, name: p.name, isNew: false })} />
      <DatePicker open={sheet === 'date'} onClose={close} title="When was it?" value={v.date} onSelect={(d) => put('date', d)} quick />
      <DatePicker open={sheet === 'due'} onClose={close} title="Pay back by" value={v.dueDate} min={v.date} onSelect={(d) => put('dueDate', d)} />
      <ConfirmSheet open={sheet === 'leave'} title="Leave without saving?" message={tx ? 'Your changes are not saved. The entry stays as it was.' : 'This entry is not saved yet. Its details and new photos will be lost.'}
        confirmLabel="Leave without saving" cancelLabel="Keep editing" danger onConfirm={() => { setSheet(null); setLeft(true); }} onCancel={() => { setSheet(null); setLeave(null); }} />
      <ConfirmSheet open={sheet === 'duplicate'} title="Already saved?" message={`The same entry is already saved${same.length > 1 ? ` ${same.length} times` : ''}. Save it again only if it really happened again.`}
        confirmLabel="Save it again" cancelLabel="Do not save" onConfirm={() => { setSheet(null); void save(true); }} onCancel={close}>
        {same[0] ? <AppText weight="medium">{entrySentence({ ...same[0], categoryName: v.category && v.category !== 'none' ? v.category.name : null, personName: v.person?.name ?? null })}</AppText> : null}
      </ConfirmSheet>
    </>
  );
}
const dateText = (d: string, today: string): string => { const r = formatRelative(d, today), m = formatDate(d, 'medium'); return r === m ? m : `${r}, ${m}`; };

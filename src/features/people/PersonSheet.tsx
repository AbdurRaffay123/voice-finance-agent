import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { BottomSheet, Button, ConfirmSheet, Field, SaveError } from '@/components';
import * as peopleQ from '@/db/queries/people';
import { allPages } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { makeId } from '@/features/app/ids';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useSession } from '@/features/loans/useSession';
import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { emptyPerson, fromPerson, nameClash, personSchema, toPerson, type PersonForm } from './personForm';
import { TagEditor } from './TagEditor';

export interface PersonSheetProps { open: boolean; onClose: () => void; /** undefined = add. */ person?: peopleQ.Person; onSaved?: (id: string) => void; /** The person was deleted for good. */ onDeleted?: () => void }
export function PersonSheet(p: PersonSheetProps) {
  const session = useSession(p.open);
  return <PersonBody key={session} {...p} />;
}
function PersonBody({ open, onClose, person, onSaved, onDeleted }: PersonSheetProps) {
  const db = useDb();
  const [id] = useState(() => person?.id ?? makeId());
  const { control, handleSubmit, setError } = useForm<PersonForm>({ resolver: zodResolver(personSchema), defaultValues: person ? fromPerson(person) : emptyPerson() });
  const { run, saving, error, locked, clearError } = useSaveGuard({ once: true });
  const side = useSaveGuard({ once: true });
  const [asking, setAsking] = useState(false);
  const off = locked || side.locked;

  const submit = handleSubmit(async (f) => {
    if (f.aliasDraft.trim() !== '') { setError('aliasDraft', { message: `Tap Add to keep “${f.aliasDraft.trim()}”, or clear it.` }); return; }
    const data = toPerson(f);
    let clash: string | null = null;
    await run(async () => {
      const all = await allPages((after: peopleQ.PersonCursor | null) => peopleQ.list(db, { includeArchived: true }, after, 200));
      clash = nameClash(all, id, data);
      if (clash !== null) throw new LibError('PERSON_NAME_TAKEN', clash);
      if (person) await peopleQ.update(db, id, data, Date.now()); else await peopleQ.create(db, { id, ...data }, Date.now());
    }, () => {
      notifyChanged('people', 'transactions');
      showToast({ tone: 'success', message: person ? `${data.name} saved` : `${data.name} added` });
      onClose();
      onSaved?.(id);
    });
    if (clash !== null) { clearError(); setError('name', { message: clash }); } // shown at the field instead of as a failed save
  });
  const archive = () => {
    if (!person) return;
    const now = person.archivedAt === null;
    void side.run(() => peopleQ.setArchived(db, person.id, now, Date.now()), () => {
      notifyChanged('people', 'transactions');
      onClose();
      showToast({ tone: 'success', message: now ? `${person.name} archived. Their entries stay.` : `${person.name} is active again`,
        action: { label: 'Undo', onPress: async () => { await peopleQ.setArchived(db, person.id, !now, Date.now()); notifyChanged('people', 'transactions'); } } });
    });
  };
  const remove = () => {
    if (!person) return;
    void side.run(() => peopleQ.remove(db, person.id), () => {
      notifyChanged('people', 'learned');
      setAsking(false);
      onClose();
      showToast({ tone: 'success', message: `${person.name} deleted` });
      onDeleted?.();
    });
  };
  return (
    <>
      <BottomSheet open={open} onClose={onClose} title={person ? 'Edit person' : 'Add person'} height="tall" dismissable={!saving && !side.saving}
        footer={<><SaveError error={error ?? side.error} /><Button testID="person-save" label={person ? 'Save' : 'Add person'} icon="check" saving={saving} disabled={off} onPress={() => { void submit(); }} /></>}>
        <Controller control={control} name="name" render={({ field, fieldState }) => (
          <Field label="Name" placeholder="For example Ali" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} maxLength={LIMITS.personName} error={fieldState.error?.message} autoCapitalize="words" autoCorrect={false} editable={!off} testID="person-name" />)} />
        <Controller control={control} name="aliases" render={({ field }) => (
          <Controller control={control} name="aliasDraft" render={({ field: draft, fieldState }) => (
            <TagEditor label="Nicknames (optional)" help="Other names you say for this person, for example bhai." placeholder="Nickname" what="nickname" max={LIMITS.aliasesMax} each={LIMITS.alias}
              value={field.value} onChange={field.onChange} draft={draft.value} onDraft={draft.onChange} unsure={fieldState.error?.message} disabled={off} testID="person-alias" />)} />)} />
        <Controller control={control} name="phone" render={({ field, fieldState }) => (
          <Field label="Phone (optional)" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} maxLength={LIMITS.phone} error={fieldState.error?.message} keyboardType="phone-pad" editable={!off} />)} />
        <Controller control={control} name="notes" render={({ field, fieldState }) => (
          <Field label="Notes (optional)" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} maxLength={LIMITS.personNotes} error={fieldState.error?.message} multiline editable={!off} />)} />
        {person ? (
          <View className="gap-2 pt-4">
            <Button label={person.archivedAt === null ? 'Archive person' : 'Make active again'} icon={person.archivedAt === null ? 'archive' : 'archive-restore'} kind="secondary" saving={side.saving && !asking} disabled={off} onPress={archive} />
            <Button label="Delete person" icon="trash-2" kind="ghost" disabled={off} onPress={() => setAsking(true)} />
          </View>
        ) : null}
      </BottomSheet>
      {person ? (
        <ConfirmSheet open={asking} title={`Delete ${person.name}?`} message="This cannot be undone. A person with entries cannot be deleted: archive them instead." confirmLabel="Delete" danger saving={side.saving} onConfirm={remove} onCancel={() => setAsking(false)}>
          <SaveError error={side.error} />
        </ConfirmSheet>
      ) : null}
    </>
  );
}

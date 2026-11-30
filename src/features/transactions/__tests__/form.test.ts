import { zodResolver } from '@hookform/resolvers/zod';
import { createFormControl } from 'react-hook-form';
import { emptyValues, entrySchema, type EntryValues } from '../entryModel';

/** The form library itself, without React: fields that are only set by pickers must be kept, validated and counted as changes. */
test('picker-only fields reach the submit, errors reach them, and dirty follows the values', async () => {
  const f = createFormControl<EntryValues>({ defaultValues: emptyValues({ type: null, currency: 'PKR', date: '2026-12-01', person: null }), resolver: zodResolver(entrySchema) });
  let dirty: boolean | undefined, errors: object = {};
  f.subscribe({ formState: { isDirty: true, errors: true }, callback: (s) => { dirty = s.isDirty ?? dirty; errors = s.errors ?? errors; } });
  const submit = async () => { let ok: EntryValues | null = null, bad: object | null = null; await f.handleSubmit((v) => { ok = v; }, (e) => { bad = e; })(); return { ok, bad } as { ok: EntryValues | null; bad: object | null }; };

  expect(Object.keys((await submit()).bad ?? {}).sort()).toEqual(['amountText', 'type']);
  f.setValue('type', 'expense', { shouldDirty: true });
  f.setValue('amountText', '500', { shouldDirty: true });
  expect(dirty).toBe(true);
  expect(Object.keys((await submit()).bad ?? {})).toEqual(['category']);
  const category = { id: 'food', name: 'Food', icon: 'utensils', color: '#112233' };
  f.setValue('category', category, { shouldDirty: true, shouldValidate: true });
  await new Promise((r) => setTimeout(r, 10));
  expect(Object.keys(errors)).toEqual([]);
  f.setValue('category', 'none', { shouldDirty: true });
  expect((await submit()).ok).toMatchObject({ type: 'expense', amountText: '500', category: 'none' });
  f.setValue('category', category, { shouldDirty: true });
  expect((await submit()).ok).toMatchObject({ category });
  for (const [k, v] of [['category', null], ['type', null], ['amountText', '']] as const) f.setValue(k, v, { shouldDirty: true });
  expect(dirty).toBe(false);
});

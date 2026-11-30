import { useState } from 'react';
import { AmountDisplay, BottomSheet, Button, CategoryPicker, CurrencyPicker, DatePicker, ENTRY_META, Field as TextBox, NumberPad, PersonPicker, readAmount } from '@/components';
import { TypeList } from '@/features/transactions/TypeList';
import { LIMITS } from '@/lib/limits';
import { ENTRY_TYPES } from '@/types/parser';
import { padText, type Field, type PersonChoice, type Resolved, type Values } from './review';

export interface Editing { id: string; field: Field }
export interface FieldSheetsProps { editing: Editing | null; current: Resolved | null; baseCurrency: string; onClose: () => void; onEdit: (id: string, e: Partial<Values>) => void; onPerson: (id: string, p: PersonChoice) => void }

function AmountSheet({ values, onDone }: { values: Values; onDone: (minor: number) => void }) {
  const [text, setText] = useState(() => padText(values.amountMinor, values.currency));
  const [error, setError] = useState<string | undefined>();
  const set = () => {
    const r = readAmount(text, values.currency);
    if (r.ok) onDone(r.minor); else setError(r.message);
  };
  return (
    <>
      <AmountDisplay value={text} currency={values.currency} tone={values.type === null ? 'neutral' : ENTRY_META[values.type].tone} error={error} />
      <NumberPad value={text} currency={values.currency} onChange={(t) => { setText(t); setError(undefined); }} />
      <Button label="Set amount" onPress={set} testID="review-set-amount" />
    </>
  );
}
function TextSheet({ label, value, max, multiline, onDone }: { label: string; value: string | null; max: number; multiline: boolean; onDone: (t: string | null) => void }) {
  const [text, setText] = useState(value ?? '');
  return (
    <>
      <TextBox label={label} value={text} onChangeText={setText} maxLength={max} multiline={multiline} autoFocus />
      <Button label="Set" onPress={() => onDone(text.trim() === '' ? null : text.trim())} />
    </>
  );
}
/** One set of pickers for the whole review sheet. Choosing the shown value again also counts as "I checked this". */
export function FieldSheets({ editing, current, baseCurrency, onClose, onEdit, onPerson }: FieldSheetsProps) {
  const is = (f: Field) => editing?.field === f && current !== null;
  const v = current?.values ?? null, id = editing?.id ?? '';
  const kind = v?.type != null ? ENTRY_META[v.type].categoryKind : null;
  const set = (e: Partial<Values>) => { onEdit(id, e); onClose(); };
  return (
    <>
      <BottomSheet open={is('type')} onClose={onClose} title="What kind of entry is this?">
        {is('type') && v ? <TypeList types={ENTRY_TYPES} value={v.type} onSelect={(type) => set({ type })} /> : null}
      </BottomSheet>
      <BottomSheet open={is('amountMinor')} onClose={onClose} title="Amount">
        {is('amountMinor') && v ? <AmountSheet key={`${id}:${v.currency}`} values={v} onDone={(amountMinor) => set({ amountMinor })} /> : null}
      </BottomSheet>
      <BottomSheet open={is('note')} onClose={onClose} title="Note">
        {is('note') && v ? <TextSheet key={id} label="Note" value={v.note} max={LIMITS.note} multiline onDone={(note) => set({ note })} /> : null}
      </BottomSheet>
      <BottomSheet open={is('sourceName')} onClose={onClose} title="Who paid you?">
        {is('sourceName') && v ? <TextSheet key={id} label="Employer or client" value={v.sourceName} max={LIMITS.sourceName} multiline={false} onDone={(sourceName) => set({ sourceName })} /> : null}
      </BottomSheet>
      <CategoryPicker open={is('categoryId') && kind !== null} onClose={onClose} kind={kind ?? 'expense'} value={v?.categoryId ?? null}
        onSelect={(c) => onEdit(id, { categoryId: c.id })} onClear={() => onEdit(id, { categoryId: null })} />
      <PersonPicker open={is('person')} onClose={onClose} value={v?.person?.kind === 'existing' ? v.person.id : null} allowNew
        onSelect={(p) => onPerson(id, p.kind === 'existing' ? { kind: 'existing', id: p.id } : { kind: 'new', name: p.name, confirmed: true })} />
      <DatePicker open={is('date')} onClose={onClose} title="Date" value={v?.date ?? null} quick onSelect={(date) => onEdit(id, { date })} />
      <CurrencyPicker open={is('currency')} onClose={onClose} value={v?.currency ?? null} first={FIRST(baseCurrency)}
        onSelect={(currency) => onEdit(id, { currency })} />
    </>
  );
}
const firsts = new Map<string, string[]>();
/** The same list object every time, as CurrencyPicker needs. */
const FIRST = (base: string): string[] => { const old = firsts.get(base) ?? [base]; firsts.set(base, old); return old; };

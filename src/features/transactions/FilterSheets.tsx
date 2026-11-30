import { useState } from 'react';
import { View } from 'react-native';
import { AppText, BottomSheet, Button, CategoryPicker, Chip, DatePicker, ENTRY_META, ErrorState, Field, ListRow, PersonPicker, SegmentedControl, Skeleton } from '@/components';
import { useWeekStart } from '@/features/app/SettingsProvider';
import { useToday } from '@/features/app/useToday';
import { formatDate } from '@/lib/dates';
import { AMOUNT_INPUT_MAX, minorToDecimal } from '@/lib/money';
import { ENTRY_TYPES } from '@/types/parser';
import { amountLabel, parseAmountRange, type Filters } from './filters';
import { datePresets } from './totals';
import { useUsedCurrencies } from './useUsedCurrencies';

export type FilterSheet = 'menu' | 'type' | 'expense' | 'income' | 'person' | 'amount' | 'from' | 'to' | null;
interface Props { sheet: FilterSheet; setSheet: (s: FilterSheet) => void; filters: Filters; onChange: (f: Filters) => void }

function AmountBody({ filters, onChange, onClose }: { filters: Filters; onChange: (f: Filters) => void; onClose: () => void }) {
  const a = filters.amount, used = useUsedCurrencies(true);
  const shown = a === null || used.codes.includes(a.currency) ? used.codes : [...used.codes, a.currency];
  const text = (v: number | null) => (a === null || v === null ? '' : minorToDecimal(v, a.currency));
  const [currency, setCurrency] = useState(a?.currency ?? used.codes[0] ?? null);
  const [min, setMin] = useState(text(a?.min ?? null)), [max, setMax] = useState(text(a?.max ?? null));
  const [bad, setBad] = useState<{ field: 'min' | 'max'; message: string } | null>(null);
  const apply = () => {
    if (currency === null) return;
    const r = parseAmountRange(min, max, currency);
    if (!r.ok) { setBad(r); return; }
    onChange({ ...filters, amount: r.range });
    onClose();
  };
  return (
    <View className="gap-4">
      <View className="gap-2">
        <AppText weight="medium">Currency</AppText>
        <View className="flex-row flex-wrap gap-2">{shown.map((c) => <Chip key={c} label={c} selected={c === currency} onPress={() => { setCurrency(c); setBad(null); }} />)}</View>
        {used.loading ? <Skeleton height={24} width="50%" /> : null}
        {used.error !== null ? <ErrorState compact title="Other currencies could not be read" error={used.error} onRetry={used.refresh} /> : null}
      </View>
      <Field label="From" placeholder="No lower limit" keyboardType="decimal-pad" value={min} onChangeText={(t) => { setMin(t); setBad(null); }} maxLength={AMOUNT_INPUT_MAX} error={bad?.field === 'min' ? bad.message : undefined} />
      <Field label="To" placeholder="No upper limit" keyboardType="decimal-pad" value={max} onChangeText={(t) => { setMax(t); setBad(null); }} maxLength={AMOUNT_INPUT_MAX} error={bad?.field === 'max' ? bad.message : undefined} />
      <Button label="Show these amounts" icon="check" disabled={currency === null} onPress={apply} />
    </View>
  );
}
/** One sheet at a time: the menu closes and the chosen picker opens. The list behind changes at once. */
export function FilterSheets({ sheet, setSheet, filters: f, onChange }: Props) {
  const today = useToday(), weekStart = useWeekStart();
  const close = () => setSheet(null);
  const any = f.types.length > 0 || f.category !== null || f.person !== null || f.amount !== null || f.hasReceipt !== null || f.from !== null || f.to !== null;
  const category = f.category === null ? 'Any' : f.category === 'none' ? 'No category' : f.category.name;
  return (
    <>
      <BottomSheet open={sheet === 'menu'} onClose={close} title="Filters" footer={<>
        <Button label="Show results" onPress={close} />
        {any ? <Button label="Clear all filters" icon="x" kind="secondary" onPress={() => { onChange({ ...f, types: [], category: null, person: null, amount: null, hasReceipt: null, from: null, to: null }); close(); }} /> : null}
      </>}>
        <View className="flex-row flex-wrap gap-2">
          {datePresets(today, weekStart).map((p) => {
            const on = f.from === p.range.from && f.to === p.range.to;
            return <Chip key={p.label} label={p.label} selected={on} onPress={() => onChange({ ...f, from: on ? null : p.range.from, to: on ? null : p.range.to })} />;
          })}
        </View>
        <View>
          <ListRow icon="calendar" title="From date" subtitle={f.from === null ? 'Any' : formatDate(f.from, 'medium')} onPress={() => setSheet('from')} />
          <ListRow icon="calendar" title="To date" subtitle={f.to === null ? 'Any' : formatDate(f.to, 'medium')} onPress={() => setSheet('to')} />
          <ListRow icon="list" title="Kind of entry" subtitle={f.types.length === 0 ? 'Any' : f.types.map((t) => ENTRY_META[t].label).join(', ')} onPress={() => setSheet('type')} />
          <ListRow icon="tag" title="Spending category" subtitle={category} onPress={() => setSheet('expense')} />
          <ListRow icon="tag" title="Income category" subtitle={category} onPress={() => setSheet('income')} />
          <ListRow icon="user" title="Person" subtitle={f.person?.name ?? 'Any'} onPress={() => setSheet('person')} />
          <ListRow icon="coins" title="Amount" subtitle={f.amount === null ? 'Any' : amountLabel(f.amount)} onPress={() => setSheet('amount')} />
        </View>
        <View className="gap-2">
          <AppText weight="medium">Receipt photo</AppText>
          <SegmentedControl label="Receipt photo" options={[{ value: 'any', label: 'Any' }, { value: 'yes', label: 'With' }, { value: 'no', label: 'Without' }]}
            value={f.hasReceipt === null ? 'any' : f.hasReceipt ? 'yes' : 'no'} onChange={(v) => onChange({ ...f, hasReceipt: v === 'any' ? null : v === 'yes' })} />
        </View>
      </BottomSheet>
      <BottomSheet open={sheet === 'type'} onClose={close} title="Kind of entry" footer={<Button label="Show results" onPress={close} />}>
        <View className="flex-row flex-wrap gap-2">
          {ENTRY_TYPES.map((t) => <Chip key={t} icon={ENTRY_META[t].icon} label={ENTRY_META[t].label} selected={f.types.includes(t)} onPress={() => onChange({ ...f, types: f.types.includes(t) ? f.types.filter((x) => x !== t) : [...f.types, t] })} />)}
        </View>
      </BottomSheet>
      {(['expense', 'income'] as const).map((kind) => (
        <CategoryPicker key={kind} open={sheet === kind} onClose={close} kind={kind} title={kind === 'expense' ? 'Spending category' : 'Income category'} value={f.category === null || f.category === 'none' ? null : f.category.id}
          onSelect={(c) => onChange({ ...f, category: { id: c.id, name: c.name } })} onClear={() => onChange({ ...f, category: 'none' })} />
      ))}
      <PersonPicker open={sheet === 'person'} onClose={close} value={f.person?.id ?? null} allowNew={false} onSelect={(p) => { if (p.kind === 'existing') onChange({ ...f, person: { id: p.id, name: p.name } }); }} />
      <BottomSheet open={sheet === 'amount'} onClose={close} title="Amount">{sheet === 'amount' ? <AmountBody filters={f} onChange={onChange} onClose={close} /> : null}</BottomSheet>
      <DatePicker open={sheet === 'from'} onClose={close} title="From date" value={f.from} max={f.to ?? undefined} quick onSelect={(d) => onChange({ ...f, from: d })} />
      <DatePicker open={sheet === 'to'} onClose={close} title="To date" value={f.to} min={f.from ?? undefined} quick onSelect={(d) => onChange({ ...f, to: d })} />
    </>
  );
}

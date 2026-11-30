import { FlashList } from '@shopify/flash-list';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { BottomSheet, ConfirmSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { DatePicker } from '@/components/DatePicker';
import { Field, PickField } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { CurrencyPicker } from '@/components/Pickers';
import { Screen } from '@/components/Screen';
import { EmptyState, ErrorState, SaveError, SkeletonList } from '@/components/States';
import { AppText } from '@/components/AppText';
import * as rates from '@/db/queries/rates';
import type { SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { makeId } from '@/features/app/ids';
import { useBaseCurrency } from '@/features/app/SettingsProvider';
import { usePagedQuery } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useToday } from '@/features/app/useToday';
import { getCurrency } from '@/lib/currency';
import { formatDate, type LocalDate } from '@/lib/dates';
import { RATE_INPUT_MAX } from '@/lib/rates';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { rateForm, rateSentence } from './rateForm';
import { FIRST_CURRENCIES } from './text';

const TOPICS = ['rates'] as const;
const fetch = (db: SqlDb, after: rates.RateCursor | null) => rates.list(db, after, 50);
type Edit = { kind: 'new' } | { kind: 'old'; rate: rates.Rate };

function RateForm({ edit, onClose }: { edit: Edit; onClose: () => void }) {
  const db = useDb(), base = useBaseCurrency(), today = useToday(), old = edit.kind === 'old' ? edit.rate : null;
  const [id] = useState(() => old?.id ?? makeId());
  const [from, setFrom] = useState<string | null>(old?.fromCurrency ?? null), [text, setText] = useState(old?.rateDecimal ?? '');
  const [date, setDate] = useState<LocalDate>(old?.effectiveFrom ?? today), to = old?.toCurrency ?? base;
  const [picker, setPicker] = useState<'currency' | 'date' | null>(null), [tried, setTried] = useState(false), [asking, setAsking] = useState(false);
  const save = useSaveGuard({ once: true }), del = useSaveGuard({ once: true });
  const f = rateForm({ from, to, text });
  const submit = () => {
    setTried(true);
    if (!f.ok) return;
    void save.run(() => rates.set(db, { id, fromCurrency: f.from, toCurrency: to, rateDecimal: f.rateDecimal, effectiveFrom: date }, Date.now()), () => { notifyChanged('rates'); showToast({ tone: 'success', message: 'Rate saved.' }); onClose(); });
  };
  const remove = () => {
    if (!old) return;
    void del.run(() => rates.remove(db, old.id), () => {
      notifyChanged('rates');
      showToast({ tone: 'success', message: 'Rate deleted.', action: { label: 'Undo', onPress: async () => { await rates.set(db, { id: old.id, fromCurrency: old.fromCurrency, toCurrency: old.toCurrency, rateDecimal: old.rateDecimal, effectiveFrom: old.effectiveFrom }, Date.now()); notifyChanged('rates'); } } });
      onClose();
    });
  };
  return (
    <View className="gap-4">
      <PickField label="Currency" value={from === null ? null : `${getCurrency(from).name}, ${from}`} placeholder="Choose the other currency" onPress={() => setPicker('currency')} error={tried && !f.ok ? f.fromError : undefined} />
      <Field label={`1 ${from ?? 'unit'} is how many ${to}?`} value={text} onChangeText={setText} maxLength={RATE_INPUT_MAX} keyboardType="decimal-pad" placeholder="For example 278.5" error={tried && !f.ok ? f.rateError : undefined} />
      <PickField label="From this date" value={formatDate(date, 'long')} placeholder="Choose a date" onPress={() => setPicker('date')} />
      {f.ok ? <AppText accessibilityLiveRegion="polite">{rateSentence(f.from, to, f.rateDecimal)}</AppText> : null}
      <AppText tone="inkMuted">Entries from this date on use this rate, until a newer one starts.</AppText>
      <SaveError error={save.error ?? del.error} />
      <Button label="Save rate" saving={save.saving} disabled={save.locked || del.locked} onPress={submit} />
      {old ? <Button label="Delete this rate" kind="ghost" icon="trash-2" disabled={save.locked || del.locked} onPress={() => setAsking(true)} /> : null}
      <CurrencyPicker open={picker === 'currency'} onClose={() => setPicker(null)} value={from} first={FIRST_CURRENCIES} onSelect={setFrom} />
      <DatePicker open={picker === 'date'} onClose={() => setPicker(null)} title="From which date?" value={date} onSelect={setDate} quick />
      <ConfirmSheet open={asking} title="Delete this rate?" message="Totals that use it will change or show entries as not converted. Entries do not change." confirmLabel="Delete" danger saving={del.saving} onConfirm={remove} onCancel={() => setAsking(false)} />
    </View>
  );
}
export function RatesScreen() {
  const q = usePagedQuery(fetch, TOPICS);
  const [edit, setEdit] = useState<Edit | null>(null);
  const close = useCallback(() => setEdit(null), []);
  return (
    <Screen title="Exchange rates" back scroll={false} footer={<Button label="Add a rate" icon="plus" onPress={() => setEdit({ kind: 'new' })} />}>
      {q.status === 'loading' ? <View className="p-4"><SkeletonList rows={4} /></View> : q.status === 'error' ? <View className="p-4"><ErrorState error={q.error} onRetry={q.refresh} /></View> : (
        <FlashList data={q.rows} keyExtractor={(r) => r.id} contentContainerStyle={{ padding: 16 }} onEndReached={q.loadMore} onEndReachedThreshold={0.5}
          ListEmptyComponent={<EmptyState icon="arrow-left-right" title="No rates yet" message="If you use another currency, add how much it is worth in your main currency. The app never looks up rates by itself." />}
          ListFooterComponent={q.moreError ? <ErrorState compact error={q.moreError} onRetry={q.loadMore} /> : q.loadingMore ? <SkeletonList rows={2} /> : undefined}
          renderItem={({ item: r }) => <ListRow icon="arrow-left-right" title={rateSentence(r.fromCurrency, r.toCurrency, r.rateDecimal)} subtitle={`From ${formatDate(r.effectiveFrom, 'medium')}`} onPress={() => setEdit({ kind: 'old', rate: r })} right={<Icon name="pencil" size={20} tone="inkMuted" />} />} />
      )}
      <BottomSheet open={edit !== null} onClose={close} title={edit?.kind === 'old' ? 'Change rate' : 'Add a rate'} height="tall">{edit ? <RateForm key={edit.kind === 'old' ? edit.rate.id : 'new'} edit={edit} onClose={close} /> : null}</BottomSheet>
    </Screen>
  );
}

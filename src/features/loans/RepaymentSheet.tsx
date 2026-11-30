import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { AmountDisplay, AppText, BottomSheet, Button, Card, Chip, CurrencyPicker, DatePicker, ErrorState, Field, Icon, NumberPad, PersonAvatar, PersonPicker, PickField, readAmount, SaveError, SegmentedControl, Skeleton } from '@/components';
import * as loans from '@/db/queries/loans';
import * as tx from '@/db/queries/transactions';
import { allPages, type SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { makeId } from '@/features/app/ids';
import { useBaseCurrency } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useToday } from '@/features/app/useToday';
import { formatDate, formatRelative } from '@/lib/dates';
import { LIMITS } from '@/lib/limits';
import { formatMoney, minorToDecimal } from '@/lib/money';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { DIRECTION, loanSentence, onlyCurrency, openTotal, repayNotes } from './loanLogic';
import { saveRepayment } from './saveRepayment';
import { useSession } from './useSession';

export interface RepaymentPreset { person?: { id: string; name: string }; direction?: loans.LoanDirection; loanId?: string; currency?: string }
export interface RepaymentSheetProps { open: boolean; onClose: () => void; /** What is already known from the screen. */ preset?: RepaymentPreset }
/** Records money paid back, with an optional link to one loan. */
export function RepaymentSheet(p: RepaymentSheetProps) {
  const session = useSession(p.open);
  return <RepaymentForm key={session} {...p} />;
}
const DIRECTIONS = [{ value: 'given', label: DIRECTION.given.repaidLabel, icon: 'hand-coins' }, { value: 'taken', label: DIRECTION.taken.repaidLabel, icon: 'landmark' }] as const;

function RepaymentForm({ open, onClose, preset }: RepaymentSheetProps) {
  const db = useDb();
  const today = useToday();
  const base = useBaseCurrency();
  const [id] = useState(makeId);
  const [linkId] = useState(makeId);
  const [direction, setDirection] = useState<loans.LoanDirection | null>(preset?.direction ?? null);
  const [person, setPerson] = useState(preset?.person ?? null);
  const [currencyPick, setCurrency] = useState<string | null>(preset?.currency ?? null);
  const [loanPick, setLoan] = useState<string | null>(preset?.loanId ?? null);
  const [amount, setAmount] = useState('');
  const [datePick, setDate] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const [picker, setPicker] = useState<'person' | 'currency' | 'date' | null>(null);
  const { run, saving, error, locked } = useSaveGuard({ once: true });
  const closePicker = useCallback(() => setPicker(null), []);

  const personId = person?.id ?? null;
  const load = useCallback(async (d: SqlDb): Promise<loans.OpenLoan[]> => (personId === null || direction === null ? []
    : allPages((after: loans.LoanCursor | null) => loans.openLoans(d, { personId, direction }, after, 200))), [personId, direction]);
  const q = useQueryState(load, ['transactions']);
  const ready = personId !== null && direction !== null && q.status === 'ready' ? q.data : null;
  const currency = currencyPick ?? (ready ? onlyCurrency(ready) : null);
  const mine = useMemo(() => (ready && currency ? ready.filter((l) => l.currency === currency) : []), [ready, currency]);
  const loan = mine.find((l) => l.id === loanPick) ?? null;
  const parsed = currency ? readAmount(amount, currency) : null;
  const total = currency ? openTotal(mine, currency) : 0;
  const full = loan ? loan.outstandingMinor : total;
  const date = datePick ?? today;
  const notes = parsed?.ok && direction && person && currency && ready
    ? repayNotes({ amountMinor: parsed.minor, currency, direction, personName: person.name, openMinor: total, loanOutstanding: loan?.outstandingMinor ?? null }) : null;

  const save = () => {
    setTried(true);
    if (!direction || !person || !currency || !parsed?.ok || !ready) return;
    const row = { id, type: DIRECTION[direction].repayment, amountMinor: parsed.minor, currency, categoryId: null, personId: person.id, sourceName: null, date, note: note.trim() || null, batchId: null, origin: 'manual' as const, dueDate: null, reminderAt: null };
    void run(() => saveRepayment(db, row, loan ? { id: linkId, loanId: loan.id, outstandingMinor: loan.outstandingMinor } : null, Date.now()), () => {
      notifyChanged('transactions');
      const money = formatMoney(parsed.minor, currency);
      showToast({ tone: 'success', message: direction === 'given' ? `${person.name} paid you back ${money}` : `You paid ${person.name} back ${money}`,
        action: { label: 'Undo', onPress: async () => { await tx.softDelete(db, [id], Date.now()); notifyChanged('transactions'); } } });
      onClose();
    });
  };

  return (
    <>
      <BottomSheet open={open} onClose={onClose} title="Record repayment" height="tall" dismissable={!saving}
        footer={<><SaveError error={error} /><Button testID="repayment-save" label="Save repayment" icon="check" saving={saving} disabled={locked} onPress={save} /></>}>
        <View className="gap-1">
          <AppText weight="medium">Who paid?</AppText>
          <SegmentedControl label="Who paid" options={DIRECTIONS} value={direction} disabled={locked} onChange={(v) => { setDirection(v); setLoan(null); }} />
          {tried && !direction ? <AppText tone="danger">Choose who paid.</AppText> : null}
        </View>
        <PickField label="Person" value={person?.name ?? null} placeholder="Choose a person" icon={person ? <PersonAvatar name={person.name} size={32} /> : undefined} disabled={locked}
          error={tried && !person ? 'Choose a person.' : undefined} onPress={() => setPicker('person')} />
        {person && direction ? (
          q.status === 'error' ? <ErrorState compact title="Loans could not be read" error={q.error} onRetry={q.refresh} />
            : !ready ? <Skeleton height={52} />
              : ready.length === 0 ? <Card tone="warning"><AppText>{direction === 'given' ? `${person.name} owes you nothing right now. Check who paid.` : `You owe ${person.name} nothing right now. Check who paid.`}</AppText></Card>
                : <AppText tone="inkMuted">{mine.length > 0 && currency ? (direction === 'given' ? `${person.name} owes you ${formatMoney(total, currency)}` : `You owe ${person.name} ${formatMoney(total, currency)}`) : 'There are open loans in more than one currency.'}</AppText>
        ) : null}
        <PickField label="Currency" value={currency} placeholder="Choose a currency" disabled={locked} error={tried && !currency ? 'Choose the currency.' : undefined} onPress={() => setPicker('currency')} />
        {currency && direction ? (
          <>
            <AmountDisplay value={amount} currency={currency} tone={DIRECTION[direction].tone} error={tried && parsed && !parsed.ok ? parsed.message : undefined} />
            {full > 0 ? <Chip label={`Full amount, ${formatMoney(full, currency)}`} icon="circle-check" disabled={locked} onPress={() => setAmount(minorToDecimal(full, currency))} /> : null}
            <NumberPad value={amount} onChange={setAmount} currency={currency} disabled={locked} />
          </>
        ) : null}
        {mine.length > 0 ? (
          <View className="gap-2">
            <AppText weight="medium">Which loan does it pay? (optional)</AppText>
            <Chip label="Oldest loan first" selected={loan === null} disabled={locked} onPress={() => setLoan(null)} />
            {mine.map((l) => <Chip key={l.id} label={`${formatDate(l.date, 'medium')}, ${formatMoney(l.outstandingMinor, l.currency)} left${l.note ? `, ${l.note}` : ''}`} selected={loan?.id === l.id} disabled={locked} onPress={() => setLoan(l.id)} />)}
            {loan ? <AppText tone="inkMuted">{loanSentence(loan)} for this loan.</AppText> : null}
          </View>
        ) : null}
        {notes?.effect ? <AppText tone="inkMuted" accessibilityLiveRegion="polite">{notes.effect}</AppText> : null}
        {notes?.warning ? (
          <Card tone="warning"><View className="flex-row items-center gap-2"><Icon name="triangle-alert" tone="warning" /><AppText className="flex-1" accessibilityLiveRegion="polite">{notes.warning}</AppText></View></Card>
        ) : null}
        <PickField label="Date" value={formatRelative(date, today)} placeholder="Choose a date" disabled={locked} onPress={() => setPicker('date')} />
        <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={LIMITS.note} editable={!locked} multiline />
      </BottomSheet>
      <PersonPicker open={picker === 'person'} onClose={closePicker} value={person?.id ?? null} allowNew={false}
        onSelect={(p) => { if (p.kind === 'existing') { setPerson({ id: p.id, name: p.name }); setLoan(null); setCurrency(null); } }} />
      <CurrencyPicker open={picker === 'currency'} onClose={closePicker} value={currency} first={useMemo(() => [base], [base])} onSelect={(c) => { setCurrency(c); setLoan(null); setAmount(''); }} />
      <DatePicker open={picker === 'date'} onClose={closePicker} title="Date of the repayment" value={date} max={today} onSelect={setDate} />
    </>
  );
}

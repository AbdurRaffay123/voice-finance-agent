import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { AmountDisplay, AppText, BottomSheet, Button, Card, CategoryPicker, ConfirmSheet, CurrencyPicker, Icon, NumberPad, PickField, readAmount, SaveError } from '@/components';
import * as budgets from '@/db/queries/budgets';
import { useDb } from '@/features/app/DbProvider';
import { makeId } from '@/features/app/ids';
import { useBaseCurrency } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useSession } from '@/features/loans/useSession';
import { formatMoney, minorToDecimal } from '@/lib/money';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';

export interface BudgetSheetProps { open: boolean; onClose: () => void; /** undefined = add. */ budget?: budgets.BudgetProgress; existing: readonly budgets.BudgetProgress[] }
export function BudgetSheet(p: BudgetSheetProps) {
  const session = useSession(p.open);
  return <BudgetBody key={session} {...p} />;
}
function BudgetBody({ open, onClose, budget, existing }: BudgetSheetProps) {
  const db = useDb();
  const base = useBaseCurrency();
  const [id] = useState(() => budget?.id ?? makeId());
  const [category, setCategory] = useState(budget ? { id: budget.categoryId, name: budget.categoryName } : null);
  const [currency, setCurrency] = useState(budget?.currency ?? base); // the user's own main currency, shown and changeable
  const [amount, setAmount] = useState(budget ? minorToDecimal(budget.amountMinor, budget.currency) : '');
  const [tried, setTried] = useState(false);
  const [picker, setPicker] = useState<'category' | 'currency' | null>(null);
  const [asking, setAsking] = useState(false);
  const closePicker = useCallback(() => setPicker(null), []);
  const first = useMemo(() => [base], [base]);
  const { run, saving, error, locked } = useSaveGuard({ once: true });
  const side = useSaveGuard({ once: true });
  const off = locked || side.locked;
  const parsed = readAmount(amount, currency);
  const replaces = category ? existing.find((b) => b.categoryId === category.id && b.id !== budget?.id) : undefined;
  const taken = budget !== undefined && replaces !== undefined;
  const save = () => {
    setTried(true);
    if (!category || !parsed.ok || taken) return;
    void run(() => budgets.set(db, { id, categoryId: category.id, amountMinor: parsed.minor, currency }, Date.now()), () => {
      notifyChanged('budgets');
      showToast({ tone: 'success', message: `${category.name}: ${formatMoney(parsed.minor, currency)} a month` });
      onClose();
    });
  };
  const remove = () => {
    if (!budget) return;
    void side.run(() => budgets.remove(db, budget.id), () => {
      notifyChanged('budgets');
      setAsking(false);
      onClose();
      showToast({ tone: 'success', message: `Budget for ${budget.categoryName} removed`, action: { label: 'Undo', onPress: async () => {
        await budgets.set(db, { id: budget.id, categoryId: budget.categoryId, amountMinor: budget.amountMinor, currency: budget.currency }, Date.now());
        notifyChanged('budgets');
      } } });
    });
  };
  return (
    <>
      <BottomSheet open={open} onClose={onClose} title={budget ? 'Edit budget' : 'New monthly budget'} height="tall" dismissable={!saving && !side.saving}
        footer={<><SaveError error={error ?? side.error} /><Button testID="budget-save" label="Save budget" icon="check" saving={saving} disabled={off} onPress={save} /></>}>
        <PickField label="Category" value={category?.name ?? null} placeholder="Choose a category" disabled={off} error={tried && !category ? 'Choose a category.' : taken ? `${category?.name} already has a budget. Edit that one.` : undefined} onPress={() => setPicker('category')} />
        {replaces && !taken ? (
          <Card tone="warning"><View className="flex-row items-center gap-2"><Icon name="triangle-alert" tone="warning" />
            <AppText className="flex-1">{`${replaces.categoryName} already has a budget of ${formatMoney(replaces.amountMinor, replaces.currency)}. Saving replaces it.`}</AppText></View></Card>
        ) : null}
        <PickField label="Currency" value={currency} placeholder="Choose a currency" disabled={off} onPress={() => setPicker('currency')} />
        <AppText weight="medium">For one month</AppText>
        <AmountDisplay value={amount} currency={currency} tone="neutral" error={tried && !parsed.ok ? parsed.message : undefined} />
        <NumberPad value={amount} onChange={setAmount} currency={currency} disabled={off} />
        {budget ? <Button label="Remove budget" icon="trash-2" kind="ghost" disabled={off} onPress={() => setAsking(true)} /> : null}
      </BottomSheet>
      <CategoryPicker open={picker === 'category'} onClose={closePicker} kind="expense" value={category?.id ?? null} onSelect={(c) => setCategory({ id: c.id, name: c.name })} />
      <CurrencyPicker open={picker === 'currency'} onClose={closePicker} value={currency} first={first} onSelect={(c) => { if (c !== currency) { setCurrency(c); setAmount(''); } }} />
      {budget ? (
        <ConfirmSheet open={asking} title={`Remove the budget for ${budget.categoryName}?`} message="Your entries stay. Only the monthly limit is removed." confirmLabel="Remove budget" danger saving={side.saving} onConfirm={remove} onCancel={() => setAsking(false)}>
          <SaveError error={side.error} />
        </ConfirmSheet>
      ) : null}
    </>
  );
}

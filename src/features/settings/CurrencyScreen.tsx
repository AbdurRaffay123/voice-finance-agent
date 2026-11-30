import { router } from 'expo-router';
import { useState } from 'react';
import { AppText } from '@/components/AppText';
import { ConfirmSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { CurrencyPicker } from '@/components/Pickers';
import { Screen } from '@/components/Screen';
import { SaveError } from '@/components/States';
import { useBaseCurrency, useSettings } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { getCurrency } from '@/lib/currency';
import { formatMoney } from '@/lib/money';
import { showToast } from '@/store/toast';
import { FIRST_CURRENCIES } from './text';

export function CurrencyScreen() {
  const base = useBaseCurrency();
  const { set } = useSettings();
  const [open, setOpen] = useState(false), [next, setNext] = useState<string | null>(null);
  const save = useSaveGuard({ once: false });
  const c = getCurrency(base), n = next === null ? null : getCurrency(next);
  const apply = () => { if (next !== null) void save.run(() => set('baseCurrency', next), () => { setNext(null); showToast({ tone: 'success', message: `Main currency is now ${getCurrency(next).name}.` }); }); };
  return (
    <Screen title="Main currency" back footer={<Button label="Change main currency" icon="coins" onPress={() => setOpen(true)} />}>
      <Card>
        <AppText size="heading">{c.name}</AppText>
        <AppText tone="inkMuted">{`Amounts look like ${formatMoney(123400, base)}`}</AppText>
      </Card>
      <AppText>Totals are shown in this currency, and new entries use it unless you say another one.</AppText>
      <Card><AppText>Entries in other currencies are added to totals with your own rates.</AppText><Button label="Exchange rates" kind="secondary" icon="arrow-left-right" onPress={() => router.push('/settings/rates')} /></Card>
      <CurrencyPicker open={open} onClose={() => setOpen(false)} title="Choose your main currency" value={base} first={FIRST_CURRENCIES} onSelect={(code) => { save.clearError(); if (code !== base) setNext(code); }} />
      <ConfirmSheet open={n !== null} title={`Change to ${n?.name ?? ''}?`} message={`No saved amount changes: an entry in ${c.name} stays in ${c.name}. Totals will be shown in ${n?.name ?? ''} and need an exchange rate from ${base} to ${next ?? ''}. Until you add one, those entries are listed as not converted.`}
        confirmLabel={`Use ${n?.name ?? ''}`} saving={save.saving} onConfirm={apply} onCancel={() => setNext(null)}><SaveError error={save.error} /></ConfirmSheet>
    </Screen>
  );
}

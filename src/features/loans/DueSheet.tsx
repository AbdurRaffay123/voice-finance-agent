import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AppText, BottomSheet, Button, Card, Chip, DatePicker, describeError, PickField, SaveError } from '@/components';
import type { OpenLoan } from '@/db/queries/loans';
import * as tx from '@/db/queries/transactions';
import { useDb } from '@/features/app/DbProvider';
import { openPhoneSettings } from '@/features/app/phoneSettings';
import { useSettings } from '@/features/app/SettingsProvider';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { useToday } from '@/features/app/useToday';
import { formatDate } from '@/lib/dates';
import { notifyChanged } from '@/store/events';
import { showToast } from '@/store/toast';
import { reminderChoices, reminderMillis, reminderText } from './loanLogic';
import { ensureReminderPermission, syncLoanReminders } from './reminders';
import { useSession } from './useSession';

export interface DueSheetProps { loan: OpenLoan; open: boolean; onClose: () => void }
/** Due date and reminder of one loan. */
export function DueSheet(p: DueSheetProps) {
  const session = useSession(p.open);
  return <DueForm key={session} {...p} />;
}
function DueForm({ loan, open, onClose }: DueSheetProps) {
  const db = useDb();
  const today = useToday();
  const { settings, set } = useSettings();
  const [due, setDue] = useState(loan.dueDate);
  const [at, setAt] = useState(loan.reminderAt);
  const [now] = useState(Date.now);
  const [picker, setPicker] = useState<'due' | 'remind' | null>(null);
  const { run, saving, error, locked } = useSaveGuard({ once: true });
  const closePicker = useCallback(() => setPicker(null), []);
  const choices = due ? reminderChoices(due, now) : [];
  const known = choices.some((c) => c.at === at);
  // A reminder whose time has passed stays as history; only a new or changed one needs the phone's permission.
  const fresh = at !== null && at !== loan.reminderAt && at > now;
  const changed = due !== loan.dueDate || at !== loan.reminderAt;
  const save = () => {
    void run(async () => {
      if (fresh) await ensureReminderPermission();
      if (fresh && settings.loanReminders !== true) await set('loanReminders', true);
      await tx.update(db, loan.id, { dueDate: due, reminderAt: at }, Date.now());
    }, async () => {
      notifyChanged('transactions');
      onClose();
      showToast({ tone: 'success', message: due ? `Due ${formatDate(due, 'medium')} saved` : 'Saved' });
      await syncLoanReminders(db); // if the phone refuses, the save stands and the real reason is shown
    });
  };
  return (
    <>
      <BottomSheet open={open} onClose={onClose} title="Due date and reminder" dismissable={!saving} footer={(
        <>
          <SaveError error={error} />
          {error !== null && describeError(error).code === 'REMINDER_DENIED' ? <Button label="Open phone settings" icon="settings" kind="secondary" onPress={openPhoneSettings} /> : null}
          <Button testID="due-save" label="Save" icon="check" saving={saving} disabled={locked || !changed} onPress={save} />
        </>
      )}>
        <PickField label="Due date" value={due ? formatDate(due, 'long') : null} placeholder="No due date" disabled={locked} onPress={() => setPicker('due')} />
        {due ? <Chip label="Remove the due date" icon="x" disabled={locked} onPress={() => { setDue(null); setAt(null); }} /> : null}
        <View className="gap-2">
          <AppText weight="medium">Reminder</AppText>
          <View className="flex-row flex-wrap gap-2">
            <Chip label="No reminder" selected={at === null} disabled={locked} onPress={() => setAt(null)} />
            {choices.map((c) => <Chip key={c.key} label={c.label} icon="bell" selected={at === c.at} disabled={locked} onPress={() => setAt(c.at)} />)}
            <Chip label={at !== null && !known ? reminderText(at, today) : 'Another day'} icon="calendar" selected={at !== null && !known} disabled={locked} onPress={() => setPicker('remind')} />
          </View>
          {at !== null ? <AppText tone="inkMuted" accessibilityLiveRegion="polite">{at > now ? `You will get a reminder ${reminderText(at, today)}. It does not show names or amounts.` : `This reminder time has passed: ${reminderText(at, today)}.`}</AppText> : null}
        </View>
        {fresh && settings.loanReminders === false ? <Card tone="warning"><AppText>Loan reminders are switched off in Settings. Saving this switches them on for all loans.</AppText></Card> : null}
      </BottomSheet>
      <DatePicker open={picker === 'due'} onClose={closePicker} title="When is it due?" value={due} min={loan.date} onSelect={(d) => { setDue(d); setAt(null); }} />
      <DatePicker open={picker === 'remind'} onClose={closePicker} title="Remind me on" value={null} min={today} onSelect={(d) => {
        const t = reminderMillis(d);
        if (t > Date.now()) setAt(t); else showToast({ tone: 'info', message: 'Reminders come at 9 in the morning, and that time has passed today. Choose a later day.' });
      }} />
    </>
  );
}

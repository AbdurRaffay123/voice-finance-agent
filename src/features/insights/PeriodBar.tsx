import { useState } from 'react';
import { View } from 'react-native';
import { AppText, BottomSheet, Button, Card, DatePicker, Icon, IconButton, ListRow, PickField } from '@/components';
import { formatDate, formatPeriod, type LocalDate, type Period, type Weekday } from '@/lib/dates';
import { FIRST_DAY, LAST_DAY, makePeriod, PERIOD_KINDS, pickCustom, readCustom, type CustomDraft, type PeriodKind } from './period';

export interface PeriodBarProps { kind: PeriodKind; /** null = custom dates not chosen yet. */ title: string | null; canBack: boolean; canForward: boolean; today: LocalDate; weekStart: Weekday; draft: CustomDraft; onKind: (k: PeriodKind) => void; onStep: (n: 1 | -1) => void }
/** Bottom bar, under the thumb: back, period, forward. */
export function PeriodBar({ kind, title, canBack, canForward, today, weekStart, draft, onKind, onStep }: PeriodBarProps) {
  const [open, setOpen] = useState(false);
  const about = (k: PeriodKind): string => {
    const p: Period | null = makePeriod(k, weekStart, draft);
    return p === null ? 'Choose two dates' : formatPeriod(p, today);
  };
  return (
    <>
      <View className="flex-row items-center gap-2">
        <IconButton icon="chevron-left" label="Earlier" showLabel disabled={!canBack} onPress={() => onStep(-1)} testID="insights-back" />
        <View className="flex-1"><Button kind="secondary" icon="calendar" label={title ?? 'Choose dates'} hint="Changes the period" onPress={() => setOpen(true)} testID="insights-period" /></View>
        <IconButton icon="chevron-right" label="Later" showLabel disabled={!canForward} onPress={() => onStep(1)} testID="insights-forward" />
      </View>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="Choose a period">
        <View>
          {PERIOD_KINDS.map((k) => {
            const on = k.kind === kind;
            return (
              <ListRow key={k.kind} title={k.label} subtitle={about(k.kind)} icon="calendar" testID={`period-${k.kind}`} label={`${k.label}, ${about(k.kind)}${on ? ', selected' : ''}`}
                right={on ? <View className="flex-row items-center gap-1"><Icon name="check" tone="primary" /><AppText tone="primary">Selected</AppText></View> : undefined}
                onPress={() => { onKind(k.kind); setOpen(false); }} />
            );
          })}
        </View>
      </BottomSheet>
    </>
  );
}

/** From and To for custom dates. Nothing is chosen for the user. */
export function CustomDates({ draft, onChange }: { draft: CustomDraft; onChange: (d: CustomDraft) => void }) {
  const [side, setSide] = useState<'from' | 'to' | null>(null);
  const state = readCustom(draft);
  const show = (d: LocalDate | null) => (d === null ? null : formatDate(d, 'medium'));
  return (
    <Card>
      <View className="gap-3">
        <PickField label="First day" value={show(draft.from)} placeholder="Choose a date" icon={<Icon name="calendar" tone="inkMuted" />} onPress={() => setSide('from')} testID="custom-from" />
        <PickField label="Last day" value={show(draft.to)} placeholder="Choose a date" icon={<Icon name="calendar" tone="inkMuted" />} onPress={() => setSide('to')} testID="custom-to"
          error={!state.ok && draft.from !== null && draft.to !== null ? state.message : undefined} />
        {!state.ok && (draft.from === null || draft.to === null) ? <AppText tone="inkMuted">{state.message}</AppText> : null}
      </View>
      <DatePicker open={side === 'from'} onClose={() => setSide(null)} title="First day" value={draft.from} min={FIRST_DAY} max={LAST_DAY} quick onSelect={(d) => onChange(pickCustom(draft, 'from', d))} />
      <DatePicker open={side === 'to'} onClose={() => setSide(null)} title="Last day" value={draft.to} min={FIRST_DAY} max={LAST_DAY} quick onSelect={(d) => onChange(pickCustom(draft, 'to', d))} />
    </Card>
  );
}

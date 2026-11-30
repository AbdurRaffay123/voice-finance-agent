import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { haptics } from '@/features/app/haptics';
import { useWeekStart } from '@/features/app/SettingsProvider';
import { useToday } from '@/features/app/useToday';
import { addDays, addMonths, formatDate, type LocalDate } from '@/lib/dates';
import { AppText } from './AppText';
import { BottomSheet } from './BottomSheet';
import { IconButton } from './Button';
import { allowed, monthGrid, weekdayNames } from './calendar';
import { Chip } from './Chip';
import { cls } from './cls';

export interface DatePickerProps { open: boolean; onClose: () => void; title: string; /** null = nothing chosen yet; the calendar opens on today's month. */ value: LocalDate | null; onSelect: (d: LocalDate) => void; min?: LocalDate; max?: LocalDate; /** Today and Yesterday shortcuts. */ quick?: boolean }
function Body({ value, onSelect, onClose, min, max, quick }: Omit<DatePickerProps, 'open' | 'title'>) {
  const today = useToday(), weekStart = useWeekStart();
  const [anchor, setAnchor] = useState<LocalDate>(value ?? today);
  const pick = (d: LocalDate) => { haptics.tap(); onSelect(d); onClose(); };
  const move = (months: number) => { haptics.tap(); try { setAnchor(addMonths(anchor, months)); } catch { /* the calendar ends at years 1 and 9999 */ } };
  const yesterday = addDays(today, -1);
  return (
    <View className="gap-2">
      {quick ? (
        <View className="flex-row flex-wrap gap-2">
          {([['Today', today], ['Yesterday', yesterday]] as const).filter(([, d]) => allowed(d, min, max)).map(([label, d]) => <Chip key={label} label={label} selected={value === d} onPress={() => pick(d)} />)}
        </View>
      ) : null}
      <View className="flex-row items-center justify-between">
        <IconButton icon="chevron-left" label="Previous month" onPress={() => move(-1)} />
        <AppText size="title" accessibilityLiveRegion="polite">{formatDate(anchor, 'month')}</AppText>
        <IconButton icon="chevron-right" label="Next month" onPress={() => move(1)} />
      </View>
      <View className="flex-row" importantForAccessibility="no-hide-descendants">
        {weekdayNames(weekStart).map((n) => <View key={n} className="flex-1 items-center"><AppText size="caption" tone="inkMuted" maxFontSizeMultiplier={1.2}>{n}</AppText></View>)}
      </View>
      {monthGrid(anchor, weekStart).map((week, i) => (
        <View key={i} className="flex-row">
          {week.map((c, j) => {
            if (!c) return <View key={j} className="h-12 flex-1" />;
            const on = c.date === value, off = !allowed(c.date, min, max);
            return (
              <Pressable key={c.date} disabled={off} onPress={() => pick(c.date)} accessibilityRole="button" accessibilityLabel={`${formatDate(c.date, 'long')}${c.date === today ? ', today' : ''}`} accessibilityState={{ selected: on, disabled: off }}
                className={cls('h-12 flex-1 items-center justify-center rounded-md active:bg-surface-alt', on ? 'bg-primary' : c.date === today && 'border-2 border-primary', off && 'opacity-30')}>
                <AppText tone={on ? 'onPrimary' : c.inMonth ? 'ink' : 'inkMuted'} weight={on || c.date === today ? 'bold' : 'regular'} maxFontSizeMultiplier={1.3}>{c.day}</AppText>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
export function DatePicker({ open, title, ...rest }: DatePickerProps) {
  return <BottomSheet open={open} onClose={rest.onClose} title={title}>{open ? <Body {...rest} /> : null}</BottomSheet>;
}

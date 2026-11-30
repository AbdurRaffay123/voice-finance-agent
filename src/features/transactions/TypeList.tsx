import { Pressable, View } from 'react-native';
import { AppText, ENTRY_META, Icon, MONEY_META } from '@/components';
import { haptics } from '@/features/app/haptics';
import type { EntryType } from '@/types/parser';

export const LOAN_TYPES: readonly EntryType[] = ['loan_given', 'loan_taken', 'repayment_in', 'repayment_out'];
/** The six kinds in plain words. Nothing is preselected. */
export function TypeList({ types, value, onSelect }: { types: readonly EntryType[]; value: EntryType | null; onSelect: (t: EntryType) => void }) {
  return (
    <View className="gap-2" accessibilityRole="radiogroup" accessibilityLabel="Kind of entry">
      {types.map((t) => {
        const m = ENTRY_META[t], on = t === value;
        return (
          <Pressable key={t} testID={`type-${t}`} onPress={() => { haptics.tap(); onSelect(t); }} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${m.label}. ${m.description}`}
            className={`min-h-[64px] flex-row items-center gap-3 rounded-md border-2 bg-surface px-4 py-2 active:bg-surface-alt ${on ? 'border-primary' : 'border-line'}`}>
            <Icon name={m.icon} size={28} tone={m.tone === 'neutral' ? 'ink' : m.tone} />
            <View className="flex-1">
              <AppText weight="semibold">{m.label}</AppText>
              <AppText tone="inkMuted">{m.description}</AppText>
            </View>
            {on ? <Icon name="check" tone="primary" /> : MONEY_META[m.tone].icon === null ? null : <Icon name="chevron-right" size={20} tone="inkMuted" />}
          </Pressable>
        );
      })}
    </View>
  );
}

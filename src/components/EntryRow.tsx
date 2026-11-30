import { Pressable, View } from 'react-native';
import type { TxListRow } from '@/db/queries/transactions';
import { haptics } from '@/features/app/haptics';
import { EntryAmount } from './AmountText';
import { AppText } from './AppText';
import { CategoryIcon } from './CategoryIcon';
import { ENTRY_META, entrySentence, entryTitle } from './entryMeta';
import { Icon } from './Icon';

export interface EntryRowProps { row: TxListRow; onPress: (id: string) => void; /** Extra line, e.g. a date where rows are not grouped by day. */ extra?: string; /** Read aloud: what a tap does. */ hint?: string }
/** One entry, the same on Home, Transactions, Search, People and Insights. */
export function EntryRow({ row, onPress, extra, hint = 'Opens this entry' }: EntryRowProps) {
  const m = ENTRY_META[row.type], loan = m.needsPerson;
  const sub = [row.note, extra].filter(Boolean).join(' · ');
  return (
    <Pressable testID={`entry-${row.id}`} onPress={() => { haptics.tap(); onPress(row.id); }} accessibilityRole="button" accessibilityLabel={entrySentence(row)} accessibilityHint={hint}
      className="min-h-[64px] flex-row items-center gap-3 px-4 py-2 active:bg-surface-alt">
      {loan ? (
        <View className={`h-11 w-11 items-center justify-center rounded-full ${m.tone === 'owedToMe' ? 'bg-owed-to-me-soft' : 'bg-i-owe-soft'}`}><Icon name={m.icon} size={22} tone={m.tone === 'owedToMe' ? 'owedToMe' : 'iOwe'} /></View>
      ) : <CategoryIcon icon={row.categoryIcon} color={row.categoryColor} />}
      <View className="flex-1">
        <AppText weight="medium" numberOfLines={1}>{entryTitle(row)}</AppText>
        {sub || row.receiptCount > 0 ? (
          <View className="flex-row items-center gap-1">
            {row.receiptCount > 0 ? <Icon name="paperclip" size={16} tone="inkMuted" /> : null}
            {sub ? <AppText tone="inkMuted" numberOfLines={1} className="shrink">{sub}</AppText> : <AppText tone="inkMuted">Receipt</AppText>}
          </View>
        ) : null}
      </View>
      <View className="max-w-[45%]"><EntryAmount type={row.type} minor={row.amountMinor} currency={row.currency} /></View>
    </Pressable>
  );
}

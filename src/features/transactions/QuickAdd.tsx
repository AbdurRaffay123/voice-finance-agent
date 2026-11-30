import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { AppText, Icon } from '@/components';
import type { UiIconName } from '@/components/iconNames';
import { haptics } from '@/features/app/haptics';
import type { ColorName } from '@/theme/tokens';
import { addEntry } from './nav';

interface Tile { key: string; label: string; spoken: string; icon: UiIconName; tone: ColorName; go: () => void }
const TILES: readonly Tile[] = [
  { key: 'expense', label: 'Spent', spoken: 'Add money you spent', icon: 'arrow-up-right', tone: 'expense', go: () => addEntry('expense') },
  { key: 'income', label: 'Received', spoken: 'Add money you received', icon: 'arrow-down-left', tone: 'income', go: () => addEntry('income') },
  { key: 'other', label: 'Loan', spoken: 'Add a loan or a repayment', icon: 'hand-coins', tone: 'owedToMe', go: () => router.push({ pathname: '/entry/new', params: { group: 'loan' } }) },
  { key: 'receipt', label: 'Receipt', spoken: 'Add a receipt photo', icon: 'camera', tone: 'primary', go: () => router.push('/receipts') },
];
/** Four big buttons within thumb reach, just above the tab bar. */
export function QuickAdd() {
  return (
    <View className="flex-row gap-1">
      {TILES.map((t) => (
        <Pressable key={t.key} testID={`quick-${t.key}`} onPress={() => { haptics.press(); t.go(); }} accessibilityRole="button" accessibilityLabel={t.spoken}
          className="min-h-[64px] flex-1 items-center justify-center gap-1 rounded-md border border-line bg-surface px-0.5 py-2 active:bg-surface-alt">
          <Icon name={t.icon} tone={t.tone} />
          <AppText weight="medium" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.4}>{t.label}</AppText>
        </Pressable>
      ))}
    </View>
  );
}

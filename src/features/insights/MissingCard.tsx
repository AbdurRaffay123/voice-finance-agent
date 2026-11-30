import { router } from 'expo-router';
import { View } from 'react-native';
import { AppText, Button, Card, Icon } from '@/components';
import type { Missing } from './convert';
import { missingLine, missingReason } from './sentences';

/** Amounts that have no exchange rate, in their own currency, next to the totals that leave them out. */
export function MissingCard({ missing, base }: { missing: readonly Missing[]; base: string }) {
  if (missing.length === 0) return null;
  return (
    <Card tone="warning">
      <View className="gap-2">
        <View className="flex-row items-center gap-2"><Icon name="triangle-alert" tone="warning" /><AppText size="title" tone="warning" accessibilityRole="header" className="flex-1">Not in the totals</AppText></View>
        {missing.map((m) => <AppText key={`${m.currency}${m.type}`} weight="medium">{missingLine(m)}</AppText>)}
        <AppText>{missingReason(missing, base)}</AppText>
        <Button kind="secondary" icon="arrow-left-right" label="Add an exchange rate" onPress={() => router.push('/settings/rates')} />
      </View>
    </Card>
  );
}

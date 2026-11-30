import { View } from 'react-native';
import { AmountText, AppText } from '@/components';
import { formatMoney } from '@/lib/money';
import type { MoneyTone, TypeName } from '@/theme/tokens';
import { sumSentence, type MoneySum } from './totals';

/** A total in the main currency. Money without an exchange rate is listed below it, in its own currency. */
export function SumText({ sum, base, tone, size, showIcon = false }: { sum: MoneySum; base: string; tone: MoneyTone; size: TypeName; showIcon?: boolean }) {
  return (
    <View accessible accessibilityLabel={sumSentence(sum, base)} className="gap-1">
      {sum.has || sum.missing.length === 0 ? <AmountText minor={sum.minor} currency={base} tone={tone} size={size} approx={sum.approx} showIcon={showIcon} /> : null}
      {sum.missing.map((m) => <AppText key={m.currency} tone="inkMuted">{`${sum.has ? 'plus ' : ''}${formatMoney(m.minor, m.currency)} not converted`}</AppText>)}
    </View>
  );
}

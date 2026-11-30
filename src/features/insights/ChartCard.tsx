import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { AppText, Button, Card, Icon, SectionHeader } from '@/components';

export interface ChartCardProps {
  title: string; subtitle?: string; /** One plain sentence under the chart. */ sentence: string;
  /** Every value as text, one row each, behind "Show the numbers". */ numbers?: readonly string[]; children?: ReactNode;
}
/** The same frame for every chart: title, chart, one sentence, and the numbers as text. */
export function ChartCard({ title, subtitle, sentence, numbers, children }: ChartCardProps) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <SectionHeader title={title} />
      {subtitle ? <AppText tone="inkMuted" className="pb-2">{subtitle}</AppText> : null}
      <View className="gap-3">
        {children}
        <View className="flex-row gap-2">
          <Icon name="info" size={20} tone="primary" />
          <AppText weight="medium" className="flex-1">{sentence}</AppText>
        </View>
        {numbers && numbers.length > 0 ? (
          <View>
            <Button kind="ghost" icon={open ? 'chevron-up' : 'chevron-down'} label={open ? 'Hide the numbers' : 'Show the numbers'} hint={title} onPress={() => setOpen(!open)} />
            {open ? <View className="gap-2 pt-2">{numbers.map((n, i) => <AppText key={i}>{n}</AppText>)}</View> : null}
          </View>
        ) : null}
      </View>
    </Card>
  );
}

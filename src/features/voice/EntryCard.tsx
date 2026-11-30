import { View } from 'react-native';
import { AppText, Button, Card, Chip, ENTRY_META, EntryAmount, Icon, IconButton } from '@/components';
import { formatDate, formatRelative } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { CategoryRef } from '@/types/parser';
import type { Repeat } from './flow';
import { MISSING_TEXT, type Field, type Lesson, type Shown } from './review';

export interface CardActions {
  edit: (id: string, field: Field) => void; accept: (id: string) => void; remove: (id: string) => void; photos: (id: string) => void;
  confirmPerson: (name: string) => void; keepBoth: (id: string) => void; forget: (id: string, term: string) => void;
}
export interface EntryCardProps { shown: Shown; category: CategoryRef | undefined; today: string; heard: string | null; repeat: Repeat | 'inner' | null; taught: readonly Lesson[]; photoCount: number; on: CardActions }
const FIELD_NAME: Record<Field, string> = { type: 'Kind', amountMinor: 'Amount', currency: 'Currency', categoryId: 'Category', person: 'Person', date: 'Date', note: 'Note', sourceName: 'From' };

function Line({ text, tone }: { text: string; tone: 'danger' | 'warning' }) {
  return <View className="flex-row items-center gap-2"><Icon name={tone === 'danger' ? 'circle-alert' : 'triangle-alert'} size={20} tone={tone} /><AppText tone={tone} weight="medium" className="shrink">{text}</AppText></View>;
}

/** One entry of the review sheet. Every value is a button that opens its picker. */
export function EntryCard({ shown, category, today, heard, repeat, taught, photoCount, on }: EntryCardProps) {
  const { card, resolved: { values: v, missing, unsure, personName }, state } = shown, id = card.id;
  const meta = v.type === null ? null : ENTRY_META[v.type], waiting = missing.includes('confirmPerson');
  const amber = (Object.keys(unsure) as Field[]).filter((f) => !(f === 'person' && waiting));
  const edit = (f: Field) => () => on.edit(id, f);
  return (
    <Card tone={state === 'ready' ? 'plain' : 'warning'} className="gap-3" testID={`review-card-${id}`}>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Chip label={meta?.label ?? 'Choose the kind'} icon={meta?.icon ?? 'circle-help'} unsure={v.type === null || unsure.type !== undefined} onPress={edit('type')} testID={`review-type-${id}`} />
        {v.amountMinor === null ? <Chip label="Add the amount" unsure onPress={edit('amountMinor')} testID={`review-amount-${id}`} /> : (
          <Card onPress={edit('amountMinor')} tone={unsure.amountMinor ? 'warning' : 'plain'} className="min-h-target max-w-full justify-center py-2" testID={`review-amount-${id}`}
            label={`Amount ${formatMoney(v.amountMinor, v.currency)}${unsure.amountMinor ? ', please check this' : ''}. Tap to change`}>
            {v.type === null ? <AppText size="heading">{formatMoney(v.amountMinor, v.currency)}</AppText> : <EntryAmount type={v.type} minor={v.amountMinor} currency={v.currency} size="heading" showIcon />}
          </Card>
        )}
      </View>
      <View className="flex-row flex-wrap gap-2">
        {meta?.categoryKind ? <Chip label={category?.name ?? 'No category'} icon="tag" unsure={unsure.categoryId !== undefined} onPress={edit('categoryId')} testID={`review-category-${id}`} /> : null}
        {meta?.needsPerson ? <Chip label={personName ?? 'Choose the person'} icon="user" unsure={unsure.person !== undefined || missing.includes('person') || waiting} onPress={edit('person')} testID={`review-person-${id}`} /> : null}
        <Chip label={formatRelative(v.date, today)} icon="calendar" unsure={unsure.date !== undefined} onPress={edit('date')} />
        <Chip label={v.currency} icon="coins" unsure={unsure.currency !== undefined} onPress={edit('currency')} />
        {v.type === 'income' ? <Chip label={v.sourceName ? `From ${v.sourceName}` : 'Add from whom'} icon="briefcase" onPress={edit('sourceName')} /> : null}
        <Chip label={v.note === null ? 'Add a note' : v.note.length > 60 ? `${v.note.slice(0, 60)}…` : v.note} icon="pencil" unsure={unsure.note !== undefined} onPress={edit('note')} />
      </View>

      {missing.filter((m) => m !== 'confirmPerson').map((m) => <Line key={m} tone="danger" text={MISSING_TEXT[m]} />)}
      {amber.map((f) => <Line key={f} tone="warning" text={`${FIELD_NAME[f]}: ${unsure[f]}`} />)}
      {card.stray ? <Line tone="warning" text="These words are no longer in the text. Delete this entry if you do not need it." /> : null}

      {waiting && personName !== null ? (
        <View className="gap-2">
          <AppText weight="semibold">{`Is ${personName} a new person?`}</AppText>
          <Button label={`Yes, add ${personName}`} icon="user-plus" onPress={() => on.confirmPerson(personName)} testID={`review-new-person-${id}`} />
          <Button label="No, choose someone else" icon="users" kind="secondary" onPress={edit('person')} />
        </View>
      ) : null}
      {repeat !== null ? (
        <View className="gap-2">
          <Line tone="warning" text={repeat === 'inner' ? 'You said the same thing twice in this recording.'
            : `You already saved ${formatMoney(repeat.amountMinor, repeat.currency)}${category ? ` for ${category.name}` : ''} on ${formatDate(repeat.date, 'short')}. Is this the same one?`} />
          <View className="flex-row flex-wrap gap-2">
            <Chip label="Same, delete this" icon="trash-2" onPress={() => on.remove(id)} />
            <Chip label="Different, keep both" icon="check" onPress={() => on.keepBoth(id)} testID={`review-keep-${id}`} />
          </View>
        </View>
      ) : null}
      {taught.map((l) => {
        const off = card.forget.includes(l.term);
        return (
          <View key={`${l.kind}:${l.term}`} className="flex-row flex-wrap items-center gap-2">
            <AppText tone="inkMuted" className="shrink">{off ? `I will not remember “${l.term}”.` : `I will remember: “${l.term}” means ${l.targetName}.`}</AppText>
            <Chip label={off ? 'Remember it' : 'Do not remember'} icon={off ? 'book-open' : 'x'} onPress={() => on.forget(id, l.term)} />
          </View>
        );
      })}
      {heard !== null ? <AppText tone="inkMuted" numberOfLines={3}>{`You said: “${heard}”`}</AppText> : null}

      <View className="flex-row justify-between">
        {amber.length > 0 && missing.length === 0 ? <IconButton icon="check" label="Looks right" showLabel tone="primary" onPress={() => on.accept(id)} testID={`review-accept-${id}`} /> : <View />}
        <View className="flex-row gap-2">
          <IconButton icon="camera" label={photoCount === 0 ? 'Photos' : `Photos (${photoCount})`} showLabel onPress={() => on.photos(id)} testID={`review-photos-${id}`} />
          <IconButton icon="trash-2" label="Delete" showLabel tone="danger" onPress={() => on.remove(id)} testID={`review-delete-${id}`} />
        </View>
      </View>
    </Card>
  );
}

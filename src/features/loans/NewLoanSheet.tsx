import { router } from 'expo-router';
import { BottomSheet, ENTRY_META, ListRow } from '@/components';

/** Which way the money went is asked, never guessed. Then the normal entry screen opens. */
export function NewLoanSheet({ open, onClose, personId }: { open: boolean; onClose: () => void; personId?: string }) {
  const go = (type: 'loan_given' | 'loan_taken') => { onClose(); router.push({ pathname: '/entry/new', params: personId ? { type, personId } : { type } }); };
  return (
    <BottomSheet open={open} onClose={onClose} title="New loan" scroll={false}>
      {(['loan_given', 'loan_taken'] as const).map((t) => <ListRow key={t} testID={`new-${t}`} icon={ENTRY_META[t].icon} title={t === 'loan_given' ? 'I lent money' : 'I borrowed money'} subtitle={ENTRY_META[t].description} onPress={() => go(t)} />)}
    </BottomSheet>
  );
}

import { useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, Chip, Field } from '@/components';
import { addTags, removeTag, type TagLimits } from './tags';

export interface TagEditorProps extends TagLimits {
  label: string; help: string; placeholder: string; value: readonly string[]; onChange: (v: string[]) => void;
  /** Text typed but not added yet; the form must not lose it silently. */ draft: string; onDraft: (t: string) => void;
  disabled?: boolean; /** Amber note, e.g. a word another category uses. */ unsure?: string; warnTags?: ReadonlySet<string>; testID?: string;
}
/** Words as chips; tap one to remove it. */
export function TagEditor({ label, help, placeholder, value, onChange, draft, onDraft, disabled = false, unsure, warnTags, testID, ...limits }: TagEditorProps) {
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    if (draft.trim() === '') return;
    const r = addTags(value, draft, limits);
    setError(r.error);
    if (r.error === null) { onChange(r.list); onDraft(''); }
  };
  return (
    <View className="gap-2">
      <Field label={label} help={help} placeholder={placeholder} value={draft} onChangeText={(t) => { setError(null); onDraft(t); }} maxLength={limits.each} error={error ?? undefined} unsure={error ? undefined : unsure}
        autoCapitalize={limits.lower ? 'none' : 'words'} autoCorrect={false} returnKeyType="done" onSubmitEditing={add} editable={!disabled} testID={testID} />
      {draft.trim() !== '' ? <Button label={`Add ${draft.trim()}`} icon="plus" kind="secondary" disabled={disabled} onPress={add} /> : null}
      {value.length > 0 ? (
        <>
          <View className="flex-row flex-wrap gap-2">{value.map((t) => <Chip key={t} label={t} icon="x" unsure={warnTags?.has(t)} disabled={disabled} onPress={() => { setError(null); onChange(removeTag(value, t)); }} />)}</View>
          <AppText tone="inkMuted">Tap a word to remove it.</AppText>
        </>
      ) : null}
    </View>
  );
}

import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { AppText, Icon } from '@/components';
import { haptics } from '@/features/app/haptics';
import { safeUri } from './files';

/** Fills its box. Says so when the file cannot be opened. */
export function PhotoPreview({ path, small = false }: { path: string; /** Too small for words. */ small?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null); // the path, because lists reuse this view for another photo
  const uri = safeUri(path);
  return uri && failed !== path ? <Image source={{ uri }} resizeMode="cover" style={{ flex: 1 }} onError={() => setFailed(path)} accessibilityIgnoresInvertColors />
    : <View className="flex-1 items-center justify-center gap-1 p-1"><Icon name="image-off" tone="inkMuted" />{small ? null : <AppText tone="inkMuted" numberOfLines={2} maxFontSizeMultiplier={1.2} className="text-center">Cannot open</AppText>}</View>;
}
export interface ThumbProps { path: string; label: string; onPress: () => void; onLongPress?: () => void; /** undefined = not in selection mode. */ selected?: boolean; testID?: string }
/** Square preview that fills its box. */
export function Thumb({ path, label, onPress, onLongPress, selected, testID }: ThumbProps) {
  return (
    <Pressable testID={testID} onPress={() => { haptics.tap(); onPress(); }} onLongPress={onLongPress} accessibilityRole={selected === undefined ? 'imagebutton' : 'checkbox'} accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { checked: selected }}
      className={`aspect-square w-full overflow-hidden rounded-md border-2 bg-surface-alt active:opacity-80 ${selected ? 'border-primary' : 'border-line'}`}>
      <PhotoPreview path={path} />
      {selected === undefined ? null : (
        <View className={`absolute right-1 top-1 h-8 w-8 items-center justify-center rounded-full border-2 ${selected ? 'border-primary bg-primary' : 'border-line-strong bg-surface'}`}>
          {selected ? <Icon name="check" size={20} tone="onPrimary" /> : null}
        </View>
      )}
    </Pressable>
  );
}

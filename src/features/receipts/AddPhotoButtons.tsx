import { View } from 'react-native';
import { Button, describeError, ErrorState } from '@/components';
import { openPhoneSettings } from '@/features/app/phoneSettings';
import type { PhotoSource } from './capture';
import { useAddPhotos } from './useAddPhotos';
import type { AddOutcome } from './paths';

/** Take photos, gallery, files. add must be stable (useCallback). */
export function AddPhotoButtons({ add, disabled = false, primary = false }: { add: (source: PhotoSource) => Promise<AddOutcome>; disabled?: boolean; /** true on a screen where this is the main action. */ primary?: boolean }) {
  const { start, working, error, clearError } = useAddPhotos(add);
  const off = disabled || working !== null;
  return (
    <View className="gap-2">
      {error !== null ? (
        <ErrorState compact title="Photos not added" error={error} onRetry={clearError}>
          {describeError(error).code === 'CAMERA_DENIED' ? <Button label="Open phone settings" icon="settings" kind="secondary" onPress={openPhoneSettings} /> : null}
        </ErrorState>
      ) : null}
      <Button testID="photos-camera" label="Take photos" icon="camera" kind={primary ? 'primary' : 'secondary'} saving={working === 'camera'} disabled={off} onPress={() => { void start('camera'); }}
        hint="The camera opens again after each photo. Press Back when you are done." />
      <View className="flex-row gap-2">
        <View className="flex-1"><Button testID="photos-gallery" label="Gallery" icon="images" kind="secondary" saving={working === 'gallery'} disabled={off} onPress={() => { void start('gallery'); }} /></View>
        <View className="flex-1"><Button testID="photos-files" label="Files" icon="file-text" kind="secondary" saving={working === 'files'} disabled={off} onPress={() => { void start('files'); }} /></View>
      </View>
    </View>
  );
}

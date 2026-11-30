import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Image, Keyboard, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { AppText, IconButton } from '@/components';
import { useTheme } from '@/theme/useTheme';
import { safeUri } from './files';
import { clamp, clampOffset, fitSize, swipeStep, ZOOM_DOUBLE_TAP, ZOOM_MAX, ZOOM_SOFT_MIN, zoomOffset } from './zoom';

export interface ViewerPhoto { id: string; filePath: string }

function ZoomPhoto({ uri, label, onStep }: { uri: string; label: string; onStep: (step: -1 | 1) => void }) {
  const still = useReducedMotion();
  const [image, setImage] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const boxW = useSharedValue(0), boxH = useSharedValue(0), imgW = useSharedValue(0), imgH = useSharedValue(0);
  const scale = useSharedValue(1), x = useSharedValue(0), y = useSharedValue(0);
  const startScale = useSharedValue(1), startX = useSharedValue(0), startY = useSharedValue(0), focalX = useSharedValue(0), focalY = useSharedValue(0);

  const settle = (to: number, toX: number, toY: number) => {
    'worklet';
    const s = clamp(to, 1, ZOOM_MAX), fit = fitSize(imgW.get(), imgH.get(), boxW.get(), boxH.get());
    const move = (v: number) => (still ? v : withTiming(v, { duration: 180 }));
    scale.set(move(s));
    x.set(move(s === 1 ? 0 : clampOffset(toX, fit.w, boxW.get(), s)));
    y.set(move(s === 1 ? 0 : clampOffset(toY, fit.h, boxH.get(), s)));
  };
  const pinch = usePinchGesture({
    onActivate: (e) => {
      'worklet';
      startScale.set(scale.get()); startX.set(x.get()); startY.set(y.get());
      focalX.set(e.focalX - boxW.get() / 2); focalY.set(e.focalY - boxH.get() / 2);
    },
    onUpdate: (e) => {
      'worklet';
      const s = clamp(startScale.get() * e.scale, ZOOM_SOFT_MIN, ZOOM_MAX * 1.2);
      scale.set(s);
      x.set(zoomOffset(startX.get(), focalX.get(), startScale.get(), s));
      y.set(zoomOffset(startY.get(), focalY.get(), startScale.get(), s));
    },
    onDeactivate: () => {
      'worklet';
      settle(scale.get(), x.get(), y.get());
    },
  });
  const panX = useSharedValue(0), panY = useSharedValue(0);
  const pan = usePanGesture({
    maxPointers: 1, minDistance: 8,
    onActivate: () => {
      'worklet';
      panX.set(x.get()); panY.set(y.get());
    },
    onUpdate: (e) => {
      'worklet';
      if (scale.get() <= 1) { x.set(e.translationX); return; }
      const fit = fitSize(imgW.get(), imgH.get(), boxW.get(), boxH.get());
      x.set(clampOffset(panX.get() + e.translationX, fit.w, boxW.get(), scale.get()));
      y.set(clampOffset(panY.get() + e.translationY, fit.h, boxH.get(), scale.get()));
    },
    onDeactivate: (e) => {
      'worklet';
      if (scale.get() > 1) return;
      const step = swipeStep(e.translationX, e.velocityX, boxW.get());
      settle(1, 0, 0);
      if (step !== 0) scheduleOnRN(onStep, step);
    },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2, maxDuration: 300,
    onActivate: (e) => {
      'worklet';
      if (scale.get() > 1) { settle(1, 0, 0); return; }
      const fx = e.x - boxW.get() / 2, fy = e.y - boxH.get() / 2;
      settle(ZOOM_DOUBLE_TAP, zoomOffset(0, fx, 1, ZOOM_DOUBLE_TAP), zoomOffset(0, fy, 1, ZOOM_DOUBLE_TAP));
    },
  });
  const gesture = useSimultaneousGestures(pinch, pan, doubleTap);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));
  const onLayout = (e: LayoutChangeEvent) => { boxW.set(e.nativeEvent.layout.width); boxH.set(e.nativeEvent.layout.height); };
  const zoomTo = (f: number) => settle(clamp(scale.get() * f, 1, ZOOM_MAX), x.get() * f, y.get() * f);

  return (
    <>
      <GestureDetector gesture={gesture}>
        <View style={{ flex: 1, overflow: 'hidden' }} onLayout={onLayout} collapsable={false} accessible accessibilityRole="image" accessibilityLabel={label}>
          <Animated.View style={[{ flex: 1 }, style]}>
            <Image source={{ uri }} resizeMode="contain" resizeMethod="scale" style={{ flex: 1 }} accessibilityIgnoresInvertColors
              onLoad={(e) => { const { width, height } = e.nativeEvent.source; imgW.set(width); imgH.set(height); setImage({ w: width, h: height }); }} onError={() => setFailed(true)} />
          </Animated.View>
          {failed ? <View className="absolute inset-0 items-center justify-center p-6"><AppText className="text-center">[PHOTO_MISSING] This photo file cannot be opened. It may be missing from this phone. You can delete it, or restore a backup that has it.</AppText></View> : null}
        </View>
      </GestureDetector>
      {image && !failed ? (
        <View className="flex-row justify-center gap-4">
          <IconButton icon="minus" label="Zoom out" showLabel onPress={() => zoomTo(1 / 1.6)} />
          <IconButton icon="plus" label="Zoom in" showLabel onPress={() => zoomTo(1.6)} />
        </View>
      ) : null}
    </>
  );
}

export interface PhotoViewerProps {
  photos: readonly ViewerPhoto[];
  /** Photo to show; null = closed. */ openId: string | null;
  onChange: (id: string) => void; onClose: () => void;
  /** Buttons for the photo on screen, e.g. Delete or Link. Closes by itself when the last photo goes away. */ actions?: (photo: ViewerPhoto) => ReactNode;
}
/** Full screen, inside the app lock (a system modal would sit above it). */
export function PhotoViewer({ photos, openId, onChange, onClose, actions }: PhotoViewerProps) {
  const ref = useRef<BottomSheetModal>(null);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const at = photos.findIndex((p) => p.id === openId), photo = at < 0 ? null : photos[at]!;
  const open = photo !== null;
  const shown = useRef(false), own = useRef(false);
  useEffect(() => {
    if (open && !shown.current) { Keyboard.dismiss(); shown.current = true; own.current = false; ref.current?.present(); }
    if (!open && shown.current) { own.current = true; ref.current?.dismiss(); }
  }, [open]);
  useEffect(() => { if (openId !== null && !open) onClose(); }, [openId, open, onClose]); // the shown photo was removed
  const onDismiss = useCallback(() => { const mine = own.current; shown.current = false; own.current = false; if (!mine) onClose(); }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [open, onClose]);
  const step = (d: -1 | 1) => { const next = photos[at + d]; if (next) onChange(next.id); };
  const uri = photo && safeUri(photo.filePath);
  return (
    <BottomSheetModal ref={ref} onDismiss={onDismiss} snapPoints={['100%']} enableDynamicSizing={false} stackBehavior="push" enablePanDownToClose={false} enableContentPanningGesture={false}
      enableHandlePanningGesture={false} handleComponent={null} animateOnMount={!still} accessible={false} backgroundStyle={{ backgroundColor: colors.bg, borderRadius: 0 }}>
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 8) }}>
        {photo ? (
          <>
            {uri ? <ZoomPhoto key={photo.id} uri={uri} label={`Receipt photo ${at + 1} of ${photos.length}`} onStep={step} />
              : <View className="flex-1 items-center justify-center p-6"><AppText className="text-center">[RECEIPT_PATH] This photo has a path the app does not accept.</AppText></View>}
            {photos.length > 1 ? (
              <View className="flex-row items-center justify-between px-4">
                <IconButton icon="chevron-left" label="Previous" showLabel disabled={at === 0} onPress={() => step(-1)} />
                <AppText accessibilityLiveRegion="polite">{`${at + 1} of ${photos.length}`}</AppText>
                <IconButton icon="chevron-right" label="Next" showLabel disabled={at === photos.length - 1} onPress={() => step(1)} />
              </View>
            ) : null}
            <View className="flex-row flex-wrap items-center justify-around gap-2 border-t border-line px-4 pt-2">
              {actions?.(photo)}
              <IconButton icon="x" label="Close" showLabel onPress={onClose} />
            </View>
          </>
        ) : null}
      </View>
    </BottomSheetModal>
  );
}

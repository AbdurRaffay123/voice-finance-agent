import { BottomSheetBackdrop, BottomSheetModal, BottomSheetScrollView, BottomSheetView, type BottomSheetBackdropProps } from '@gorhom/bottom-sheet';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, Keyboard, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/useTheme';
import { AppText } from './AppText';
import { Button, IconButton } from './Button';

export interface BottomSheetProps {
  open: boolean; onClose: () => void; title: string;
  /** auto: as tall as its content. tall: 90% of the screen, for lists and search. */ height?: 'auto' | 'tall';
  /** false when the child scrolls by itself (BottomSheetFlatList). */ scroll?: boolean;
  /** false while a save runs: no swipe, backdrop, Close or Back. */ dismissable?: boolean;
  /** Primary action, last in the sheet. */ footer?: ReactNode; children: ReactNode;
}
/**
 * Declarative sheet: set open. Content renders in a portal, so React context made inside a screen (such as FormProvider) is NOT
 * available in it; app providers are. Pass values as props.
 */
export function BottomSheet({ open, onClose, title, height = 'auto', scroll = true, dismissable = true, footer, children }: BottomSheetProps) {
  const ref = useRef<BottomSheetModal>(null);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const screenH = useWindowDimensions().height;
  const shown = useRef(false), closing = useRef(false), wanted = useRef(open);
  useEffect(() => {
    wanted.current = open;
    if (open && !shown.current) { Keyboard.dismiss(); shown.current = true; closing.current = false; ref.current?.present(); }
    if (!open && shown.current) { closing.current = true; ref.current?.dismiss(); }
  }, [open]);
  const onDismiss = useCallback(() => {
    const own = closing.current;
    shown.current = false;
    closing.current = false;
    if (!own) onClose(); // swiped or tapped away
    else if (wanted.current) { shown.current = true; ref.current?.present(); } // opened again while it was still closing
  }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (dismissable) onClose(); return true; });
    return () => sub.remove();
  }, [open, dismissable, onClose]);
  const backdrop = useCallback((p: BottomSheetBackdropProps) => (
    <BottomSheetBackdrop {...p} appearsOnIndex={0} disappearsOnIndex={-1} pressBehavior={dismissable ? 'close' : 'none'} accessibilityLabel="Close" />
  ), [dismissable]);

  const head = (
    <View className="flex-row items-center gap-2 pl-4 pr-2">
      <AppText size="title" accessibilityRole="header" className="flex-1">{title}</AppText>
      <IconButton icon="x" label="Close" onPress={onClose} disabled={!dismissable} />
    </View>
  );
  const foot = <View style={{ paddingBottom: Math.max(insets.bottom, 16) }}>{footer ? <View className="gap-2 px-4 pt-3">{footer}</View> : null}</View>;
  // Never toggle enableContentPanningGesture: gorhom swaps its wrapper, which remounts the content and loses the form during a save.
  const common = {
    ref, onDismiss, backdropComponent: backdrop, enablePanDownToClose: dismissable, topInset: insets.top,
    keyboardBehavior: 'interactive' as const, keyboardBlurBehavior: 'restore' as const, animateOnMount: !still, accessible: false,
    backgroundStyle: { backgroundColor: colors.bg }, handleIndicatorStyle: { backgroundColor: colors.lineStrong, width: 44 },
  };
  if (height === 'tall') {
    return (
      <BottomSheetModal {...common} snapPoints={['90%']} enableDynamicSizing={false}>
        <View style={{ flex: 1 }}>
          {head}
          {scroll ? <BottomSheetScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">{children}</BottomSheetScrollView> : <View style={{ flex: 1 }}>{children}</View>}
          {foot}
        </View>
      </BottomSheetModal>
    );
  }
  return (
    <BottomSheetModal {...common} enableDynamicSizing maxDynamicContentSize={Math.round(screenH * 0.9)}>
      {scroll ? (
        <BottomSheetScrollView keyboardShouldPersistTaps="handled">{head}<View className="gap-4 px-4 pt-2">{children}</View>{foot}</BottomSheetScrollView>
      ) : <BottomSheetView>{head}<View className="gap-4 px-4 pt-2">{children}</View>{foot}</BottomSheetView>}
    </BottomSheetModal>
  );
}

export interface ConfirmSheetProps { open: boolean; title: string; /** What will happen, and whether it can be undone. */ message: string; confirmLabel: string; cancelLabel?: string; danger?: boolean; /** From useSaveGuard: the sheet stays until the write ends. */ saving?: boolean; onConfirm: () => void; onCancel: () => void; children?: ReactNode }
export function ConfirmSheet({ open, title, message, confirmLabel, cancelLabel = 'Cancel', danger = false, saving = false, onConfirm, onCancel, children }: ConfirmSheetProps) {
  return (
    <BottomSheet open={open} onClose={onCancel} title={title} dismissable={!saving} scroll={false}
      footer={<><Button label={confirmLabel} kind={danger ? 'danger' : 'primary'} saving={saving} onPress={onConfirm} /><Button label={cancelLabel} kind="secondary" disabled={saving} onPress={onCancel} /></>}>
      <AppText>{message}</AppText>
      {children}
    </BottomSheet>
  );
}

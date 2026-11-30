import * as H from 'expo-haptics';

let enabled = true;
export const setHapticsEnabled = (on: boolean): void => { enabled = on; };
// A phone without a vibration motor must never turn a tap or a save into an error.
const play = (fn: () => Promise<void>) => { if (enabled) void fn().catch(() => undefined); };
export const haptics = {
  tap: () => play(() => H.selectionAsync()),
  press: () => play(() => H.impactAsync(H.ImpactFeedbackStyle.Light)),
  /** Recording start and stop. */
  strong: () => play(() => H.impactAsync(H.ImpactFeedbackStyle.Medium)),
  success: () => play(() => H.notificationAsync(H.NotificationFeedbackType.Success)),
  warning: () => play(() => H.notificationAsync(H.NotificationFeedbackType.Warning)),
  error: () => play(() => H.notificationAsync(H.NotificationFeedbackType.Error)),
};

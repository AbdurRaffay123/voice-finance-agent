export const ZOOM_MAX = 6;
export const ZOOM_DOUBLE_TAP = 2.5;
/** Pulling past these limits feels soft, then springs back. */
export const ZOOM_SOFT_MIN = 0.8;

/** Size of an image shown whole inside a box. */
export function fitSize(imageW: number, imageH: number, boxW: number, boxH: number): { w: number; h: number } {
  'worklet';
  if (imageW <= 0 || imageH <= 0 || boxW <= 0 || boxH <= 0) return { w: boxW, h: boxH };
  const s = Math.min(boxW / imageW, boxH / imageH);
  return { w: imageW * s, h: imageH * s };
}
export function clamp(v: number, min: number, max: number): number {
  'worklet';
  return Math.min(max, Math.max(min, v));
}
/** Keeps the zoomed image over the box: no move while it is smaller than the box on that axis. */
export function clampOffset(offset: number, shown: number, box: number, scale: number): number {
  'worklet';
  const max = Math.max(0, (shown * scale - box) / 2);
  return clamp(offset, -max, max);
}
/** New offset so the point under the fingers (measured from the box centre) stays put while the scale changes. */
export function zoomOffset(offset: number, focal: number, fromScale: number, toScale: number): number {
  'worklet';
  return fromScale <= 0 ? offset : focal - ((focal - offset) * toScale) / fromScale;
}
/** A sideways swipe on an unzoomed photo: -1 previous, 1 next, 0 stay. */
export function swipeStep(translationX: number, velocityX: number, width: number): -1 | 0 | 1 {
  'worklet';
  const far = Math.abs(translationX) > width * 0.25, fast = Math.abs(velocityX) > 700 && Math.abs(translationX) > 30;
  return far || fast ? (translationX < 0 ? 1 : -1) : 0;
}

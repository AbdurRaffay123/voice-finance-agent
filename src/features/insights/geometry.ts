/** Pure touch and layout math for the charts. Angles match Skia: 0 is right, clockwise; the donut starts at the top. */
export const DONUT_START = -90;
/** Segment under a tap on a square donut of `size`; null in the hole, outside, or when everything is zero. */
export function segmentAt(x: number, y: number, size: number, innerRatio: number, values: readonly number[]): number | null {
  const r = size / 2, dx = x - r, dy = y - r, dist = Math.hypot(dx, dy), total = values.reduce((a, b) => a + b, 0);
  if (dist > r || dist < r * innerRatio || total <= 0) return null;
  const angle = (((Math.atan2(dy, dx) * 180) / Math.PI - DONUT_START) % 360 + 360) % 360;
  let end = 0;
  for (const [i, v] of values.entries()) {
    end += (v / total) * 360;
    if (angle < end) return i;
  }
  return values.length - 1;
}
/** Column under a tap; taps past the edges take the nearest one. */
export function columnAt(x: number, width: number, count: number): number | null {
  if (count <= 0 || width <= 0) return null;
  return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}
/** Show every n-th axis label so each has at least `minWidth`. */
export function labelStep(width: number, count: number, minWidth: number): number {
  if (count <= 0 || width <= 0) return 1;
  return Math.max(1, Math.ceil((count * minWidth) / width));
}
/** A lone slice is drawn as two halves: a full-circle path is not reliable in the pie library. */
export const drawValues = (values: readonly number[]): { value: number; index: number }[] => {
  const shown = values.map((value, index) => ({ value, index })).filter((v) => v.value > 0);
  const [only] = shown;
  return shown.length === 1 && only ? [{ ...only, value: only.value / 2 }, { ...only, value: only.value / 2 }] : shown;
};

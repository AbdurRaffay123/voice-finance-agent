/** Icons a category may use (stored in the DB by these names). Pure, so seed parity is tested. */
export const CATEGORY_ICONS = [
  'utensils', 'coffee', 'pizza', 'cake', 'apple', 'shopping-basket', 'shopping-bag', 'store', 'receipt-text', 'receipt', 'zap', 'flame', 'droplets',
  'wifi', 'smartphone', 'phone', 'tv', 'key-round', 'house', 'house-heart', 'building', 'bus', 'car', 'bike', 'train-front', 'plane', 'truck',
  'fuel', 'map-pin', 'heart-pulse', 'stethoscope', 'pill', 'dumbbell', 'graduation-cap', 'book', 'pen', 'shirt', 'gem', 'watch', 'scissors',
  'clapperboard', 'ticket', 'music', 'gamepad-2', 'hammer', 'wrench', 'paint-roller', 'brick-wall', 'hard-hat', 'sofa', 'lamp', 'users', 'user',
  'baby', 'heart', 'dog', 'cat', 'paw-print', 'gift', 'party-popper', 'hand-heart', 'mosque', 'church', 'briefcase', 'laptop', 'code', 'server',
  'printer', 'package', 'banknote', 'coins', 'wallet', 'piggy-bank', 'credit-card', 'percent', 'landmark', 'sprout', 'leaf', 'trees', 'umbrella',
  'palette', 'globe', 'star', 'tag', 'circle-ellipsis',
] as const;
/** Extra icons for the interface itself. */
export const UI_ICONS = [
  'mic', 'list', 'chart-pie', 'ellipsis', 'arrow-up-right', 'arrow-down-left', 'hand-coins', 'undo', 'redo', 'x', 'check', 'chevron-left',
  'chevron-right', 'chevron-down', 'chevron-up', 'plus', 'minus', 'search', 'trash-2', 'pencil', 'calendar', 'camera', 'image', 'image-off', 'images',
  'paperclip', 'settings', 'user-plus', 'bell', 'lock', 'lock-open', 'shield-check', 'fingerprint-pattern', 'download', 'upload', 'archive',
  'archive-restore', 'rotate-ccw', 'circle-alert', 'triangle-alert', 'info', 'circle-check', 'delete', 'play', 'pause', 'square', 'target',
  'refresh-cw', 'arrow-left-right', 'sun', 'moon', 'monitor-smartphone', 'eye', 'eye-off', 'share-2', 'file-text', 'volume-2', 'filter', 'arrow-up',
  'arrow-down', 'link', 'languages', 'circle-help', 'history', 'trending-up', 'trending-down', 'sparkles', 'audio-lines', 'keyboard', 'hourglass',
  'tags', 'book-open', 'scale',
] as const;
export type CategoryIconName = (typeof CATEGORY_ICONS)[number];
export type UiIconName = CategoryIconName | (typeof UI_ICONS)[number];
const KNOWN: ReadonlySet<string> = new Set(CATEGORY_ICONS);
export const isCategoryIcon = (name: string): name is CategoryIconName => KNOWN.has(name);
/** Palette offered for categories. */
export const CATEGORY_COLORS = ['#EA580C', '#DC2626', '#E11D48', '#DB2777', '#C026D3', '#9333EA', '#7C3AED', '#4F46E5', '#2563EB', '#0891B2', '#0D9488', '#059669',
  '#15803D', '#65A30D', '#CA8A04', '#B45309', '#57534E', '#64748B'] as const;

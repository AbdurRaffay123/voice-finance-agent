/**
 * Single source of design tokens. global.css holds the same colors as CSS variables for NativeWind; a parity test keeps them equal.
 * Pure TypeScript, so contrast is tested in Jest.
 */
export interface ColorTokens {
  bg: string; surface: string; surfaceAlt: string; line: string; lineStrong: string; ink: string; inkMuted: string;
  primary: string; onPrimary: string; primarySoft: string;
  /** Money meaning. One color each, everywhere, always next to an icon, sign or word. */
  income: string; incomeSoft: string; expense: string; expenseSoft: string;
  owedToMe: string; owedToMeSoft: string; iOwe: string; iOweSoft: string;
  warning: string; warningSoft: string; danger: string; onDanger: string; dangerSoft: string;
}
export type ColorName = keyof ColorTokens;
export type Scheme = 'light' | 'dark';

export const COLORS: Readonly<Record<Scheme, Readonly<ColorTokens>>> = {
  light: {
    bg: '#F3F7F8', surface: '#FFFFFF', surfaceAlt: '#E6EDEF', line: '#D2DDE1', lineStrong: '#6E7F87', ink: '#10212A', inkMuted: '#475963',
    primary: '#0B5F6D', onPrimary: '#FFFFFF', primarySoft: '#D8ECEF',
    income: '#14682F', incomeSoft: '#DCF1E2', expense: '#AE2E13', expenseSoft: '#FCE5DE',
    owedToMe: '#1D4CB8', owedToMeSoft: '#E0E8FA', iOwe: '#74269F', iOweSoft: '#F1E4F9',
    warning: '#7F4500', warningSoft: '#FDEBC6', danger: '#A3123F', onDanger: '#FFFFFF', dangerSoft: '#FBE1E9',
  },
  dark: {
    bg: '#0C1418', surface: '#152026', surfaceAlt: '#202E35', line: '#2E3F47', lineStrong: '#82959E', ink: '#EDF3F5', inkMuted: '#ACBCC3',
    primary: '#72D1DD', onPrimary: '#05272D', primarySoft: '#12363D',
    income: '#79D596', incomeSoft: '#14341F', expense: '#FFA48C', expenseSoft: '#44211A',
    owedToMe: '#A4C0FF', owedToMeSoft: '#1C2D55', iOwe: '#DCB2FF', iOweSoft: '#39234C',
    warning: '#F6C56F', warningSoft: '#3F2F0E', danger: '#FF97B0', onDanger: '#3B0014', dangerSoft: '#451A28',
  },
};

/** 8-point grid, with a 4 half-step. */
export const SPACE = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;
export const RADIUS = { sm: 8, md: 12, lg: 20, pill: 999 } as const;
/** Minimum touch target, dp. */
export const TARGET = 48;
/** sp sizes. Body is never under 16; caption is only for tab labels, badges and chart axes. */
export const TYPE = {
  caption: { size: 13, line: 18 }, body: { size: 16, line: 24 }, title: { size: 18, line: 26 }, heading: { size: 24, line: 32 },
  amount: { size: 30, line: 38 }, hero: { size: 40, line: 48 },
} as const;
export type TypeName = keyof typeof TYPE;
export const FONTS = { regular: 'Inter_400Regular', medium: 'Inter_500Medium', semibold: 'Inter_600SemiBold', bold: 'Inter_700Bold' } as const;
export type FontName = keyof typeof FONTS;
/** Chart series order: distinct hues in both themes, always shown with a text label. */
export const CHART: Readonly<Record<Scheme, readonly string[]>> = {
  light: ['#0B5F6D', '#AE2E13', '#1D4CB8', '#7F4500', '#74269F', '#5B6B73'],
  dark: ['#72D1DD', '#FFA48C', '#A4C0FF', '#F6C56F', '#DCB2FF', '#9FB0B8'],
};

/** Money meaning of a number. */
export type MoneyTone = 'income' | 'expense' | 'owedToMe' | 'iOwe' | 'neutral';

const channels = (hex: string): [number, number, number] => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`[COLOR_INVALID] "${hex}" is not a #RRGGBB color.`);
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
};
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast ratio, 1-21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Black or white ink, whichever reads better on a user-chosen color. */
export const inkOn = (hex: string): string => (contrast(hex, '#FFFFFF') >= contrast(hex, '#10212A') ? '#FFFFFF' : '#10212A');

export const cssName = (name: string): string => `--vl-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
/** Exactly the :root blocks that global.css must contain. */
export function cssBlock(scheme: Scheme): string {
  const lines = Object.entries(COLORS[scheme]).map(([k, v]) => `  ${cssName(k)}: ${channels(v).join(' ')};`);
  return `${scheme === 'light' ? ':root' : '.dark:root'} {\n${lines.join('\n')}\n}`;
}

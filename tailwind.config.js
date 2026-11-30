const NAMES = ['bg', 'surface', 'surface-alt', 'line', 'line-strong', 'ink', 'ink-muted', 'primary', 'on-primary', 'primary-soft', 'income', 'income-soft',
  'expense', 'expense-soft', 'owed-to-me', 'owed-to-me-soft', 'i-owe', 'i-owe-soft', 'warning', 'warning-soft', 'danger', 'on-danger', 'danger-soft'];
const px = (size, line) => [`${size}px`, `${line}px`];
// Pixels, not rem: NativeWind's phone rem is 14, which would make h-12 only 42.
const SPACING = { px: '1px', ...Object.fromEntries([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96].map((n) => [n, `${n * 4}px`])), target: '48px' };
/** Values live in src/theme/tokens.ts; global.css carries them as variables. Weights are separate font files, so use font-medium etc. as families. */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    fontWeight: {},
    fontFamily: { sans: ['Inter_400Regular'], medium: ['Inter_500Medium'], semibold: ['Inter_600SemiBold'], bold: ['Inter_700Bold'] },
    fontSize: { caption: px(13, 18), body: px(16, 24), title: px(18, 26), heading: px(24, 32), amount: px(30, 38), hero: px(40, 48) },
    colors: { transparent: 'transparent', ...Object.fromEntries(NAMES.map((n) => [n, `rgb(var(--vl-${n}) / <alpha-value>)`])) },
    borderRadius: { none: '0px', sm: '8px', md: '12px', lg: '20px', full: '999px' },
    spacing: SPACING,
    extend: { minHeight: { target: '48px' }, minWidth: { target: '48px' } },
  },
  plugins: [],
};

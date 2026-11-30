/** Every screen file under app/, by access. A test compares this with the files, so a new route must be listed here to be guarded. */
export const ROUTES = {
  /** Only after onboarding. `settings` is a nested stack with its own layout. */
  main: ['(tabs)', 'entry/new', 'entry/[id]', 'loans/index', 'people/index', 'people/[id]', 'categories/index', 'receipts/index', 'settings', 'backup/index', 'trash', 'budgets', 'search'],
  /** As soon as a main currency is chosen. */
  voice: ['voice/record', 'voice/review'],
  first: ['onboarding'],
} as const;
/** Screens of the two nested navigators. */
export const TAB_ROUTES = ['index', 'transactions', 'insights', 'more'] as const;

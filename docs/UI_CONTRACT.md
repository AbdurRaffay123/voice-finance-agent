# UI contract

Import UI from `@/components` (or the file). Do not edit `src/components`, `src/theme`, `src/store`, `src/features/app` or the `_layout` files; report what is missing. Replace only your own route file (its body is `Placeholder` today).

## Rules that the code already enforces
| Topic | Do |
|---|---|
| Colors, sizes | Tailwind classes below only. `bg-white`, `text-sm`, `text-gray-500` and hex values do not exist here and silently do nothing |
| Text | `AppText` only. Color and size through `tone` and `size`, never through `className` |
| Money | `AmountText` / `EntryAmount`. Nothing else prints an amount (sentences use `formatMoney`) |
| Reads | `useQueryState` / `usePagedQuery`. loading -> skeleton; error -> `ErrorState`; only `ready` may say "none yet" |
| Writes | `useSaveGuard().run(write, after)`; `after` calls `notifyChanged(...)`, shows the toast, navigates |
| Text boxes | `Field` with `maxLength={LIMITS.x}` |
| Spacing | Real pixels on a 4 grid: `p-4` = 16, `h-12` = 48. `min-h-target` / `min-w-target` = 48 |
| Pressable | Use `active:` classes. Do not combine `className` with a style function |

Classes. Colors: `bg surface surface-alt line line-strong ink ink-muted primary on-primary primary-soft income expense owed-to-me i-owe warning danger` (each money/warning/danger color also has `-soft`; `on-danger`). Fonts: `font-sans font-medium font-semibold font-bold`. Text: `text-caption`(13, badges, tab labels and chart axes only) `text-body`(16) `text-title`(18) `text-heading`(24) `text-amount`(30) `text-hero`(40). Radius: `rounded-sm|md|lg|full` = 8/12/20/pill. For Skia, charts and icons: `useTheme() -> { scheme, colors }` from `@/theme/useTheme`; `CHART[scheme]`, `SPACE`, `RADIUS`, `TYPE`, `FONTS`, `contrast`, `inkOn` from `@/theme/tokens`.

Money meaning: income = green, arrow in, `+`. expense = rust, arrow out, `-`. owedToMe = blue, coins. iOwe = purple, bank. Amber (`warning`, `unsure`) = please check. `danger` = delete and errors.

## Components (`?` = optional)
Types: `ColorName, TypeName, FontName, MoneyTone` in `@/theme/tokens`; `UiIconName` in `iconNames.ts`.

| Component | Props |
|---|---|
| `Screen` | `title?, back?: boolean \| (() => void), right?: node, footer?: node, scroll? = true, onRefresh?, refreshing?, inTabs? = false, children`. Footer = primary actions, bottom, above the keyboard. `scroll={false}` for FlashList. Tab screens pass `inTabs`. `goBack()` helper |
| `AppText` | `size?: TypeName = 'body', tone?: ColorName = 'ink', weight?: FontName, className?` (layout) + Text props except style |
| `Button` | `label, onPress, kind?: 'primary'\|'secondary'\|'ghost'\|'danger', icon?, saving?, disabled?, inline?, hint?, testID?` |
| `IconButton` | `icon, label, onPress, showLabel?, tone?, disabled?, selected?, testID?`. A bare icon is fine only for Back/Close/plain navigation; otherwise `showLabel` |
| `Card` | `children, tone?: 'plain'\|'primary'\|'income'\|'expense'\|'owedToMe'\|'iOwe'\|'warning'\|'danger', onPress?, label?` (required with onPress), `className?, testID?` |
| `SectionHeader` | `title, actionLabel?, onAction?, right?` |
| `AmountText` | `minor, currency, tone: MoneyTone, mark?: 'auto'\|'plus'\|'minus'\|'none' = 'auto', size?, compact?, showIcon?, approx?, label?, className?`. `approx` = total used exchange rates |
| `EntryAmount` | `type: EntryType, minor, currency, size?, showIcon?` |
| `EntryRow` | `row: TxListRow, onPress(id), extra?`. The one row for entries; pads itself 16 left/right, so do not pad its list |
| `Chip` | `label, onPress, icon?, selected?, unsure?, disabled?, testID?` |
| `Badge` | `label, tone?: 'neutral'\|'primary'\|'income'\|'expense'\|'owedToMe'\|'iOwe'\|'warning'\|'danger', icon?` |
| `Field` | `label, value, onChangeText, maxLength, error?, help?, unsure?, hideLabel?` + `placeholder keyboardType autoCapitalize autoCorrect autoComplete autoFocus secureTextEntry returnKeyType onSubmitEditing onBlur multiline editable testID textContentType selectTextOnFocus`. Works in sheets. With react-hook-form use `Controller` |
| `PickField` | `label, value: string \| null, placeholder, onPress, icon?, error?, unsure?, disabled?, testID?`. Looks like Field, opens a picker |
| `NumberPad` | `value: string, onChange, currency, disabled?`. Read with `parseAmountInput(padToInput(value), currency)` |
| `AmountDisplay` | `value: string, currency, tone, error?` |
| `ListRow` | `title, subtitle?, icon?, left?, right?, onPress?, onLongPress?, danger?, label?, testID?` |
| `SwitchRow` | `title, subtitle?, value, onChange(v), saving?, testID?` |
| `SegmentedControl<T>` | `label, options: {value,label,icon?}[], value: T \| null, onChange, disabled?` |
| `SwipeRow` | `actions: {key,label,icon,tone:'neutral'\|'danger',onPress}[], children, enabled?`. The same actions must exist on the detail screen |
| `BottomSheet` | `open, onClose, title, height?: 'auto'\|'tall', scroll? = true, dismissable? = true, footer?, children`. Content is in a portal: context from your screen (`FormProvider`) is not visible inside; pass props. Lists in a tall sheet: `scroll={false}` + `BottomSheetFlatList` |
| `ConfirmSheet` | `open, title, message, confirmLabel, cancelLabel?, danger?, saving?, onConfirm, onCancel, children?` |
| `DatePicker` | `open, onClose, title, value: LocalDate \| null, onSelect, min?, max?, quick?` |
| `CurrencyPicker` | `open, onClose, title?, value: string \| null, onSelect(code), first?: string[]` (module constant or useMemo) |
| `CategoryPicker` | `open, onClose, title?, kind: 'expense'\|'income', value: string \| null, onSelect(Category), onClear?` |
| `PersonPicker` | `open, onClose, title?, value: string \| null, onSelect(PickedPerson), allowNew`. `PickedPerson = {kind:'existing',id,name} \| {kind:'new',name}`; the caller saves a new person together with the entry |
| `CategoryIcon` | `icon: string \| null, color: string \| null, size? = 44`; `PersonAvatar`: `name, size?` |
| `Icon` | `name: UiIconName, size? = 24, tone?, color?, strokeWidth?`. Decorative, not read aloud. Never import `lucide-react-native` root (1,700 icons); missing icon: `lucide-react-native/icons/<name>` |
| `Skeleton` | `height?, width?, round?`; `SkeletonList`: `rows?`; `SkeletonCard`: `lines?` |
| `EmptyState` | `icon, title, message, actionLabel?, onAction?` |
| `ErrorState` | `error, onRetry?, title?, compact?, children?`. `SaveError`: `error` (shows nothing when null). `RouteError` for `export { RouteError as ErrorBoundary }`. `GateError`, `GateLoading` = full screen |

Pure helpers: `ENTRY_META[type]` `{label,tone,icon,sign,needsPerson,categoryKind,description}`, `entryTitle`, `entrySentence`, `balanceSentence(name, balanceMinor, currency)` ("You owe Ali Rs 5,000.00"), `balanceTone`, `MONEY_META`, `describeError` `{code,message,hint}`, `errorLine`, `padToInput`, `CATEGORY_ICONS`, `CATEGORY_COLORS`, `isCategoryIcon`; `monthGrid`, `weekdayNames` in `components/calendar`.

## Hooks and app services
| Import | Use |
|---|---|
| `useDb()` `@/features/app/DbProvider` | the open `SqlDb` |
| `useDbControl().runClosed(label, work)` same file | restore: unmounts every screen, waits for queries, closes the DB, runs `work`, opens again. Rejects with work's error after reopening; your screen is gone by then, so catch it and `showToast` |
| `useSettings()` `@/features/app/SettingsProvider` | `{ settings, set(key, value), unset(key) }`; `set` resolves after the DB stored it. Always inside `useSaveGuard({ once: false })` |
| `useSetting(key)` same | `theme haptics weekStartsOn dayCutoffHour audioRetentionDays`, with documented defaults. Anything else has none |
| `useBaseCurrency()` `useWeekStart()` `useIsReady()` same | string, `Weekday`, `{ hasCurrency, onboarded }` |
| `useToday()` `@/features/app/useToday` | today, day cutoff included; moves on at midnight |
| `useQueryState(load, topics)` `@/features/app/useQueryState` | `load: (db) => Promise<T>`, a module function or `useCallback`. Returns `{status:'loading'} \| {status:'error',error,stale?} \| {status:'ready',data,refreshing}` + `refresh()`. New `load` = loading again. An unstable `load` shows `[QUERY_UNSTABLE]` |
| `usePagedQuery(fetch, topics)` same | `fetch: (db, after) => Promise<Page<T,C>>` in useCallback. `ready` = `{rows,hasMore,loadingMore,moreError,refreshing}` + `refresh() loadMore()` (`onEndReached`) |
| `useSaveGuard({ once })` `@/features/app/useSaveGuard` | `{ run(write, after?), reset, error, clearError, saving, done, locked }`. `once: true` for a form that closes, `false` for switches and lists. `run` resolves `{ok:true,value,afterError?} \| {ok:false,reason:'error',error} \| {ok:false,reason:'busy'\|'done'}`. Success/error haptics included. A failed `after` never undoes the save |
| `notifyChanged(...topics)` `@/store/events` | after every confirmed write. Topics: `transactions people categories settings attachments budgets batches rates learned`. `notifyAllChanged()` after restore. Also `onChanged(topics, fn) -> off` |
| `showToast({message, tone, action?, duration?})` `@/store/toast` | tone `success\|error\|info`; `action: {label:'Undo', onPress: async}` runs once, its failure becomes an error toast. 5 s, 10 s with an action |
| `haptics.tap/press/strong/success/warning/error()` `@/features/app/haptics` | respects the setting, never throws. Buttons already play it |
| `makeId()` `@/features/app/ids` | row id; make it once per form: `const [id] = useState(makeId)` |
| `useUiStore` `@/store/ui` | `period`, `setPeriod` for Insights. No ledger data in zustand |

```tsx
const load = useCallback((db: SqlDb) => tx.get(db, id), [id]);
const q = useQueryState(load, ['transactions']);
const { run, saving, error, locked } = useSaveGuard({ once: true });
const save = () => run(() => tx.insertMany(db, [row], Date.now()), () => {
  notifyChanged('transactions');
  showToast({ tone: 'success', message: 'Saved', action: { label: 'Undo', onPress: async () => { await tx.softDelete(db, [row.id], Date.now()); notifyChanged('transactions'); } } });
  goBack();
});
// <Screen footer={<><SaveError error={error} /><Button label="Save" saving={saving} disabled={locked} onPress={save} /></>}>
```

## Start-up order
Gesture root > safe area > `DbProvider` (opens the DB; first run adds default categories once) > `SettingsProvider` (theme, haptics) > `AppLock` > bottom sheets > Stack; `ToastHost` on top, inside the lock.

Slots, one file each, same export name and props: `src/features/app/AppLockSlot.tsx` `AppLock({children})` (security agent; stays shut if the lock is on and no lock exists), `src/features/app/RecoverySlot.tsx` `Recovery: ComponentType<{error}> | null` (backup agent; shown when the DB cannot open; only `useDbControl` works there, not `useDb`/`useSettings`/toasts).

Onboarding: the Stack guard, not navigation code. Until `baseCurrency` is set and `onboardingDone` is true, every main route redirects to `/onboarding`; setting `onboardingDone` moves the user to Home by itself. Categories already exist then. `/voice/*` opens as soon as `baseCurrency` is set, for the guided first recording.

## Routes
Listed in `src/features/app/routes.ts`; a test fails if a screen file is not listed there (it would have no guard). Put sub-screens under `app/settings/` (its own stack) freely; any other new route: report it.

| File (`app/`) | Path | Params |
|---|---|---|
| `(tabs)/index` `(tabs)/transactions` `(tabs)/insights` `(tabs)/more` | `/` `/transactions` `/insights` `/more` | pass `inTabs` to Screen |
| `voice/record` | `/voice/record` (centre mic) | |
| `voice/review` | `/voice/review?batchId=` | `batchId` |
| `entry/new` | `/entry/new` | `type? personId?` |
| `entry/[id]` | `/entry/<id>` | `id` |
| `loans/index` `people/index` `people/[id]` | `/loans` `/people` `/people/<id>` | `id` |
| `categories/index` `receipts/index` `backup/index` `trash` `budgets` | same names | |
| `search` | `/search` | `categoryId? personId? from? to? type?` |
| `settings/index` + `currency appearance security voice learned-words reminders about` | `/settings/...` | |
| `onboarding` | `/onboarding` | |

testIDs for Maestro: `tab-index tab-transactions tab-mic tab-insights tab-more`, `pad-<key>`, `entry-<id>`, `category-<id>`, `toast-action`.

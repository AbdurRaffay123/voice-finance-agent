import { router } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, BackHandler, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { CategoryIcon } from '@/components/CategoryIcon';
import { Chip } from '@/components/Chip';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { CurrencyPicker } from '@/components/Pickers';
import { Screen } from '@/components/Screen';
import { ErrorState, SaveError, SkeletonList } from '@/components/States';
import * as categories from '@/db/queries/categories';
import { seedDefaults, STYLES } from '@/db/seed';
import { allPages, type SqlDb } from '@/db/sqldb';
import { useDb } from '@/features/app/DbProvider';
import { openPhoneSettings } from '@/features/app/phoneSettings';
import { useSettings } from '@/features/app/SettingsProvider';
import { useQueryState } from '@/features/app/useQueryState';
import { useSaveGuard } from '@/features/app/useSaveGuard';
import { RestoreSheet } from '@/features/backup/BackupScreen';
import { DEFAULT_CATEGORIES } from '@/features/parser/defaults';
import { askMic, micAccess, type MicAccess } from '@/features/voice/service';
import { getCurrency } from '@/lib/currency';
import { formatMoney } from '@/lib/money';
import { notifyChanged } from '@/store/events';
import { BUNDLED } from './model';
import { LockSetupSheet } from './SecurityScreen';
import { categoryPlan, categoryProblem, FIRST_CURRENCIES, groupDefaults, modelTitle } from './text';

const STEPS = ['currency', 'categories', 'mic', 'lock', 'try'] as const;
type Step = (typeof STEPS)[number];
/** Only while the app runs: coming back from the first recording continues where the user was. */
let lastStep: Step | null = null;
const GROUPS = groupDefaults(DEFAULT_CATEGORIES);

function Page({ step, title, onBack, footer, children }: { step: Step; title: string; onBack?: () => void; footer: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!onBack) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => sub.remove();
  }, [onBack]);
  return (
    <Screen title={title} back={onBack ?? false} footer={footer}>
      <AppText tone="inkMuted">{`Step ${STEPS.indexOf(step) + 1} of ${STEPS.length}`}</AppText>
      {children}
    </Screen>
  );
}
interface StepProps { next: () => void; back: () => void }

function CurrencyStep({ next }: Pick<StepProps, 'next'>) {
  const { settings, set } = useSettings();
  const [code, setCode] = useState<string | null>(settings.baseCurrency ?? null), [open, setOpen] = useState(false), [restoring, setRestoring] = useState(false);
  const save = useSaveGuard({ once: false });
  const shown: readonly string[] = code !== null && !(FIRST_CURRENCIES as readonly string[]).includes(code) ? [...FIRST_CURRENCIES, code] : FIRST_CURRENCIES;
  const go = () => { if (code !== null) void save.run(() => set('baseCurrency', code), next); };
  return (
    <Page step="currency" title="Which money do you use?" footer={<><SaveError error={save.error} /><Button label={code === null ? 'Choose a currency first' : `Continue with ${getCurrency(code).name}`} disabled={code === null} saving={save.saving} onPress={go} testID="onboarding-currency" /></>}>
      <AppText>Totals are shown in it, and entries use it unless you say another one. You can change it later.</AppText>
      <Card>
        <View accessibilityRole="radiogroup" accessibilityLabel="Main currency">
          {shown.map((c) => {
            const k = getCurrency(c), on = c === code;
            return <ListRow key={c} title={k.name} subtitle={`${c}, for example ${formatMoney(123400, c)}`} label={`${k.name}${on ? ', selected' : ''}`} onPress={() => setCode(c)} right={on ? <Icon name="circle-check" tone="primary" /> : <View />} testID={`currency-${c}`} />;
          })}
        </View>
        <Button label="Another currency" kind="ghost" icon="search" onPress={() => setOpen(true)} />
      </Card>
      <Card><ListRow icon="archive-restore" title="I already have a backup" subtitle="Restore a .vlbackup file from another phone" onPress={() => setRestoring(true)} testID="onboarding-restore" /></Card>
      <RestoreSheet open={restoring} onClose={() => setRestoring(false)} />
      <CurrencyPicker open={open} onClose={() => setOpen(false)} value={code} first={FIRST_CURRENCIES} onSelect={setCode} />
    </Page>
  );
}

const loadAll = (db: SqlDb) => allPages((after: categories.CategoryCursor | null) => categories.list(db, { includeArchived: true }, after, 200));
const CATEGORY_TOPICS = ['categories'] as const;
function CategoryStep({ next, back }: StepProps) {
  const db = useDb();
  const q = useQueryState(loadAll, CATEGORY_TOPICS);
  // Ticked = what the database holds now, changed by the user's taps.
  const [off, setOff] = useState<ReadonlySet<string> | null>(null);
  const save = useSaveGuard({ once: false });
  const have = q.status === 'ready' ? new Set(q.data.map((c) => c.id)) : null;
  const removed = off ?? (have ? new Set(GROUPS.filter((g) => have.size > 0 && !have.has(g.id)).map((g) => g.id)) : new Set<string>());
  const chosen = new Set(GROUPS.filter((g) => !removed.has(g.id)).map((g) => g.id)), problem = categoryProblem(GROUPS, chosen);
  const toggle = (id: string) => { const n = new Set(removed); if (!n.delete(id)) n.add(id); setOff(n); };
  const go = () => {
    if (problem || q.status !== 'ready') return;
    const plan = categoryPlan(DEFAULT_CATEGORIES, q.data, chosen);
    void save.run(() => db.tx(async (t) => { await seedDefaults(t, plan.add, Date.now()); for (const id of plan.remove) await categories.remove(t, id); }), () => { notifyChanged('categories'); next(); });
  };
  const list = (kind: 'expense' | 'income') => (
    <View className="flex-row flex-wrap gap-2">
      {GROUPS.filter((g) => g.kind === kind).map((g) => <Chip key={g.id} label={g.name} selected={chosen.has(g.id)} disabled={save.saving} onPress={() => toggle(g.id)} />)}
    </View>
  );
  return (
    <Page step="categories" title="What do you spend on?" onBack={back} footer={<>{problem ? <AppText tone="danger">{problem}</AppText> : null}<SaveError error={save.error} /><Button label={`Keep ${chosen.size} categories`} disabled={q.status !== 'ready' || problem !== null} saving={save.saving} onPress={go} testID="onboarding-categories" /></>}>
      <AppText>Tap one to leave it out. You can add your own later in More, Categories.</AppText>
      {q.status === 'loading' ? <SkeletonList rows={5} /> : q.status === 'error' ? <ErrorState error={q.error} onRetry={q.refresh} /> : (
        <>
          <AppText size="title" accessibilityRole="header">Spending</AppText>
          {list('expense')}
          <AppText size="title" accessibilityRole="header">Income</AppText>
          {list('income')}
          <View className="flex-row items-center gap-3"><CategoryIcon icon={STYLES.bills?.icon ?? null} color={STYLES.bills?.color ?? null} /><AppText tone="inkMuted" className="shrink">{GROUPS.filter((g) => g.children.length > 0).map((g) => `${g.name} also has ${g.children.map((c) => c.name).join(', ')}.`).join(' ')}</AppText></View>
        </>
      )}
    </Page>
  );
}

function MicStep({ next, back }: StepProps) {
  const [access, setAccess] = useState<MicAccess | null>(null), [error, setError] = useState<unknown>(null);
  const ask = useSaveGuard({ once: false });
  useEffect(() => {
    let on = true;
    const look = () => { micAccess().then((a) => { if (on) setAccess(a); }, (e: unknown) => { if (on) setError(e); }); };
    look();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') look(); }); // back from the phone's settings
    return () => { on = false; sub.remove(); };
  }, []);
  const request = () => { setError(null); void ask.run(askMic, (a) => { setAccess(a); if (a === 'granted') next(); }); };
  const granted = access === 'granted';
  return (
    <Page step="mic" title="Speak your entries" onBack={back} footer={granted ? <Button label="Continue" onPress={next} testID="onboarding-mic" /> : (
      <>
        {access === 'blocked' ? <Button label="Open phone settings" icon="settings" onPress={openPhoneSettings} /> : <Button label="Allow the microphone" icon="mic" saving={ask.saving} disabled={access === null && error === null} onPress={request} testID="onboarding-mic" />}
        <Button label="Continue without it" kind="ghost" onPress={next} />
      </>
    )}>
      <View className="items-center py-4"><View className="h-28 w-28 items-center justify-center rounded-full bg-primary-soft"><Icon name="mic" size={56} tone="primary" /></View></View>
      <AppText>Say what you spent, earned or lent, and the app writes it down for you. You check it once before it is saved.</AppText>
      <Card><AppText weight="semibold">Nothing to download</AppText><AppText className="pt-1">{`The speech model is already in the app: ${modelTitle(BUNDLED)}. Your voice never leaves this phone.`}</AppText></Card>
      {granted ? <View className="flex-row items-center gap-2"><Icon name="circle-check" tone="income" /><AppText className="shrink">The microphone is allowed.</AppText></View> : null}
      {access === 'blocked' ? <AppText tone="warning">The phone does not allow the microphone. Turn it on in the phone settings, under Permissions. You can still type entries.</AppText> : null}
      {error !== null || ask.error !== null ? <ErrorState compact error={error ?? ask.error} /> : null}
    </Page>
  );
}

function LockStep({ next, back }: StepProps) {
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const on = settings.appLockEnabled === true;
  return (
    <Page step="lock" title="Lock the app?" onBack={back} footer={on ? <Button label="Continue" onPress={next} testID="onboarding-lock" /> : (
      <><Button label="Turn on the lock" icon="lock" kind="secondary" onPress={() => setOpen(true)} /><Button label="Not now" kind="secondary" onPress={next} testID="onboarding-lock" /></>
    )}>
      <View className="items-center py-4"><View className="h-28 w-28 items-center justify-center rounded-full bg-primary-soft"><Icon name={on ? 'shield-check' : 'fingerprint-pattern'} size={56} tone="primary" /></View></View>
      <AppText>{on ? 'The lock is on. The app opens with your fingerprint, face or phone PIN.' : 'With the lock, the app opens only with your fingerprint, face or phone PIN. You can change this later in Settings, Lock and privacy.'}</AppText>
      <AppText tone="inkMuted">Screenshots are blocked and the app is hidden in the list of recent apps. You can change that in Settings too.</AppText>
      <LockSetupSheet open={open} onClose={() => setOpen(false)} />
    </Page>
  );
}

const EXAMPLE = 'Spent five hundred on lunch and two thousand on petrol. I lent Ali one thousand.';
function TryStep({ back }: Pick<StepProps, 'back'>) {
  const { set } = useSettings();
  const done = useSaveGuard({ once: true });
  // Saving this takes the user to Home by itself: the route guard changes.
  const finish = () => { void done.run(() => set('onboardingDone', true)); };
  return (
    <Page step="try" title="Say this example" onBack={back} footer={<><SaveError error={done.error} /><Button label="Try it with the mic" icon="mic" disabled={done.locked} onPress={() => router.push('/voice/record')} testID="onboarding-try" /><Button label="Go to the app" kind="secondary" saving={done.saving} disabled={done.locked} onPress={finish} testID="onboarding-done" /></>}>
      <Card tone="primary"><AppText size="heading">{`"${EXAMPLE}"`}</AppText></Card>
      <AppText>Tap the button, say it, then tap Done. You will see three entries: two for spending and one that says Ali owes you. Nothing is saved until you confirm.</AppText>
      <AppText tone="inkMuted">If you do not want to keep the test, tap Delete on the next screen, or delete the entries later.</AppText>
    </Page>
  );
}

export function Onboarding() {
  const { settings } = useSettings();
  const [step, setStep] = useState<Step>(() => lastStep ?? (settings.baseCurrency === undefined ? 'currency' : 'categories'));
  const go = useCallback((s: Step) => { lastStep = s; setStep(s); }, []);
  const at = STEPS.indexOf(step);
  const next = useCallback(() => go(STEPS[Math.min(at + 1, STEPS.length - 1)]!), [at, go]), back = useCallback(() => go(STEPS[Math.max(at - 1, 0)]!), [at, go]);
  switch (step) {
    case 'currency': return <CurrencyStep next={next} />;
    case 'categories': return <CategoryStep next={next} back={back} />;
    case 'mic': return <MicStep next={next} back={back} />;
    case 'lock': return <LockStep next={next} back={back} />;
    case 'try': return <TryStep back={back} />;
  }
}

import { colorScheme } from 'nativewind';
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { GateError, GateLoading } from '@/components/Gate';
import * as q from '@/db/queries/settings';
import type { SqlDb } from '@/db/sqldb';
import { LibError } from '@/lib/currency';
import type { Weekday } from '@/lib/dates';
import { notifyChanged } from '@/store/events';
import { useDb } from './DbProvider';
import { setHapticsEnabled } from './haptics';
import { settingOr, type DefaultKey, type Settings } from './settingDefaults';
import { useQueryState } from './useQueryState';

interface SettingsApi {
  settings: Settings;
  /** Resolves only after the database has stored the value; then every screen is told. */
  set: <K extends q.SettingKey>(key: K, value: q.SettingValue<K>) => Promise<void>;
  unset: (key: q.SettingKey) => Promise<void>;
}
const Ctx = createContext<SettingsApi | null>(null);

export function useSettings(): SettingsApi {
  const c = useContext(Ctx);
  if (!c) throw new LibError('SETTINGS_CONTEXT', 'useSettings was called outside the settings provider.');
  return c;
}
/** A display preference with its one documented default. Anything consequential has none: read it from useSettings. */
export const useSetting = <K extends DefaultKey>(key: K) => settingOr(useSettings().settings, key);
/** Chosen in onboarding; there is no default currency. */
export function useBaseCurrency(): string {
  const c = useSettings().settings.baseCurrency;
  if (c === undefined) throw new LibError('BASE_CURRENCY_MISSING', 'No main currency has been chosen yet.');
  return c;
}
export function useIsReady(): { hasCurrency: boolean; onboarded: boolean } {
  const { settings } = useSettings();
  const hasCurrency = settings.baseCurrency !== undefined;
  return { hasCurrency, onboarded: hasCurrency && settings.onboardingDone === true };
}

const load = (db: SqlDb) => q.getAll(db);
const TOPICS = ['settings'] as const;

export function SettingsProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const state = useQueryState(load, TOPICS);
  const settings = state.status === 'ready' ? state.data : state.status === 'error' ? state.stale : undefined;
  const theme = settings && settingOr(settings, 'theme'), haptics = settings && settingOr(settings, 'haptics');
  useEffect(() => { if (theme) colorScheme.set(theme); }, [theme]);
  useEffect(() => { if (haptics !== undefined) setHapticsEnabled(haptics); }, [haptics]);

  const set = useCallback<SettingsApi['set']>(async (key, value) => { await q.set(db, key, value); notifyChanged('settings'); }, [db]);
  const unset = useCallback<SettingsApi['unset']>(async (key) => { await q.unset(db, key); notifyChanged('settings'); }, [db]);
  const api = useMemo(() => (settings ? { settings, set, unset } : null), [settings, set, unset]);

  if (api) return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
  if (state.status === 'error') return <GateError title="Your settings could not be read" error={state.error} onRetry={state.refresh} />;
  return <GateLoading label="Opening your ledger" />;
}
export const useWeekStart = (): Weekday => useSetting('weekStartsOn') as Weekday;

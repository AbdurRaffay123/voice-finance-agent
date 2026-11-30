import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GateError, GateLoading } from '@/components/Gate';
import { closeDb, getDb } from '@/db/client';
import * as categories from '@/db/queries/categories';
import * as settings from '@/db/queries/settings';
import { seedDefaults } from '@/db/seed';
import type { SqlDb } from '@/db/sqldb';
import { DEFAULT_CATEGORIES } from '@/features/parser/defaults';
import { LibError } from '@/lib/currency';
import { Recovery } from './RecoverySlot';

const DbContext = createContext<SqlDb | null>(null);
interface DbControl {
  /** Takes every screen down, closes the database, runs work, opens it again. For restore. Rejects with work's own error, after reopening. */
  runClosed: (label: string, work: () => Promise<void>) => Promise<void>;
}
const ControlContext = createContext<DbControl | null>(null);

/** Only inside the gate: the database is open whenever this returns. */
export function useDb(): SqlDb {
  const db = useContext(DbContext);
  if (!db) throw new LibError('DB_CONTEXT', 'useDb was called outside the database gate.');
  return db;
}
export function useDbControl(): DbControl {
  const c = useContext(ControlContext);
  if (!c) throw new LibError('DB_CONTEXT', 'useDbControl was called outside the database provider.');
  return c;
}

/** Default categories go in once, before onboarding. Later they belong to the user, so removed ones never come back. */
async function prepareFirstRun(db: SqlDb): Promise<void> {
  if ((await settings.get(db, 'onboardingDone')) === true) return;
  const { rows } = await categories.list(db, { includeArchived: true }, null, 1);
  if (rows.length === 0) await seedDefaults(db, DEFAULT_CATEGORIES, Date.now());
}

type Phase = { kind: 'busy'; label: string } | { kind: 'error'; error: unknown } | { kind: 'open'; db: SqlDb };
const OPENING: Phase = { kind: 'busy', label: 'Opening your ledger' };

export function DbProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>(OPENING);
  const dbRef = useRef<SqlDb | null>(null);
  const working = useRef(false);

  const open = useCallback(async () => {
    try {
      const db = await getDb();
      await prepareFirstRun(db);
      dbRef.current = db;
      setPhase({ kind: 'open', db });
    } catch (error) {
      dbRef.current = null;
      setPhase({ kind: 'error', error });
    }
  }, []);
  useEffect(() => { void Promise.resolve().then(open); }, [open]);

  const control = useMemo<DbControl>(() => ({
    runClosed: async (label, work) => {
      if (working.current) throw new LibError('DB_BUSY', 'Another restore is already running.');
      working.current = true;
      try {
        setPhase({ kind: 'busy', label });
        const db = dbRef.current;
        dbRef.current = null;
        if (db) {
          await db.tx(async () => undefined); // every query already queued ends before the file closes
          await closeDb();
        }
        await work();
      } finally {
        working.current = false;
        await open();
      }
    },
  }), [open]);
  const retry = useCallback(() => { setPhase(OPENING); void open(); }, [open]);

  return (
    <ControlContext.Provider value={control}>
      {phase.kind === 'open' ? <DbContext.Provider value={phase.db}>{children}</DbContext.Provider>
        : phase.kind === 'error' ? <GateError title="Your ledger could not be opened" error={phase.error} onRetry={retry}>{Recovery ? <Recovery error={phase.error} /> : null}</GateError>
          : <GateLoading label={phase.label} />}
    </ControlContext.Provider>
  );
}

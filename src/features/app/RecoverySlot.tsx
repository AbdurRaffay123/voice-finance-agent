import { lazy, Suspense } from 'react';
import { SkeletonCard } from '@/components/States';

// Loaded only when needed: the backup code is not part of a normal start.
const RestoreFlow = lazy(() => import('@/features/backup/RestoreFlow').then((m) => ({ default: m.RestoreFlow })));
/** "Restore a backup", shown when the database cannot open. */
export function Recovery(_p: { error: unknown }) { return <Suspense fallback={<SkeletonCard />}><RestoreFlow recover /></Suspense>; }

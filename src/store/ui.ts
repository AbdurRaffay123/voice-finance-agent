import { create } from 'zustand';
import type { Period } from '@/lib/dates';

/** UI state shared by screens. Never money or ledger data: that always comes from SQLite. */
interface UiStore {
  /** Period chosen on Insights; null until the user or the screen picks one. */
  period: Period | null;
  setPeriod: (p: Period) => void;
}
export const useUiStore = create<UiStore>((set) => ({ period: null, setPeriod: (period) => set({ period }) }));

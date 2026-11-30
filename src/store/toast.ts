import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'info';
export interface ToastAction { label: string; /** Usually Undo. Runs once; a failure is shown as an error toast. */ onPress: () => void | Promise<void> }
export interface ToastInput { message: string; tone: ToastTone; action?: ToastAction; /** Milliseconds. 5 s, or 10 s with an action. */ duration?: number }
export interface ToastItem extends ToastInput { id: number; duration: number }
interface ToastStore { current: ToastItem | null; show: (t: ToastInput) => void; dismiss: (id: number) => void }

let seq = 0;
export const useToastStore = create<ToastStore>((set) => ({
  current: null,
  show: (t) => set({ current: { ...t, id: ++seq, duration: t.duration ?? (t.action ? 10_000 : 5_000) } }),
  dismiss: (id) => set((s) => (s.current?.id === id ? { current: null } : s)),
}));
/** Callable from anywhere, also outside React. A new toast replaces the one on screen. */
export const showToast = (t: ToastInput): void => useToastStore.getState().show(t);

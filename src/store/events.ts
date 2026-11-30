/** One bus for "this data changed". Every write calls notifyChanged after the DB confirms; every useQueryState listens. */
export const TOPICS = ['transactions', 'people', 'categories', 'settings', 'attachments', 'budgets', 'batches', 'rates', 'learned'] as const;
export type DataTopic = (typeof TOPICS)[number];
type Listener = () => void;
const listeners = new Map<DataTopic, Set<Listener>>();

export function onChanged(topics: readonly DataTopic[], fn: Listener): () => void {
  for (const t of topics) {
    const set = listeners.get(t) ?? new Set<Listener>();
    listeners.set(t, set.add(fn));
  }
  return () => { for (const t of topics) listeners.get(t)?.delete(fn); };
}
/** A listener on several of these topics runs once. One failing listener never stops the others or the write that called this. */
export function notifyChanged(...topics: DataTopic[]): void {
  const once = new Set<Listener>();
  for (const t of topics) listeners.get(t)?.forEach((fn) => once.add(fn));
  for (const fn of once) { try { fn(); } catch { /* a screen's refresh problem is shown by that screen */ } }
}
/** After a restore or a bulk import. */
export const notifyAllChanged = (): void => notifyChanged(...TOPICS);

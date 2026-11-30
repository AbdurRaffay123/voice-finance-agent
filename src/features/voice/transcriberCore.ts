import { LibError } from '@/lib/currency';
import { RATE, splitAtQuiet } from './pcm';

export interface RunOptions { prompt: string; onProgress: (percent: number) => void }
export interface Model { run(pcm: Int16Array, o: RunOptions): { promise: Promise<{ text: string; aborted: boolean }>; stop(): Promise<void> }; release(): Promise<void> }
export interface Transcriber {
  /** Text of each part, in order. Rejects with [TRANSCRIBE_CANCELLED] after cancel, [TRANSCRIBE_BUSY] while another recording runs. */
  transcribe(key: string, pcm: Int16Array, o: RunOptions): Promise<string[]>;
  cancel(): Promise<void>; busyWith(): string | null;
  /** In the background the model's memory is given back: at once when idle, otherwise when the job ends. */
  setBackground(on: boolean): void;
}
interface Job { key: string; cancelled: boolean; stop: (() => Promise<void>) | null }
/** Longer recordings run in parts, so the phone never needs one huge buffer. */
export const PART_SECONDS = 300;

/** `which` names the model to use now; when it changes (another one was imported) the loaded one is released first. */
export function createTranscriber(load: (name: string) => Promise<Model>, which: () => Promise<string>): Transcriber {
  let model: Promise<Model> | null = null, job = null as Job | null, background = false;
  let loaded = '';
  const release = (): void => {
    const m = model;
    model = null;
    if (m) void m.then((x) => x.release()).catch(() => undefined); // memory is freed by the phone anyway if this fails
  };
  const get = async (): Promise<Model> => {
    const name = await which();
    if (model && name !== loaded) release();
    loaded = name;
    const mine = (model ??= load(name).catch((e: unknown) => { model = null; throw e; }));
    return mine;
  };
  return {
    busyWith: () => job?.key ?? null,
    setBackground: (on) => { background = on; if (on && !job) release(); },
    cancel: async () => {
      if (!job) return;
      job.cancelled = true;
      await job.stop?.();
    },
    transcribe: async (key, pcm, o) => {
      if (job) throw new LibError('TRANSCRIBE_BUSY', 'Another recording is being turned into text. Wait until it is done.');
      const mine: Job = { key, cancelled: false, stop: null };
      job = mine;
      const check = () => { if (mine.cancelled) throw new LibError('TRANSCRIBE_CANCELLED', 'You stopped this. The recording is still saved on this phone.'); };
      try {
        const m = await get();
        check();
        const parts = splitAtQuiet(pcm, PART_SECONDS * RATE), out: string[] = [];
        let done = 0, shown = -1;
        for (const part of parts) {
          const run = m.run(part, { prompt: o.prompt, onProgress: (p) => {
            const all = Math.min(99, Math.floor(((done + (part.length * Math.max(0, Math.min(100, p))) / 100) / Math.max(1, pcm.length)) * 100));
            if (!mine.cancelled && all > shown) { shown = all; o.onProgress(all); }
          } });
          mine.stop = run.stop;
          const r = await run.promise;
          mine.stop = null;
          check();
          if (r.aborted) throw new LibError('TRANSCRIBE_STOPPED', 'The phone stopped this before it was finished.');
          out.push(r.text);
          done += part.length;
        }
        return out;
      } catch (e) {
        check(); // a stopped job may fail in its own way; the user only needs to know it was stopped
        throw e;
      } finally {
        job = null;
        if (background) release();
      }
    },
  };
}

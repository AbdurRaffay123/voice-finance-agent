import { errorLine } from '@/components/errorInfo';
import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import { concat, levelDb, makeLoudnessWatch, makeResampler, meterHeight, msOf, RATE, toMono, type Loudness, type Resampler } from './pcm';

export type RecStatus = 'idle' | 'starting' | 'listening' | 'pausing' | 'paused' | 'finishing';
/** Why it is paused. interrupted = the microphone stopped sending sound (a call or another app). */
export type PauseReason = 'user' | 'background' | 'interrupted' | 'limit' | 'error';
export interface RecSnapshot { status: RecStatus; id: string | null; /** Sound really recorded, so it stands still while paused. */ ms: number; pause: PauseReason | null; loudness: Loudness; error: unknown }
export interface MicBuffer { data: ArrayBuffer; sampleRate: number; channels: number }
export interface Mic { /** Resolves when the last buffers have arrived. */ stop(): Promise<void> }
export interface RecorderDeps {
  openMic(onBuffer: (b: MicBuffer) => void, onEnded: () => void): Promise<Mic>;
  /** Saves the draft row and makes the empty encrypted file. */
  begin(id: string): Promise<void>;
  /** Appends encrypted sound; after a failure the same call may be made again. */
  append(id: string, pcm: Int16Array): Promise<void>;
  /** Removes the draft row and the file. */
  discard(id: string): Promise<void>;
  makeId(): string;
  now(): number;
  maxMs: number;
}
/** A kill loses at most this much. */
export const FLUSH_MS = 2000, SILENT_MIC_MS = 3000;

export interface Recorder {
  get(): RecSnapshot; subscribe(fn: () => void): () => void; onLevel(fn: (height: number) => void): () => void;
  start(): Promise<void>; pause(why: PauseReason): Promise<void>; resume(): Promise<void>; stop(): Promise<{ id: string; ms: number }>; cancel(): Promise<void>;
  /** Leaves a paused recording as a draft for later. */ leave(): Promise<void>;
  /** Call about twice a second: notices a microphone that went dead. */ tick(): void;
}
const IDLE: RecSnapshot = { status: 'idle', id: null, ms: 0, pause: null, loudness: 'ok', error: null };

export function createRecorder(d: RecorderDeps): Recorder {
  let snap = IDLE, mic: Mic | null = null, resampler: Resampler | null = null, rate = 0, watch = makeLoudnessWatch();
  let samples = 0, waiting: Int16Array[] = [], waitingSamples = 0, lastBuffer = 0, askedPause: PauseReason | null = null;
  let writing: Promise<void> = Promise.resolve(), segment = 0, fault: unknown = null, failedWrites = 0, flushing = false, retryAt = 0;
  const subs = new Set<() => void>(), levels = new Set<(h: number) => void>();
  const set = (p: Partial<RecSnapshot>) => { snap = { ...snap, ...p }; subs.forEach((f) => f()); };
  const bad = (what: string) => new LibError('REC_STATE', `Cannot ${what} while the recorder is ${snap.status}.`);

  /** One write at a time, in order. Sound stays in memory until its write is confirmed. */
  const flush = (): Promise<void> => {
    writing = writing.catch(() => undefined).then(async () => {
      const id = snap.id;
      if (id === null || waiting.length === 0) return;
      const pcm = concat(waiting);
      // Frames stay small after a long outage.
      for (let at = 0; at < pcm.length; at += RATE * 8) {
        await d.append(id, pcm.slice(at, at + RATE * 8));
        // Drop exactly what is now on disk, so a later failure never writes it twice.
        let left = Math.min(RATE * 8, pcm.length - at);
        waitingSamples -= left;
        while (left > 0) {
          const head = waiting[0]!;
          if (head.length <= left) { left -= head.length; waiting.shift(); } else { waiting[0] = head.slice(left); left = 0; }
        }
      }
    });
    return writing;
  };
  const keep = (x: Int16Array): void => {
    const room = Math.max(0, Math.ceil((d.maxMs * RATE) / 1000) - samples), y = x.length > room ? x.slice(0, room) : x;
    if (y.length === 0) return;
    waiting.push(y); waitingSamples += y.length; samples += y.length;
  };
  const onBuffer = (mine: number) => (b: MicBuffer): void => {
    if (mine !== segment || (snap.status !== 'listening' && snap.status !== 'pausing' && snap.status !== 'starting')) return;
    lastBuffer = d.now();
    const mono = toMono(b.data, b.channels);
    if (mono.length === 0) return;
    if (!resampler || rate !== b.sampleRate) {
      if (resampler) keep(resampler.flush());
      resampler = makeResampler(b.sampleRate); rate = b.sampleRate;
    }
    const db = levelDb(mono);
    keep(resampler.push(mono));
    if (snap.status === 'listening') {
      const loudness = watch.push(db, (mono.length * 1000) / b.sampleRate), ms = msOf(samples), h = meterHeight(db);
      levels.forEach((f) => f(h));
      if (loudness !== snap.loudness || Math.floor(ms / 1000) !== Math.floor(snap.ms / 1000)) set({ loudness, ms });
      else snap = { ...snap, ms };
      if (ms >= d.maxMs) { void pause('limit').catch(() => undefined); return; }
    }
    // After a failure the next try waits for two more seconds of sound.
    if (flushing || waitingSamples < Math.max((RATE * FLUSH_MS) / 1000, retryAt)) return;
    flushing = true;
    void flush().then(() => { failedWrites = 0; retryAt = 0; }, () => {
      retryAt = waitingSamples + (RATE * FLUSH_MS) / 1000;
      if (++failedWrites >= 3) void pause('error').catch(() => undefined);
    }).finally(() => { flushing = false; });
  };
  const openMic = async (): Promise<void> => {
    const mine = ++segment;
    resampler = null; rate = 0; watch = makeLoudnessWatch(); lastBuffer = d.now(); fault = null; failedWrites = 0; retryAt = 0;
    mic = await d.openMic((b) => { try { onBuffer(mine)(b); } catch (e) { fault = e; void pause('error').catch(() => undefined); } },
      () => { if (mine === segment) void pause('interrupted').catch(() => undefined); });
    lastBuffer = d.now();
    set({ status: 'listening', pause: null, loudness: 'ok', error: null });
    const why = askedPause;
    askedPause = null;
    if (why) await pause(why);
  };
  const closeMic = async (): Promise<void> => {
    const m = mic;
    mic = null;
    let error: unknown = null;
    try { await m?.stop(); } catch (e) { error = e; }
    segment++; // late buffers of this segment are ignored from here
    if (resampler) keep(resampler.flush());
    resampler = null;
    levels.forEach((f) => f(0));
    if (error) throw error;
  };
  let pausing: Promise<void> | null = null;
  async function pause(why: PauseReason): Promise<void> {
    if (snap.status === 'starting') { askedPause = why; return; }
    if (snap.status === 'pausing') return pausing ?? undefined;
    if (snap.status !== 'listening') return;
    set({ status: 'pausing', pause: why });
    pausing = (async () => {
      let error: unknown = null;
      try { await closeMic(); } catch (e) { error = e; }
      try { await flush(); } catch (e) { error = e; }
      error = fault ?? error;
      set({ status: 'paused', pause: error === null ? (why === 'error' ? 'interrupted' : why) : 'error', ms: msOf(samples), loudness: 'ok', error });
      pausing = null;
    })();
    return pausing;
  }
  const clear = () => { samples = 0; waiting = []; waitingSamples = 0; askedPause = null; snap = IDLE; subs.forEach((f) => f()); };

  return {
    get: () => snap,
    subscribe: (f) => { subs.add(f); return () => { subs.delete(f); }; },
    onLevel: (f) => { levels.add(f); return () => { levels.delete(f); }; },
    pause,
    start: async () => {
      if (snap.status !== 'idle') throw bad('start');
      const id = d.makeId();
      samples = 0; waiting = []; waitingSamples = 0; askedPause = null;
      set({ ...IDLE, status: 'starting', id });
      let begun = false;
      try { await d.begin(id); begun = true; await openMic(); }
      catch (error) {
        // Nothing was recorded, so nothing is kept. A failed clean-up must not hide the real problem.
        if (begun) await d.discard(id).catch(() => undefined);
        clear();
        throw error;
      }
    },
    resume: async () => {
      if (snap.status !== 'paused' || snap.pause === 'limit') throw bad('resume');
      const before = snap.pause;
      set({ status: 'starting' });
      try { await flush(); await openMic(); }
      catch (error) { set({ status: 'paused', pause: before, error }); throw error; }
    },
    stop: async () => {
      if (snap.status === 'listening') await pause('user'); else if (snap.status === 'pausing') await pausing;
      if (snap.status !== 'paused' || snap.id === null) throw bad('stop');
      const { id, pause: was } = snap;
      set({ status: 'finishing' });
      try { await flush(); } catch (error) { set({ status: 'paused', pause: 'error', error }); throw error; }
      const ms = msOf(samples);
      if (ms < 500) { set({ status: 'paused', pause: was }); throw new LibError('REC_EMPTY', 'Nothing was recorded yet.'); }
      clear();
      return { id, ms };
    },
    cancel: async () => {
      if (snap.status === 'listening') await pause('user'); else if (snap.status === 'pausing') await pausing;
      if (snap.status !== 'paused' || snap.id === null) throw bad('cancel');
      const { id, pause: was } = snap;
      set({ status: 'finishing' });
      try { await writing.catch(() => undefined); await d.discard(id); } catch (error) { set({ status: 'paused', pause: was, error }); throw error; }
      clear();
    },
    leave: async () => {
      if (snap.status === 'listening') await pause('user'); else if (snap.status === 'pausing') await pausing;
      if (snap.status !== 'paused') throw bad('leave');
      try { await flush(); } catch (error) { set({ pause: 'error', error }); throw error; }
      clear();
    },
    tick: () => { if (snap.status === 'listening' && d.now() - lastBuffer >= SILENT_MIC_MS) void pause('interrupted').catch(() => undefined); },
  };
}
export const pauseText = (s: RecSnapshot): string => {
  switch (s.pause) {
    case 'background': return 'Paused because you left the app or the screen turned off. Nothing was lost.';
    case 'interrupted': return 'Paused because the microphone stopped. A call or another app may be using it. Nothing was lost.';
    case 'limit': return `You reached the longest recording, ${LIMITS.recordingSeconds / 60} minutes. Tap Done to continue.`;
    case 'error': return `Paused because of a problem. ${errorLine(s.error)}`;
    default: return 'Paused. Take your time, nothing is being recorded.';
  }
};
export const clock = (ms: number): string => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

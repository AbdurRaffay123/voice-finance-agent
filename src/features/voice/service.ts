import { AudioModule, requestRecordingPermissionsAsync, getRecordingPermissionsAsync, setAudioModeAsync, type AudioStreamBuffer, type AudioStreamStatus } from 'expo-audio';
import { AppState } from 'react-native';
import { getDb } from '@/db/client';
import type { SqlDb } from '@/db/sqldb';
import { makeId } from '@/features/app/ids';
import { deleteFiles } from '@/features/receipts';
import { LibError } from '@/lib/currency';
import { LIMITS } from '@/lib/limits';
import { notifyChanged } from '@/store/events';
import * as store from './audioStore';
import { beginDraft, cleanUp, discardDraft, toText, type CleanOps, type FileOps } from './flow';
import { RATE } from './pcm';
import { createRecorder, type Mic, type MicBuffer } from './recorderCore';
import { transcriber } from './whisper';

const tell = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const wait = (ms: number): Promise<void> => new Promise((ok) => { setTimeout(ok, ms); });

export const fileOps: FileOps = { deleteAudio: store.deleteRecording, deletePhotos: deleteFiles };

async function openMic(onBuffer: (b: MicBuffer) => void, onEnded: () => void): Promise<Mic> {
  await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }).catch(() => undefined); // only iOS needs it; start() below is what must work
  // eslint-disable-next-line import/namespace -- AudioModule is the native module object, as in expo-audio's own useAudioStream
  const s = new AudioModule.AudioStream({ sampleRate: RATE, channels: 1, encoding: 'int16' });
  let closing = false;
  const a = s.addListener('audioStreamBuffer', (b: AudioStreamBuffer) => onBuffer(b));
  const b = s.addListener('audioStreamStatus', (st: AudioStreamStatus) => { if (!st.isStreaming && !closing) onEnded(); });
  const drop = () => { a.remove(); b.remove(); try { s.release(); } catch { /* already released */ } };
  try { await s.start(); } catch (e) { closing = true; drop(); throw new LibError('MIC_START', `The microphone could not be started. ${tell(e)}`); }
  return { stop: async () => {
    closing = true;
    try { s.stop(); await wait(200); /* buffers already on their way */ } finally { drop(); }
  } };
}

/** One per app, so a recording survives screen changes. */
export const recorder = createRecorder({
  openMic, makeId, now: () => Date.now(), maxMs: LIMITS.recordingSeconds * 1000,
  begin: async (id) => { const db = await getDb(); await beginDraft(db, id, Date.now()); await store.createRecording(id).catch(async (e: unknown) => { await discardDraft(db, id, 'delete', fileOps).catch(() => undefined); throw e; }); notifyChanged('batches'); },
  append: store.appendRecording,
  discard: async (id) => { await discardDraft(await getDb(), id, 'delete', fileOps); notifyChanged('batches'); },
});

let timer: ReturnType<typeof setInterval> | null = null;
recorder.subscribe(() => {
  const on = recorder.get().status === 'listening';
  if (on && timer === null) timer = setInterval(recorder.tick, 500);
  if (!on && timer !== null) { clearInterval(timer); timer = null; }
});
// A call, another app or the screen going off: pause, keep everything. Android gives background apps only silence.
AppState.addEventListener('change', (s) => {
  if (s === 'background') void recorder.pause('background').catch(() => undefined);
  if (s !== 'inactive') transcriber.setBackground(s === 'background');
});

export type MicAccess = 'granted' | 'ask' | 'blocked';
const access = (p: { granted: boolean; canAskAgain: boolean }): MicAccess => (p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked');
export const micAccess = async (): Promise<MicAccess> => access(await getRecordingPermissionsAsync());
export const askMic = async (): Promise<MicAccess> => access(await requestRecordingPermissionsAsync());

export interface TextSettings { baseCurrency: string; retentionDays: number }
/** One running job per recording: leaving the screen and coming back shows the same job, it is not started twice. */
export interface TextJob { promise: Promise<string>; /** null until the speech model has started. */ percent: () => number | null; onPercent: (fn: () => void) => () => void }
const jobs = new Map<string, TextJob>(), stopped = new Set<string>();
export function textJob(db: SqlDb, id: string, s: TextSettings): TextJob {
  const old = jobs.get(id);
  if (old) return old;
  let percent: number | null = null;
  stopped.delete(id);
  const subs = new Set<() => void>();
  const job: TextJob = {
    percent: () => percent, onPercent: (f) => { subs.add(f); return () => { subs.delete(f); }; },
    promise: toText(db, id, {
      readAudio: store.readRecording, now: () => Date.now(), ...s,
      transcribe: async (key, pcm, prompt, onProgress) => {
        // Stopped while the sound was still being read.
        if (stopped.has(id)) throw new LibError('TRANSCRIBE_CANCELLED', 'You stopped this. The recording is still saved on this phone.');
        return transcriber.transcribe(key, pcm, { prompt, onProgress });
      },
    }, (p) => { percent = p; subs.forEach((f) => f()); }).finally(() => { jobs.delete(id); }),
  };
  jobs.set(id, job);
  return job;
}
/** Stops the running job; its promise rejects with [TRANSCRIBE_CANCELLED]. */
export async function cancelText(id: string): Promise<void> {
  stopped.add(id);
  if (transcriber.busyWith() === id) await transcriber.cancel();
}

const cleanOps: CleanOps = { ...fileOps, audioSize: store.recordingSize, listAudio: store.listRecordings, dropReplays: store.dropReplays, now: () => Date.now(), activeId: () => recorder.get().id };
let cleaned = false;
/** Safe to call from anywhere, runs once per launch. Housekeeping: it never shows an error and is tried again next launch. */
export async function cleanUpOnce(db: SqlDb): Promise<void> {
  if (cleaned) return;
  cleaned = true;
  try {
    const r = await cleanUp(db, cleanOps);
    if (r.expired + r.empty > 0) notifyChanged('batches');
  } catch { cleaned = false; }
}

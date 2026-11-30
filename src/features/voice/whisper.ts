import { initWhisper, type TranscribeResult } from 'whisper.rn/index';
import { importedModelPath } from '@/features/settings/modelStore';
import { LibError } from '@/lib/currency';
import { RATE } from './pcm';
import { createTranscriber, type Model } from './transcriberCore';

/** Copied into the app by plugins/withPrivateAndroid. Nothing is ever downloaded. */
const MODEL_ASSET = 'models/ggml-base.en-q5_1.bin';
const tell = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** Whisper ignores sound shorter than one second. */
const MIN_SAMPLES = Math.ceil(RATE * 1.2);

async function load(name: string): Promise<Model> {
  const own = name === MODEL_ASSET;
  try {
    const ctx = await initWhisper({ filePath: name, isBundleAsset: own, useGpu: false });
    return {
      release: () => ctx.release(),
      run: (pcm, o) => {
        const exact = new Int16Array(Math.max(pcm.length, MIN_SAMPLES));
        exact.set(pcm);
        // Native threads do the work; only progress comes back to this thread.
        const job = ctx.transcribeData(exact.buffer, { language: 'en', prompt: o.prompt, beamSize: 5, onProgress: o.onProgress });
        return { stop: job.stop, promise: job.promise.then(
          (r: TranscribeResult) => ({ text: r.result, aborted: r.isAborted }),
          (e: unknown) => { throw new LibError('TRANSCRIBE_FAILED', `The recording could not be turned into text: ${tell(e)}`); },
        ) };
      },
    };
  } catch (e) { throw new LibError('WHISPER_LOAD', own ? `The speech model could not be started: ${tell(e)}` : `The imported speech model could not be started. Remove it in Settings, Voice, to use the built-in one. ${tell(e)}`); }
}
/** One per app. The model is loaded at the first recording, not at start-up. */
export const transcriber = createTranscriber(load, async () => (await importedModelPath()) ?? MODEL_ASSET);

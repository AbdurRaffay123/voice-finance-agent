import { LibError } from '@/lib/currency';

/** First bytes of a whisper.cpp "ggml" model: magic, then 11 little-endian numbers. */
export const MODEL_HEAD = 48;
const MAGIC = 0x67676d6c, ENGLISH_VOCAB = 51864, MB = 1024 * 1024;
const SIZES: Readonly<Record<number, { name: string; layers: number; min: number; max: number; about: string }>> = {
  384: { name: 'tiny.en', layers: 4, min: 25 * MB, max: 160 * MB, about: 'Fastest, makes more mistakes' },
  512: { name: 'base.en', layers: 6, min: 45 * MB, max: 300 * MB, about: 'Good balance' },
  768: { name: 'small.en', layers: 12, min: 140 * MB, max: 1000 * MB, about: 'Most accurate, slow and needs a strong phone' },
};
const FORMATS: Readonly<Record<number, string>> = { 0: 'full size', 1: 'half size', 2: 'q4_0', 3: 'q4_1', 7: 'q8_0', 8: 'q5_0', 9: 'q5_1' };
export interface ModelInfo { name: string; format: string; about: string; bytes: number }
export const MODEL_FILE_MAX = 1000 * MB;
/** In the app itself; the parity test reads the real file. */
export const BUNDLED: ModelInfo = { name: 'base.en', format: 'q5_1', about: SIZES[512]!.about, bytes: 59_721_011 };

/** Refuses anything that is not a complete English model this app can use, before it is copied in. */
export function readModel(head: Uint8Array, bytes: number): ModelInfo {
  if (head.length < MODEL_HEAD) throw new LibError('MODEL_NOT_VALID', 'This file is too small to be a speech model. Choose a whisper file that ends in .bin.');
  const v = new DataView(head.buffer, head.byteOffset, head.byteLength), n = (i: number) => v.getInt32(i * 4, true);
  if (v.getUint32(0, true) !== MAGIC) throw new LibError('MODEL_NOT_VALID', 'This is not a whisper "ggml" speech model. Choose a file such as ggml-base.en.bin.');
  const vocab = n(1), audioCtx = n(2), audioState = n(3), audioLayers = n(5), textCtx = n(6), textState = n(7), textLayers = n(9), mels = n(10), ftype = n(11);
  if (vocab === ENGLISH_VOCAB + 1 || vocab === ENGLISH_VOCAB + 2) throw new LibError('MODEL_NOT_ENGLISH', 'This model is for many languages. Choose an English one: its name ends in .en.');
  const size = SIZES[audioState];
  if (audioState === 1024 || audioState === 1280) throw new LibError('MODEL_TOO_BIG', 'This model is too large for a phone. Choose tiny.en, base.en or small.en.');
  if (vocab !== ENGLISH_VOCAB || audioCtx !== 1500 || textCtx !== 448 || mels !== 80 || !size || textState !== audioState || audioLayers !== size.layers || textLayers !== size.layers) {
    throw new LibError('MODEL_NOT_VALID', 'This speech model has a shape the app does not know. Choose tiny.en, base.en or small.en.');
  }
  const format = FORMATS[ftype % 1000];
  if (ftype < 0 || format === undefined) throw new LibError('MODEL_NOT_VALID', 'This speech model has a number format the app does not know.');
  if (bytes < size.min || bytes > size.max) throw new LibError('MODEL_SIZE', `The file is ${Math.round(bytes / MB)} MB. A ${size.name} model has ${size.min / MB} to ${size.max / MB} MB, so this copy is not complete. Copy it again.`);
  return { name: size.name, format, about: size.about, bytes };
}

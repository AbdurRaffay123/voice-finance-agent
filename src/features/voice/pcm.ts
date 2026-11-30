/** Pure audio helpers. Everything the app keeps is 16 kHz, mono, signed 16-bit little-endian. */
export const RATE = 16000;
export const msOf = (samples: number): number => Math.floor((samples * 1000) / RATE);

/** Copies one interleaved int16 buffer into mono. A trailing half sample is ignored. */
export function toMono(data: ArrayBuffer, channels: number): Int16Array {
  const all = new Int16Array(data.slice(0, data.byteLength - (data.byteLength % 2)));
  if (channels <= 1) return all;
  const out = new Int16Array(Math.floor(all.length / channels));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += all[i * channels + c]!;
    out[i] = Math.round(sum / channels);
  }
  return out;
}
export function concat(parts: readonly Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

export interface Resampler { push(x: Int16Array): Int16Array; /** The last samples, still inside the filter. */ flush(): Int16Array }
/** Windowed-sinc, any whole rate to 16 kHz, streaming: the result does not depend on how the input was cut into buffers. */
export function makeResampler(inRate: number): Resampler {
  if (!Number.isInteger(inRate) || inRate < 4000 || inRate > 192000) throw new Error(`[AUDIO_RATE] The microphone gave an unusable sample rate (${inRate}).`);
  if (inRate === RATE) return { push: (x) => x, flush: () => new Int16Array(0) };
  const g = gcd(inRate, RATE), L = RATE / g, M = inRate / g;
  const cut = Math.min(1, L / M) * 0.92, W = Math.ceil(12 * Math.max(1, M / L));
  const rows = new Map<number, Float32Array>();
  const row = (phase: number): Float32Array => {
    const old = rows.get(phase);
    if (old) return old;
    const r = new Float32Array(2 * W);
    let sum = 0;
    for (let k = 0; k < 2 * W; k++) {
      const d = k - (W - 1) - phase / L, x = Math.PI * cut * d;
      const v = (x === 0 ? 1 : Math.sin(x) / x) * (0.5 + 0.5 * Math.cos((Math.PI * d) / W));
      r[k] = v; sum += v;
    }
    for (let k = 0; k < 2 * W; k++) r[k] = r[k]! / sum;
    rows.set(phase, r);
    return r;
  };
  // tail[0] is input sample number `first`; W-1 zeros stand before the recording.
  let tail = new Int16Array(W - 1), first = -(W - 1), total = 0, n = 0, done = false;
  const run = (x: Int16Array, last: boolean): Int16Array => {
    total += x.length;
    const pad = last ? W : 0, buf = new Int16Array(tail.length + x.length + pad);
    buf.set(tail); buf.set(x, tail.length);
    const end = first + buf.length, out: number[] = [];
    for (;;) {
      const base = Math.floor((n * M) / L);
      if (base + W >= end || (last && base >= total)) break;
      const r = row((n * M) % L), at = base - (W - 1) - first;
      let v = 0;
      for (let k = 0; k < r.length; k++) v += r[k]! * buf[at + k]!;
      out.push(Math.max(-32768, Math.min(32767, Math.round(v))));
      n++;
    }
    const keep = Math.max(0, Math.floor((n * M) / L) - (W - 1) - first);
    tail = buf.slice(Math.min(keep, buf.length));
    first += Math.min(keep, buf.length);
    return Int16Array.from(out);
  };
  return {
    push: (x) => run(x, false),
    flush: () => { if (done) return new Int16Array(0); done = true; return run(new Int16Array(0), true); },
  };
}

/** Loudness in dB below full scale; -100 means no signal at all. */
export function levelDb(x: Int16Array): number {
  if (x.length === 0) return -100;
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i]! * x[i]!;
  return sum === 0 ? -100 : Math.max(-100, 10 * Math.log10(sum / x.length / (32768 * 32768)));
}
/** 0 to 1 for the meter: -60 dB is empty, -12 dB is full. */
export const meterHeight = (db: number): number => Math.max(0, Math.min(1, (db + 60) / 48));

export const QUIET_DB = -50, SPEECH_DB = -40;
export type Loudness = 'ok' | 'quiet' | 'silent';
/** Too quiet: nothing over -50 dB for 4 s (10 s after good speech, so thinking is not a warning). Silent: nothing at all for 4 s. */
export function makeLoudnessWatch(): { push(db: number, ms: number): Loudness } {
  let spoken = 0, quietFor = 0, silentFor = 0;
  return { push: (db, ms) => {
    if (db >= SPEECH_DB) spoken += ms;
    quietFor = db >= QUIET_DB ? 0 : quietFor + ms;
    silentFor = db > -100 ? 0 : silentFor + ms;
    if (silentFor >= 4000) return 'silent';
    return quietFor >= (spoken >= 500 ? 10000 : 4000) ? 'quiet' : 'ok';
  } };
}

/** 44-byte header plus samples. */
export function wavBytes(pcm: Int16Array): Uint8Array {
  const bytes = pcm.length * 2, out = new Uint8Array(44 + bytes), v = new DataView(out.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); text(8, 'WAVE'); text(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, bytes, true);
  out.set(new Uint8Array(pcm.buffer, pcm.byteOffset, bytes), 44);
  return out;
}

/** Parts of at most `max` samples, cut at the quietest 0.2 s of the last third, so long recordings do not need one huge buffer. */
export function splitAtQuiet(pcm: Int16Array, max: number): Int16Array[] {
  const out: Int16Array[] = [], step = RATE / 5;
  let from = 0;
  while (pcm.length - from > max) {
    let best = from + max, low = Infinity;
    for (let at = from + Math.floor((max * 2) / 3); at + step <= from + max; at += step) {
      const db = levelDb(pcm.subarray(at, at + step));
      if (db <= low) { low = db; best = at + step / 2; }
    }
    out.push(pcm.subarray(from, best));
    from = best;
  }
  out.push(pcm.subarray(from));
  return out;
}

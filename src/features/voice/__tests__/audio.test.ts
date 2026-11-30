import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { concat, levelDb, makeLoudnessWatch, makeResampler, meterHeight, msOf, RATE, splitAtQuiet, toMono, wavBytes } from '../pcm';
import { audioIdOf, audioPathFor, type Aead, isEmptyRecording, MAGIC, openAll, sealFrame } from '../sealed';

const sine = (hz: number, rate: number, seconds: number, amp = 10000) => Int16Array.from({ length: Math.round(rate * seconds) }, (_, i) => Math.round(amp * Math.sin((2 * Math.PI * hz * i) / rate)));
const rms = (x: Int16Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const all = (rate: number, x: Int16Array, size: number) => {
  const r = makeResampler(rate), out: Int16Array[] = [];
  for (let i = 0; i < x.length; i += size) out.push(r.push(x.slice(i, i + size)));
  return concat([...out, r.flush()]);
};

describe('pcm', () => {
  test.each([8000, 11025, 22050, 44100, 48000])('%i Hz becomes 16 kHz: same length in time, same loudness, same pitch', (rate) => {
    const y = all(rate, sine(440, rate, 1), 1600);
    expect(Math.abs(y.length - RATE)).toBeLessThanOrEqual(1);
    const mid = y.slice(2000, 14000);
    expect(rms(mid)).toBeGreaterThan(10000 / Math.SQRT2 * 0.98);
    expect(rms(mid)).toBeLessThan(10000 / Math.SQRT2 * 1.02);
    let ups = 0;
    for (let i = 1; i < mid.length; i++) if (mid[i - 1]! < 0 && mid[i]! >= 0) ups++;
    expect(Math.abs(ups - 440 * (mid.length / RATE))).toBeLessThanOrEqual(2);
  });
  test.each([44100, 48000])('%i Hz: a tone above 8 kHz is filtered out, not folded into speech', (rate) => {
    expect(rms(all(rate, sine(11000, rate, 1), 4800).slice(2000, 14000))).toBeLessThan(120);
  });
  test.each([44100, 48000, 8000])('%i Hz: the cut into buffers changes nothing', (rate) => {
    const x = sine(300, rate, 0.5);
    expect(all(rate, x, 37)).toEqual(all(rate, x, x.length));
  });
  test('16 kHz passes through untouched; a silly rate is refused', () => {
    const x = sine(300, RATE, 0.1);
    expect(all(RATE, x, 100)).toEqual(x);
    expect(() => makeResampler(0)).toThrow('[AUDIO_RATE]');
  });
  test('stereo is averaged, odd bytes are ignored', () => {
    expect([...toMono(Int16Array.from([100, 300, -10, -30]).buffer, 2)]).toEqual([200, -20]);
    expect(toMono(new Uint8Array([1, 0, 2]).buffer, 1)).toHaveLength(1);
  });
  test('levels', () => {
    expect(levelDb(new Int16Array(100))).toBe(-100);
    expect(levelDb(sine(440, RATE, 1, 32767))).toBeCloseTo(-3, 0);
    expect(meterHeight(-100)).toBe(0); expect(meterHeight(-12)).toBe(1);
    expect(msOf(RATE * 2)).toBe(2000);
  });
  test('loudness warnings: 4 s quiet, 10 s after good speech, none while speaking', () => {
    const quiet = makeLoudnessWatch();
    for (let i = 0; i < 39; i++) expect(quiet.push(-60, 100)).toBe('ok');
    expect(quiet.push(-60, 100)).toBe('quiet');
    expect(quiet.push(-30, 100)).toBe('ok');
    const spoke = makeLoudnessWatch();
    for (let i = 0; i < 5; i++) spoke.push(-25, 100);
    for (let i = 0; i < 99; i++) expect(spoke.push(-60, 100)).toBe('ok');
    expect(spoke.push(-60, 100)).toBe('quiet');
    const dead = makeLoudnessWatch();
    for (let i = 0; i < 39; i++) dead.push(-100, 100);
    expect(dead.push(-100, 100)).toBe('silent');
  });
  test('WAV header', () => {
    const w = wavBytes(Int16Array.from([1, -1])), v = new DataView(w.buffer);
    expect(String.fromCharCode(...w.slice(0, 4))).toBe('RIFF');
    expect([v.getUint32(24, true), v.getUint16(22, true), v.getUint16(34, true), v.getUint32(40, true), w.length]).toEqual([16000, 1, 16, 4, 48]);
    expect([v.getInt16(44, true), v.getInt16(46, true)]).toEqual([1, -1]);
  });
  test('long sound is cut in the quiet place and nothing is lost', () => {
    const x = concat([sine(300, RATE, 1.8), new Int16Array(RATE * 0.4), sine(300, RATE, 1.8)]);
    const parts = splitAtQuiet(x, RATE * 2.4);
    expect(parts).toHaveLength(2);
    expect(concat(parts)).toEqual(x);
    expect(parts[0]!.length / RATE).toBeGreaterThan(1.8);
    expect(parts[0]!.length / RATE).toBeLessThan(2.2);
    expect(splitAtQuiet(x, x.length)).toHaveLength(1);
    expect(concat(splitAtQuiet(new Int16Array(RATE * 9), RATE))).toHaveLength(RATE * 9);
  });
});

const aeadFor = (key: Buffer): Aead => ({
  seal: (nonce, aad, plain) => { const c = createCipheriv('aes-256-gcm', key, nonce); c.setAAD(aad); return Uint8Array.from(Buffer.concat([c.update(plain), c.final(), c.getAuthTag()])); },
  open: (nonce, aad, body) => { const c = createDecipheriv('aes-256-gcm', key, nonce); c.setAAD(aad); c.setAuthTag(body.slice(-16)); return Uint8Array.from(Buffer.concat([c.update(body.slice(0, -16)), c.final()])); },
});
const join = (...xs: Uint8Array[]) => Uint8Array.from(Buffer.concat(xs));

describe('encrypted recording', () => {
  const aead = aeadFor(randomBytes(32));
  const frame = (i: number, plain: Uint8Array, id = 'a') => sealFrame(aead, id, i, randomBytes(12), plain);
  const p0 = randomBytes(3000), p1 = randomBytes(10), good = join(MAGIC, frame(0, p0), frame(1, p1));
  test('round trip, and the sound is not readable in the file', async () => {
    expect(await openAll(aead, 'a', good)).toEqual({ plain: join(p0, p1), torn: false });
    expect(Buffer.from(good).includes(p0.subarray(0, 16))).toBe(false);
    expect((await openAll(aead, 'a', MAGIC)).plain).toHaveLength(0);
  });
  test('a kill at any byte keeps every whole frame', async () => {
    const whole = MAGIC.length + frame(0, p0).length;
    for (let cut = whole; cut < good.length; cut++) {
      const r = await openAll(aead, 'a', good.slice(0, cut));
      expect(r.plain).toEqual(Uint8Array.from(p0));
      expect(r.torn).toBe(cut > whole);
    }
    expect((await openAll(aead, 'a', join(MAGIC, frame(0, p0), new Uint8Array(500)))).torn).toBe(true);
  });
  test('wrong key, other recording, swapped frames, changed bytes and other files are refused', async () => {
    await expect(openAll(aeadFor(randomBytes(32)), 'a', good)).rejects.toThrow('[AUDIO_KEY]');
    await expect(openAll(aead, 'b', good)).rejects.toThrow('[AUDIO_KEY]');
    await expect(openAll(aead, 'a', join(MAGIC, frame(0, p0), frame(2, p1), frame(1, p1)))).rejects.toThrow('[AUDIO_DAMAGED]');
    const bent = Uint8Array.from(good); bent[50]! ^= 1;
    await expect(openAll(aead, 'a', bent)).rejects.toThrow('[AUDIO_KEY]');
    await expect(openAll(aead, 'a', Uint8Array.from([1, 2, 3, 4, 5]))).rejects.toThrow('[AUDIO_FORMAT]');
    await expect(openAll(aead, 'a', join(MAGIC, frame(0, p0), Uint8Array.from([255, 255, 255, 255]), randomBytes(99)))).rejects.toThrow('[AUDIO_DAMAGED]');
  });
  test('bad input is refused', () => {
    expect(() => sealFrame(aead, 'a', 0, randomBytes(8), p1)).toThrow('[AUDIO_NONCE]');
    expect(() => sealFrame(aead, 'a', 0, randomBytes(12), new Uint8Array(0))).toThrow('[AUDIO_FRAME]');
  });
  test('file names', () => {
    expect(audioIdOf(audioPathFor('ab-12'))).toBe('ab-12');
    for (const p of ['recordings/../x.vla', '/recordings/a.vla', 'recordings/a.wav', 'recordings/.vla']) expect(() => audioIdOf(p)).toThrow('[AUDIO_PATH]');
    expect(isEmptyRecording(MAGIC.length)).toBe(true);
    expect(isEmptyRecording(good.length)).toBe(false);
  });
});

import { createRecorder, clock, pauseText, type MicBuffer, type RecorderDeps } from '../recorderCore';
import { concat, RATE } from '../pcm';

function rig(over: Partial<RecorderDeps> = {}) {
  const saved = new Map<string, Int16Array[]>(), discarded: string[] = [], mics: { feed: (ms: number, v?: number, rate?: number) => void; ended: () => void; stopped: boolean; drain: (() => void) | null }[] = [];
  let now = 0, n = 0, failAppend = 0;
  const deps: RecorderDeps = {
    openMic: async (onBuffer: (b: MicBuffer) => void, onEnded) => {
      const m = { stopped: false, ended: onEnded, drain: null as (() => void) | null, feed: (ms: number, v = 5000, rate = RATE) => {
        for (let t = 0; t < ms; t += 100) { now += 100; onBuffer({ data: new Int16Array((rate * Math.min(100, ms - t)) / 1000).fill(v).buffer, sampleRate: rate, channels: 1 }); }
      } };
      mics.push(m);
      return { stop: async () => { m.drain?.(); m.stopped = true; } };
    },
    begin: async (id) => { saved.set(id, []); },
    append: async (id, pcm) => { if (failAppend > 0) { failAppend--; throw new Error('[DISK_FULL] No space.'); } saved.get(id)!.push(pcm.slice()); },
    discard: async (id) => { discarded.push(id); saved.delete(id); },
    makeId: () => `r${++n}`, now: () => now, maxMs: 600000, ...over,
  };
  const r = createRecorder(deps);
  const tick = () => new Promise<void>((ok) => { setImmediate(ok); });
  return { r, saved, discarded, mics, tick, sound: (id: string) => concat(saved.get(id) ?? []), advance: (ms: number) => { now += ms; }, failNext: (k: number) => { failAppend = k; } };
}

test('pause stops the microphone, the clock stands still, resume adds a new segment, all merged', async () => {
  const t = rig();
  await t.r.start();
  t.mics[0]!.feed(3000, 1);
  await t.r.pause('user');
  expect(t.mics[0]!.stopped).toBe(true);
  expect(t.r.get()).toMatchObject({ status: 'paused', pause: 'user', ms: 3000 });
  t.advance(60000);
  t.mics[0]!.feed(500, 9); // late buffers of a closed segment
  expect(t.r.get().ms).toBe(3000);
  await t.r.resume();
  t.mics[1]!.feed(2000, 2, 48000);
  const done = await t.r.stop();
  expect(done.ms).toBe(5000);
  const s = t.sound(done.id);
  expect(s).toHaveLength(5 * RATE);
  expect(s[RATE]).toBe(1); expect(s[4 * RATE]).toBe(2);
  expect(s.includes(9)).toBe(false);
  expect(t.r.get().status).toBe('idle');
});
test('the last buffers that arrive while stopping are kept', async () => {
  const t = rig();
  await t.r.start();
  t.mics[0]!.feed(1000, 1);
  t.mics[0]!.drain = () => t.mics[0]!.feed(200, 7);
  const { id, ms } = await t.r.stop();
  expect(ms).toBe(1200);
  expect(t.sound(id).at(-1)).toBe(7);
});
test('sound reaches the disk while recording, so a kill loses at most two seconds', async () => {
  const t = rig();
  await t.r.start();
  t.mics[0]!.feed(9900, 1);
  await t.tick();
  expect(t.sound('r1').length).toBeGreaterThanOrEqual(8 * RATE - 1);
});
test('leaving the app pauses; also while the microphone is still opening', async () => {
  let open: (() => void) | null = null;
  const base = rig(), mics = base.mics;
  const t = rig({ openMic: async (b, e) => { await new Promise<void>((ok) => { open = ok; }); mics.push({ feed: () => undefined, ended: e, stopped: false, drain: null }); void b; return { stop: async () => { mics[0]!.stopped = true; } }; } });
  const starting = t.r.start();
  await t.tick();
  await t.r.pause('background');
  open!();
  await starting;
  expect(t.r.get()).toMatchObject({ status: 'paused', pause: 'background' });
  expect(mics[0]!.stopped).toBe(true);
});
test('a dead or stolen microphone pauses instead of recording nothing', async () => {
  const t = rig();
  await t.r.start();
  t.mics[0]!.feed(1000);
  t.advance(2900); t.r.tick();
  expect(t.r.get().status).toBe('listening');
  t.advance(200); t.r.tick();
  await t.tick();
  expect(t.r.get()).toMatchObject({ status: 'paused', pause: 'interrupted', ms: 1000 });
  await t.r.resume();
  t.mics[1]!.ended();
  await t.tick();
  expect(t.r.get()).toMatchObject({ status: 'paused', pause: 'interrupted' });
});
test('ten minute cap: exact length, paused, cannot resume, can be finished', async () => {
  const t = rig({ maxMs: 2050 });
  await t.r.start();
  t.mics[0]!.feed(5000);
  await t.tick();
  expect(t.r.get()).toMatchObject({ status: 'paused', pause: 'limit', ms: 2050 });
  await expect(t.r.resume()).rejects.toThrow('[REC_STATE]');
  const { id } = await t.r.stop();
  expect(t.sound(id)).toHaveLength(2.05 * RATE);
});
test('a failed write is tried again and never doubled or lost', async () => {
  const t = rig();
  await t.r.start();
  t.failNext(2);
  for (let i = 0; i < 8; i++) { t.mics[0]!.feed(1000, i + 1); await t.tick(); }
  expect(t.r.get().status).toBe('listening');
  const { id } = await t.r.stop();
  const s = t.sound(id);
  expect(s).toHaveLength(8 * RATE);
  for (let i = 0; i < 8; i++) expect(s[i * RATE + 10]).toBe(i + 1);
});
test('writes that keep failing pause with the real error; the sound stays and can still be saved', async () => {
  const t = rig();
  await t.r.start();
  t.failNext(5);
  for (let i = 0; i < 6; i++) { t.mics[0]!.feed(2100); await t.tick(); }
  await t.tick();
  expect(t.r.get()).toMatchObject({ status: 'paused', pause: 'error' });
  expect(pauseText(t.r.get())).toContain('[DISK_FULL] No space.');
  await expect(t.r.stop()).rejects.toThrow('[DISK_FULL]');
  const { id, ms } = await t.r.stop();
  expect(t.sound(id).length).toBe((ms * RATE) / 1000);
});
test('an unusable sample rate is an error, not bad sound', async () => {
  const t = rig();
  await t.r.start();
  t.mics[0]!.feed(1000);
  t.mics[0]!.feed(100, 1, 1000);
  await t.tick();
  expect(t.r.get()).toMatchObject({ status: 'paused', pause: 'error', ms: 1000 });
  expect(pauseText(t.r.get())).toContain('[AUDIO_RATE]');
});
test('cancel removes everything; leave keeps it; a double start, an empty stop are refused', async () => {
  const t = rig();
  await t.r.start();
  await expect(t.r.start()).rejects.toThrow('[REC_STATE]');
  await expect(t.r.stop()).rejects.toThrow('[REC_EMPTY]');
  expect(t.r.get().status).toBe('paused');
  await t.r.cancel();
  expect(t.discarded).toEqual(['r1']);
  await t.r.start();
  t.mics[1]!.feed(1000);
  await t.r.leave();
  expect(t.sound('r2')).toHaveLength(RATE);
  expect(t.r.get().status).toBe('idle');
});
test('if the microphone cannot open, no empty draft is left behind', async () => {
  const t = rig({ openMic: async () => { throw new Error('mic in use'); } });
  await expect(t.r.start()).rejects.toThrow('mic in use');
  expect(t.discarded).toEqual(['r1']);
  expect(t.r.get().status).toBe('idle');
});
test('a failed cancel says so and keeps the recording', async () => {
  let fail = true;
  const t = rig({ discard: async () => { if (fail) throw new Error('[DB_ERROR] locked'); } });
  await t.r.start();
  t.mics[0]!.feed(1000);
  await expect(t.r.cancel()).rejects.toThrow('[DB_ERROR]');
  expect(t.r.get().status).toBe('paused');
  fail = false;
  await t.r.cancel();
  expect(t.r.get().status).toBe('idle');
});
test('two stops at once save once', async () => {
  const t = rig();
  await t.r.start();
  t.mics[0]!.feed(1000);
  const r = await Promise.allSettled([t.r.stop(), t.r.stop()]);
  expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
});
test('clock', () => { expect([clock(0), clock(61999), clock(600000)]).toEqual(['0:00', '1:01', '10:00']); });

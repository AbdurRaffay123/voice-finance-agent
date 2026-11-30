import { LIMITS } from '@/lib/limits';
import { RATE } from '../pcm';
import { buildPrompt, PROMPT_MAX, spokenUnit } from '../prompt';
import { createTranscriber, type Model, PART_SECONDS } from '../transcriberCore';
import { cleanTranscript } from '../transcript';

function engine() {
  const log: string[] = [], runs: { end: (t: string) => void; fail: (e: Error) => void; progress: (p: number) => void; abort: () => void; length: number; prompt: string }[] = [];
  const model: Model = {
    run: (pcm, o) => {
      let end!: (r: { text: string; aborted: boolean }) => void, fail!: (e: Error) => void;
      const promise = new Promise<{ text: string; aborted: boolean }>((a, b) => { end = a; fail = b; });
      const run = { end: (text: string) => end({ text, aborted: false }), abort: () => end({ text: '', aborted: true }), fail, progress: o.onProgress, length: pcm.length, prompt: o.prompt };
      runs.push(run);
      return { promise, stop: async () => { log.push('stop'); run.abort(); } };
    },
    release: async () => { log.push('release'); },
  };
  let loads = 0, failLoad = false, name = 'built-in';
  const t = createTranscriber(async () => { loads++; if (failLoad) throw new Error('[WHISPER_LOAD] no model'); return model; }, async () => name);
  return { t, log, runs, loads: () => loads, use: (n: string) => { name = n; }, failLoad: (v: boolean) => { failLoad = v; }, tick: () => new Promise<void>((ok) => { setImmediate(ok); }) };
}
const o = { prompt: 'p', onProgress: () => undefined };

test('loads once, only when needed; one job at a time', async () => {
  const e = engine();
  expect(e.loads()).toBe(0);
  const a = e.t.transcribe('a', new Int16Array(10), o);
  await expect(e.t.transcribe('b', new Int16Array(10), o)).rejects.toThrow('[TRANSCRIBE_BUSY]');
  expect(e.t.busyWith()).toBe('a');
  await e.tick(); e.runs[0]!.end('hello');
  expect(await a).toEqual(['hello']);
  expect(e.t.busyWith()).toBeNull();
  const b = e.t.transcribe('b', new Int16Array(10), o);
  await e.tick(); e.runs[1]!.end('x'); await b;
  expect(e.loads()).toBe(1);
});
test('progress only goes up, over all parts', async () => {
  const e = engine(), seen: number[] = [];
  const a = e.t.transcribe('a', new Int16Array(PART_SECONDS * RATE + RATE * 60), { prompt: 'p', onProgress: (p) => seen.push(p) });
  await e.tick(); e.runs[0]!.progress(50); e.runs[0]!.progress(40); e.runs[0]!.progress(100); e.runs[0]!.end('one');
  await e.tick(); e.runs[1]!.progress(0); e.runs[1]!.progress(100); e.runs[1]!.end('two');
  expect(await a).toEqual(['one', 'two']);
  expect(seen).toEqual([...seen].sort((x, y) => x - y));
  expect(Math.max(...seen)).toBe(99);
  expect(e.runs[1]!.prompt).toBe('p');
});
test('cancel while loading and while running', async () => {
  const e = engine();
  const a = e.t.transcribe('a', new Int16Array(10), o);
  await e.t.cancel();
  await expect(a).rejects.toThrow('[TRANSCRIBE_CANCELLED]');
  const b = e.t.transcribe('b', new Int16Array(10), o);
  await e.tick(); await e.t.cancel();
  await expect(b).rejects.toThrow('[TRANSCRIBE_CANCELLED]');
  expect(e.log).toContain('stop');
});
test('the model is released in the background: at once when idle, after the job when busy', async () => {
  const e = engine();
  const a = e.t.transcribe('a', new Int16Array(10), o);
  await e.tick(); e.t.setBackground(true);
  await e.tick(); expect(e.log).toEqual([]);
  e.runs[0]!.end('x'); await a; await e.tick();
  expect(e.log).toEqual(['release']);
  e.t.setBackground(false);
  const b = e.t.transcribe('b', new Int16Array(10), o);
  await e.tick(); e.runs[1]!.end('x'); await b;
  expect(e.loads()).toBe(2);
  e.t.setBackground(true); await e.tick();
  expect(e.log).toEqual(['release', 'release']);
});
test('another model is loaded only after the choice changed', async () => {
  const e = engine();
  for (const [name, loads] of [['built-in', 1], ['built-in', 1], ['mine', 2], ['built-in', 3]] as const) {
    e.use(name);
    const a = e.t.transcribe('a', new Int16Array(1), o);
    await e.tick(); e.runs.at(-1)!.end('x'); await a;
    expect(e.loads()).toBe(loads);
  }
  expect(e.log).toEqual(['release', 'release']);
});
test('a failed load or run can be tried again; a stop by the phone is not text', async () => {
  const e = engine();
  e.failLoad(true);
  await expect(e.t.transcribe('a', new Int16Array(1), o)).rejects.toThrow('[WHISPER_LOAD]');
  e.failLoad(false);
  const a = e.t.transcribe('a', new Int16Array(1), o);
  await e.tick(); e.runs[0]!.fail(new Error('native')); await expect(a).rejects.toThrow('native');
  const b = e.t.transcribe('a', new Int16Array(1), o);
  await e.tick(); e.runs[1]!.abort(); await expect(b).rejects.toThrow('[TRANSCRIBE_STOPPED]');
});

describe('transcript', () => {
  test('sound tags go, spoken brackets stay', () => {
    expect(cleanTranscript([' [BLANK_AUDIO] Lunch  500.', '(coughing) Fuel 200 (500 rupees)\n'])).toEqual({ text: 'Lunch 500. Fuel 200 (500 rupees)', cut: false });
    expect(cleanTranscript(['[MUSIC]', ' ...'])).toEqual({ text: '', cut: false });
  });
  test('too long is cut at a word and reported', () => {
    const r = cleanTranscript(['word '.repeat(6000)]);
    expect(r.cut).toBe(true);
    expect(r.text.length).toBeLessThanOrEqual(LIMITS.transcript);
    expect(r.text.endsWith('word')).toBe(true);
  });
});
describe('prompt', () => {
  test('has the user\'s words and stays short', () => {
    const p = buildPrompt({ baseCurrency: 'PKR', otherCurrencies: ['USD'], categories: ['Food', 'Home Renovation', 'food'], people: ['Bilal', 'Ali'] });
    for (const w of ['rupees', 'PKR', 'dollars', 'Food', 'Home Renovation', 'Bilal', 'Ali', 'borrowed']) expect(p).toContain(w);
    expect(p.match(/food/gi)).toHaveLength(1);
    expect(p.indexOf('Bilal')).toBeGreaterThan(p.indexOf('Food'));
    const many = buildPrompt({ baseCurrency: 'AED', otherCurrencies: [], categories: Array.from({ length: 99 }, (_, i) => `Category ${i}`), people: Array.from({ length: 99 }, (_, i) => `Person ${i}`) });
    expect(many.length).toBeLessThanOrEqual(PROMPT_MAX + 1);
    expect(many).toContain('Person 0'); expect(many).toContain('Category 0');
    expect(many).not.toContain('rupee');
  });
  test('works with nothing yet', () => { expect(buildPrompt({ baseCurrency: 'USD', otherCurrencies: [], categories: [], people: [] })).toContain('500 dollars'); });
  test('units', () => { expect([spokenUnit('PKR'), spokenUnit('JPY'), spokenUnit('GBP'), spokenUnit('SEK')]).toEqual(['rupees', 'yen', 'pounds', 'kronas']); });
});

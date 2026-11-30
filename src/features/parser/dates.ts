/** Spoken dates. Calendar arithmetic only; `today` is injected. */
import { addDays, addMonths, diffDays, isLocalDate, weekdayOf } from '@/lib/dates';
import { isBreak, type Token } from './tokenize';
import { MONTHS, TENS, UNITS, WEEKDAYS } from './vocab';

export interface DateHit {
  from: number; to: number; iso: string; ambiguous: boolean;
  /** A due date or other time that is not when the money moved. */
  due: boolean;
}
/** A real calendar date, or undefined. */
export function makeDate(y: number, m: number, d: number): string | undefined {
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isLocalDate(iso) ? iso : undefined;
}

const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13,
  fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30,
};
/** Ordinal day at `i`: "2nd", "second", "twenty first". */
function ordinal(T: readonly Token[], i: number): { day: number; len: number } | undefined {
  const t = T[i];
  if (!t) return undefined;
  if (t.kind === 'ord') return { day: parseInt(t.text, 10), len: 1 };
  const tens = TENS[t.lower], u = ORDINALS[T[i + 1]?.lower ?? ''];
  if (tens && tens <= 30 && u && u < 10) return { day: tens + u, len: 2 };
  const o = ORDINALS[t.lower];
  return o ? { day: o, len: 1 } : undefined;
}
function cardinal(T: readonly Token[], i: number): { n: number; len: number } | undefined {
  const t = T[i];
  if (!t) return undefined;
  if (t.kind === 'num' && /^\d{1,3}$/.test(t.text)) return { n: Number(t.text), len: 1 };
  if (t.lower === 'a' && T[i + 1]?.lower === 'couple') return { n: 2, len: T[i + 2]?.lower === 'of' ? 3 : 2 };
  if (t.lower === 'a' || t.lower === 'an') return { n: 1, len: 1 };
  if (t.lower === 'couple') return { n: 2, len: T[i + 1]?.lower === 'of' ? 2 : 1 };
  const tens = TENS[t.lower], u = UNITS[t.lower];
  if (tens && UNITS[T[i + 1]?.lower ?? ''] && UNITS[T[i + 1]!.lower]! < 10) return { n: tens + UNITS[T[i + 1]!.lower]!, len: 2 };
  return tens ? { n: tens, len: 1 } : u ? { n: u, len: 1 } : undefined;
}
const yearAt = (t: Token | undefined) => (t?.kind === 'num' && /^(?:19|20)\d{2}$/.test(t.text) ? Number(t.text) : undefined);

export function findDates(T: readonly Token[], today: string): DateHit[] {
  const out: DateHit[] = [];
  const w = (k: number) => (T[k]?.lower === "today's" ? 'today' : T[k]?.lower ?? '');
  const [ty = 0, tm = 1, td = 1] = today.split('-').map(Number);
  /** Day and month without a year: this year, unless that is well in the future. */
  const noYear = (m: number, d: number): { iso: string; ambiguous: boolean } => {
    const here = makeDate(ty, m, d);
    if (here && here <= today) return { iso: here, ambiguous: false };
    if (here && diffDays(today, here) <= 31) return { iso: here, ambiguous: true };
    const past = makeDate(ty - 1, m, d); // last year, flagged when this year's day is nearer
    return past ? { iso: past, ambiguous: !!here && diffDays(today, here) < diffDays(past, today) } : { iso: today, ambiguous: true };
  };
  const exact = (y: number, m: number, d: number) => { const iso = makeDate(y, m, d); return iso ? { iso, ambiguous: false } : { iso: today, ambiguous: true }; };

  for (let i = 0; i < T.length;) {
    const from = i; let len = 0, iso = today, ambiguous = false;
    const hit = (n: number, value: string, amb = false) => { len = n; iso = value; ambiguous = amb; };
    const t = T[i]!, a = w(i), b = w(i + 1), c = w(i + 2);

    if (t.kind === 'date') {
      const p = t.text.split(/[/.-]/).map(Number);
      if (p[0]! > 31) { const r = exact(p[0]!, p[1]!, p[2]!); hit(1, r.iso, r.ambiguous); }
      else if (p.length === 3) { const r = exact(p[2]!, p[1]!, p[0]!); hit(1, r.iso, r.ambiguous || (p[0]! <= 12 && p[0] !== p[1])); }
      else if (/^(?:on|dated)$/.test(w(i - 1))) { const r = noYear(p[1]!, p[0]!); hit(1, r.iso, true); }
    } else if (w(i - 1) === 'on' && t.kind === 'num' && /^\d{1,2}$/.test(t.text) && T[i + 1]?.kind === 'num' && /^\d{1,2}$/.test(b) && T[i + 2]?.kind === 'word' && /^(?:i|we|he|she|they|paid|spent|bought|got|gave|lent)$/.test(c)) {
      const r = noYear(Number(b), Number(a)); hit(2, r.iso, true); // "on 12 11 I paid"
    } else if (a === 'day' && b === 'before' && c === 'yesterday') hit(3, addDays(today, -2));
    else if (a === 'the' && b === 'day' && c === 'before' && w(i + 3) === 'yesterday') hit(4, addDays(today, -2));
    else if (a === 'day' && b === 'after' && c === 'tomorrow') hit(3, addDays(today, 2));
    else if (a === 'the' && /^(?:night|evening)$/.test(b) && c === 'before' && w(i + 3) === 'last') hit(4, addDays(today, -2));
    else if (a === 'yesterday') hit(/^(?:morning|afternoon|evening|night)$/.test(b) ? 2 : 1, addDays(today, -1));
    else if (a === 'last' && (b === 'night' || b === 'evening')) hit(2, addDays(today, -1));
    else if (a === 'today' || a === 'tonight') hit(1, today);
    else if (a === 'earlier' && b === 'today') hit(2, today);
    else if (a === 'this' && /^(?:morning|afternoon|evening)$/.test(b)) hit(2, today);
    else if (a === 'just' && b === 'now') hit(2, today);
    else if (a === 'tomorrow') hit(/^(?:morning|afternoon|evening|night)$/.test(b) ? 2 : 1, addDays(today, 1));
    else if ((a === 'other' || a === 'another') && b === 'day') hit(2, today, true);
    else if (a === 'a' && b === 'while' && (c === 'ago' || c === 'back')) hit(3, today, true);
    else if (a === 'recently' || (a === 'few' && b === 'days' && (c === 'ago' || c === 'back'))) hit(a === 'few' ? 3 : 1, today, true);
    else if ((a === 'this' || a === 'earlier') && (b === 'week' || b === 'month' || b === 'year')) hit(2, today, true);
    else if (a === 'earlier' && b === 'this' && (c === 'week' || c === 'month')) hit(3, today, true);

    if (!len) { // 3 days ago, two weeks back
      const n = cardinal(T, i);
      const unit = n && w(i + n.len), tail = n && w(i + n.len + 1);
      if (n && n.n > 0 && unit && /^(?:days?|weeks?|months?|years?)$/.test(unit) && /^(?:ago|back|earlier)$/.test(tail!)) {
        const vague = /couple/.test(`${a} ${b}`);
        if (/^day/.test(unit)) hit(n.len + 2, addDays(today, -n.n), vague);
        else if (/^week/.test(unit)) hit(n.len + 2, addDays(today, -7 * n.n), vague);
        else hit(n.len + 2, addMonths(today, -n.n * (/^year/.test(unit) ? 12 : 1)), true);
      }
    }
    if (!len) { // weekdays
      const mod = /^(?:last|this|next|coming|past|previous|upcoming)$/.test(a) ? a : '';
      const k = mod ? i + 1 : i, name = w(k);
      const wd = Object.hasOwn(WEEKDAYS, name) ? WEEKDAYS[name] : (name === 'sat' || name === 'sun') && T[k]!.cap && (mod || /^(?:on|last)$/.test(w(k - 1))) ? (name === 'sat' ? 6 : 0) : undefined;
      if (wd !== undefined) {
        const back = (weekdayOf(today) - wd + 7) % 7;
        const mondayBased = (d: number) => (d + 6) % 7;
        const n = mod ? 2 : 1;
        const lastWeek = (x: number) => w(x) === 'last' && w(x + 1) === 'week';
        const prevWeek = addDays(today, -mondayBased(weekdayOf(today)) - 7 + mondayBased(wd));
        if (lastWeek(k + 1)) hit(n + 2, prevWeek);
        else if (w(k + 1) === 'of' && lastWeek(k + 2)) hit(n + 3, prevWeek);
        else if (mod === 'next' || mod === 'coming' || mod === 'upcoming') hit(n, addDays(today, back === 0 ? 7 : 7 - back));
        else if (mod === 'this') hit(n, addDays(today, mondayBased(wd) - mondayBased(weekdayOf(today))));
        else if (mod) hit(n, addDays(today, -(back || 7)), back > 0 && mondayBased(wd) < mondayBased(weekdayOf(today)));
        else hit(n, addDays(today, -(back || 7)), back === 0); // "on Wednesday" said on a Wednesday
        if (/^(?:morning|afternoon|evening|night)$/.test(w(i + len))) len++;
      } else if (a === 'last' && b === 'week') {
        const x = c === 'on' ? i + 3 : i + 2, d = Object.hasOwn(WEEKDAYS, w(x)) ? WEEKDAYS[w(x)] : undefined;
        if (d !== undefined) hit(x - i + 1, addDays(today, -((weekdayOf(today) + 6) % 7) - 7 + ((d + 6) % 7)));
        else hit(2, addDays(today, -7), true);
      } else if (a === 'last' && b === 'month') hit(2, addMonths(today, -1), true);
      else if (a === 'last' && b === 'year') hit(2, addMonths(today, -12), true);
      else if (a === 'next' && b === 'week') hit(2, addDays(today, 7), true);
      else if (a === 'next' && b === 'month') hit(2, addMonths(today, 1), true);
      else if (a === 'next' && b === 'year') hit(2, addMonths(today, 12), true);
    }
    if (!len) { // 2nd December, December 2, the 2nd of December 2025, on the 5th
      const o = ordinal(T, i), num = t.kind === 'num' && /^\d{1,2}$/.test(t.text) ? { day: Number(t.text), len: 1 } : undefined;
      const isMonth = (k: number) => Object.hasOwn(MONTHS, w(k)) && (T[k]!.cap || !/^(?:may|march|mar)$/.test(w(k)) || !!o);
      const d = o ?? num;
      if (d && d.day >= 1 && d.day <= 31) {
        const k = i + d.len + (w(i + d.len) === 'of' ? 1 : 0);
        if (isMonth(k) && (o || k === i + 1 || w(k - 1) === 'of')) {
          const y = yearAt(T[k + (T[k + 1]?.text === ',' && yearAt(T[k + 2]) ? 2 : 1)]);
          const r = y ? exact(y, MONTHS[w(k)]!, d.day) : noYear(MONTHS[w(k)]!, d.day);
          hit(k - i + 1 + (y ? (T[k + 1]?.text === ',' ? 2 : 1) : 0), r.iso, r.ambiguous);
        } else if (o && (/^(?:the|on)$/.test(w(i - 1)) || w(k - 1) === 'of')) {
          const on = w(i - 1) === 'on' || w(i - 2) === 'on';
          const rel = w(k) === 'this' || w(k) === 'last' ? w(k) : '', ofMonth = rel && w(k + 1) === 'month' && w(k - 1) === 'of';
          const next = T[i + d.len];
          const alone = !next || next.kind !== 'word' || /^(?:i|we|he|she|they|for|and|to|from|at|then|also|paid|spent|bought)$/.test(next.lower);
          if (ofMonth) {
            const base = rel === 'last' ? addMonths(today, -1) : today;
            const [y = 0, m = 1] = base.split('-').map(Number);
            const r = exact(y, m, d.day); hit(k - i + 2, r.iso, r.ambiguous);
          } else if (on && alone && (t.kind === 'ord' || d.len === 2 || w(i - 2) === 'on')) {
            if (d.day <= td) { const r = exact(ty, tm, d.day); hit(d.len, r.iso, r.ambiguous); }
            else {
              const [y = 0, m = 1] = addMonths(today, -1).split('-').map(Number);
              const r = exact(y, m, d.day); hit(d.len, r.iso, true);
            }
          }
        }
      } else if (isMonth(i)) {
        const o2 = ordinal(T, i + 1), n2 = T[i + 1]?.kind === 'num' && /^\d{1,2}$/.test(T[i + 1]!.text) ? { day: Number(T[i + 1]!.text), len: 1 } : undefined;
        const d2 = o2 ?? n2;
        const moneyNext = n2 && !o2 && /^(?:k|thousand|hundred|lakh|rupees|rs|dollars)$/.test(w(i + 2));
        if (d2 && d2.day >= 1 && d2.day <= 31 && !moneyNext) {
          const k = i + 1 + d2.len, y = yearAt(T[k + (T[k]?.text === ',' && yearAt(T[k + 1]) ? 1 : 0)]);
          const r = y ? exact(y, MONTHS[a]!, d2.day) : noYear(MONTHS[a]!, d2.day);
          hit(1 + d2.len + (y ? (T[k]?.text === ',' ? 2 : 1) : 0), r.iso, r.ambiguous);
        }
      }
    }
    if (!len) { i++; continue; }
    let lead = from;
    while (lead > 0 && !isBreak(T[lead - 1]) && /^(?:on|the|dated)$/.test(w(lead - 1))) lead--;
    if (out.length && lead < out[out.length - 1]!.to) lead = from;
    const p1 = w(lead - 1), p2 = w(lead - 2);
    const due = /^(?:by|until|till|due|before|within|after|since|every|per)$/.test(p1) || (p1 === 'on' && p2 === 'due') || /^(?:appointment|meeting|delivery)$/.test(p1)
      || /(?:^| )(?:to|will|will be) (?:return|repay|pay|give)(?: (?:it|him|her|back|them))*$/.test(T.slice(Math.max(0, lead - 4), lead).map((x) => x.lower).join(' ')) || (T[i + len - 1]!.poss && /^(?:week|month|year)$/.test(w(i + len - 1)));
    out.push({ from: lead, to: from + len, iso, ambiguous, due });
    i = from + len;
  }
  return out;
}

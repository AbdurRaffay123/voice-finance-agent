import { DEFAULT_CATEGORIES, parse } from '@/features/parser';
import type { Flag, ParsedEntry, ParserContext, ParseResult } from '@/types/parser';

/** Scores the blind exam. Everything it returns is a count: never a sentence or an expected value. */
export interface BlindRow { type: string; amountMinor: number | null; currency: string; categoryName: string | null; personName: string | null; date: string }
export interface BlindItem { id: string; family: string; text: string; expected: BlindRow[]; expectUnparsed: boolean; allowFlagged: string[] }
export const FIELDS = ['type', 'amount', 'currency', 'category', 'person', 'date'] as const;
export type Field = (typeof FIELDS)[number];
export const BLIND_CTX: ParserContext = {
  today: '2026-12-02', baseCurrency: 'PKR', categories: DEFAULT_CATEGORIES, learned: [], amountStats: {},
  people: ['Ali', 'Bilal', 'Sara', 'Ahmed', 'Fatima'].map((name) => ({ id: `p-${name}`, name, aliases: [] })),
};
const FIELD_FLAGS: Record<Field, readonly Flag[]> = {
  type: ['AMBIGUOUS_INTENT'], amount: ['MISSING_AMOUNT', 'AMBIGUOUS_AMOUNT', 'UNUSUAL_AMOUNT'], currency: ['ASSUMED_CURRENCY'],
  category: ['UNKNOWN_CATEGORY', 'AMBIGUOUS_CATEGORY'], person: ['UNKNOWN_PERSON', 'MISSING_PERSON', 'FUZZY_PERSON'], date: ['AMBIGUOUS_DATE', 'FUTURE_DATE'],
};
const low = (s: string | null | undefined) => s?.trim().toLowerCase() ?? null;
const catName = (id?: string) => DEFAULT_CATEGORIES.find((c) => c.id === id)?.name;
const isLoan = (type: string) => type !== 'expense' && type !== 'income';
const flagged = (e: ParsedEntry, f: Field) => e.flags.some((x) => FIELD_FLAGS[f].includes(x));

function rightValue(e: ParsedEntry, w: BlindRow, f: Field): boolean {
  switch (f) {
    case 'type': return e.type === w.type;
    case 'amount': return e.amountMinor === w.amountMinor;
    case 'currency': return e.currency === w.currency;
    case 'category': return low(catName(e.categoryId)) === low(w.categoryName);
    case 'date': return e.date === w.date;
    case 'person': {
      const known = BLIND_CTX.people.find((p) => low(p.name) === low(w.personName));
      return known ? e.personId === known.id : w.personName === null ? !e.personId && !e.newPersonName : !e.personId && low(e.newPersonName) === low(w.personName);
    }
  }
}
const inc = (m: Map<string, [number, number]>, k: string, ok: boolean) => { const v = m.get(k) ?? [0, 0]; v[1]++; if (ok) v[0]++; m.set(k, v); };

export function scoreBlind(items: readonly BlindItem[], run: (text: string) => ParseResult = (t) => parse(t, BLIND_CTX)) {
  const s = {
    sentences: items.length, expectedEntries: 0, gotEntries: 0, compared: 0, exact: 0, exactStrict: 0, sentenceExact: 0, segmented: 0,
    missing: 0, extra: 0, silentAmount: 0, silentAmountAligned: 0, silentAny: 0, silentAnyAligned: 0, silentExtra: 0, flaggedEntries: 0, flaggedExact: 0,
    unparsedWanted: 0, unparsedFound: 0, unparsedExtra: 0, threw: 0, unknownLabels: 0,
  };
  const fields = new Map<string, [number, number]>(), strict = new Map<string, [number, number]>(), families = new Map<string, [number, number]>(), types = new Map<string, [number, number]>(), silentBy = new Map<string, number>();
  for (const it of items) {
    let r: ParseResult;
    try { r = run(it.text); } catch { s.threw++; r = { parserVersion: '', entries: [], unparsed: [] }; }
    const want = it.expected, got = r.entries, n = Math.max(want.length, got.length), aligned = want.length === got.length;
    s.expectedEntries += want.length; s.gotEntries += got.length; s.compared += n;
    if (aligned) s.segmented++;
    if (it.expectUnparsed) { s.unparsedWanted++; if (r.unparsed.length) s.unparsedFound++; } else if (r.unparsed.length) s.unparsedExtra++;
    let all = aligned;
    for (let i = 0; i < n; i++) {
      const w = want[i], e = got[i];
      if (e?.flags.length) s.flaggedEntries++;
      if (!w) { // an invented entry; silent when it could be saved with no amount flag
        s.extra++; all = false; inc(families, it.family, false);
        if (e!.amountMinor !== null && !flagged(e!, 'amount')) { s.silentAmount++; s.silentExtra++; }
        if (!e!.flags.length) s.silentAny++;
        continue;
      }
      if (w.categoryName !== null && !DEFAULT_CATEGORIES.some((c) => low(c.name) === low(w.categoryName))) s.unknownLabels++;
      let ok = true, okStrict = true, silent = false;
      for (const f of FIELDS) {
        // The person is graded on loans, and on the one expense row that names one.
        if (f === 'person' && !isLoan(w.type) && w.personName === null) continue;
        const right = !!e && rightValue(e, w, f), fl = !!e && (flagged(e, f) || (f === 'person' && !isLoan(w.type) && flagged(e, 'type')));
        const pass = right || (fl && (it.allowFlagged.includes(f) || (f === 'person' && !isLoan(w.type))));
        inc(fields, f, pass); inc(strict, f, right);
        if (!pass) ok = false;
        if (!right) okStrict = false;
        if (e && !right && !fl) {
          silent = true; silentBy.set(f, (silentBy.get(f) ?? 0) + 1);
          if (f === 'amount') { s.silentAmount++; if (aligned) s.silentAmountAligned++; }
        }
      }
      if (!e) s.missing++;
      if (silent) { s.silentAny++; if (aligned) s.silentAnyAligned++; }
      if (ok) { s.exact++; if (e?.flags.length) s.flaggedExact++; } else all = false;
      if (okStrict) s.exactStrict++;
      inc(families, it.family, ok); inc(types, w.type, ok);
    }
    // A sentence with no entries on both sides is scored as one unit in its family.
    if (n === 0) inc(families, it.family, true);
    if (all) s.sentenceExact++;
  }
  return { ...s, fields, strict, families, types, silentBy };
}

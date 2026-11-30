import { LibError } from './currency';

export type CsvCell = string | number | bigint | boolean | null | undefined;
/** Cells a spreadsheet may run as a formula, including after leading spaces and in full-width form. */
const FORMULA = /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/;

/** A plain negative number in text form (minorToDecimal) is a value, not a formula. */
const NEGATIVE = /^-\d+(?:\.\d+)?$/;

/** Only risky text is escaped: numbers, also as text such as -5.00, stay numeric. */
function cell(v: CsvCell): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' && !Number.isFinite(v)) throw new LibError('CSV_NUMBER', `${v} cannot be written to CSV.`);
  if (typeof v !== 'string') return String(v);
  const risky = FORMULA.test(v) && !NEGATIVE.test(v);
  const s = risky ? `'${v}` : v;
  return risky || /[",;\t\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180, CRLF. bom: lets Excel read Urdu and symbols as UTF-8. */
export function toCsv(headers: readonly string[], rows: readonly (readonly CsvCell[])[], opts: { bom?: boolean } = {}): string {
  const lines = [headers, ...rows].map((row, i) => {
    if (row.length !== headers.length) throw new LibError('CSV_ROW_LENGTH', `Row ${i} has ${row.length} cells, expected ${headers.length}.`);
    return row.map(cell).join(',') + '\r\n';
  });
  return (opts.bom ? '﻿' : '') + lines.join('');
}

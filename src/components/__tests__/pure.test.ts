import { STYLES } from '@/db/seed';
import { CURRENCIES, LibError } from '@/lib/currency';
import { AMOUNT_INPUT_MAX, formatMoney, parseAmountInput } from '@/lib/money';
import { ENTRY_TYPES } from '@/types/parser';
import { allowed, monthGrid, weekdayNames } from '../calendar';
import { balanceSentence, balanceTone, ENTRY_META, entrySentence, entryTitle } from '../entryMeta';
import { describeError, errorLine } from '../errorInfo';
import { CATEGORY_COLORS, CATEGORY_ICONS, isCategoryIcon, UI_ICONS } from '../iconNames';
import { matchCurrencies, sameName } from '../pickerLogic';
import { padToInput, pressKey, readAmount, typedAmount, type PadKey } from '../padLogic';

const type = (keys: string, currency: string) => [...keys].reduce((t, k) => pressKey(t, k as PadKey, currency), '');

describe('number pad', () => {
  test.each([['1500', 'PKR', '1500'], ['1500.505', 'PKR', '1500.50'], ['1.2.3', 'PKR', '1.23'], ['.5', 'PKR', '0.5'], ['007', 'PKR', '7'],
    ['12.5', 'JPY', '125'], ['1.2345', 'KWD', '1.234']])('%s in %s gives %s', (keys, cur, want) => expect(type(keys, cur)).toBe(want));
  test('clear, back, and impossible amounts', () => {
    expect(pressKey('150', 'back', 'PKR')).toBe('15');
    expect(pressKey('', 'back', 'PKR')).toBe('');
    expect(pressKey('150', 'clear', 'PKR')).toBe('');
    const big = type('9'.repeat(60), 'JPY');
    expect(big.length).toBeLessThanOrEqual(AMOUNT_INPUT_MAX);
    expect(parseAmountInput(big, 'JPY').ok).toBe(true);
  });
  test('typed text always reads back as the same money', () => {
    for (const [t, cur, minor] of [['1500', 'PKR', 150000], ['5.', 'PKR', 500], ['0.05', 'USD', 5], ['1234567', 'JPY', 1234567]] as const) {
      expect(parseAmountInput(padToInput(t), cur)).toEqual({ ok: true, minor });
    }
  });
  test('shows what was typed, grouped, through the money formatter', () => {
    const rs = (s: string) => formatMoney(0, 'PKR').replace('0.00', s);
    expect(typedAmount('', 'PKR')).toBe(rs('0'));
    expect(typedAmount('1500', 'PKR')).toBe(rs('1,500'));
    expect(typedAmount('1500.', 'PKR')).toBe(rs('1,500.'));
    expect(typedAmount('1500.5', 'PKR')).toBe(rs('1,500.5'));
    expect(typedAmount('1234567', 'JPY')).toBe(formatMoney(1234567, 'JPY'));
  });
});

describe('calendar', () => {
  test('December 2026, week from Monday', () => {
    const g = monthGrid('2026-12-15', 1);
    expect(g.length).toBe(6);
    expect(g[0]!.map((c) => c!.day)).toEqual([30, 1, 2, 3, 4, 5, 6]);
    expect(g.flat().filter((c) => c!.inMonth).length).toBe(31);
    expect(g.flat().map((c) => c!.date)).toEqual([...g.flat().map((c) => c!.date)].sort());
  });
  test.each([0, 1, 2, 3, 4, 5, 6] as const)('week start %i: every month of 2028 shows each day once', (w) => {
    for (let m = 1; m <= 12; m++) {
      const cells = monthGrid(`2028-${String(m).padStart(2, '0')}-01`, w).flat();
      expect(new Set(cells.map((c) => c!.date)).size).toBe(42);
      expect(cells.findIndex((c) => c!.inMonth)).toBeLessThan(7);
    }
  });
  test('edges of time, names and limits', () => {
    expect(monthGrid('0001-01-10', 0).flat().some((c) => c === null)).toBe(true);
    expect(weekdayNames(6)[0]).toBe('Sat');
    expect(allowed('2026-12-02', undefined, '2026-12-01')).toBe(false);
    expect(allowed('2026-12-01', '2026-12-01', '2026-12-01')).toBe(true);
  });
});

describe('wording', () => {
  const base = { amountMinor: 50000, currency: 'PKR', date: '2026-12-01', note: null, categoryName: null, personName: null };
  test('balances in plain words', () => {
    expect(balanceSentence('Ali', -500000, 'PKR')).toBe(`You owe Ali ${formatMoney(500000, 'PKR')}`);
    expect(balanceSentence('Ali', 500000, 'PKR')).toBe(`Ali owes you ${formatMoney(500000, 'PKR')}`);
    expect(balanceSentence('Ali', 0, 'PKR')).toBe('You and Ali are settled');
    expect([balanceTone(1), balanceTone(-1), balanceTone(0)]).toEqual(['owedToMe', 'iOwe', 'neutral']);
  });
  test('every entry type has a title and a full sentence', () => {
    for (const t of ENTRY_TYPES) {
      const e = { ...base, type: t, personName: 'Ali', categoryName: 'Food' };
      expect(entryTitle(e).length).toBeGreaterThan(0);
      expect(entrySentence(e)).toContain(formatMoney(50000, 'PKR'));
    }
    expect(entrySentence({ ...base, type: 'expense', categoryName: 'Food', note: 'lunch', receiptCount: 1 })).toBe(`Spent ${formatMoney(50000, 'PKR')} on Food, lunch, 1 Dec 2026, 1 receipt`);
    expect(entryTitle({ type: 'repayment_in', categoryName: null, personName: 'Ali' })).toBe('Ali paid you back');
  });
  test('signs follow the money and loans need a person', () => {
    expect(ENTRY_TYPES.filter((t) => ENTRY_META[t].sign === '+')).toEqual(['income', 'loan_taken', 'repayment_in']);
    expect(ENTRY_TYPES.filter((t) => ENTRY_META[t].needsPerson)).toEqual(['loan_given', 'loan_taken', 'repayment_in', 'repayment_out']);
  });
});

test('reading the pad: "5." counts as 5; problems are plain words without a code', () => {
  expect(readAmount('5.', 'PKR')).toEqual({ ok: true, minor: 500 });
  expect(readAmount('', 'PKR')).toEqual({ ok: false, code: 'AMOUNT_EMPTY', message: 'Enter an amount.' });
  expect(readAmount('1.5', 'JPY')).toMatchObject({ ok: false, message: 'JPY has no decimals.' });
});
test('errors show the real code and message, and what to do', () => {
  expect(describeError(new LibError('DB_KEY_MISSING', 'No key.'))).toMatchObject({ code: 'DB_KEY_MISSING', message: 'No key.' });
  expect(describeError(new LibError('DB_KEY_MISSING', 'x')).hint).toContain('Restore');
  expect(errorLine(new TypeError('x is undefined'))).toBe('[UNEXPECTED] x is undefined');
  expect(errorLine(undefined)).toBe('[UNEXPECTED] Unknown problem.');
  expect(describeError(new LibError('CATEGORY_IN_USE', 'a')).hint).toContain('open it again');
  expect(describeError(new LibError('BACKUP_PASSWORD_WRONG', 'a')).hint).toContain('password');
  expect(describeError(new LibError('BACKUP_HASH', 'a')).hint).toContain('another backup');
  expect(describeError(new LibError('BACKUP_VERIFY', 'a')).hint).toContain('Try again');
  // Every feature error says something more useful than the general advice.
  const general = describeError(new Error('x')).hint;
  for (const code of ['MIC_START', 'AUDIO_WRITE', 'AUDIO_GONE', 'WHISPER_LOAD', 'TRANSCRIBE_FAILED', 'REC_STATE', 'REVIEW_NO_ID', 'BATCH_NOT_FOUND', 'SHARE_GONE', 'LOCK_FAILED', 'MODEL_SIZE', 'NO_SPACE', 'CAMERA_DENIED', 'REMINDER_UNSUPPORTED', 'PHOTO_BUSY', 'ATTACH_LIMIT', 'ALLOC_EXISTS', 'BUDGET_TAKEN', 'TX_HAS_LINKS', 'TX_IN_TRASH']) {
    expect([code, describeError(new LibError(code, 'a')).hint]).not.toEqual([code, general]);
  }
});

test('icons: every default category icon is available, with no doubles', () => {
  for (const { icon } of Object.values(STYLES)) expect(isCategoryIcon(icon)).toBe(true);
  const all = [...CATEGORY_ICONS, ...UI_ICONS];
  expect(new Set(all).size).toBe(all.length);
  expect(Math.max(...CATEGORY_ICONS.map((i) => i.length))).toBeLessThanOrEqual(40);
  for (const c of CATEGORY_COLORS) expect(c).toMatch(/^#[0-9A-F]{6}$/);
});

test('currency search: code, symbol or name; chosen ones first; names compare loosely', () => {
  const all = matchCurrencies(CURRENCIES, '', ['USD', 'PKR']);
  expect(all.slice(0, 2).map((c) => c.code)).toEqual(['USD', 'PKR']);
  expect(all.length).toBe(CURRENCIES.length);
  expect(matchCurrencies(CURRENCIES, ' pakistani ', []).map((c) => c.code)).toEqual(['PKR']);
  expect(matchCurrencies(CURRENCIES, 'aed', []).map((c) => c.code)).toEqual(['AED']);
  expect(matchCurrencies(CURRENCIES, 'zzz', [])).toEqual([]);
  expect(sameName(' ali  khan', 'Ali Khan')).toBe(true);
  expect(sameName('Ali', 'Alia')).toBe(false);
});

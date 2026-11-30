/** ISO 4217 table. Symbols are unique, so two currencies on one screen never look alike. */
export interface Currency { code: string; exponent: 0 | 2 | 3; symbol: string; name: string }

/** Error whose message is always `[CODE] text`; shared by the pure helpers in src/lib. */
export class LibError extends Error {
  readonly code: string;
  constructor(code: string, text: string) {
    super(`[${code}] ${text}`);
    this.name = 'LibError';
    this.code = code;
  }
}

const ROWS: readonly (readonly [string, 0 | 2 | 3, string, string])[] = [
  ['PKR', 2, 'Rs', 'Pakistani Rupee'], ['USD', 2, '$', 'US Dollar'], ['EUR', 2, '€', 'Euro'],
  ['GBP', 2, '£', 'British Pound'], ['AED', 2, 'AED', 'UAE Dirham'], ['SAR', 2, 'SAR', 'Saudi Riyal'],
  ['INR', 2, '₹', 'Indian Rupee'], ['JPY', 0, '¥', 'Japanese Yen'], ['KWD', 3, 'KD', 'Kuwaiti Dinar'],
  ['BHD', 3, 'BD', 'Bahraini Dinar'], ['OMR', 3, 'OMR', 'Omani Rial'], ['QAR', 2, 'QAR', 'Qatari Riyal'],
  ['JOD', 3, 'JD', 'Jordanian Dinar'], ['IQD', 3, 'IQD', 'Iraqi Dinar'], ['LYD', 3, 'LD', 'Libyan Dinar'],
  ['TND', 3, 'DT', 'Tunisian Dinar'], ['EGP', 2, 'E£', 'Egyptian Pound'], ['MAD', 2, 'MAD', 'Moroccan Dirham'],
  ['IRR', 2, 'IRR', 'Iranian Rial'], ['AFN', 2, '؋', 'Afghan Afghani'], ['BDT', 2, '৳', 'Bangladeshi Taka'],
  ['LKR', 2, 'LKR', 'Sri Lankan Rupee'], ['NPR', 2, 'NPR', 'Nepalese Rupee'], ['MVR', 2, 'MVR', 'Maldivian Rufiyaa'],
  ['CNY', 2, 'CN¥', 'Chinese Yuan'], ['HKD', 2, 'HK$', 'Hong Kong Dollar'], ['TWD', 2, 'NT$', 'New Taiwan Dollar'],
  ['KRW', 0, '₩', 'South Korean Won'], ['SGD', 2, 'S$', 'Singapore Dollar'], ['MYR', 2, 'RM', 'Malaysian Ringgit'],
  ['IDR', 2, 'Rp', 'Indonesian Rupiah'], ['THB', 2, '฿', 'Thai Baht'], ['PHP', 2, '₱', 'Philippine Peso'],
  ['VND', 0, '₫', 'Vietnamese Dong'], ['AUD', 2, 'A$', 'Australian Dollar'], ['NZD', 2, 'NZ$', 'New Zealand Dollar'],
  ['CAD', 2, 'CA$', 'Canadian Dollar'], ['MXN', 2, 'MX$', 'Mexican Peso'], ['BRL', 2, 'R$', 'Brazilian Real'],
  ['CLP', 0, 'CLP', 'Chilean Peso'], ['ARS', 2, 'AR$', 'Argentine Peso'], ['CHF', 2, 'CHF', 'Swiss Franc'],
  ['SEK', 2, 'SEK', 'Swedish Krona'], ['NOK', 2, 'NOK', 'Norwegian Krone'], ['DKK', 2, 'DKK', 'Danish Krone'],
  ['ISK', 0, 'ISK', 'Icelandic Krona'], ['PLN', 2, 'zł', 'Polish Zloty'], ['CZK', 2, 'Kč', 'Czech Koruna'],
  ['HUF', 2, 'Ft', 'Hungarian Forint'], ['RON', 2, 'lei', 'Romanian Leu'], ['TRY', 2, '₺', 'Turkish Lira'],
  ['RUB', 2, '₽', 'Russian Ruble'], ['UAH', 2, '₴', 'Ukrainian Hryvnia'], ['ILS', 2, '₪', 'Israeli New Shekel'],
  ['ZAR', 2, 'R', 'South African Rand'], ['NGN', 2, '₦', 'Nigerian Naira'], ['KES', 2, 'KSh', 'Kenyan Shilling'],
  ['UGX', 0, 'USh', 'Ugandan Shilling'],
];

const BY_CODE: ReadonlyMap<string, Currency> = new Map(
  ROWS.map(([code, exponent, symbol, name]) => [code, Object.freeze({ code, exponent, symbol, name })]),
);

/** Table order: the app's common currencies first. */
export const CURRENCIES: readonly Currency[] = Object.freeze([...BY_CODE.values()]);

export const isCurrency = (code: string): boolean => BY_CODE.has(code);

export function getCurrency(code: string): Currency {
  const c = BY_CODE.get(code);
  if (!c) throw new LibError('CURRENCY_UNKNOWN', `Currency "${code}" is not supported.`);
  return c;
}

/** 10^n as BigInt. Not `10n ** n`: Babel may compile `**` to Math.pow, which throws on BigInt. */
export const pow10 = (n: number): bigint => BigInt('1' + '0'.repeat(n));

/** Division rounding half away from zero (half-up on the magnitude). `den` must be positive. */
export function divRound(num: bigint, den: bigint): bigint {
  const abs = num < 0n ? -num : num;
  const q = (abs * 2n + den) / (den * 2n);
  return num < 0n ? -q : q;
}

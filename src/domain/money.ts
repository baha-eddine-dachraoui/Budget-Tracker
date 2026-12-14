import type { AppLanguage, CurrencyCode, CurrencyExponent, FxRateEntry } from './types';

export const CURRENCY_EXPONENT: Record<CurrencyCode, CurrencyExponent> = {
  TND: 3,
  USD: 2,
  EUR: 2,
};

export const DEFAULT_FALLBACK_FX_MICROS: Record<'USD_TND' | 'EUR_TND', bigint> = {
  USD_TND: 3_100_000n,
  EUR_TND: 3_350_000n,
};

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٫': '.',
  '٬': '',
};

export function normalizeDigits(raw: string): string {
  let out = '';
  for (const ch of raw) {
    out += ARABIC_INDIC_MAP[ch] ?? ch;
  }
  return out;
}

export class MoneyParseError extends Error {
  readonly code: 'INVALID_FORMAT' | 'NON_POSITIVE' | 'TOO_MANY_DECIMALS';

  constructor(
    code: 'INVALID_FORMAT' | 'NON_POSITIVE' | 'TOO_MANY_DECIMALS',
    message: string
  ) {
    super(message);
    this.name = 'MoneyParseError';
    this.code = code;
  }
}

/**
 * Parses a positive decimal string into exact ISO 4217 minor units (BigInt).
 * Rejects negative/zero values and inputs exceeding currency precision.
 */
export function parseDecimalToMinor(raw: string, currency: CurrencyCode): bigint {
  const exponent = CURRENCY_EXPONENT[currency];
  const cleaned = normalizeDigits(raw).trim().replace(/\s+/g, '');
  if (!cleaned) {
    throw new MoneyParseError('INVALID_FORMAT', 'Amount cannot be empty.');
  }

  let normalized = cleaned;
  // Support thousand separators + decimal comma/dot cleanly:
  // e.g. "1,250.50", "1 250,500", "47,500", "0.5"
  if (normalized.includes(',') && normalized.includes('.')) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      // European format: 1.250,500
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      // US format: 1,250.50
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes(',')) {
    const parts = normalized.split(',');
    if (parts.length === 2) {
      const frac = parts[1] ?? '';
      // Treat single comma as decimal separator for Tunisian/French input (e.g. 47,500 or 0,5)
      normalized = `${parts[0]}.${frac}`;
    } else {
      // Multiple commas are thousand separators: 1,000,000
      normalized = normalized.replace(/,/g, '');
    }
  }

  if (normalized.startsWith('-')) {
    throw new MoneyParseError('NON_POSITIVE', 'Amount must be positive.');
  }
  if (normalized.startsWith('+')) {
    normalized = normalized.slice(1);
  }

  const match = /^(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) {
    throw new MoneyParseError('INVALID_FORMAT', `Invalid numeric amount: "${raw}"`);
  }

  const intPart = match[1] ?? '0';
  const fracPart = match[2] ?? '';

  if (fracPart.length > exponent) {
    throw new MoneyParseError(
      'TOO_MANY_DECIMALS',
      `Currency ${currency} allows at most ${exponent} decimal places, got "${raw}".`
    );
  }

  const paddedFrac = fracPart.padEnd(exponent, '0');
  const minor = BigInt(intPart) * 10n ** BigInt(exponent) + BigInt(paddedFrac || '0');
  if (minor <= 0n) {
    throw new MoneyParseError('NON_POSITIVE', 'Amount must be greater than zero.');
  }
  return minor;
}

/**
 * Parses a positive decimal exchange rate string (e.g., "3.124567") into integer micros (10^-6)
 * using exact decimal-string scaling with ROUND_HALF_UP (zero float arithmetic).
 */
export function parseDecimalToMicros(raw: string): bigint {
  const cleaned = normalizeDigits(raw).trim().replace(',', '.');
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) {
    throw new MoneyParseError('INVALID_FORMAT', `Invalid FX rate string: "${raw}"`);
  }

  const intPart = match[1] ?? '0';
  const fracPart = match[2] ?? '';
  const sixDigits = fracPart.slice(0, 6).padEnd(6, '0');
  const seventhDigit = fracPart.length > 6 ? Number(fracPart[6]) : 0;

  let micros = BigInt(intPart) * 1_000_000n + BigInt(sixDigits);
  if (seventhDigit >= 5) {
    micros += 1n;
  }

  if (micros <= 0n) {
    throw new MoneyParseError('NON_POSITIVE', 'FX rate must be greater than zero.');
  }
  return micros;
}

/**
 * Converts a positive minor-unit amount in TND/USD/EUR to exact TND millimes via BigInt ROUND_HALF_UP.
 * Non-decreasing as originalMinor increases at fixed rateMicros.
 */
export function convertToTndMillimes(
  originalMinor: bigint,
  currency: CurrencyCode,
  rateMicros: bigint
): bigint {
  if (originalMinor <= 0n) {
    throw new MoneyParseError('NON_POSITIVE', 'Original amount must be positive.');
  }
  if (currency === 'TND') {
    return originalMinor;
  }
  if (rateMicros <= 0n) {
    throw new MoneyParseError('NON_POSITIVE', 'FX rate micros must be positive.');
  }
  // USD/EUR exponent = 2 (cents), TND exponent = 3 (millimes) -> factor 10n
  const converted = (originalMinor * rateMicros * 10n + 500_000n) / 1_000_000n;
  return converted > 0n ? converted : 1n;
}

/**
 * Resolves the FX rate in micros (10^-6 TND per 1 unit of currency) from cached rates,
 * falling back to bundled baseline rates if not yet fetched.
 */
export function getRateMicrosForCurrency(
  currency: CurrencyCode,
  fxRates: ReadonlyArray<Pick<FxRateEntry, 'pair' | 'rateMicros'>> = []
): bigint {
  if (currency === 'TND') return 1_000_000n;
  const pair: 'USD_TND' | 'EUR_TND' = currency === 'USD' ? 'USD_TND' : 'EUR_TND';
  const found = fxRates.find((r) => r.pair === pair);
  if (found && found.rateMicros > 0n) {
    return found.rateMicros;
  }
  return DEFAULT_FALLBACK_FX_MICROS[pair];
}

/**
 * Converts a signed TND millimes amount into exact minor units of targetCurrency
 * (TND millimes, USD cents, or EUR cents) via BigInt ROUND_HALF_UP.
 */
export function convertFromTndMillimes(
  tndMillimes: bigint,
  targetCurrency: CurrencyCode,
  rateMicros: bigint
): bigint {
  if (targetCurrency === 'TND' || tndMillimes === 0n) {
    return tndMillimes;
  }
  if (rateMicros <= 0n) {
    throw new MoneyParseError('NON_POSITIVE', 'FX rate micros must be positive.');
  }
  const isNegative = tndMillimes < 0n;
  const abs = isNegative ? -tndMillimes : tndMillimes;
  const divisor = rateMicros * 10n;
  const converted = (abs * 1_000_000n + divisor / 2n) / divisor;
  return isNegative ? -converted : converted;
}

/**
 * Formats an exact minor-unit BigInt into a plain decimal string suitable for TextInput editing
 * (zero IEEE-754 floating point drift).
 */
export function formatMinorToInputString(
  minor: bigint,
  currency: CurrencyCode
): string {
  const exponent = CURRENCY_EXPONENT[currency];
  const isNegative = minor < 0n;
  const abs = isNegative ? -minor : minor;
  const scale = 10n ** BigInt(exponent);
  const whole = abs / scale;
  const frac = (abs % scale).toString().padStart(exponent, '0');
  return `${isNegative ? '-' : ''}${whole.toString()}.${frac}`;
}

export function formatMinorUnits(
  minor: bigint,
  currency: CurrencyCode,
  locale: AppLanguage,
  options?: { signed?: boolean; provisional?: boolean }
): string {
  const exponent = CURRENCY_EXPONENT[currency];
  const isNegative = minor < 0n;
  const abs = isNegative ? -minor : minor;
  const scale = 10n ** BigInt(exponent);
  const whole = abs / scale;
  const frac = (abs % scale).toString().padStart(exponent, '0');

  const groupSep = locale === 'fr' ? ' ' : ',';
  const decSep = locale === 'fr' ? ',' : '.';
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, groupSep);

  let sign = '';
  if (isNegative) {
    sign = '-';
  } else if (options?.signed && minor > 0n) {
    sign = '+';
  }

  const approx = options?.provisional ? '~' : '';
  return `${approx}${sign}${wholeStr}${decSep}${frac} ${currency}`;
}

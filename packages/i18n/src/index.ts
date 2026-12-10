import en from './locales/en.json' with { type: 'json' };
import ur from './locales/ur.json' with { type: 'json' };

export const LOCALES = ['en', 'ur'] as const;
export type Locale = (typeof LOCALES)[number];
export type Direction = 'ltr' | 'rtl';
export type TranslationKey = keyof typeof en.strings;

const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = {
  en: en.strings,
  ur: ur.strings,
};

/**
 * Returns the text direction for a supported locale (LTR for English, RTL for Urdu).
 */
export function getDirection(locale: Locale): Direction {
  return locale === 'ur' ? 'rtl' : 'ltr';
}

/**
 * Translates a key in the chosen locale, falling back to English if missing.
 */
export function t(locale: Locale, key: TranslationKey): string {
  return DICTIONARIES[locale][key] ?? DICTIONARIES.en[key];
}

/**
 * Formats integer paise in INR with Indian digit grouping and Western digits (ADR-0009).
 */
export function formatInrPaise(paise: number | bigint): string {
  const value = typeof paise === 'bigint' ? paise : BigInt(paise);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const rupees = abs / 100n;
  const remPaise = abs % 100n;
  const formattedRupees = new Intl.NumberFormat('en-IN').format(rupees);
  const paiseStr = remPaise.toString().padStart(2, '0');
  return `${negative ? '-' : ''}₹${formattedRupees}.${paiseStr}`;
}

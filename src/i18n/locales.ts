/**
 * What it is: the languages the app speaks on screen (Brazilian Portuguese and English).
 * Why it exists: a single place defines which languages exist, which is the default and how to recognize a valid value
 *   (the chosen language arrives via cookie and form, so it must be checked).
 * Used by: i18n/index.ts, the language middleware, agents and the screens' validators.
 */

export const LOCALES = ['pt-BR', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

/** With no choice (or an invalid cookie), the app speaks Portuguese. */
export const DEFAULT_LOCALE: Locale = 'pt-BR';

/** Checks whether any text (cookie, form) is a supported language. */
export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value);
}

/** Code used by Intl for numbers and dates (English with US conventions: R$1,234.56). */
export const INTL_LOCALE: Record<Locale, string> = { 'pt-BR': 'pt-BR', en: 'en-US' };

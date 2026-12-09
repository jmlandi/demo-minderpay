/**
 * What it is: translation entry point — hands out a language's "kit": texts (`t`) and formatters (`fmt`).
 * Why it exists: the screens and agents ask for `createI18n(locale)` and don't need to know where
 *   the dictionaries live or how dates and money are formatted in each language.
 * Used by: the language middleware (once per request), useI18n (components) and agents.
 */
import { createFormatter, type Formatter } from '../views/format.ts';
import { DEFAULT_LOCALE, type Locale } from './locales.ts';
import { en } from './messages/en.ts';
import { type Messages, ptBR } from './messages/pt-BR.ts';

export type { Locale } from './locales.ts';
export type { Messages } from './messages/pt-BR.ts';

/** Everything a screen needs to speak a language. */
export interface I18n {
  locale: Locale;
  t: Messages;
  fmt: Formatter;
}

const DICTIONARIES: Record<Locale, Messages> = { 'pt-BR': ptBR, en };

/** Dictionary of a language. */
export function getMessages(locale: Locale): Messages {
  return DICTIONARIES[locale];
}

// Kits are built once per language (Intl formatters are costly to create).
const KITS = new Map<Locale, I18n>();

/** Kit (texts + formatters) of a language. */
export function createI18n(locale: Locale = DEFAULT_LOCALE): I18n {
  const cached = KITS.get(locale);
  if (cached) return cached;
  const t = getMessages(locale);
  const kit = { locale, t, fmt: createFormatter(locale, t.dates) };
  KITS.set(locale, kit);
  return kit;
}

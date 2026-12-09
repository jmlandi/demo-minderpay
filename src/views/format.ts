/**
 * What it is: formatting values for display (currency and dates), in the chosen language.
 * Why it exists: the app stores cents and ISO dates; only when shown do they become "R$ 1.234,56"
 *   (Portuguese) or "R$1,234.56" (English). It lives in the View layer. The agents use it too,
 *   because their text is presentation. Dates always follow Brasília time.
 *   The NAMES (categories, statuses...) live in the dictionaries in src/i18n/messages/.
 * Used by: JSX components and pages (via useI18n), agents and the seed.
 */
import { DEFAULT_LOCALE, INTL_LOCALE, type Locale } from '../i18n/locales.ts';

const CENTS_PER_REAL = 100;
const TIME_ZONE = 'America/Sao_Paulo';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const DAY_KEY = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }); // "2026-12-09"

/** Formatters of a language. */
export interface Formatter {
  /** 123456 → "R$ 1.234,56" / "R$1,234.56". */
  money(cents: number): string;
  /** 123456 → "1234,56" / "1234.56" (value to refill a form field). */
  amountInput(cents: number): string;
  /** "Hoje", "Ontem" or "09 de dezembro" / "Today", "Yesterday" or "December 09". */
  dayLabel(iso: string, now?: Date): string;
  /** "14:35" / "02:35 PM". */
  time(iso: string): string;
  /** "09/12" / "12/09". */
  shortDate(iso: string): string;
  /** "09/12/2026, 14:35" / "12/9/26, 2:35 PM". */
  dateTime(iso: string): string;
}

/** Relative words the formatter needs (they come from the language dictionary). */
export interface RelativeDayWords {
  today: string;
  yesterday: string;
}

/**
 * Creates a language's formatters.
 * Intl uses a "non-breaking" space (U+00A0) after "R$" in Portuguese; we swap it for a regular space
 * so the text is predictable (tests, agent). On screen, the Money component prevents line breaks via CSS.
 */
export function createFormatter(locale: Locale, words: RelativeDayWords): Formatter {
  const intl = INTL_LOCALE[locale];
  const money = new Intl.NumberFormat(intl, { style: 'currency', currency: 'BRL' });
  const dayLabel = new Intl.DateTimeFormat(intl, { timeZone: TIME_ZONE, day: '2-digit', month: 'long' });
  const time = new Intl.DateTimeFormat(intl, { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' });
  const shortDate = new Intl.DateTimeFormat(intl, { timeZone: TIME_ZONE, day: '2-digit', month: '2-digit' });
  const dateTime = new Intl.DateTimeFormat(intl, { timeZone: TIME_ZONE, dateStyle: 'short', timeStyle: 'short' });
  const decimalSeparator = locale === 'pt-BR' ? ',' : '.';

  return {
    money: (cents) => money.format(cents / CENTS_PER_REAL).replace(/ /g, ' '),
    amountInput: (cents) => (cents / CENTS_PER_REAL).toFixed(2).replace('.', decimalSeparator),
    dayLabel(iso, now = new Date()) {
      const key = dayKey(iso);
      if (key === dayKey(now.toISOString())) return words.today;
      if (key === dayKey(new Date(now.getTime() - ONE_DAY_MS).toISOString())) return words.yesterday;
      return dayLabel.format(new Date(iso));
    },
    time: (iso) => time.format(new Date(iso)),
    shortDate: (iso) => shortDate.format(new Date(iso)),
    dateTime: (iso) => dateTime.format(new Date(iso)),
  };
}

const BRL_PT = createFormatter(DEFAULT_LOCALE, { today: 'Hoje', yesterday: 'Ontem' });

/** Portuguese shortcut: 123456 → "R$ 1.234,56" (seed, tests). */
export function formatBRL(cents: number): string {
  return BRL_PT.money(cents);
}

/** Day in Brasília time, in YYYY-MM-DD format (used to group the statement). */
export function dayKey(iso: string): string {
  return DAY_KEY.format(new Date(iso));
}

/** First name, for greetings ("Oi, Marina"). */
export function firstName(fullName: string): string {
  return fullName.split(' ')[0] ?? fullName;
}

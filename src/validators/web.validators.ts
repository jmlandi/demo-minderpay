/**
 * What it is: Zod schemas for the SCREENS' forms and filters (amounts typed in reais).
 * Why it exists: on screen the user types "1.234,56" (Portuguese) or "1,234.56" (English); here we convert
 *   to cents (123456) before reaching the services, which only know cents.
 *   The error messages are dictionary KEYS (`forms.*`); the controller translates them with `firstErrorMessage`.
 *   The confirmation forms (send Pix, create charge) send the amount already in cents, in a hidden
 *   field: the POST doesn't depend on the language format.
 * Used by: routes/web.routes.ts and the web controllers.
 */
import { z } from 'zod';
import { CLICK_IDS, SCREENS } from '../analytics/trackingPlan.ts';
import { CHARGE_METHODS, MAX_INSTALLMENTS, MIN_INSTALLMENTS, TRANSACTION_DIRECTIONS } from '../domain/enums.ts';
import { MAX_QUESTION_LENGTH } from './limits.ts';
import type { Messages } from '../i18n/index.ts';
import { DEFAULT_LOCALE, type Locale, LOCALES } from '../i18n/locales.ts';
import { SUMMARY_PERIODS } from '../services/BalanceInsightsService.ts';

const CENTS_PER_REAL = 100;
const MAX_AMOUNT_CENTS = 100_000_000;
const MAX_RETURN_PATH_LENGTH = 2000;

/** Format of the typed amount in each language: thousands and cents separators. */
const AMOUNT_FORMATS: Record<Locale, { pattern: RegExp; thousands: RegExp; decimal: string }> = {
  /** Accepts "12", "12,5", "12,50", "1.234,56" and "1234,56". */
  'pt-BR': { pattern: /^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/, thousands: /\./g, decimal: ',' },
  /** Accepts "12", "12.5", "12.50", "1,234.56" and "1234.56". */
  en: { pattern: /^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/, thousands: /,/g, decimal: '.' },
};

/** Form message keys (they live in `forms` in the dictionaries). */
export type FormErrorKey = keyof Messages['forms'];

/** Turns the text typed in reais into integer cents, in the language's format. */
export function parseAmountToCents(raw: string, locale: Locale): number | null {
  const format = AMOUNT_FORMATS[locale];
  const value = raw.replace(/^R\$\s*/, '').trim();
  if (!format.pattern.test(value)) return null;
  const [integerPart = '0', decimalPart = ''] = value.replace(format.thousands, '').split(format.decimal);
  return Number(integerPart) * CENTS_PER_REAL + Number(decimalPart.padEnd(2, '0'));
}

/** Portuguese shortcut ("1.234,56" → 123456). */
export function parseBrlToCents(raw: string): number | null {
  return parseAmountToCents(raw, DEFAULT_LOCALE);
}

/** Error message with the right type (only keys that exist in the dictionary). */
function issue(message: FormErrorKey) {
  return { code: 'custom' as const, message };
}

/** Amount typed in reais → cents, in the language's format. */
export function amountSchema(locale: Locale) {
  return z
    .string()
    .trim()
    .min(1, issue('amountRequired').message)
    .transform((raw, context) => {
      const cents = parseAmountToCents(raw, locale);
      if (cents === null) {
        context.addIssue(issue('amountInvalid'));
        return z.NEVER;
      }
      if (cents <= 0) {
        context.addIssue(issue('amountPositive'));
        return z.NEVER;
      }
      if (cents > MAX_AMOUNT_CENTS) {
        context.addIssue(issue('amountTooHigh'));
        return z.NEVER;
      }
      return cents;
    });
}

/** Amount that already arrives in cents (hidden field of the confirmation forms). */
const centsSchema = z.coerce.number().int().min(1).max(MAX_AMOUNT_CENTS);

/** Optional text: empty becomes `undefined`. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

export const loginFormSchema = z.object({ customerId: z.uuid() });

/** Click reported by public/js/track.js: only ids from the tracking plan are accepted. */
export const clickFormSchema = z.object({ elementId: z.enum(CLICK_IDS), screen: z.enum(SCREENS) });

/** Email key form. The email format is validated in the domain (PixKeyValue). */
export const pixKeyEmailFormSchema = z.object({
  email: z.string().trim().min(1, issue('emailRequired').message).max(77),
});

/** Language switch: the chosen language and the screen to go back to. */
export const localeFormSchema = z.object({
  locale: z.enum(LOCALES),
  back: z.string().max(MAX_RETURN_PATH_LENGTH).optional(),
});

export const idempotencyFormSchema = z.object({ idempotencyKey: z.uuid() });

export const statementQuerySchema = z.object({
  tab: z.enum(['list', 'chat']).catch('list'),
  direction: z.enum(['all', ...TRANSACTION_DIRECTIONS]).catch('all'),
  page: z.coerce.number().int().min(1).catch(1),
  /** 1 after a question was refused because the previous one is still running. */
  busy: z.literal('1').optional().catch(undefined),
});

export const pixSendFormSchema = z.object({
  key: z.string().trim().min(1).max(77),
  cents: centsSchema,
  description: optionalText(140),
  idempotencyKey: z.uuid(),
});

const chargeTermsShape = {
  method: z.enum(CHARGE_METHODS),
  installments: z.coerce.number().int().min(MIN_INSTALLMENTS).max(MAX_INSTALLMENTS),
  description: optionalText(140),
};

/** "Calculate fee" (GET): the amount comes typed, in the language's format. */
export function chargeQuoteSchema(locale: Locale) {
  return z.object({ amount: amountSchema(locale), ...chargeTermsShape });
}

/** "Create charge" (POST): the amount comes in cents, from the hidden field. */
export const chargeCreateFormSchema = z.object({ cents: centsSchema, ...chargeTermsShape });

/** Question to the statement agent. */
export const chatFormSchema = z.object({
  question: z.string().trim().min(1, issue('questionRequired').message).max(MAX_QUESTION_LENGTH),
});

/** Thumbs up or down on one of the agent's answers. */
export const chatFeedbackFormSchema = z.object({
  messageId: z.uuid(),
  value: z.enum(['up', 'down']),
});

export const agentQuerySchema = z.object({
  period: z.enum(SUMMARY_PERIODS).catch('30d'),
  question: optionalText(280),
});

function isFormErrorKey(value: string, t: Messages): value is FormErrorKey {
  return Object.hasOwn(t.forms, value);
}

/** First error message, already translated — enough to show next to the field. */
export function firstErrorMessage(error: z.ZodError, t: Messages): string {
  const key = error.issues[0]?.message ?? '';
  return isFormErrorKey(key, t) ? t.forms[key] : t.forms.invalid;
}

/**
 * What it is: translation tests — complete dictionaries, money/date formats, typed amount per language,
 *   error translation by code and protection of the language switch's "go back".
 */
import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  InsufficientFundsError,
  NotFoundError,
  VALIDATION_REASONS,
  ValidationError,
} from '../../../src/domain/errors.ts';
import { translateError } from '../../../src/i18n/errors.ts';
import { createI18n, getMessages } from '../../../src/i18n/index.ts';
import { LOCALES } from '../../../src/i18n/locales.ts';
import { safeReturnPath } from '../../../src/middlewares/locale.ts';
import { parseAmountToCents } from '../../../src/validators/web.validators.ts';

/** Paths of all "leaves" of a dictionary (e.g., "home.greeting"). */
function leafPaths(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([key, child]) => leafPaths(child, prefix ? `${prefix}.${key}` : key));
}

describe('dictionaries', () => {
  it('Portuguese and English have exactly the same keys, with no empty texts', () => {
    const [pt, en] = LOCALES.map((locale) => getMessages(locale));
    expect(leafPaths(en)).toEqual(leafPaths(pt));
    const emptyTexts = leafPaths(en).filter((path) => {
      const leaf = path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], en);
      return typeof leaf === 'string' && leaf.trim() === '';
    });
    expect(emptyTexts).toEqual([]);
  });

  it('the AI labels name no provider: Claude or OpenAI may have written the text', () => {
    const labels = LOCALES.map((locale) => {
      const { chat, summary } = getMessages(locale);
      return [chat.sourceLlm, summary.eyebrowLlm];
    });
    expect(labels).toEqual([
      ['Agente · IA', 'Agente Minders · IA'],
      ['Agent · AI', 'Minders Agent · AI'],
    ]);
  });

  it('every error code and validation reason has a translation in both languages', () => {
    for (const locale of LOCALES) {
      const { errors } = getMessages(locale);
      for (const code of ERROR_CODES) expect(errors.codes[code]).toBeTruthy();
      for (const reason of VALIDATION_REASONS) expect(errors.validation[reason]).toBeTruthy();
    }
  });
});

describe('formatting per language', () => {
  it('money: "R$ 1.234,56" in Portuguese and "R$1,234.56" in English', () => {
    expect(createI18n('pt-BR').fmt.money(123_456)).toBe('R$ 1.234,56');
    expect(createI18n('en').fmt.money(123_456)).toBe('R$1,234.56');
    expect(createI18n('pt-BR').fmt.amountInput(123_456)).toBe('1234,56');
    expect(createI18n('en').fmt.amountInput(123_456)).toBe('1234.56');
  });

  it('dates in Brasília time, with "Hoje/Ontem" and "Today/Yesterday"', () => {
    const now = new Date('2026-12-09T15:00:00Z');
    const { fmt: en } = createI18n('en');
    expect(en.dayLabel('2026-12-09T13:00:00Z', now)).toBe('Today');
    expect(en.dayLabel('2026-12-08T13:00:00Z', now)).toBe('Yesterday');
    expect(en.dayLabel('2026-12-01T13:00:00Z', now)).toBe('December 01');
    expect(createI18n('pt-BR').fmt.dayLabel('2026-12-01T13:00:00Z', now)).toBe('01 de dezembro');
  });
});

describe('typed amount per language', () => {
  it('Portuguese uses a comma for cents; English uses a dot', () => {
    expect(parseAmountToCents('1.234,56', 'pt-BR')).toBe(123_456);
    expect(parseAmountToCents('12,5', 'pt-BR')).toBe(1_250);
    expect(parseAmountToCents('1,234.56', 'en')).toBe(123_456);
    expect(parseAmountToCents('R$ 12.5', 'en')).toBe(1_250);
    expect(parseAmountToCents('1234.56', 'en')).toBe(123_456);
  });

  it("the other language's format isn't accepted (avoids reading 12,50 as 1250 reais)", () => {
    expect(parseAmountToCents('12,50', 'en')).toBeNull();
    expect(parseAmountToCents('12.50', 'pt-BR')).toBeNull();
  });
});

describe('error translation', () => {
  it('by code (business rule) and by reason (validation)', () => {
    const { t } = createI18n('en');
    expect(translateError(new InsufficientFundsError(), t)).toBe('Insufficient balance for this operation.');
    expect(translateError(new ValidationError('INVALID_EMAIL_KEY', 'x'), t)).toBe('Invalid email Pix key.');
  });

  it("doesn't leak details: NotFound without id and generic unexpected error", () => {
    const { t } = createI18n('en');
    expect(translateError(new NotFoundError('Conta', 'abc-123'), t)).not.toContain('abc-123');
    expect(translateError(new Error('SQLITE_BUSY: database is locked'), t)).toBe('Unexpected error.');
  });
});

describe('going back after switching the language', () => {
  it('accepts internal paths only', () => {
    expect(safeReturnPath('/statement?tab=chat')).toBe('/statement?tab=chat');
    for (const unsafe of [undefined, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'statement']) {
      expect(safeReturnPath(unsafe)).toBe('/');
    }
  });
});

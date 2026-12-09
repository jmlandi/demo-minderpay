/**
 * What it is: the language instruction appended at the end of the agents' system prompt.
 * Why it exists: the prompts are written in English (easy for the team to review), but the answer must come out
 *   in the screen's language. One line at the end of the system prompt is enough; the values already arrive formatted
 *   in the language from the tools, so the model just copies them.
 * Used by: AnthropicLlmClient and AnthropicChatLlmClient.
 */
import type { Locale } from '../i18n/locales.ts';

const LANGUAGE_INSTRUCTIONS: Record<Locale, string> = {
  'pt-BR': 'Response language: Brazilian Portuguese (pt-BR).',
  en:
    'Response language: English (en-US). Answer in English even if the earlier conversation is in Portuguese, ' +
    'copying the amounts in reais exactly as the tools return them (e.g., "R$1,234.56").',
};

/** System prompt + the language line. */
export function withLanguage(systemPrompt: string, locale: Locale): string {
  return `${systemPrompt.trimEnd()}\n\n${LANGUAGE_INSTRUCTIONS[locale]}`;
}

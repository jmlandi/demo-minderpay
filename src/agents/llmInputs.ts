/**
 * What it is: the text the models receive: system prompts from prompts/, the summary request, and the chat history.
 * Why it exists: Claude and OpenAI get the same content, so the privacy rules (no account id, name, document, email
 *   or phone) live in one place.
 * Used by: AnthropicLlmClient, AnthropicChatLlmClient, OpenAiLlmClient, OpenAiChatLlmClient, createLlmClient.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SummaryPeriod } from '../services/BalanceInsightsService.ts';
import type { ChatTurn } from './IChatLlmClient.ts';

const PROMPTS_DIR = join(process.cwd(), 'src', 'agents', 'prompts');

const PERIOD_DESCRIPTIONS: Record<SummaryPeriod, string> = {
  '7d': 'last 7 days ("7d")',
  '30d': 'last 30 days ("30d")',
  month: 'current month up to today ("month")',
};

/** Reads a system prompt from the prompts/ folder (.md files, easy to tweak without touching code). */
export function loadPrompt(fileName: string): string {
  return readFileSync(join(PROMPTS_DIR, fileName), 'utf8');
}

/** Shortcut for the summary prompt. */
export function loadSystemPrompt(): string {
  return loadPrompt('balance-summary.md');
}

/**
 * User message of the summary: period and question. No account identifier, name, document,
 * email or phone goes in — the model doesn't need them.
 */
export function buildSummaryUserMessage(period: SummaryPeriod, question?: string): string {
  const base = `Summarize my balance for the period: ${PERIOD_DESCRIPTIONS[period]}.`;
  if (!question) return base;
  return `${base}\nMy question: <question>${question}</question>`;
}

/** The API requires the conversation to start with the user: we drop "loose" answers at the beginning. */
export function startingWithUser(history: ChatTurn[]): ChatTurn[] {
  const firstUser = history.findIndex((turn) => turn.role === 'user');
  return firstUser === -1 ? [] : history.slice(firstUser);
}

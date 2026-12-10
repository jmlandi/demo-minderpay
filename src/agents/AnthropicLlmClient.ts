/**
 * What it is: client that asks Claude for the balance SUMMARY, using tool use (read-only tools).
 * Why it exists: the model writes natural text, but fetches the numbers by calling the tools.
 *   The tool loop itself lives in anthropicToolLoop.ts (shared with the statement agent).
 * Used by: BalanceSummaryAgent (when AGENT_MODE=llm and there is an ANTHROPIC_API_KEY).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { SummaryPeriod } from '../services/BalanceInsightsService.ts';
import { runToolLoop } from './anthropicToolLoop.ts';
import { withLanguage } from './language.ts';
import type { ILlmClient, SummaryRequest } from './ILlmClient.ts';
import { runTool, TOOL_DEFINITIONS } from './tools.ts';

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

export class AnthropicLlmClient implements ILlmClient {
  readonly source = 'llm';

  constructor(
    private readonly client: Anthropic,
    private readonly model: string,
    private readonly systemPrompt: string,
  ) {}

  /** Asks for the summary. Errors (network, refusal, too many rounds) bubble up so the agent falls back to the mock. */
  async summarize({ period, question, toolbox, locale, recorder }: SummaryRequest): Promise<string> {
    return runToolLoop({
      client: this.client,
      model: this.model,
      system: withLanguage(this.systemPrompt, locale),
      tools: TOOL_DEFINITIONS,
      messages: [{ role: 'user', content: buildUserMessage(period, question) }],
      runTool: (name, input) => runTool(toolbox, name, input),
      recorder,
    });
  }
}

/**
 * User message: period and question. No account identifier, name, document,
 * email or phone goes in — the model doesn't need them.
 */
function buildUserMessage(period: SummaryPeriod, question?: string): string {
  const base = `Summarize my balance for the period: ${PERIOD_DESCRIPTIONS[period]}.`;
  if (!question) return base;
  return `${base}\nMy question: <question>${question}</question>`;
}

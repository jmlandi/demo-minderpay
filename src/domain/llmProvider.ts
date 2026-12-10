/**
 * What it is: the names of the LLM providers the agents can use.
 * Why it exists: the conversation stores which one answered it, so the repository and the agents share one type.
 * Used by: llmRouter.ts, IChatRepository.ts, SqliteChatRepository.ts.
 */
export type LlmProvider = 'anthropic' | 'openai';

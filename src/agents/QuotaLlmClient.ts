/**
 * What it is: wrappers that make every AI call spend one unit of the workspace's daily cap before it leaves the app.
 */
import type { IChatLlmClient, ChatRequest } from './IChatLlmClient.ts';
import type { ILlmClient, SummaryRequest } from './ILlmClient.ts';
import type { DailyQuota } from './DailyQuota.ts';

/** Summary client that counts each call against the daily quota. */
export class QuotaLlmClient implements ILlmClient {
  constructor(
    private readonly inner: ILlmClient,
    private readonly quota: DailyQuota,
  ) {}

  get source(): 'llm' | 'mock' {
    return this.inner.source;
  }

  /** Throws QuotaExceededError (the agent then uses the mock) when the day is spent. */
  async summarize(request: SummaryRequest): Promise<string> {
    this.quota.take();
    return this.inner.summarize(request);
  }
}

/** Chat client that counts each reply against the daily quota. */
export class QuotaChatLlmClient implements IChatLlmClient {
  constructor(
    private readonly inner: IChatLlmClient,
    private readonly quota: DailyQuota,
  ) {}

  get source(): 'llm' | 'mock' {
    return this.inner.source;
  }

  /** Throws QuotaExceededError (the agent then uses the mock) when the day is spent. */
  async reply(request: ChatRequest): Promise<string> {
    this.quota.take();
    return this.inner.reply(request);
  }
}

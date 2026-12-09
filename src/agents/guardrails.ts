/**
 * What it is: protections shared by the agents — maximum deadline and sentence limit.
 * Why it exists: they are deterministic rules (they don't depend on the model obeying the prompt) and apply to both agents.
 * Used by: BalanceSummaryAgent and StatementChatAgent.
 */

/** Rejects the promise if it takes longer than `ms` milliseconds. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out (${ms} ms)`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Keeps at most N sentences and joins everything into a single paragraph.
 * Only cuts at ". ", "! " or "? " (punctuation followed by a space), so "R$ 1.234,56" isn't broken.
 */
export function limitSentences(text: string, max: number): string {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/);
  return sentences.slice(0, max).join(' ');
}

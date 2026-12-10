/**
 * What it is: protections shared by the agents — maximum deadline and sentence limit.
 * Why it exists: they are deterministic rules (they don't depend on the model obeying the prompt) and apply to both agents.
 * Used by: BalanceSummaryAgent and StatementChatAgent.
 */

/** Runs a task with a deadline: after `ms` milliseconds its signal is aborted and the result is a timeout error. */
export async function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const deadline = new AbortController();
  const timedOut = new Error(`Timed out (${ms} ms)`);
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      deadline.abort(timedOut);
      // Rejects one tick later, so the cancelled call is noted in the recorder before the turn is reported.
      setImmediate(() => reject(timedOut));
    }, ms);
  });
  try {
    return await Promise.race([run(deadline.signal), timeout]);
  } catch (error) {
    // A cancelled call fails with its own abort error; for the caller it is still a timeout.
    throw deadline.signal.aborted ? timedOut : error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Keeps at most N sentences and joins everything into a single paragraph.
 * Only cuts at ". ", "! " or "? " (punctuation followed by a space), so "R$ 1.234,56" isn't broken.
 */
export function limitSentences(text: string, max: number): string {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/);
  return sentences.slice(0, max).join(' ');
}

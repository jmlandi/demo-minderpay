/**
 * What it is: lets only one agent run per key (for example one chat answer per account) go at a time.
 * Why it exists: every run is a paid model call and a quota use. A double click, a second tab or a form sent
 *   without JavaScript must not start a second run while the first one is still waiting for the model.
 *   Memory only, one process: it is the same limit the rest of the demo has.
 * Used by: container.ts (one guard per workspace), StatementWebController and AgentWebController.
 */

/** `ran: false` means the key was busy and the run was not called. */
export type GuardResult<T> = { ran: true; value: T } | { ran: false };

export class AgentRunGuard {
  private readonly busy = new Set<string>();

  /** Runs `run` unless the key is busy. The key is free again when the run ends, also when it throws. */
  async tryRun<T>(key: string, run: () => Promise<T>): Promise<GuardResult<T>> {
    if (this.busy.has(key)) return { ran: false };
    this.busy.add(key);
    try {
      return { ran: true, value: await run() };
    } finally {
      this.busy.delete(key);
    }
  }
}

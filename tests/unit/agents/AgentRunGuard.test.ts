/**
 * What it is: tests of the guard that lets one agent run per key go at a time.
 * Why it exists: each run is a paid model call; a double click or a second tab must not start a second one.
 */
import { describe, expect, it } from 'vitest';
import { AgentRunGuard } from '../../../src/agents/AgentRunGuard.ts';

/** A run that ends when the test calls `finish`. */
function slowRun<T>(value: T) {
  let finish: () => void = () => undefined;
  const run = () =>
    new Promise<T>((resolve) => {
      finish = () => resolve(value);
    });
  return { run, finish: () => finish() };
}

describe('AgentRunGuard', () => {
  it('runs when free', async () => {
    const guard = new AgentRunGuard();

    expect(await guard.tryRun('chat:a', async () => 42)).toEqual({ ran: true, value: 42 });
  });

  it('refuses a second run with the same key while the first runs', async () => {
    const guard = new AgentRunGuard();
    const first = slowRun('first');
    let secondCalls = 0;

    const running = guard.tryRun('chat:a', first.run);
    const second = await guard.tryRun('chat:a', async () => {
      secondCalls += 1;
      return 'second';
    });
    first.finish();

    expect(second).toEqual({ ran: false });
    expect(secondCalls).toBe(0);
    expect(await running).toEqual({ ran: true, value: 'first' });
  });

  it('allows the same key after the run ends', async () => {
    const guard = new AgentRunGuard();
    await guard.tryRun('chat:a', async () => 1);

    expect(await guard.tryRun('chat:a', async () => 2)).toEqual({ ran: true, value: 2 });
  });

  it('releases the key when the run throws', async () => {
    const guard = new AgentRunGuard();

    await expect(guard.tryRun('chat:a', async () => Promise.reject(new Error('timeout')))).rejects.toThrow('timeout');
    expect(await guard.tryRun('chat:a', async () => 'again')).toEqual({ ran: true, value: 'again' });
  });

  it('different keys run together', async () => {
    const guard = new AgentRunGuard();
    const first = slowRun('chat');

    const running = guard.tryRun('chat:a', first.run);
    const summary = await guard.tryRun('summary:a', async () => 'summary');
    const other = await guard.tryRun('chat:b', async () => 'other');
    first.finish();

    expect(summary).toEqual({ ran: true, value: 'summary' });
    expect(other).toEqual({ ran: true, value: 'other' });
    expect(await running).toEqual({ ran: true, value: 'chat' });
  });
});

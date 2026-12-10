/**
 * What it is: deletes workspaces nobody has used for a while.
 * Why it exists: every workspace is a file with the demo data; without cleanup the folder grows forever.
 * Used by: server.ts (starts it when WORKSPACES_DIR is set and stops it on shutdown).
 *
 * Rules (checked on each sweep):
 *   1. A workspace idle for more than IDLE_DELETE_MS (3 days) is deleted.
 *   2. If more than CROWDED_COUNT (5) workspaces remain after rule 1, any remaining workspace idle for more than
 *      CROWDED_IDLE_MS (1 day) is deleted too.
 * Logs only counts, never keys or emails.
 */
import type { WorkspaceRegistry } from './WorkspaceRegistry.ts';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Idle time after which a workspace is always deleted. */
export const IDLE_DELETE_MS = 3 * DAY_MS;
/** When there are more workspaces than CROWDED_COUNT, this shorter idle time also deletes. */
export const CROWDED_IDLE_MS = DAY_MS;
/** More workspaces than this switches on the shorter rule. */
export const CROWDED_COUNT = 5;
/** How often the sweeper runs. */
export const SWEEP_INTERVAL_MS = HOUR_MS;

/** Counts from one sweep. */
export interface SweepResult {
  checked: number;
  removed: number;
}

/** Applies both rules once and deletes the workspaces that match. */
export function sweepWorkspaces(
  registry: Pick<WorkspaceRegistry, 'list' | 'deleteByKey'>,
  nowMs: number,
): SweepResult {
  const all = registry.list();
  const idleMs = (workspace: { lastUsedMs: number }) => nowMs - workspace.lastUsedMs;

  const expired = all.filter((workspace) => idleMs(workspace) > IDLE_DELETE_MS);
  const remaining = all.filter((workspace) => !expired.includes(workspace));
  const crowded = remaining.length > CROWDED_COUNT;
  const shortIdle = crowded ? remaining.filter((workspace) => idleMs(workspace) > CROWDED_IDLE_MS) : [];
  const toRemove = [...expired, ...shortIdle];

  for (const workspace of toRemove) {
    registry.deleteByKey(workspace.key);
  }
  return { checked: all.length, removed: toRemove.length };
}

/** Options for the background sweeper. */
export interface SweeperOptions {
  intervalMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

/** Runs one sweep now and then every intervalMs. The timer does not keep the process alive. */
export function startSweeper(
  registry: Pick<WorkspaceRegistry, 'list' | 'deleteByKey'>,
  { intervalMs = SWEEP_INTERVAL_MS, now = () => Date.now(), log = (line) => console.log(line) }: SweeperOptions = {},
): { stop: () => void } {
  const run = () => {
    try {
      const result = sweepWorkspaces(registry, now());
      if (result.removed > 0) {
        log(`[workspaces] sweep: checked ${result.checked}, removed ${result.removed}`);
      }
    } catch (error) {
      log(`[workspaces] sweep failed: ${error instanceof Error ? error.name : 'error'}`);
    }
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}

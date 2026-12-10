/**
 * What it is: tests of the workspace cap (MAX_WORKSPACES): a new user past the cap is refused, nobody else is affected.
 * Why it exists: the demo must not grow without limit. Only a NEW workspace counts against the cap.
 * Used by: `npm test`.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceLimitError, WorkspaceRegistry, type WorkspaceApp } from '../../../src/workspaces/WorkspaceRegistry.ts';

const SECRET = 'workspace-secret-for-tests-0123456789';

let dir: string;
let registry: WorkspaceRegistry | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'workspace-limit-'));
});

afterEach(() => {
  registry?.closeAll();
  registry = null;
  rmSync(dir, { recursive: true, force: true });
});

/** A registry with the given cap and an app that does nothing (the cap does not need the app). */
function capped(maxWorkspaces?: number): WorkspaceRegistry {
  registry = new WorkspaceRegistry({
    dir,
    secret: SECRET,
    maxWorkspaces,
    createApp: (): WorkspaceApp => ({ fetch: () => new Response('ok') }),
  });
  return registry;
}

describe('WorkspaceRegistry: workspace cap', () => {
  it('refuses a new user once the cap is reached', () => {
    const reg = capped(2);
    reg.open('ana@example.com');
    reg.open('bia@example.com');
    expect(() => reg.open('cy@example.com')).toThrow(WorkspaceLimitError);
    expect(reg.list()).toHaveLength(2);
  });

  it('still opens the workspaces that already exist when the cap is reached', () => {
    const reg = capped(1);
    reg.open('ana@example.com');
    expect(() => reg.open('ana@example.com')).not.toThrow();
  });

  it('accepts a new user again once a workspace is deleted', () => {
    const reg = capped(1);
    reg.open('ana@example.com');
    reg.delete('ana@example.com');
    expect(() => reg.open('bia@example.com')).not.toThrow();
  });

  it('has no cap when none is set', () => {
    const reg = capped();
    for (const name of ['a', 'b', 'c', 'd']) reg.open(`${name}@example.com`);
    expect(reg.list()).toHaveLength(4);
  });

  it('names the refusal in its message, without an email', () => {
    const error = new WorkspaceLimitError();
    expect(error.name).toBe('WorkspaceLimitError');
    expect(error.message).toBe('Workspace limit reached');
  });
});

/**
 * What it is: tests of the per-user workspace settings (WORKSPACES_DIR and WORKSPACE_SECRET).
 * Why it exists: a folder without a strong secret would make the file names guessable, and the error must never echo the secret.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../../src/config/env.ts';

describe('parseEnv: workspaces', () => {
  it('is off by default', () => {
    const env = parseEnv({});
    expect(env.WORKSPACES_DIR).toBe('');
    expect(env.WORKSPACE_SECRET).toBe('');
  });

  it('accepts a folder with a 32-character secret', () => {
    const env = parseEnv({ WORKSPACES_DIR: './data/workspaces', WORKSPACE_SECRET: 'a'.repeat(32) });
    expect(env.WORKSPACES_DIR).toBe('./data/workspaces');
  });

  it('requires a secret of at least 32 characters once the folder is set', () => {
    expect(() => parseEnv({ WORKSPACES_DIR: './data/workspaces', WORKSPACE_SECRET: 'a'.repeat(31) })).toThrow(/WORKSPACE_SECRET/);
    expect(() => parseEnv({ WORKSPACES_DIR: './data/workspaces' })).toThrow(/WORKSPACE_SECRET/);
  });

  it('never prints the secret value in the error', () => {
    const secret = 'short-but-secret-value';
    try {
      parseEnv({ WORKSPACES_DIR: './data/workspaces', WORKSPACE_SECRET: secret });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });

  it('does not ask for a secret when the folder is off', () => {
    expect(() => parseEnv({ WORKSPACE_SECRET: 'short' })).not.toThrow();
  });
});

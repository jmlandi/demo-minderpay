/**
 * What it is: tests of the workspace key (email to file name).
 * Why it exists: the same person must always get the same file, different people must not share one,
 *   and the file name must never show the email.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { isWorkspaceKey, workspaceKeyFor } from '../../../src/workspaces/workspaceKey.ts';

const SECRET = 'x'.repeat(32);

describe('workspaceKeyFor', () => {
  it('ignores case and surrounding spaces in the email', () => {
    expect(workspaceKeyFor('  Ana.Silva@Mail.COM ', SECRET)).toBe(workspaceKeyFor('ana.silva@mail.com', SECRET));
  });

  it('gives different keys to different emails', () => {
    expect(workspaceKeyFor('ana@mail.com', SECRET)).not.toBe(workspaceKeyFor('bia@mail.com', SECRET));
  });

  it('gives different keys for different secrets', () => {
    expect(workspaceKeyFor('ana@mail.com', SECRET)).not.toBe(workspaceKeyFor('ana@mail.com', 'y'.repeat(32)));
  });

  it('returns 32 lowercase hex characters, with no email or "@" in them', () => {
    const key = workspaceKeyFor('ana@mail.com', SECRET);
    expect(key).toMatch(/^[a-f0-9]{32}$/);
    expect(key).not.toContain('@');
    expect(key).not.toContain('ana');
  });
});

describe('isWorkspaceKey', () => {
  it('accepts a key made by workspaceKeyFor', () => {
    expect(isWorkspaceKey(workspaceKeyFor('ana@mail.com', SECRET))).toBe(true);
  });

  it.each([
    ['a path', '../../etc/passwd'],
    ['uppercase hex', 'A'.repeat(32)],
    ['too short', 'a'.repeat(31)],
    ['too long', 'a'.repeat(33)],
    ['an email', 'ana@mail.com'],
    ['a newline after a valid key', `${'a'.repeat(32)}\n`],
  ])('rejects %s', (_label, value) => {
    expect(isWorkspaceKey(value)).toBe(false);
  });
});

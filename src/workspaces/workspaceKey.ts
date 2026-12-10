/**
 * What it is: turns an email into the name of that person's workspace file, and checks such names.
 * Why it exists: the file name must not reveal the email, and it must be the same every time for the same person.
 *   HMAC-SHA256 with a server secret does that: without the secret, nobody can work out which file belongs to whom.
 * Used by: WorkspaceRegistry.ts (every open, reset and delete).
 */
import { createHmac } from 'node:crypto';

/** A workspace key: 32 lowercase hex characters (the first half of an HMAC-SHA256 digest). */
export const WORKSPACE_KEY_PATTERN = /^[a-f0-9]{32}$/;

/** Length of the key in characters. */
const KEY_LENGTH = 32;

/** Key for an email: the email is trimmed and lowercased first, so "  Ana@Mail.com " and "ana@mail.com" give the same key. */
export function workspaceKeyFor(email: string, secret: string): string {
  return createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex').slice(0, KEY_LENGTH);
}

/** True only for a string that has the exact shape of a workspace key. Checked before any path is built. */
export function isWorkspaceKey(value: string): boolean {
  return WORKSPACE_KEY_PATTERN.test(value);
}

/**
 * What it is: the PKCE helper for Google sign-in: a random code verifier and its S256 challenge.
 * Why it exists: PKCE (RFC 7636) stops a stolen authorization code from being used by someone else.
 *   The verifier stays on the server (in the pending sign-in); only the challenge goes to Google.
 * Used by: authRoutes.tsx (sign-in start and callback).
 */
import { createHash, randomBytes } from 'node:crypto';

/** A new random code verifier: 32 random bytes, base64url (43 characters, no padding). */
export function createCodeVerifier(): string {
  return randomBytes(32).toString('base64url');
}

/** The S256 code challenge for a verifier: base64url(sha256(verifier)). */
export function codeChallengeFor(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

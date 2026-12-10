/**
 * What it is: tests of the PKCE helper (the code verifier and its S256 challenge for Google sign-in).
 * Why it exists: the challenge must match what Google recomputes, or the token exchange fails. The RFC 7636 example
 *   pins the S256 math; a random verifier must be 32 random bytes, base64url, with no padding.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { codeChallengeFor, createCodeVerifier } from '../../../src/auth/pkce.ts';

describe('PKCE helper', () => {
  it('computes the S256 challenge of the RFC 7636 example', () => {
    expect(codeChallengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('creates a verifier of 32 random bytes in base64url, without padding', () => {
    const verifier = createCodeVerifier();
    expect(Buffer.from(verifier, 'base64url')).toHaveLength(32);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('creates a different verifier each time', () => {
    expect(createCodeVerifier()).not.toBe(createCodeVerifier());
  });
});

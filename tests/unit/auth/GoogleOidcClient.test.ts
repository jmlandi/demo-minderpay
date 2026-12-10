/**
 * What it is: tests of the Google sign-in client (authorization URL, token exchange and the ID token checks).
 * Why it exists: the checks decide who gets into the demo. A wrong domain, an unverified email or a replayed
 *   nonce must each be refused with its own reason, and no error may carry the email, the token or the secret.
 * Used by: `npm test`. Uses a fake fetch and a fake clock: no test calls Google.
 */
import { describe, expect, it, vi } from 'vitest';
import { AuthError, GoogleOidcClient } from '../../../src/auth/GoogleOidcClient.ts';

const CLIENT_ID = 'client-id.apps.googleusercontent.com';
const CLIENT_SECRET = 'google-secret-value-for-tests';
const PUBLIC_URL = 'https://demo-pay.minders.io';
const DOMAIN = 'minders.io';
const NOW_MS = 1_800_000_000_000;
const NOW_SEC = NOW_MS / 1000;
const NONCE = 'nonce-value';

/** Builds a fake ID token: base64url(header).base64url(payload).signature. The signature is never checked. */
function fakeIdToken(overrides: Record<string, unknown> = {}): string {
  const payload = {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    exp: NOW_SEC + 3600,
    nonce: NONCE,
    email: 'Maria@Minders.io',
    email_verified: true,
    hd: DOMAIN,
    ...overrides,
  };
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.fake-signature`;
}

/** A fake fetch that answers the token endpoint with the given status and body. */
function fakeFetch(status: number, body: unknown) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, { status, headers: { 'content-type': 'application/json' } });
  });
}

function clientWith(fetchFn: ReturnType<typeof fakeFetch>) {
  return new GoogleOidcClient({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    publicUrl: PUBLIC_URL,
    allowedDomain: DOMAIN,
    fetch: fetchFn as unknown as typeof fetch,
    now: () => NOW_MS,
  });
}

/** Runs the exchange with an ID token built from the overrides and returns the reason it was refused (or null). */
async function refusalFor(overrides: Record<string, unknown>, expectedNonce = NONCE): Promise<string | null> {
  const client = clientWith(fakeFetch(200, { id_token: fakeIdToken(overrides) }));
  try {
    await client.exchange('auth-code', 'verifier', expectedNonce);
    return null;
  } catch (error) {
    expect(error).toBeInstanceOf(AuthError);
    return (error as AuthError).reason;
  }
}

describe('GoogleOidcClient.authorizationUrl', () => {
  it('has every parameter: client, exact redirect, code flow with PKCE, domain hint and account chooser', () => {
    const url = new URL(
      clientWith(fakeFetch(200, {})).authorizationUrl({ state: 'st', nonce: NONCE, codeChallenge: 'chal' }),
    );
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: CLIENT_ID,
      redirect_uri: `${PUBLIC_URL}/auth/callback`,
      response_type: 'code',
      scope: 'openid email',
      state: 'st',
      nonce: NONCE,
      code_challenge: 'chal',
      code_challenge_method: 'S256',
      hd: DOMAIN,
      prompt: 'select_account',
    });
  });
});

describe('GoogleOidcClient.exchange: happy path and request', () => {
  it('posts the code form to the token endpoint and returns the email in lowercase', async () => {
    const fetchFn = fakeFetch(200, { id_token: fakeIdToken() });
    const result = await clientWith(fetchFn).exchange('auth-code', 'the-verifier', NONCE);

    expect(result).toEqual({ email: 'maria@minders.io' });
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://oauth2.googleapis.com/token');
    expect(init?.method).toBe('POST');
    const form = new URLSearchParams(String(init?.body));
    expect(Object.fromEntries(form)).toEqual({
      code: 'auth-code',
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: `${PUBLIC_URL}/auth/callback`,
      grant_type: 'authorization_code',
      code_verifier: 'the-verifier',
    });
  });
});

describe('GoogleOidcClient.exchange: refusal reasons', () => {
  it('refuses an unknown issuer', async () => {
    expect(await refusalFor({ iss: 'https://evil.example' })).toBe('bad_issuer');
  });

  it('accepts the issuer without the https prefix', async () => {
    expect(await refusalFor({ iss: 'accounts.google.com' })).toBeNull();
  });

  it('refuses a token issued for another client', async () => {
    expect(await refusalFor({ aud: 'another-client-id' })).toBe('bad_audience');
  });

  it('refuses an expired token', async () => {
    expect(await refusalFor({ exp: NOW_SEC - 3600 })).toBe('expired');
  });

  it('refuses a nonce that does not match the one we sent', async () => {
    expect(await refusalFor({ nonce: 'other-nonce' })).toBe('bad_nonce');
  });

  it('refuses an email that Google has not verified', async () => {
    expect(await refusalFor({ email_verified: false })).toBe('unverified_email');
  });

  it('refuses a token without the hosted domain (hd)', async () => {
    const payload = { hd: undefined };
    expect(await refusalFor(payload)).toBe('wrong_domain');
  });

  it('refuses a token from another hosted domain', async () => {
    expect(await refusalFor({ hd: 'gmail.com', email: 'x@gmail.com' })).toBe('wrong_domain');
  });

  it('refuses a look-alike domain that only starts with the allowed one', async () => {
    expect(await refusalFor({ email: 'x@minders.io.evil.com' })).toBe('wrong_domain');
  });

  it('refuses a subdomain of the allowed domain', async () => {
    expect(await refusalFor({ email: 'x@sub.minders.io' })).toBe('wrong_domain');
  });
});

describe('GoogleOidcClient.exchange: token endpoint failures', () => {
  it('answers token_exchange_failed for a 400, without the response body in the error', async () => {
    const leakedBody = 'invalid_grant: maria@minders.io code=auth-code';
    const client = clientWith(fakeFetch(400, leakedBody));
    try {
      await client.exchange('auth-code', 'verifier', NONCE);
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(AuthError);
      expect((error as AuthError).reason).toBe('token_exchange_failed');
      expect(String(error)).not.toContain('maria@minders.io');
      expect(String(error)).not.toContain('auth-code');
      expect(String(error)).not.toContain(CLIENT_SECRET);
    }
  });

  it('answers token_exchange_failed when the network call fails', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const client = clientWith(fetchFn as unknown as ReturnType<typeof fakeFetch>);
    await expect(client.exchange('auth-code', 'verifier', NONCE)).rejects.toMatchObject({
      reason: 'token_exchange_failed',
    });
  });

  it('answers token_exchange_failed when the answer has no id_token', async () => {
    const client = clientWith(fakeFetch(200, { access_token: 'x' }));
    await expect(client.exchange('auth-code', 'verifier', NONCE)).rejects.toMatchObject({
      reason: 'token_exchange_failed',
    });
  });
});

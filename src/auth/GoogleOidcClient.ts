/**
 * What it is: the Google sign-in client. It builds the sign-in address, exchanges the code for an ID token and checks the
 *   token's claims (issuer, audience, expiry, nonce, verified email, hosted domain, email domain).
 * Why it exists: only people with a verified @minders.io Google account may use the web demo (decision 152).
 * Used by: authRoutes.tsx (sign-in start and callback), gatedApp.ts (through server.ts).
 *
 * Signature: the ID token is not checked against Google's public keys. It comes straight from the token endpoint over TLS,
 *   and OpenID Connect Core 3.1.3.7 allows that (step 6). Every other check is done here.
 */

/** Why a sign-in was refused. The message is the reason only: never the email, a token or the secret. */
export type AuthErrorReason =
  | 'bad_issuer'
  | 'bad_audience'
  | 'expired'
  | 'bad_nonce'
  | 'unverified_email'
  | 'wrong_domain'
  | 'token_exchange_failed';

/** A refused sign-in. Carries the reason code, nothing personal. */
export class AuthError extends Error {
  /** @param reason Short code for the refusal (see AuthErrorReason). */
  constructor(readonly reason: AuthErrorReason) {
    super(reason);
    this.name = 'AuthError';
  }
}

export interface GoogleOidcOptions {
  /** OAuth client id from Google Cloud. */
  clientId: string;
  /** OAuth client secret. Sent only to the token endpoint. Never logged. */
  clientSecret: string;
  /** Public address of the web app, e.g. https://demo-pay.minders.io. The callback is `${publicUrl}/auth/callback`. */
  publicUrl: string;
  /** Only this email domain (lowercase) is accepted, e.g. minders.io. */
  allowedDomain: string;
  /** HTTP client. Tests pass a fake one. */
  fetch: typeof fetch;
  /** Clock in milliseconds since epoch. Tests pass a fake one. */
  now: () => number;
}

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const ISSUERS: readonly string[] = ['https://accounts.google.com', 'accounts.google.com'];
/** A token is accepted up to this many seconds after its `exp`, to allow for clock differences. */
const CLOCK_SKEW_SECONDS = 60;

/** The claims we read from the ID token. Unknown fields are ignored. */
interface IdTokenClaims {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  nonce?: unknown;
  email?: unknown;
  email_verified?: unknown;
  hd?: unknown;
}

/** Google sign-in: builds the sign-in address and checks the answer from Google. */
export class GoogleOidcClient {
  private readonly redirectUri: string;

  constructor(private readonly options: GoogleOidcOptions) {
    this.redirectUri = `${options.publicUrl.replace(/\/+$/, '')}/auth/callback`;
  }

  /** The address to send the browser to: state, nonce and PKCE challenge, the domain hint and the account chooser. */
  authorizationUrl(params: { state: string; nonce: string; codeChallenge: string }): string {
    const url = new URL(AUTH_ENDPOINT);
    url.searchParams.set('client_id', this.options.clientId);
    url.searchParams.set('redirect_uri', this.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email');
    url.searchParams.set('state', params.state);
    url.searchParams.set('nonce', params.nonce);
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('hd', this.options.allowedDomain);
    url.searchParams.set('prompt', 'select_account');
    return url.toString();
  }

  /** Exchanges the code for an ID token, checks it, and returns the lowercased email. Throws AuthError on any refusal. */
  async exchange(code: string, codeVerifier: string, expectedNonce: string): Promise<{ email: string }> {
    const idToken = await this.fetchIdToken(code, codeVerifier);
    const claims = decodeClaims(idToken);
    return this.check(claims, expectedNonce);
  }

  /** Calls the token endpoint. Any failure (network, status, missing token) is one reason: token_exchange_failed. */
  private async fetchIdToken(code: string, codeVerifier: string): Promise<string> {
    const body = new URLSearchParams({
      code,
      client_id: this.options.clientId,
      client_secret: this.options.clientSecret,
      redirect_uri: this.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    });
    let response: Response;
    try {
      response = await this.options.fetch(TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      });
    } catch {
      throw new AuthError('token_exchange_failed');
    }
    // The body is read only for the id_token; it is never put into an error.
    if (!response.ok) throw new AuthError('token_exchange_failed');
    const answer = (await response.json().catch(() => null)) as { id_token?: unknown } | null;
    if (typeof answer?.id_token !== 'string') throw new AuthError('token_exchange_failed');
    return answer.id_token;
  }

  /** The checks on the claims, in order. Each failure has its own reason. */
  private check(claims: IdTokenClaims, expectedNonce: string): { email: string } {
    if (typeof claims.iss !== 'string' || !ISSUERS.includes(claims.iss)) throw new AuthError('bad_issuer');
    if (claims.aud !== this.options.clientId) throw new AuthError('bad_audience');
    const nowSeconds = this.options.now() / 1000;
    if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds - CLOCK_SKEW_SECONDS) {
      throw new AuthError('expired');
    }
    if (claims.nonce !== expectedNonce) throw new AuthError('bad_nonce');
    if (claims.email_verified !== true) throw new AuthError('unverified_email');
    if (claims.hd !== this.options.allowedDomain) throw new AuthError('wrong_domain');
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
    // The domain is what follows the last "@", compared exactly: "x@minders.io.evil.com" and "x@sub.minders.io" fail.
    const at = email.lastIndexOf('@');
    if (at < 0 || email.slice(at + 1) !== this.options.allowedDomain) throw new AuthError('wrong_domain');
    return { email };
  }
}

/** Reads the claims from the middle part of a JWT (base64url JSON). Throws token_exchange_failed if it is malformed. */
function decodeClaims(idToken: string): IdTokenClaims {
  const parts = idToken.split('.');
  const payload = parts[1];
  if (parts.length !== 3 || !payload) throw new AuthError('token_exchange_failed');
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof claims !== 'object' || claims === null) throw new AuthError('token_exchange_failed');
    return claims as IdTokenClaims;
  } catch {
    throw new AuthError('token_exchange_failed');
  }
}

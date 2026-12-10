/**
 * What it is: tests of the Google sign-in settings (GOOGLE_CLIENT_ID and the rest) and the rule that links them.
 * Why it exists: a web deployment with a client id but no secret, no public address or no folder must fail at boot,
 *   and the error must name the setting without echoing its value.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { isHttpsUrl, parseEnv } from '../../../src/config/env.ts';

const SECRET = 'a'.repeat(32);
const webSettings = {
  GOOGLE_CLIENT_ID: 'client-id-value.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'google-secret-value',
  PUBLIC_URL: 'https://demo-pay.minders.io',
  WORKSPACES_DIR: './data/workspaces',
  WORKSPACE_SECRET: SECRET,
};

describe('parseEnv: Google sign-in defaults', () => {
  it('keeps sign-in off and uses the Minders defaults when nothing is set', () => {
    const env = parseEnv({});
    expect(env.GOOGLE_CLIENT_ID).toBe('');
    expect(env.GOOGLE_CLIENT_SECRET).toBe('');
    expect(env.ALLOWED_EMAIL_DOMAIN).toBe('minders.io');
    expect(env.PUBLIC_URL).toBe('');
    expect(env.MAX_WORKSPACES).toBe(30);
  });

  it('lowercases the allowed domain', () => {
    expect(parseEnv({ ALLOWED_EMAIL_DOMAIN: 'Minders.IO' }).ALLOWED_EMAIL_DOMAIN).toBe('minders.io');
  });

  it('reads MAX_WORKSPACES as a whole number', () => {
    expect(parseEnv({ MAX_WORKSPACES: '12' }).MAX_WORKSPACES).toBe(12);
    expect(() => parseEnv({ MAX_WORKSPACES: '0' })).toThrow(/MAX_WORKSPACES/);
    expect(() => parseEnv({ MAX_WORKSPACES: '2.5' })).toThrow(/MAX_WORKSPACES/);
  });
});

describe('parseEnv: PUBLIC_URL', () => {
  it('accepts an https address when sign-in is on', () => {
    expect(parseEnv(webSettings).PUBLIC_URL).toBe('https://demo-pay.minders.io');
  });

  it('refuses PUBLIC_URL without GOOGLE_CLIENT_ID, and names only the setting', () => {
    const value = 'https://demo-pay.minders.io';
    try {
      parseEnv({ PUBLIC_URL: value });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(String(error)).toContain('PUBLIC_URL requires GOOGLE_CLIENT_ID');
      expect(String(error)).not.toContain(value);
    }
  });

  it('refuses a value that is not a web address, and does not echo it', () => {
    const value = 'not a url at all';
    try {
      parseEnv({ PUBLIC_URL: value });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(String(error)).toContain('PUBLIC_URL');
      expect(String(error)).not.toContain(value);
    }
  });
});

describe('parseEnv: Google sign-in rule', () => {
  it('accepts a complete web setup', () => {
    expect(() => parseEnv(webSettings)).not.toThrow();
  });

  it.each(['GOOGLE_CLIENT_SECRET', 'PUBLIC_URL', 'WORKSPACES_DIR'] as const)(
    'requires %s when GOOGLE_CLIENT_ID is set',
    (missing) => {
      const settings: Record<string, string> = { ...webSettings };
      delete settings[missing];
      expect(() => parseEnv(settings)).toThrow(new RegExp(missing));
    },
  );

  it('does not ask for the web settings while GOOGLE_CLIENT_ID is empty', () => {
    expect(() => parseEnv({ GOOGLE_CLIENT_SECRET: '', PUBLIC_URL: '' })).not.toThrow();
  });

  it('never prints the client secret in the error', () => {
    const secret = 'google-secret-that-must-not-leak';
    try {
      parseEnv({ ...webSettings, GOOGLE_CLIENT_SECRET: secret, PUBLIC_URL: 'bad value' });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });
});

describe('isHttpsUrl', () => {
  it('is true for an https address in any letter case', () => {
    expect(isHttpsUrl('HTTPS://Demo.Example')).toBe(true);
  });

  it('is false for http and for an empty value', () => {
    expect(isHttpsUrl('http://localhost:3100')).toBe(false);
    expect(isHttpsUrl('')).toBe(false);
  });
});

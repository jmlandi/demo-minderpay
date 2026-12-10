/**
 * What it is: tests of the local test sign-in settings (DEV_LOGIN_EMAIL) and the daily AI limit (AGENT_DAILY_LIMIT).
 * Why it exists: the test sign-in skips Google, so it must be impossible to ship it to the web or to a public address.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../../src/config/env.ts';

const DEV = {
  DEV_LOGIN_EMAIL: 'analista@minders.io',
  WORKSPACES_DIR: './data/workspaces',
  WORKSPACE_SECRET: 'a'.repeat(32),
  PUBLIC_URL: 'http://localhost:3000',
};

function refusal(settings: Record<string, string>): string {
  try {
    parseEnv(settings);
  } catch (error) {
    return String(error);
  }
  return '';
}

describe('parseEnv: DEV_LOGIN_EMAIL', () => {
  it('is off by default and accepts a complete local setup', () => {
    expect(parseEnv({}).DEV_LOGIN_EMAIL).toBe('');
    expect(() => parseEnv(DEV)).not.toThrow();
  });

  it('lowercases the address', () => {
    expect(parseEnv({ ...DEV, DEV_LOGIN_EMAIL: 'Analista@Minders.IO' }).DEV_LOGIN_EMAIL).toBe('analista@minders.io');
  });

  it('refuses an address outside ALLOWED_EMAIL_DOMAIN', () => {
    expect(refusal({ ...DEV, DEV_LOGIN_EMAIL: 'x@gmail.com' })).toContain('DEV_LOGIN_EMAIL');
    expect(refusal({ ...DEV, DEV_LOGIN_EMAIL: 'x@minders.io.evil.com' })).toContain('DEV_LOGIN_EMAIL');
  });

  it('refuses to run together with GOOGLE_CLIENT_ID, and names only the settings', () => {
    const message = refusal({
      ...DEV,
      GOOGLE_CLIENT_ID: 'client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'secret-value',
      PUBLIC_URL: 'https://demo-pay.minders.io',
    });
    expect(message).toContain('DEV_LOGIN_EMAIL cannot be used together with GOOGLE_CLIENT_ID');
    expect(message).not.toContain('analista@minders.io');
  });

  it.each(['WORKSPACES_DIR', 'PUBLIC_URL'] as const)('requires %s', (missing) => {
    const settings: Record<string, string> = { ...DEV };
    delete settings[missing];
    expect(refusal(settings)).toContain(`${missing} is required when DEV_LOGIN_EMAIL is set`);
  });

  it('allows only a loopback http address', () => {
    expect(refusal({ ...DEV, PUBLIC_URL: 'https://localhost:3000' })).toContain('PUBLIC_URL');
    expect(refusal({ ...DEV, PUBLIC_URL: 'http://demo.example.com' })).toContain('PUBLIC_URL');
    expect(() => parseEnv({ ...DEV, PUBLIC_URL: 'http://127.0.0.1:3100' })).not.toThrow();
  });

  it.each(['0.0.0.0', '192.168.0.10'])('refuses HOST %s: other computers could reach the test sign-in', (host) => {
    const message = refusal({ ...DEV, HOST: host });
    expect(message).toContain('HOST must be a loopback address when DEV_LOGIN_EMAIL is set');
    expect(message).not.toContain(host);
  });

  it.each(['127.0.0.1', 'localhost', '::1', ' LOCALHOST '])('accepts the loopback HOST %s', (host) => {
    expect(() => parseEnv({ ...DEV, HOST: host })).not.toThrow();
  });

  it('counts as a sign-in for the PUBLIC_URL rule', () => {
    expect(() => parseEnv({ PUBLIC_URL: 'http://localhost:3000' })).toThrow(/PUBLIC_URL requires GOOGLE_CLIENT_ID or DEV_LOGIN_EMAIL/);
  });
});

describe('parseEnv: AGENT_DAILY_LIMIT', () => {
  it('defaults to 30 questions a day and reads whole numbers', () => {
    expect(parseEnv({}).AGENT_DAILY_LIMIT).toBe(30);
    expect(parseEnv({ AGENT_DAILY_LIMIT: '5' }).AGENT_DAILY_LIMIT).toBe(5);
    expect(() => parseEnv({ AGENT_DAILY_LIMIT: '0' })).toThrow(/AGENT_DAILY_LIMIT/);
  });
});

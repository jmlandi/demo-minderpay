/**
 * What it is: tests that the production env template (deploy/minderpay.env.example) is valid once the owner fills the secrets.
 * Why it exists: setup.sh copies this template to /etc/minderpay; a wrong default would stop the service at start.
 * Used by: `npm test`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../../src/config/env.ts';

const TEMPLATE = fileURLToPath(new URL('../../../deploy/minderpay.env.example', import.meta.url));

/** Reads the KEY=VALUE lines of the template (comments and blank lines skipped). */
function readTemplate(): Record<string, string> {
  const pairs: Record<string, string> = {};
  for (const line of readFileSync(TEMPLATE, 'utf8').split('\n')) {
    if (line.trim() === '' || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    pairs[line.slice(0, at)] = line.slice(at + 1);
  }
  return pairs;
}

/** Placeholders only: repeated characters, so no secret scanner reads them as keys. */
const FILLED = {
  GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: '0'.repeat(16),
  WORKSPACE_SECRET: 'a'.repeat(64),
  OPENAI_API_KEY: '0'.repeat(16),
};

describe('deploy/minderpay.env.example', () => {
  it('is accepted once the secrets are filled, with the production defaults', () => {
    const env = parseEnv({ ...readTemplate(), ...FILLED });
    expect(env.AGENT_MODE).toBe('llm');
    expect(env.OPENAI_MODEL).toBe('gpt-5.4-nano');
    expect(env.AGENT_DAILY_LIMIT).toBe(30);
    expect(env.DRY_RUN).toBe(true);
    expect(env.HOST).toBe('127.0.0.1');
    expect(env.DEV_LOGIN_EMAIL).toBe('');
    expect(env.PUBLIC_URL).toBe('https://demo-pay.minders.io');
  });

  it('ships with no OpenAI key: it is filled in on the VM', () => {
    expect(readTemplate().OPENAI_API_KEY).toBe('');
  });

  it('is refused while the Google client id is empty (PUBLIC_URL needs sign-in)', () => {
    expect(() => parseEnv({ ...readTemplate(), WORKSPACE_SECRET: FILLED.WORKSPACE_SECRET })).toThrow(
      /PUBLIC_URL requires GOOGLE_CLIENT_ID or DEV_LOGIN_EMAIL/,
    );
  });
});

/**
 * What it is: tests of the environment settings (defaults and overrides).
 * Why it exists: the default network address decides who can reach the app, so it must not change by accident.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../../src/config/env.ts';

describe('parseEnv: HOST', () => {
  it('only listens on this computer by default', () => {
    expect(parseEnv({}).HOST).toBe('127.0.0.1');
  });

  it('can be opened to the network on purpose', () => {
    expect(parseEnv({ HOST: '0.0.0.0' }).HOST).toBe('0.0.0.0');
  });

  it('rejects an empty value, which Node would read as "every interface"', () => {
    expect(() => parseEnv({ HOST: '' })).toThrow(/HOST/);
  });
});

describe('parseEnv: QUOTES_MODE', () => {
  it('uses the live quotes by default', () => {
    expect(parseEnv({}).QUOTES_MODE).toBe('live');
  });

  it('accepts local', () => {
    expect(parseEnv({ QUOTES_MODE: 'local' }).QUOTES_MODE).toBe('local');
  });

  it('rejects any other value', () => {
    expect(() => parseEnv({ QUOTES_MODE: 'other' })).toThrow(/QUOTES_MODE/);
  });
});

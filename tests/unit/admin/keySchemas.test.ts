/**
 * What it is: tests of the admin key form rules: the Braze endpoint allow-list, AirBridge names, and the secret shape.
 */
import { describe, expect, it } from 'vitest';
import { keysFormSchema } from '../../../src/admin/keySchemas.ts';

const VALID = {
  amplitudeApiKey: '',
  amplitudeAiApiKey: '',
  amplitudeServerZone: 'US',
  brazeApiKey: '',
  brazeEndpoint: '',
  airbridgeApiToken: '',
  airbridgeAppName: '',
  airbridgePackageName: '',
};

function parse(overrides: Record<string, string>) {
  return keysFormSchema.safeParse({ ...VALID, ...overrides });
}

describe('keysFormSchema', () => {
  it('accepts an empty form (every field keeps its current value)', () => {
    expect(parse({}).success).toBe(true);
  });

  it('accepts the Braze REST endpoints of the US and EU', () => {
    expect(parse({ brazeEndpoint: 'https://rest.iad-01.braze.com' }).success).toBe(true);
    expect(parse({ brazeEndpoint: 'https://rest.fra-01.braze.eu' }).success).toBe(true);
  });

  it('refuses any other Braze endpoint (no other host can receive events)', () => {
    for (const endpoint of [
      'http://rest.iad-01.braze.com',
      'https://evil.example.com',
      'https://rest.iad-01.braze.com.evil.example',
      'https://rest..braze.com',
      'https://rest.iad-01.braze.com/users/track',
    ]) {
      expect(parse({ brazeEndpoint: endpoint }).success, endpoint).toBe(false);
    }
  });

  it('accepts AirBridge app names of letters, digits, _ and - up to 64 characters', () => {
    expect(parse({ airbridgeAppName: 'minders_pay-demo1' }).success).toBe(true);
    expect(parse({ airbridgeAppName: 'a'.repeat(64) }).success).toBe(true);
    expect(parse({ airbridgeAppName: 'a'.repeat(65) }).success).toBe(false);
    expect(parse({ airbridgeAppName: 'com.minders' }).success).toBe(false);
  });

  it('accepts AirBridge package names of letters, digits, dots, _ and - up to 128 characters', () => {
    expect(parse({ airbridgePackageName: 'com.minders.pay.demo' }).success).toBe(true);
    expect(parse({ airbridgePackageName: 'a'.repeat(129) }).success).toBe(false);
    expect(parse({ airbridgePackageName: 'com minders' }).success).toBe(false);
  });

  it('accepts secrets of printable ASCII with no spaces, 1 to 256 characters', () => {
    expect(parse({ brazeApiKey: 'abc-123_XYZ.v1' }).success).toBe(true);
    expect(parse({ amplitudeApiKey: 'x'.repeat(256) }).success).toBe(true);
    expect(parse({ amplitudeApiKey: 'x'.repeat(257) }).success).toBe(false);
    expect(parse({ airbridgeApiToken: 'has space' }).success).toBe(false);
    expect(parse({ airbridgeApiToken: 'não-ascii' }).success).toBe(false);
  });

  it('trims the secrets before checking them', () => {
    const result = parse({ brazeApiKey: '  abc123  ' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.brazeApiKey).toBe('abc123');
  });

  it('accepts only the US or EU zone (or empty, which keeps the current one)', () => {
    expect(parse({ amplitudeServerZone: 'EU' }).success).toBe(true);
    expect(parse({ amplitudeServerZone: '' }).success).toBe(true);
    expect(parse({ amplitudeServerZone: 'BR' }).success).toBe(false);
  });
});

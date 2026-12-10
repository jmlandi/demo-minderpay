/**
 * What it is: tests of safeReturnPath, the check on the "go back here" path after switching language.
 * Why it exists: a path such as "/\t/attacker.example" passed the old check and redirected to another site (decision 138).
 * Used by: the test runner.
 */
import { describe, expect, it } from 'vitest';
import { safeReturnPath } from '../../../src/middlewares/locale.ts';

const SITE = 'https://minders.test';
const sameSite = (path: string) => new URL(path, SITE).origin === SITE;

describe('safeReturnPath', () => {
  it('keeps internal paths with their query, and drops the hash', () => {
    expect(safeReturnPath('/')).toBe('/');
    expect(safeReturnPath('/statement?tab=chat')).toBe('/statement?tab=chat');
    expect(safeReturnPath('/statement?tab=chat#top')).toBe('/statement?tab=chat');
  });

  it('refuses other sites, protocol-relative paths and missing values', () => {
    for (const unsafe of [undefined, '', 'statement', 'https://attacker.example', '//attacker.example', '/\\attacker.example']) {
      expect(safeReturnPath(unsafe), String(unsafe)).toBe('/');
    }
  });

  it('refuses tabs, newlines, carriage returns and DEL inside the path', () => {
    for (const unsafe of ['/\t/attacker.example', '/\n/attacker.example', '/\r/attacker.example', '/\u007f', '/a\u0000b']) {
      expect(safeReturnPath(unsafe), JSON.stringify(unsafe)).toBe('/');
    }
  });

  it('refuses paths a browser reads as protocol-relative after normalising', () => {
    for (const unsafe of ['/.//attacker.example', '/%2e//attacker.example', '//local//attacker.example']) {
      expect(safeReturnPath(unsafe), unsafe).toBe('/');
    }
    expect(safeReturnPath('/./statement?tab=pix')).toBe('/statement?tab=pix');
  });

  it('keeps an encoded tab as plain text on this site', () => {
    const result = safeReturnPath('/%09/attacker.example');
    expect(result).toBe('/%09/attacker.example');
    expect(sameSite(result)).toBe(true);
  });
});

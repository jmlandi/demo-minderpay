/**
 * What it is: unit tests of the Host check (hostGuard, hostNameOf, allowedHostsFor), run on a small Hono app.
 * Why it exists: DNS rebinding defence (decision 142): only the loopback names and the HOST setting get through.
 * Used by: the test runner. No network: `app.request` runs in memory.
 */
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { allowedHostsFor, hostGuard, hostNameOf } from '../../../src/middlewares/hostGuard.ts';

function appWith(allowedHosts?: readonly string[]) {
  const app = new Hono();
  app.use('*', hostGuard(allowedHosts));
  app.get('/', (c) => c.text('ok'));
  return app;
}

async function statusFor(app: Hono, host: string | undefined): Promise<number> {
  const headers: Record<string, string> = host === undefined ? {} : { host };
  return (await app.request('/', { headers })).status;
}

describe('hostGuard', () => {
  it('accepts the loopback names, with or without a port', async () => {
    const app = appWith();
    for (const host of ['localhost', 'localhost:3000', '127.0.0.1:3000', '[::1]', '[::1]:3000', 'LOCALHOST:3000']) {
      expect(await statusFor(app, host), host).toBe(200);
    }
  });

  it('refuses a foreign name, even one that starts with a loopback name', async () => {
    const app = appWith();
    for (const host of ['attacker.example', 'attacker.example:3000', 'localhost.attacker.example', '127.0.0.1.nip.io']) {
      expect(await statusFor(app, host), host).toBe(403);
    }
  });

  it('refuses a request with no Host header', async () => {
    expect(await statusFor(appWith(), undefined)).toBe(403);
  });

  it('refuses a malformed Host header (paths, users, spaces)', async () => {
    const app = appWith();
    for (const host of ['localhost/evil', 'localhost@attacker.example', 'localhost evil', 'localhost:abc:def']) {
      expect(await statusFor(app, host), host).toBe(403);
    }
  });

  it('accepts only the names it was given beyond the loopback ones', async () => {
    const app = appWith(allowedHostsFor('192.168.0.10'));
    expect(await statusFor(app, '192.168.0.10:3000')).toBe(200);
    expect(await statusFor(app, '192.168.0.11:3000')).toBe(403);
  });
});

describe('hostNameOf', () => {
  it('drops the port and lower-cases the name', () => {
    expect(hostNameOf('LocalHost:3000')).toBe('localhost');
    expect(hostNameOf('[::1]:3000')).toBe('[::1]');
    expect(hostNameOf(undefined)).toBeNull();
    expect(hostNameOf('')).toBeNull();
  });
});

describe('allowedHostsFor', () => {
  it('adds the configured HOST, with IPv6 in brackets', () => {
    expect(allowedHostsFor('0.0.0.0')).toEqual(expect.arrayContaining(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']));
    expect(allowedHostsFor('::1')).toContain('[::1]');
    expect(allowedHostsFor('[::1]')).toContain('[::1]');
  });
});

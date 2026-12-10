/**
 * What it is: tests of the host names the app accepts when PUBLIC_URL is set.
 * Why it exists: the public address must reach the app, and nothing else may. The loopback names and HOST stay as they were.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { allowedHostsFor, hostGuard } from '../../../src/middlewares/hostGuard.ts';
import { Hono } from 'hono';

describe('allowedHostsFor with PUBLIC_URL', () => {
  it('keeps the loopback names and HOST when PUBLIC_URL is empty (local mode)', () => {
    expect(allowedHostsFor('127.0.0.1')).toEqual(['localhost', '127.0.0.1', '[::1]', '127.0.0.1']);
    expect(allowedHostsFor('127.0.0.1', '')).toEqual(['localhost', '127.0.0.1', '[::1]', '127.0.0.1']);
  });

  it('adds the host name of PUBLIC_URL, without its scheme or port', () => {
    expect(allowedHostsFor('127.0.0.1', 'https://demo-pay.minders.io')).toContain('demo-pay.minders.io');
    expect(allowedHostsFor('127.0.0.1', 'http://Demo-Pay.minders.io:8443/')).toContain('demo-pay.minders.io');
  });

  it('lets the public host through the host guard and refuses others', async () => {
    const app = new Hono();
    app.use('*', hostGuard(allowedHostsFor('127.0.0.1', 'https://demo-pay.minders.io')));
    app.get('/', (c) => c.text('ok'));
    expect((await app.request('/', { headers: { host: 'demo-pay.minders.io' } })).status).toBe(200);
    expect((await app.request('/', { headers: { host: 'attacker.example' } })).status).toBe(403);
  });
});

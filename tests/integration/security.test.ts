/**
 * What it is: end-to-end checks of the security settings: the Host check, the HOST setting and the page headers.
 * Why it exists: the Security Guard findings M1 and L5 (decisions 142 and 141) must hold on the real app, not only in units.
 * Used by: the test runner. Uses the in-memory app with no port opened.
 */
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.ts';
import { allowedHostsFor } from '../../src/middlewares/hostGuard.ts';
import { createTestApp } from './testApp.ts';

describe('security settings on the real app', () => {
  it('answers 403 to an API request with a foreign Host, before any route runs', async () => {
    const { app } = createTestApp();
    const response = await app.request('/api/customers', { headers: { host: 'attacker.example' } });
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain('"customers"');
  });

  it('answers 403 to a request with no Host header', async () => {
    const { app } = createTestApp();
    expect((await app.request('/api/health')).status).toBe(403);
  });

  it('accepts the HOST name it was configured with, and no other LAN name', async () => {
    const { container } = createTestApp();
    const app = createApp(container, { allowedHosts: allowedHostsFor('192.168.0.10') });
    expect((await app.request('/api/health', { headers: { host: '192.168.0.10:3000' } })).status).toBe(200);
    expect((await app.request('/api/health', { headers: { host: '192.168.0.11:3000' } })).status).toBe(403);
  });

  it('every page carries the browser protections', async () => {
    const { app } = createTestApp();
    const response = await app.request('/sign-in', { headers: { host: 'localhost:3000' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    const csp = response.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://fonts.googleapis.com');
    expect(csp).toContain('https://fonts.gstatic.com');
    // The policy has no 'unsafe-inline': the page must not need inline scripts, styles or event handlers.
    const html = await response.text();
    expect(html).not.toMatch(/<style[\s>]/);
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)/);
    expect(html).not.toMatch(/\sstyle="/);
    expect(html).not.toMatch(/\son[a-z]+="/);
  });
});

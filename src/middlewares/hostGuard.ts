/**
 * What it is: middleware that answers only to the host names this app is meant to have.
 * Why it exists: a web page on another site can make your browser call a name such as `attacker.example` that
 *   resolves to this computer (DNS rebinding). The browser then sends `Host: attacker.example`. The API has no
 *   sign-in, so without this check it would answer. Checking `Host` closes that path (decision 142).
 * Used by: app.ts (first middleware, before static files, screens and API) and server.ts (through allowedHostsFor).
 */
import type { MiddlewareHandler } from 'hono';

/** Names always accepted: this computer under its usual names. */
export const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];

/** Only letters, digits, dots, dashes, colons and brackets: no paths, users or spaces. */
const HOST_HEADER_PATTERN = /^[a-z0-9.\-[\]:]+$/i;

/** Host name of a `Host` header without the port ("localhost:3000" → "localhost"). Null if missing or malformed. */
export function hostNameOf(hostHeader: string | undefined): string | null {
  if (!hostHeader || !HOST_HEADER_PATTERN.test(hostHeader)) return null;
  try {
    return new URL(`http://${hostHeader}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Names the app accepts: the loopback names, the `HOST` setting (IPv6 gets its brackets), and the host name of
 * PUBLIC_URL when it is set (the web deployment's address).
 */
export function allowedHostsFor(configuredHost: string, publicUrl = ''): string[] {
  const host = configuredHost.trim().toLowerCase();
  const bracketed = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const names = [...LOOPBACK_HOSTS, bracketed];
  if (publicUrl !== '') names.push(new URL(publicUrl).hostname.toLowerCase());
  return names;
}

/** Answers 403 when the `Host` header is missing or not in the list. */
export function hostGuard(allowedHosts: readonly string[] = LOOPBACK_HOSTS): MiddlewareHandler {
  const allowed = new Set(allowedHosts.map((host) => host.toLowerCase()));
  return async (c, next) => {
    const name = hostNameOf(c.req.header('host'));
    if (!name || !allowed.has(name)) return c.text('Forbidden: unknown host name.', 403);
    await next();
  };
}

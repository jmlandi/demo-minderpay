/**
 * What it is: tests of the hub that keeps one workspace's analytics per key, and drops them.
 * Why it exists: the keys belong to a signed-in session: dropping a workspace (logout, delete, sweep) must forget them.
 * Used by: `npm test`.
 */
import { describe, expect, it, vi } from 'vitest';
import { AnalyticsHub } from '../../../src/workspaces/AnalyticsHub.ts';
import { WorkspaceAnalytics, type VendorKeys, NO_VENDOR_KEYS } from '../../../src/workspaces/WorkspaceAnalytics.ts';

const KEYS: VendorKeys = { ...NO_VENDOR_KEYS, brazeApiKey: 'braze-key-9012', sendForReal: true };

describe('AnalyticsHub', () => {
  it('gives the same analytics for the same key, and a different one for another key', () => {
    const hub = new AnalyticsHub();
    expect(hub.for('a'.repeat(32))).toBe(hub.for('a'.repeat(32)));
    expect(hub.for('a'.repeat(32))).not.toBe(hub.for('b'.repeat(32)));
  });

  it('drop clears the keys but keeps the same object, so a workspace that is already open sees keys saved later', () => {
    const hub = new AnalyticsHub();
    const key = 'c'.repeat(32);
    const first = hub.for(key);
    first.configure(KEYS);
    hub.drop(key);
    expect(first.keys().brazeApiKey).toBe('');
    expect(hub.for(key)).toBe(first);
    expect(first.status().braze).toBe('sem_chave');
    first.configure(KEYS);
    expect(hub.for(key).status().braze).toBe('ativo');
  });

  it('drop of an unknown key does nothing', () => {
    expect(() => new AnalyticsHub().drop('d'.repeat(32))).not.toThrow();
  });

  it('shutdownAll flushes every workspace and ignores a failure', async () => {
    const hub = new AnalyticsHub(() => {
      const analytics = new WorkspaceAnalytics();
      vi.spyOn(analytics, 'shutdown').mockRejectedValue(new Error('vendor down'));
      return analytics;
    });
    hub.for('e'.repeat(32));
    hub.for('f'.repeat(32));
    await expect(hub.shutdownAll()).resolves.toBeUndefined();
  });
});

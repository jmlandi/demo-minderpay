/**
 * What it is: tests of one workspace's analytics: its keys, the swap of the wiring behind a stable tracker, the status
 *   of each vendor, and the masking of secrets.
 * Why it exists: a user's keys only live in memory and must never reach a request while "send for real" is off.
 * Used by: `npm test`. A fake sender stands in for the vendors: no test touches the network.
 */
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceAnalytics, NO_VENDOR_KEYS, maskSecret, type VendorKeys } from '../../../src/workspaces/WorkspaceAnalytics.ts';

const LIVE_KEYS: VendorKeys = {
  ...NO_VENDOR_KEYS,
  amplitudeApiKey: 'amp-product-key-1234',
  amplitudeAiApiKey: 'amp-ai-key-5678',
  brazeApiKey: 'braze-key-9012',
  brazeEndpoint: 'https://rest.iad-01.braze.com',
  airbridgeApiToken: 'airbridge-token-3456',
  airbridgeAppName: 'minders-demo',
  sendForReal: true,
};

describe('maskSecret', () => {
  it('shows the last 4 characters when the value has at least 8', () => {
    expect(maskSecret('abcdefgh1234')).toBe('••••1234');
  });

  it('hides a shorter value completely', () => {
    expect(maskSecret('abc1234')).toBe('••••');
  });

  it('is empty for no value', () => {
    expect(maskSecret('')).toBe('');
  });
});

describe('WorkspaceAnalytics', () => {
  it('keeps the same tracker and telemetry objects when the keys change', () => {
    const analytics = new WorkspaceAnalytics();
    const tracker = analytics.tracker;
    const telemetry = analytics.telemetry;
    analytics.configure(LIVE_KEYS);
    expect(analytics.tracker).toBe(tracker);
    expect(analytics.telemetry).toBe(telemetry);
  });

  it('reports each vendor as without key, simulation, or active', () => {
    const analytics = new WorkspaceAnalytics();
    expect(analytics.status()).toEqual({ amplitude: 'sem_chave', braze: 'sem_chave', airbridge: 'sem_chave' });

    analytics.configure({ ...LIVE_KEYS, sendForReal: false });
    expect(analytics.status()).toEqual({ amplitude: 'simulacao', braze: 'simulacao', airbridge: 'simulacao' });

    analytics.configure(LIVE_KEYS);
    expect(analytics.status()).toEqual({ amplitude: 'ativo', braze: 'ativo', airbridge: 'ativo' });
  });

  it('shows only the masked secrets', () => {
    const analytics = new WorkspaceAnalytics();
    analytics.configure(LIVE_KEYS);
    const masked = analytics.maskedKeys();
    expect(masked.amplitudeApiKey).toBe('••••1234');
    expect(masked.brazeApiKey).toBe('••••9012');
    expect(JSON.stringify(masked)).not.toContain('amp-product-key');
  });

  it('goes back to no keys and dry run when cleared', () => {
    const analytics = new WorkspaceAnalytics();
    analytics.configure(LIVE_KEYS);
    analytics.clear();
    expect(analytics.status()).toEqual({ amplitude: 'sem_chave', braze: 'sem_chave', airbridge: 'sem_chave' });
    expect(analytics.keys().sendForReal).toBe(false);
  });

  it('sends nothing while send for real is off, even with keys', async () => {
    const post = vi.fn(async () => ({ ok: true, status: 200 }));
    const log = vi.fn();
    const analytics = new WorkspaceAnalytics({ post, log });
    analytics.configure({ ...LIVE_KEYS, sendForReal: false });
    analytics.tracker.track('page_viewed', { screen: 'home', locale: 'pt-BR' });
    await analytics.shutdown();
    expect(post).not.toHaveBeenCalled();
    // The request is built and written to the injected log as a dry run, never sent.
    expect(log).toHaveBeenCalledWith(expect.stringContaining('"type":"analytics"'));
  });

  it('prints nothing to the console in dry run', () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const analytics = new WorkspaceAnalytics();
    analytics.tracker.track('page_viewed', { screen: 'home', locale: 'pt-BR' });
    expect(consoleSpy).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});

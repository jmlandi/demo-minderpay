/**
 * What it is: tests of loadEnv, which reads the .env file only when it exists.
 * Why it exists: the existing env tests cover parseEnv; this covers the file check.
 * The file system and the .env reader are replaced by fakes, so no real .env is opened or printed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const { existsSync } = vi.hoisted(() => ({ existsSync: vi.fn<(path: string) => boolean>() }));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, existsSync };
});

import { loadEnv } from '../../../src/config/env.ts';

describe('loadEnv', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    existsSync.mockReset();
  });

  it('reads the .env file when it exists, then validates the settings', () => {
    existsSync.mockReturnValue(true);
    const loadEnvFile = vi.spyOn(process, 'loadEnvFile').mockImplementation(() => undefined);

    const env = loadEnv();

    expect(existsSync).toHaveBeenCalledWith('.env');
    expect(loadEnvFile).toHaveBeenCalledWith('.env');
    expect(env.PORT).toEqual(expect.any(Number));
  });

  it('does not try to read a .env file that is not there', () => {
    existsSync.mockReturnValue(false);
    const loadEnvFile = vi.spyOn(process, 'loadEnvFile').mockImplementation(() => undefined);

    const env = loadEnv();

    expect(loadEnvFile).not.toHaveBeenCalled();
    expect(env.PORT).toEqual(expect.any(Number));
  });
});

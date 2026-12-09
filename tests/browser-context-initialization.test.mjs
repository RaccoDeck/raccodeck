import { describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeOwnedBrowserContext } from '../tools/browser-context-initialization.mjs';

describe('owned browser initialization', () => {
  it('closes the context and preserves a startup rejection before a harness exists', async () => {
    const context = { close: vi.fn(async () => {}) };
    const startupError = new Error('service worker did not start');
    await expect(initializeOwnedBrowserContext(context, async () => { throw startupError; })).rejects.toBe(startupError);
    expect(context.close).toHaveBeenCalledTimes(1);
  });

  it('keeps a successful context open until the returned harness is closed', async () => {
    const context = { close: vi.fn(async () => {}) };
    const harness = await initializeOwnedBrowserContext(context, async owned => ({ close: () => owned.close() }));
    expect(context.close).not.toHaveBeenCalled();
    await harness.close();
    expect(context.close).toHaveBeenCalledTimes(1);
  });

  it('releases owned temporary files only after a failed initializer closes its context', async () => {
    const events = [];
    const context = { close: async () => { events.push('closed'); } };
    const failure = new Error('worker unavailable');
    await expect(initializeOwnedBrowserContext(context, async () => { throw failure; },
      async () => { events.push('profile removed'); })).rejects.toBe(failure);
    expect(events).toEqual(['closed', 'profile removed']);
  });

  it('preserves owned files when context closure fails during initialization', async () => {
    const removeOwnedFiles = vi.fn();
    const context = { close: async () => { throw new Error('still running'); } };
    await expect(initializeOwnedBrowserContext(context, async () => { throw new Error('startup'); },
      removeOwnedFiles)).rejects.toBeInstanceOf(AggregateError);
    expect(removeOwnedFiles).not.toHaveBeenCalled();
  });

  it('removes its owned profile after normal closure and preserves adjacent data', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'raccodeck-cleanup-test-'));
    const profile = mkdtempSync(join(parent, 'owned-'));
    const other = join(parent, 'other-profile.txt');
    writeFileSync(join(profile, 'temporary.txt'), 'owned');
    writeFileSync(other, 'preserve');
    const context = { close: vi.fn(async () => { expect(existsSync(profile)).toBe(true); }) };
    try {
      const harness = await initializeOwnedBrowserContext(context, async (_context, close) => ({ close }),
        () => rm(profile, { recursive: true }));
      expect(existsSync(profile)).toBe(true);
      await harness.close();
      expect(existsSync(profile)).toBe(false);
      expect(existsSync(other)).toBe(true);
      expect(context.close).toHaveBeenCalledTimes(1);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });

  it('preserves both initialization and temporary cleanup errors', async () => {
    const startup = new Error('startup');
    const cleanup = new Error('profile locked');
    const context = { close: async () => {} };
    await expect(initializeOwnedBrowserContext(context, async () => { throw startup; },
      async () => { throw cleanup; })).rejects.toMatchObject({ cause: startup, errors: [startup, cleanup] });
  });

  it('reports both startup and cleanup failures without hiding the original cause', async () => {
    const startupError = new Error('startup failed');
    const cleanupError = new Error('close failed');
    const context = { close: vi.fn(async () => { throw cleanupError; }) };
    try {
      await initializeOwnedBrowserContext(context, async () => { throw startupError; });
      expect.fail('Initialization should reject');
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      expect(error.cause).toBe(startupError);
      expect(error.errors).toEqual([startupError, cleanupError]);
    }
    expect(context.close).toHaveBeenCalledTimes(1);
  });
});

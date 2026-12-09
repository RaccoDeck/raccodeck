import { describe, expect, it, vi } from 'vitest';
import { closeOwnedFirefoxDriver } from '../tools/browser-firefox-cleanup.mjs';
import { finalizeBrowserSmoke } from '../tools/browser-smoke-finalization.mjs';

describe('owned Firefox cleanup', () => {
  it('navigates to about:blank before quitting the owned driver', async () => {
    const events = [];
    const driver = {
      get: vi.fn(async (url) => { events.push(`get:${url}`); }),
      quit: vi.fn(async () => { events.push('quit'); return 'closed'; }),
    };
    await expect(closeOwnedFirefoxDriver(driver)).resolves.toBe('closed');
    expect(events).toEqual(['get:about:blank', 'quit']);
  });

  it('quits after navigation rejection and preserves an undefined rejection', async () => {
    const driver = {
      get: vi.fn(() => Promise.reject(undefined)),
      quit: vi.fn(async () => undefined),
    };
    await expect(closeOwnedFirefoxDriver(driver)).rejects.toBeUndefined();
    expect(driver.quit).toHaveBeenCalledTimes(1);
  });

  it('preserves the quit rejection after successful navigation', async () => {
    const quitError = new Error('quit failed');
    const driver = { get: vi.fn(async () => undefined), quit: vi.fn(async () => { throw quitError; }) };
    await expect(closeOwnedFirefoxDriver(driver)).rejects.toBe(quitError);
  });

  it('preserves an undefined quit rejection after successful navigation', async () => {
    const driver = { get: vi.fn(async () => undefined), quit: vi.fn(() => Promise.reject(undefined)) };
    await expect(closeOwnedFirefoxDriver(driver)).rejects.toBeUndefined();
  });

  it('preserves both navigation and quit failures', async () => {
    const navigationError = new Error('navigation failed');
    const quitError = new Error('quit failed');
    const driver = { get: vi.fn(async () => { throw navigationError; }), quit: vi.fn(async () => { throw quitError; }) };
    try {
      await closeOwnedFirefoxDriver(driver);
      expect.fail('Expected both cleanup errors');
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      expect(error.errors).toEqual([navigationError, quitError]);
    }
  });

  it('returns a promise when both lifecycle methods throw synchronously', async () => {
    const navigationError = new Error('sync navigation failed');
    const quitError = new Error('sync quit failed');
    const driver = { get: vi.fn(() => { throw navigationError; }), quit: vi.fn(() => { throw quitError; }) };
    const closing = closeOwnedFirefoxDriver(driver);
    expect(closing).toBeInstanceOf(Promise);
    await expect(closing).rejects.toMatchObject({ errors: [navigationError, quitError] });
  });

  it('quits after a synchronous navigation throw', async () => {
    const navigationError = new Error('sync navigation failed');
    const driver = { get: vi.fn(() => { throw navigationError; }), quit: vi.fn(async () => undefined) };
    await expect(closeOwnedFirefoxDriver(driver)).rejects.toBe(navigationError);
    expect(driver.quit).toHaveBeenCalledTimes(1);
  });

  it('preserves a synchronous quit throw', async () => {
    const quitError = new Error('sync quit failed');
    const driver = { get: vi.fn(async () => undefined), quit: vi.fn(() => { throw quitError; }) };
    await expect(closeOwnedFirefoxDriver(driver)).rejects.toBe(quitError);
  });

  it('does not resolve before the real quit completes', async () => {
    let releaseQuit;
    const driver = {
      get: vi.fn(async () => undefined),
      quit: vi.fn(() => new Promise((resolve) => { releaseQuit = resolve; })),
    };
    let settled = false;
    const closing = closeOwnedFirefoxDriver(driver).then(() => { settled = true; });
    await Promise.resolve();
    expect(driver.quit).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
    releaseQuit('closed');
    await expect(closing).resolves.toBeUndefined();
    expect(settled).toBe(true);
  });

  it('keeps the finalizer timeout truthful while the owned quit remains pending', async () => {
    let releaseQuit;
    const driver = {
      get: vi.fn(async () => undefined),
      quit: vi.fn(() => new Promise((resolve) => { releaseQuit = resolve; })),
    };
    const report = {};
    const outcome = await finalizeBrowserSmoke({
      report,
      harness: { close: () => closeOwnedFirefoxDriver(driver) },
      writeReport: async () => undefined,
      timeoutMs: 1,
    });
    expect(report.cleanup).toEqual({ status: 'timedout' });
    expect(outcome.finalizationFailure?.message).toContain('timed out');
    releaseQuit();
  });
});

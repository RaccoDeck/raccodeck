// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { currentUiFixture, fixtureAwait, UiFixtureDisposedError, UiFixtureLifetime } from './helpers/ui-fixture-lifetime';

const initialActEnvironment = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
const roots = new Set<Root>();
beforeAll(() => Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true }));
afterAll(() => { if (initialActEnvironment) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', initialActEnvironment); else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT'); });
afterEach(async () => { vi.useRealTimers(); await act(async () => { for (const root of roots) root.unmount(); roots.clear(); }); document.body.replaceChildren(); });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((next) => { resolve = next; }); return { promise, resolve }; }

describe('real fixture owner retirement', () => {
  it('rejects a held old continuation before its predicate or native mock mutation and preserves the next owner', async () => {
    const old = new UiFixtureLifetime(), next = new UiFixtureLifetime(), held = deferred<void>();
    const predicate = vi.fn(() => false), nativeMutation = vi.fn();
    const oldBody = old.run(async () => { await fixtureAwait(() => held.promise); predicate(); nativeMutation(); });
    const rejected = expect(oldBody).rejects.toBeInstanceOf(UiFixtureDisposedError);
    old.dispose(); old.dispose();
    await next.run(async () => { await fixtureAwait(() => Promise.resolve()); expect(currentUiFixture()).toBe(next); });
    held.resolve();
    await rejected;
    expect(predicate).not.toHaveBeenCalled(); expect(nativeMutation).not.toHaveBeenCalled();
    next.dispose();
  });

  it('refuses a wait first entered after teardown without reading a new fixture condition', async () => {
    const owner = new UiFixtureLifetime(), predicate = vi.fn(() => true);
    owner.dispose();
    await expect(owner.wait(predicate)).rejects.toBeInstanceOf(UiFixtureDisposedError);
    expect(predicate).not.toHaveBeenCalled();
  });

  it('removes its real timeout on disposal and rejects instead of reporting a satisfied condition', async () => {
    vi.useFakeTimers(); const owner = new UiFixtureLifetime();
    const waiting = owner.delay(500), rejected = expect(waiting).rejects.toBeInstanceOf(UiFixtureDisposedError);
    expect(vi.getTimerCount()).toBe(1); owner.dispose();
    await vi.runAllTimersAsync(); await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('guards a real React render held across retirement and cleans only the old root', async () => {
    const old = new UiFixtureLifetime(), held = deferred<void>(), laterMutation = vi.fn();
    const container = document.createElement('div'); document.body.append(container);
    const root = createRoot(container);
    roots.add(root);
    const rendering = old.track(old.run(async () => { await act(async () => { root.render(React.createElement('input', { defaultValue: 'old' })); await fixtureAwait(() => held.promise); laterMutation(); }); }));
    const rejected = expect(rendering).rejects.toBeInstanceOf(UiFixtureDisposedError);
    old.dispose(); await old.drain(); held.resolve(); await rejected;
    await act(async () => root.unmount()); roots.delete(root); container.remove();
    const nextContainer = document.createElement('div'); document.body.append(nextContainer);
    const nextRoot = createRoot(nextContainer), next = new UiFixtureLifetime();
    roots.add(nextRoot);
    try { await next.run(async () => { await act(async () => { nextRoot.render(React.createElement('input', { defaultValue: 'next' })); }); }); expect(nextContainer.querySelector('input')?.value).toBe('next'); expect(laterMutation).not.toHaveBeenCalled(); }
    finally { next.dispose(); await act(async () => nextRoot.unmount()); roots.delete(nextRoot); nextContainer.remove(); }
  });
});

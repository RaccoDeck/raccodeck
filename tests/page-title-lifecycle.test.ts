// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import titleEntry from '../src/modules/better-page-titles/module.entry';

const URL = 'https://123.app.netsuite.com/next/sales-order/2858';
const scopes: LifecycleScope[] = [];
function scope(): LifecycleScope { const owner = new LifecycleScope(); scopes.push(owner); return owner; }
function context(owner = scope()): FeatureContext {
  return { url: URL, uiAdapter: resolveNetSuiteUiAdapter(document), scope: owner };
}
async function flushObservers(): Promise<void> { await new Promise<void>(resolve => setTimeout(resolve, 0)); }

beforeEach(() => {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL);
  document.documentElement.innerHTML = '<head><title>Sales Order - NetSuite</title></head><body data-page-theme="next"></body>';
});
afterEach(async () => {
  await titleEntry.onDisable?.({ url: URL });
  for (const owner of scopes.splice(0)) await owner.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Better Page Titles scope ownership', () => {
  it('cancels enable timers on real scope retirement without onDisable', async () => {
    vi.useFakeTimers();
    const ctx = context();
    await titleEntry.onEnable?.(ctx);
    expect(document.title).toBe('2858 (Sales Order)');
    expect(vi.getTimerCount()).toBe(3);
    await ctx.scope!.dispose();
    expect(vi.getTimerCount()).toBe(0);
    document.title = 'Native after retirement';
    await vi.advanceTimersByTimeAsync(3100);
    expect(document.title).toBe('Native after retirement');
  });

  it('disconnects the page observer when only its page scope retires', async () => {
    const enable = context(), page = context();
    await titleEntry.onEnable?.(enable);
    await titleEntry.onPageLoad?.(page);
    await flushObservers();
    await page.scope!.dispose();
    document.title = 'Native after page retirement';
    await flushObservers();
    expect(document.title).toBe('Native after page retirement');
  });

  it('retires the current page when the containing enable scope retires', async () => {
    const enable = context(), page = context();
    await titleEntry.onEnable?.(enable);
    await titleEntry.onPageLoad?.(page);
    await enable.scope!.dispose();
    document.title = 'Native after runtime invalidation';
    await flushObservers();
    expect(document.title).toBe('Native after runtime invalidation');
  });

  it('does not restore an earlier title over a newer native write before observer delivery', async () => {
    const ctx = context();
    await titleEntry.onEnable?.(ctx);
    document.title = 'Native changed synchronously';
    await titleEntry.onDisable?.(ctx);
    expect(document.title).toBe('Native changed synchronously');
  });

  it('remembers a newer native title after observer delivery for owned restoration', async () => {
    const ctx = context();
    await titleEntry.onEnable?.(ctx);
    document.title = 'Native update - NetSuite';
    await flushObservers();
    expect(document.title).toBe('2858 (Native update)');
    await titleEntry.onDisable?.(ctx);
    expect(document.title).toBe('Native update - NetSuite');
  });

  it('does not let an older page scope dispose its replacement', async () => {
    const enable = context(), firstPage = context(), nextPage = context();
    await titleEntry.onEnable?.(enable);
    await titleEntry.onPageLoad?.(firstPage);
    await titleEntry.onPageLoad?.(nextPage);
    await firstPage.scope!.dispose();
    document.title = 'Current native title - NetSuite';
    await flushObservers();
    expect(document.title).toBe('2858 (Current native title)');
    await nextPage.scope!.dispose();
    document.title = 'Current native title after disposal';
    await flushObservers();
    expect(document.title).toBe('Current native title after disposal');
  });

  it('preserves a re-enabled owner when an earlier enable scope retires late', async () => {
    const old = context();
    await titleEntry.onEnable?.(old);
    await titleEntry.onDisable?.(old);
    const current = context();
    await titleEntry.onEnable?.(current);
    await old.scope!.dispose();
    await titleEntry.onDisable?.(old);
    document.title = 'Re-enabled native title - NetSuite';
    await flushObservers();
    expect(document.title).toBe('2858 (Re-enabled native title)');
  });

  it('ignores a lifecycle call whose scope is already retired', async () => {
    const stale = context();
    await stale.scope!.dispose();
    await titleEntry.onEnable?.(stale);
    expect(document.title).toBe('Sales Order - NetSuite');
  });

  it('stops an old iframe observer before a successor target is configured', async () => {
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
    const child = frame.contentDocument!;
    child.documentElement.innerHTML = '<head><title>Old child - NetSuite</title></head><body><span class="uir-record-id">SO1</span><span class="uir-record-type">Sales Order</span></body>';
    const enable = context(), page = context();
    await titleEntry.onEnable?.(enable); await titleEntry.onPageLoad?.(page);
    expect(document.title).toBe('SO1 (Sales Order)');
    frame.remove();
    document.title = 'New native route';
    child.title = 'Detached child changed';
    await flushObservers();
    expect(document.title).toBe('New native route');
  });

  it('retires before an asynchronous native update on a changed route', async () => {
    const ctx = context();
    await titleEntry.onEnable?.(ctx);
    window.history.pushState({}, '', '/next/customer/213');
    document.title = 'Native customer - NetSuite';
    await flushObservers();
    expect(document.title).toBe('Native customer - NetSuite');
    await ctx.scope!.dispose();
    expect(document.title).toBe('Native customer - NetSuite');
    const next = { ...context(), url: window.location.href };
    await titleEntry.onEnable?.(next);
    expect(document.title).toBe('213 (Native customer)');
  });

  it('allows a fresh module instance to own the title after terminal scope retirement', async () => {
    const old = context();
    await titleEntry.onEnable?.(old);
    await old.scope!.dispose();
    document.title = 'Fresh native - NetSuite';
    await flushObservers();
    // Fail here on the old implementation, before creating two contending
    // observers that could otherwise keep a synthetic microtask loop alive.
    expect(document.title).toBe('Fresh native - NetSuite');

    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
    frame.contentDocument!.body.innerHTML = '<span class="uir-record-id">SO2</span><span class="uir-record-type">Sales Order</span>';
    vi.resetModules();
    const successor = (await import('../src/modules/better-page-titles/module.entry')).default;
    const next = context();
    await successor.onEnable?.(next);
    await flushObservers();
    expect(document.title).toBe('SO2 (Sales Order)');
    await old.scope!.dispose();
    await titleEntry.onDisable?.(old);
    await flushObservers();
    expect(document.title).toBe('SO2 (Sales Order)');
    await next.scope!.dispose();
    document.title = 'Native after both runtimes';
    await flushObservers();
    expect(document.title).toBe('Native after both runtimes');
  });
});

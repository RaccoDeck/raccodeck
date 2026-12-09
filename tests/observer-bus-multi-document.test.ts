// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';

describe('observer bus multi-document isolation', () => {
  beforeEach(() => {
    resetObserverBus();
    document.documentElement.innerHTML = '<head></head><body><iframe id="content"></iframe></body>';
  });

  afterEach(() => {
    resetObserverBus();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('keeps independent observers active for host and embedded documents', async () => {
    const embeddedDocument = (document.getElementById('content') as HTMLIFrameElement).contentDocument!;
    const hostCallback = vi.fn();
    const embeddedCallback = vi.fn();
    const unsubscribeHost = subscribeDomMutations('host-feature', hostCallback, document.documentElement);
    const unsubscribeEmbedded = subscribeDomMutations('embedded-feature', embeddedCallback, embeddedDocument.documentElement);

    document.body.append(document.createElement('section'));
    embeddedDocument.body.append(embeddedDocument.createElement('section'));

    await vi.waitFor(() => {
      expect(hostCallback).toHaveBeenCalled();
      expect(embeddedCallback).toHaveBeenCalled();
    });

    const hostCount = hostCallback.mock.calls.length;
    const embeddedCount = embeddedCallback.mock.calls.length;
    unsubscribeHost();
    document.body.append(document.createElement('aside'));
    embeddedDocument.body.append(embeddedDocument.createElement('aside'));

    await vi.waitFor(() => {
      expect(hostCallback).toHaveBeenCalledTimes(hostCount);
      expect(embeddedCallback.mock.calls.length).toBeGreaterThan(embeddedCount);
    });
    unsubscribeEmbedded();
  });

  it('moves a repeated subscriber id without removing the replacement subscription', async () => {
    const embeddedDocument = (document.getElementById('content') as HTMLIFrameElement).contentDocument!;
    const oldCallback = vi.fn();
    const newCallback = vi.fn();
    const unsubscribeOld = subscribeDomMutations('moving-feature', oldCallback, document.documentElement);
    const unsubscribeNew = subscribeDomMutations('moving-feature', newCallback, embeddedDocument.documentElement);

    unsubscribeOld();
    document.body.append(document.createElement('section'));
    embeddedDocument.body.append(embeddedDocument.createElement('section'));

    await vi.waitFor(() => expect(newCallback).toHaveBeenCalled());
    expect(oldCallback).not.toHaveBeenCalled();
    unsubscribeNew();
  });

  it('isolates sync and async failures and preserves B after disabling A on a shared root', async () => {
    const sibling = vi.fn();
    const stopA = subscribeDomMutations('feature-a', () => { throw new Error('private field'); });
    const stopAsync = subscribeDomMutations('feature-async', async () => { throw new Error('private URL'); });
    const stopB = subscribeDomMutations('feature-b', sibling);
    document.body.append(document.createElement('section'));
    await vi.waitFor(() => {
      expect(sibling).toHaveBeenCalledTimes(1);
      expect(getObserverBusDiagnostics().callbackFailures).toBe(2);
    });
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 1, activeSubscriptions: 3 });
    stopA(); stopAsync();
    document.body.append(document.createElement('aside'));
    await vi.waitFor(() => expect(sibling).toHaveBeenCalledTimes(2));
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 1, activeSubscriptions: 1, callbackFailures: 2 });
    expect(JSON.stringify(getObserverBusDiagnostics())).not.toMatch(/private|feature-a|feature-b/);
    stopB(); stopB();
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 0, activeSubscriptions: 0 });
  });
});

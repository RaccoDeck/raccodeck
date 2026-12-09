// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import sessionEntry, { hasSessionTimeoutNoticeTarget, installSessionTimeoutNotice } from '../src/modules/session-timeout-notice/module.entry';
import { sessionTimeoutNoticeManifest } from '../src/modules/session-timeout-notice/module.manifest';

describe('session safety modules', () => {
  afterEach(() => { sessionEntry.onDisable?.({ url: location.href }); vi.unstubAllGlobals(); document.head.innerHTML = ''; document.body.innerHTML = ''; });
  it('recognizes Classic and Redwood timeout variants without changing the native timeout surface', () => {
    document.body.innerHTML = '<div id="timeoutpopup"><button>Log out</button></div>';
    expect(hasSessionTimeoutNoticeTarget()).toBe(true);
    installSessionTimeoutNotice();
    const host = document.getElementById('nsp-session-timeout-notice');
    expect(host?.shadowRoot?.querySelector('[role="status"]')?.textContent).toContain('session timeout is visible');
    expect(document.querySelector('[data-nsp-native-bridge="session-timeout-notice"]')).toBeNull();
    expect(document.getElementById('timeoutpopup')?.hasAttribute('data-nsp-session-timeout-notice')).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('#timeoutpopup button')?.disabled).toBe(false);
    document.body.innerHTML = '<div class="n-session-popup"></div>';
    expect(hasSessionTimeoutNoticeTarget()).toBe(true);
  });
  it('keeps the session notice in the Next host instead of embedded record content', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><div id="timeoutpopup"></div><iframe id="classicIframe"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    const uiAdapter = resolveNetSuiteUiAdapter(document);

    sessionEntry.onEnable?.({ uiAdapter, url: 'https://123.app.netsuite.com/next/sales-order/6606' });

    expect(document.getElementById('nsp-session-timeout-notice')).not.toBeNull();
    expect(contentDocument.getElementById('nsp-session-timeout-notice')).toBeNull();
    expect(sessionTimeoutNoticeManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(sessionTimeoutNoticeManifest.requiredUiCapabilities).toEqual(['host-document']);
    expect(sessionTimeoutNoticeManifest.uiIsolation).toBe('shadow');
  });
  it('removes all extension-owned timeout elements on disable', () => {
    document.body.innerHTML = '<div id="timeoutblocker"></div>';
    installSessionTimeoutNotice(); sessionEntry.onDisable?.({ url: location.href });
    expect(document.querySelector('[data-nsp-native-bridge="session-timeout-notice"]')).toBeNull();
    expect(document.getElementById('nsp-session-timeout-notice')).toBeNull();
    expect(document.getElementById('timeoutblocker')?.hasAttribute('data-nsp-session-timeout-notice')).toBe(false);
  });

  it('observes DOM changes and bounded native visibility attributes', () => {
    const observe = vi.fn();
    class TimeoutMutationObserver {
      constructor(_callback: MutationCallback) {}
      disconnect(): void {}
      observe = observe;
      takeRecords(): MutationRecord[] { return []; }
    }
    vi.stubGlobal('MutationObserver', TimeoutMutationObserver);

    sessionEntry.onEnable?.({ url: location.href });

    expect(observe).toHaveBeenCalledWith(document.documentElement, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['aria-hidden', 'class', 'hidden', 'style'],
    });
  });

  it('hides its isolated notice when the timeout dialog is removed', async () => {
    document.body.innerHTML = '<div id="timeoutblocker"></div>';
    sessionEntry.onEnable?.({ url: location.href });
    expect(document.getElementById('nsp-session-timeout-notice')?.hidden).toBe(false);

    document.getElementById('timeoutblocker')?.remove();
    await Promise.resolve();

    expect(document.getElementById('nsp-session-timeout-notice')?.hidden).toBe(true);
  });
});

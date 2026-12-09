// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope, type FeatureContext } from '../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import entry, { discoverDashboardPortlets, refreshSinglePortlet, isDashboardUrl } from '../src/modules/dashboard-portlet-refresher/module.entry';
import { dashboardPortletRefresherManifest as manifest } from '../src/modules/dashboard-portlet-refresher/module.manifest';
const URL = 'https://1234567.app.netsuite.com/app/center/card.nl';
const helpers = { close() {}, async openFeature() {}, setBusy() {}, setStatus() {} };
let scope: LifecycleScope;
function setUrl(url: string) { (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url); }
function context(): FeatureContext { return { url: URL, scope, settings: { intervalSeconds: 15 }, uiAdapter: resolveNetSuiteUiAdapter(document, resolveNetSuitePageContext(document, { hostUrl: URL })) }; }
function controls(): HTMLButtonElement[] { return Array.from(document.getElementById('nsp-dashboard-portlet-refresher')?.shadowRoot?.querySelectorAll('button') ?? []); }
describe('dashboard refresh controlled lifecycle', () => {
  beforeEach(() => {
    setUrl(URL); document.documentElement.innerHTML = readFileSync('tests/fixtures/dashboard-portlet-refresher.html', 'utf8');
    scope = new LifecycleScope(); resetObserverBus();
  });
  afterEach(async () => { await scope.dispose(); resetObserverBus(); vi.restoreAllMocks(); vi.useRealTimers(); });
  it('is opt-in, session-risk and does not claim shell qualification', () => {
    expect(manifest).toMatchObject({ defaultEnabled: false, experimental: true, riskLevel: 'session',
      uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' } });
  });
  it.each(['http://1234567.app.netsuite.com/app/center/card.nl', 'https://evil.example/app/center/card.nl',
    'https://1234567.app.netsuite.com/app/site/hosting/scriptlet.nl', 'https://1234567.app.netsuite.com/app/login/secure/enterpriselogin.nl'])('rejects unsupported URL %s', (url) => expect(isDashboardUrl(url)).toBe(false));
  it.each(['classic', 'redwood'])('discovers %s portlets but never picks a control outside a portlet, inside RaccoDeck or hidden', (theme) => {
    document.body.dataset.pageTheme = theme;
    expect(discoverDashboardPortlets().map((portlet) => portlet.id)).toEqual(['portlet_first', 'portlet_hidden']);
    const clicks = vi.spyOn(document.getElementById('outside')!, 'click');
    const portlets = discoverDashboardPortlets();
    expect(refreshSinglePortlet(portlets[0], context())).toBe(true);
    expect(refreshSinglePortlet(portlets[1], context())).toBe(false);
    expect(clicks).not.toHaveBeenCalled();
  });
  it('starts paused, requires Start, supports pause/resume and cancels timers/retained controls', async () => {
    vi.useFakeTimers(); const click = vi.spyOn(document.getElementById('refresh')!, 'click');
    await entry.onEnable?.(context());
    expect(controls()).toHaveLength(2); vi.advanceTimersByTime(60000); expect(click).not.toHaveBeenCalled();
    controls()[0].click(); vi.advanceTimersByTime(15000); expect(click).toHaveBeenCalledTimes(1);
    controls()[0].click(); vi.advanceTimersByTime(45000); expect(click).toHaveBeenCalledTimes(1);
    controls()[0].click(); vi.advanceTimersByTime(15000); expect(click).toHaveBeenCalledTimes(2);
    const retained = controls()[1]; await scope.dispose(); vi.advanceTimersByTime(15000); retained.click();
    expect(click).toHaveBeenCalledTimes(2); expect(document.getElementById('nsp-dashboard-portlet-refresher')).toBeNull();
  });
  it('will not act on a replaced or disconnected native control or after route navigation', () => {
    const ctx = context(); const portlet = discoverDashboardPortlets()[0]; const click = vi.spyOn(portlet.buttonEl!, 'click');
    portlet.buttonEl!.remove(); expect(refreshSinglePortlet(portlet, ctx)).toBe(false); expect(click).not.toHaveBeenCalled();
    const fresh = document.createElement('button'); fresh.dataset.action = 'refresh'; portlet.portletEl.append(fresh);
    const next = discoverDashboardPortlets()[0];
    setUrl(URL.replace('/app/center/card.nl', '/app/accounting/transactions/salesord.nl?id=2'));
    expect(refreshSinglePortlet(next, ctx)).toBe(false);
  });
  it('does not append a floating fallback when no native heading anchor is recognized', async () => {
    document.getElementById('ns-dashboard-heading-panel')!.remove(); await entry.onEnable?.(context());
    expect(document.getElementById('nsp-dashboard-portlet-refresher')).toBeNull();
    const panel = document.createElement('section'); document.body.append(panel);
    entry.renderPanel?.(panel, context(), helpers);
    expect(panel.textContent).toContain('Start automatic refresh');
  });
  it('retains visible limitations and does not claim successful completion from a native click', async () => {
    await entry.onEnable?.(context());
    const panel = document.createElement('section'); document.body.append(panel); entry.renderPanel?.(panel, context(), helpers);
    const control = panel.querySelector<HTMLButtonElement>('.nsp-portlet-refresh-btn')!;
    control.click(); expect(panel.textContent).toContain('native completion is not verified');
    expect(control.querySelector('svg')).toBeTruthy();
  });
});

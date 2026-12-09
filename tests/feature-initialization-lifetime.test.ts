// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FeatureInitializationLifetime } from '../src/core/netsuite/feature-initialization-lifetime';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';

const PAGE = 'https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl';
const owners: FeatureInitializationLifetime[] = [];
const turn = () => new Promise<void>(r => setTimeout(r, 0));
function owner() {
  const lifetime = new FeatureInitializationLifetime({ url: location.href, uiAdapter: resolveNetSuiteUiAdapter(document) });
  owners.push(lifetime); return lifetime;
}
beforeEach(() => {
  (window as any).happyDOM.setURL(PAGE);
  document.documentElement.innerHTML = '<head></head><body class="uir-classic"></body>';
});
afterEach(async () => { for (const lifetime of owners.splice(0)) { lifetime.retire(); await lifetime.scope.dispose(); } });
describe('actual document lifetime services', () => {
  it('keeps foreign styles and feature hosts while retiring only its subscriptions', async () => {
    const lifetime = owner(); const style = document.createElement('style'); style.id = 'foreign-style'; document.head.append(style);
    const host = document.createElement('div'); host.dataset.nspInjected = 'foreign'; document.body.append(host);
    await turn(); expect(lifetime.current()).toBe(true);
    lifetime.retire(); await lifetime.scope.dispose();
    expect(style.isConnected).toBe(true); expect(host.isConnected).toBe(true);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('observes route ABA synchronously and never revives', () => {
    const lifetime = owner(); history.replaceState(null, '', '?elsewhere=1'); history.replaceState(null, '', PAGE);
    expect(location.href).toBe(PAGE); expect(lifetime.current()).toBe(false);
  });
  it.each(['body', 'root'] as const)('observes %s removal and reinsertion ABA', async target => {
    const lifetime = owner(), node = target === 'body' ? document.body : document.documentElement;
    const parent = node.parentNode!; parent.removeChild(node); parent.appendChild(node);
    await turn(); expect(lifetime.current()).toBe(false);
  });
  it.each(['src', 'frame', 'content-body'] as const)('observes embedded %s ABA', async target => {
    document.body.dataset.pageTheme = 'next'; (window as any).happyDOM.setURL('https://12345.app.netsuite.com/next/sales-order/1');
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
    frame.contentDocument!.body.innerHTML = '<form class="uir-classic"></form>';
    const lifetime = owner(); expect(lifetime.contentDocument).toBe(frame.contentDocument);
    if (target === 'src') { frame.setAttribute('src', '/app/a'); frame.removeAttribute('src'); }
    if (target === 'frame') { frame.remove(); document.body.append(frame); }
    if (target === 'content-body') { const body = frame.contentDocument!.body; body.remove(); frame.contentDocument!.documentElement.append(body); }
    await turn(); expect(lifetime.current()).toBe(false);
  });
  it('revokes on the real caller scope before waits', async () => {
    const scope = new LifecycleScope();
    const lifetime = new FeatureInitializationLifetime({ url: PAGE, scope, uiAdapter: resolveNetSuiteUiAdapter(document) }); owners.push(lifetime);
    await scope.dispose(); expect(lifetime.current()).toBe(false); expect(lifetime.scope.signal.aborted).toBe(true);
  });
  it('finishes retirement when an owned callback or listener remover throws', async () => {
    const lifetime = owner(); const target = new EventTarget(); let remaining = 0;
    lifetime.scope.listen(target, 'test', () => undefined);
    target.removeEventListener = () => { throw new TypeError('Detached realm'); };
    lifetime.scope.add(() => { remaining++; });
    lifetime.onRetire(() => { throw new TypeError('Detached owner'); });
    expect(() => lifetime.retire()).not.toThrow(); await lifetime.scope.dispose();
    expect(remaining).toBe(1); expect(lifetime.current()).toBe(false);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('captures exact caller scope and adapter identity before waiting', () => {
    const ctx = { url: PAGE, scope: new LifecycleScope(), uiAdapter: resolveNetSuiteUiAdapter(document) };
    const lifetime = new FeatureInitializationLifetime(ctx); owners.push(lifetime);
    const original = ctx.scope; ctx.scope = new LifecycleScope();
    expect(lifetime.current()).toBe(false); ctx.scope = original; expect(lifetime.current()).toBe(false);
    const other = new FeatureInitializationLifetime(ctx); owners.push(other);
    ctx.uiAdapter = resolveNetSuiteUiAdapter(document); expect(other.current()).toBe(false);
  });
  it('retires on a newly throwing host location property', () => {
    const lifetime = owner(); const descriptor = Object.getOwnPropertyDescriptor(document, 'location');
    Object.defineProperty(document, 'location', { configurable: true, get() { throw new DOMException('Protected', 'SecurityError'); } });
    try { expect(lifetime.current()).toBe(false); } finally { if (descriptor) Object.defineProperty(document, 'location', descriptor); else Reflect.deleteProperty(document, 'location'); }
    expect(lifetime.current()).toBe(false);
  });
  it('preserves actual adapter-admitted Next DOM with protected child location', () => {
    document.body.dataset.pageTheme = 'next'; (window as any).happyDOM.setURL('https://12345.app.netsuite.com/next/sales-order/1');
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
    const child = frame.contentDocument!; child.body.innerHTML = '<form class="uir-classic"></form>';
    const adapter = resolveNetSuiteUiAdapter(document); expect(adapter.contentDocument).toBe(child);
    const descriptor = Object.getOwnPropertyDescriptor(child, 'location');
    Object.defineProperty(child, 'location', { configurable: true, get() { throw new DOMException('Protected', 'SecurityError'); } });
    try {
      const lifetime = new FeatureInitializationLifetime({ url: location.href, uiAdapter: adapter }); owners.push(lifetime);
      expect(lifetime.contentDocument).toBe(child); expect(lifetime.current()).toBe(true);
      lifetime.retire(); expect(lifetime.current()).toBe(false);
    } finally { if (descriptor) Object.defineProperty(child, 'location', descriptor); else Reflect.deleteProperty(child, 'location'); }
  });
});

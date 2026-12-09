// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { bindShadowTheme } from '../src/core/ui-kit/shadow-theme';
import { createShadowSurface } from '../src/core/ui-kit/shadow-surface';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { disposeOverlayRuntime } from '../src/core/ui-kit/overlay-layer-manager';

const disposals: (() => void)[] = [];
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
function host(parent: ParentNode = document.body) {
  const node = document.createElement('div'); node.dataset.nspShadowSurface = 'test'; node.attachShadow({ mode: 'open' }); parent.append(node);
  return node;
}
function bind(node: HTMLElement, signal?: AbortSignal) { const dispose = bindShadowTheme(node, signal); disposals.push(dispose); return dispose; }
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose();
  disposeOverlayRuntime(document); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0); resetObserverBus();
  document.body.replaceChildren(); document.documentElement.removeAttribute('data-theme');
});
describe('declared theme on owned shadow surfaces', () => {
  it('follows root changes and returns to OS CSS fallback when the declaration disappears', async () => {
    document.documentElement.dataset.theme = 'dark'; const node = host(); const native = document.body.outerHTML; bind(node);
    expect(node.dataset.theme).toBe('dark'); document.documentElement.dataset.theme = 'light'; await settle(); expect(node.dataset.theme).toBe('light');
    document.documentElement.removeAttribute('data-theme'); await settle(); expect(node.hasAttribute('data-theme')).toBe(false);
    expect(document.body.outerHTML).toBe(native);
  });
  it.each(['dark', 'light', 'inherit', 'user-theme'])('preserves an explicit caller host theme %s', value => {
    document.documentElement.dataset.theme = 'dark'; const node = host(); node.dataset.theme = value; bind(node)();
    expect(node.dataset.theme).toBe(value); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('preserves a caller taking ownership after binding and stops further updates', async () => {
    document.documentElement.dataset.theme = 'dark'; const node = host(); bind(node); node.dataset.theme = 'light'; await settle();
    document.documentElement.dataset.theme = 'dark'; await settle(); expect(node.dataset.theme).toBe('light'); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('follows the nearest composed ancestor through shadow trees and reparenting', async () => {
    document.documentElement.dataset.theme = 'dark'; const outer = host(); outer.dataset.theme = 'light'; const node = host(outer.shadowRoot!); bind(node);
    expect(node.dataset.theme).toBe('light'); outer.dataset.theme = 'dark'; await settle(); expect(node.dataset.theme).toBe('dark');
    const parent = document.createElement('section'); parent.dataset.theme = 'light'; document.body.append(parent); parent.append(node); await settle(); expect(node.dataset.theme).toBe('light');
  });
  it('binds before mount, cleans on removal and never changes native ancestors', async () => {
    document.documentElement.dataset.theme = 'dark'; const node = document.createElement('div'); node.attachShadow({ mode: 'open' }); bind(node);
    expect(node.dataset.theme).toBe('dark'); document.body.append(node); await settle(); node.remove(); await settle();
    expect(node.hasAttribute('data-theme')).toBe(false); document.documentElement.dataset.theme = 'light'; await settle(); expect(node.hasAttribute('data-theme')).toBe(false);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('cleans on abort and repeated binding without removing a newer owner value', async () => {
    document.documentElement.dataset.theme = 'dark'; const node = host(); const first = bind(node); const abort = new AbortController(); bind(node, abort.signal); first();
    expect(node.dataset.theme).toBe('dark'); abort.abort(); expect(node.hasAttribute('data-theme')).toBe(false); document.documentElement.dataset.theme = 'light'; await settle(); expect(node.hasAttribute('data-theme')).toBe(false);
  });
  it('invalidates after adoption into another document', async () => {
    document.documentElement.dataset.theme = 'dark'; const node = host(); bind(node); const other = document.implementation.createHTMLDocument(); other.body.append(other.adoptNode(node)); await settle();
    expect(node.hasAttribute('data-theme')).toBe(false); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('binds the shared surface and releases its observer at destroy', () => {
    document.documentElement.dataset.theme = 'dark'; const surface = createShadowSurface({ document, owner: 'theme-test', slot: 'panel', css: '' });
    expect(surface.host.dataset.theme).toBe('dark'); surface.destroy(); expect(surface.host.hasAttribute('data-theme')).toBe(false); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('keeps iframe theme input local and retires after its frame is detached', async () => {
    document.documentElement.dataset.theme = 'light'; const frame = document.createElement('iframe'); document.body.append(frame);
    const inner = frame.contentDocument!; inner.documentElement.dataset.theme = 'dark';
    const owner = inner.defaultView!; const descriptor = Object.getOwnPropertyDescriptor(owner, 'frameElement');
    // happy-dom omits this same-origin browser relationship. Restore only that
    // relationship to the actual authored iframe; the observer bus stays real.
    Object.defineProperty(owner, 'frameElement', { configurable: true, value: frame });
    try {
      const node = inner.createElement('div'); node.attachShadow({ mode: 'open' }); inner.body.append(node); bind(node);
      expect(owner.frameElement).toBe(frame); expect(frame.contentDocument).toBe(inner);
      expect(node.dataset.theme).toBe('dark'); expect(document.documentElement.dataset.theme).toBe('light');
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(2);
      frame.remove(); await settle(); expect(node.hasAttribute('data-theme')).toBe(false); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    } finally {
      if (descriptor) Object.defineProperty(owner, 'frameElement', descriptor); else Reflect.deleteProperty(owner, 'frameElement');
    }
  });
});

// @vitest-environment happy-dom

import { Window as HappyDomWindow } from 'happy-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  claimOverlay,
  disposeOverlayRuntime,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../src/core/ui-kit/overlay-layer-manager';

const PAGE_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const NEXT_URL = PAGE_URL.replace('id=42', 'id=43');
const windows: HappyDomWindow[] = [];
const leases: OverlayLease[] = [];

function page() {
  const window = new HappyDomWindow({
    url: PAGE_URL,
    settings: { navigation: {
      disableChildFrameNavigation: true,
      disableChildPageNavigation: true,
      disableMainFrameNavigation: true,
    } },
  });
  windows.push(window);
  return { window, document: window.document as unknown as Document };
}

function button(document: Document, parent: Node = document.body): HTMLButtonElement {
  const element = document.createElement('button');
  parent.appendChild(element);
  return element;
}

function modal(document: Document, owner = 'focus-dialog'): OverlayLease {
  const lease = claimOverlay({ document, owner, slot: 'dialog', layer: OVERLAY_LAYER.modal });
  leases.push(lease);
  return lease;
}

function child(parent: Document) {
  const frame = parent.createElement('iframe');
  parent.body.append(frame);
  const { document } = page();
  // Happy DOM destroys a frame's old Document on removal/reorder. Keep a real
  // independent Window/Document and control only the native association edges
  // so retained-document continuity reaches the public manager's focus guard.
  // This is a DOM fixture, not native browser/frame qualification.
  Object.defineProperty(document.defaultView!, 'frameElement', { configurable: true, value: frame });
  Object.defineProperty(frame, 'contentDocument', { configurable: true, value: document });
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: document.defaultView });
  return { frame, document };
}

function replaceRoot(document: Document, retained?: Node): void {
  const replacement = document.createElement('html');
  replacement.append(document.createElement('head'), document.createElement('body'));
  // Happy DOM's replaceChild inserts before removing the old HTML element.
  // Use the equivalent two DOM operations to avoid its single-root check.
  document.documentElement.remove();
  document.append(replacement);
  if (retained) document.body.appendChild(retained);
}

function finish(document: Document, lease: OverlayLease, teardown: 'release' | 'dispose'): void {
  if (teardown === 'release') lease.release();
  else expect(disposeOverlayRuntime(document)).toBe(true);
}

afterEach(async () => {
  for (const lease of leases.splice(0)) lease.release();
  vi.restoreAllMocks();
  await Promise.all(windows.splice(0).map(window => window.happyDOM.close()));
});

describe.each(['release', 'dispose'] as const)('overlay return focus (%s)', teardown => {
  it('returns to a connected origin exactly once in the current document', () => {
    const fixture = page();
    const origin = button(fixture.document);
    origin.focus();
    const lease = modal(fixture.document);
    const focus = vi.spyOn(origin, 'focus');
    finish(fixture.document, lease, teardown);
    lease.release();
    expect(focus).toHaveBeenCalledOnce();
    expect(fixture.document.activeElement).toBe(origin);
    expect(fixture.document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it('does not return to a retained origin after a same-document route change', () => {
    const fixture = page();
    const origin = button(fixture.document);
    origin.focus();
    const lease = modal(fixture.document);
    const focus = vi.spyOn(origin, 'focus');
    fixture.window.happyDOM.setURL(NEXT_URL);
    expect(origin.isConnected).toBe(true);
    finish(fixture.document, lease, teardown);
    expect(focus).not.toHaveBeenCalled();
  });

  it('does not return to a retained origin moved under a replacement document root', () => {
    const fixture = page();
    const origin = button(fixture.document);
    origin.focus();
    const lease = modal(fixture.document);
    const focus = vi.spyOn(origin, 'focus');
    replaceRoot(fixture.document, origin);
    expect(origin.isConnected).toBe(true);
    finish(fixture.document, lease, teardown);
    expect(focus).not.toHaveBeenCalled();
  });

  it('does not return to an origin adopted by another connected document', () => {
    const fixture = page();
    const destination = page();
    const origin = button(fixture.document);
    origin.focus();
    const lease = modal(fixture.document);
    destination.document.body.append(destination.document.adoptNode(origin));
    const focus = vi.spyOn(origin, 'focus');
    expect(origin.isConnected).toBe(true);
    expect(origin.ownerDocument).toBe(destination.document);
    finish(fixture.document, lease, teardown);
    expect(focus).not.toHaveBeenCalled();
  });

  it('finishes portal and modal accessibility cleanup when both native focus calls throw', () => {
    const fixture = page();
    const origin = button(fixture.document);
    origin.focus();
    const lower = modal(fixture.document, 'lower');
    lower.host.setAttribute('inert', 'native-baseline');
    lower.host.setAttribute('aria-hidden', 'false');
    const top = modal(fixture.document, 'top');
    const focus = vi.spyOn(origin, 'focus').mockImplementation(() => {
      throw new DOMException('Native focus unavailable', 'InvalidStateError');
    });
    if (teardown === 'release') top.release();
    expect(() => finish(fixture.document, lower, teardown)).not.toThrow();
    expect(focus).toHaveBeenCalledTimes(2);
    expect(lower.host.getAttribute('inert')).toBe('native-baseline');
    expect(lower.host.getAttribute('aria-hidden')).toBe('false');
    expect(lower.host.isConnected).toBe(false);
    expect(top.host.isConnected).toBe(false);
    expect(fixture.document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
    lower.release();
    top.release();
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it('keeps the standard legacy focus fallback when only focus options are unsupported', () => {
    const fixture = page();
    const origin = button(fixture.document);
    origin.focus();
    const lease = modal(fixture.document);
    const nativeFocus = origin.focus.bind(origin);
    const focus = vi.spyOn(origin, 'focus').mockImplementation(options => {
      if (options) throw new TypeError('Focus options unsupported');
      nativeFocus();
    });
    expect(() => finish(fixture.document, lease, teardown)).not.toThrow();
    expect(focus).toHaveBeenCalledTimes(2);
    expect(fixture.document.activeElement).toBe(origin);
  });
});

describe('overlay focus root and frame continuity', () => {
  it('keeps ordinary reordering within the same document a valid return origin', () => {
    const fixture = page();
    const origin = button(fixture.document);
    origin.focus();
    const lease = modal(fixture.document);
    const destination = fixture.document.createElement('section');
    fixture.document.body.append(destination);
    destination.append(origin);
    lease.release();
    expect(fixture.document.activeElement).toBe(origin);
  });

  it('does not return to a ShadowRoot origin moved into another tree', () => {
    const fixture = page();
    const host = fixture.document.createElement('div');
    fixture.document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const origin = button(fixture.document, shadow);
    origin.focus();
    expect(shadow.activeElement).toBe(origin);
    const lease = modal(fixture.document);
    fixture.document.body.append(origin);
    const focus = vi.spyOn(origin, 'focus');
    expect(origin.isConnected).toBe(true);
    lease.release();
    expect(focus).not.toHaveBeenCalled();
  });

  it('returns to an unchanged child-document origin', () => {
    const parent = page();
    const fixture = child(parent.document);
    const origin = button(fixture.document);
    origin.focus();
    const lease = modal(fixture.document);
    lease.release();
    expect(fixture.document.activeElement).toBe(origin);
  });

  it('preserves same-root iframe reordering when its child Document association is unchanged', () => {
    const parent = page();
    const fixture = child(parent.document);
    const origin = button(fixture.document);
    origin.focus();
    const lease = modal(fixture.document);
    const destination = parent.document.createElement('section');
    parent.document.body.append(destination);
    destination.append(fixture.frame);
    expect(fixture.frame.getRootNode()).toBe(parent.document);
    expect(fixture.frame.contentDocument).toBe(fixture.document);
    lease.release();
    expect(fixture.document.activeElement).toBe(origin);
  });

  it.each(['removed', 'replaced-content', 'shadow-reparented'] as const)(
    'does not return focus when the captured owner frame is %s', reason => {
      const parent = page();
      const fixture = child(parent.document);
      const origin = button(fixture.document);
      origin.focus();
      const lease = modal(fixture.document);
      const focus = vi.spyOn(origin, 'focus');
      if (reason === 'removed') fixture.frame.remove();
      if (reason === 'replaced-content') {
        const replacement = child(parent.document);
        Object.defineProperty(fixture.frame, 'contentDocument', { configurable: true, value: replacement.document });
        Object.defineProperty(fixture.frame, 'contentWindow', { configurable: true, value: replacement.document.defaultView });
        // An old Window may stop reporting its former frame after navigation.
        Object.defineProperty(fixture.document.defaultView!, 'frameElement', { configurable: true, value: null });
      }
      if (reason === 'shadow-reparented') {
        const host = parent.document.createElement('div');
        parent.document.body.append(host);
        host.attachShadow({ mode: 'open' }).append(fixture.frame);
      }
      expect(origin.isConnected).toBe(true);
      lease.release();
      expect(focus).not.toHaveBeenCalled();
    },
  );

  it.each(['route', 'root', 'ancestor-frame-content'] as const)(
    'does not return focus after an ancestor %s replacement', reason => {
      const parent = page();
      const middle = child(parent.document);
      const fixture = child(middle.document);
      const origin = button(fixture.document);
      origin.focus();
      const lease = modal(fixture.document);
      const focus = vi.spyOn(origin, 'focus');
      if (reason === 'route') parent.window.happyDOM.setURL(NEXT_URL);
      if (reason === 'root') replaceRoot(parent.document, middle.frame);
      if (reason === 'ancestor-frame-content') {
        const replacement = child(parent.document);
        Object.defineProperty(middle.frame, 'contentDocument', { configurable: true, value: replacement.document });
        Object.defineProperty(middle.frame, 'contentWindow', { configurable: true, value: replacement.document.defaultView });
      }
      expect(origin.isConnected).toBe(true);
      lease.release();
      expect(focus).not.toHaveBeenCalled();
    },
  );

  it('suppresses return focus when the owner frame chain was inaccessible at capture', () => {
    const fixture = page();
    Object.defineProperty(fixture.document.defaultView!, 'frameElement', {
      configurable: true,
      get: () => { throw new DOMException('Unavailable frame relationship', 'SecurityError'); },
    });
    const origin = button(fixture.document);
    origin.focus();
    const lease = modal(fixture.document);
    const focus = vi.spyOn(origin, 'focus');
    expect(() => lease.release()).not.toThrow();
    expect(focus).not.toHaveBeenCalled();
  });
});

describe('nested modal focus remains owned by the captured session', () => {
  it('restores unchanged nested ShadowRoot focus and then the page origin', () => {
    const fixture = page();
    const origin = button(fixture.document);
    origin.focus();
    const lower = modal(fixture.document, 'lower');
    const host = fixture.document.createElement('div');
    lower.host.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const input = fixture.document.createElement('input');
    shadow.append(input);
    input.focus();
    const top = modal(fixture.document, 'top');
    top.release();
    expect(shadow.activeElement).toBe(input);
    lower.release();
    expect(fixture.document.activeElement).toBe(origin);
  });

  it('falls back to the current lower host when remembered focus changes its ShadowRoot', () => {
    const fixture = page();
    const lower = modal(fixture.document, 'lower');
    const originalHost = fixture.document.createElement('div');
    const replacementHost = fixture.document.createElement('div');
    lower.host.append(originalHost, replacementHost);
    const originalRoot = originalHost.attachShadow({ mode: 'open' });
    const replacementRoot = replacementHost.attachShadow({ mode: 'open' });
    const input = fixture.document.createElement('input');
    originalRoot.append(input);
    input.focus();
    const top = modal(fixture.document, 'top');
    replacementRoot.append(input);
    const focus = vi.spyOn(input, 'focus');
    top.release();
    expect(focus).not.toHaveBeenCalled();
    expect(fixture.document.activeElement).toBe(lower.host);
    lower.release();
  });

  it('does not refocus a retained lower modal after a route change', () => {
    const fixture = page();
    const origin = button(fixture.document);
    origin.focus();
    const lower = modal(fixture.document, 'lower');
    const input = fixture.document.createElement('input');
    lower.host.append(input);
    input.focus();
    const top = modal(fixture.document, 'top');
    const originFocus = vi.spyOn(origin, 'focus');
    const inputFocus = vi.spyOn(input, 'focus');
    const hostFocus = vi.spyOn(lower.host, 'focus');
    fixture.window.happyDOM.setURL(NEXT_URL);
    top.release();
    expect(inputFocus).not.toHaveBeenCalled();
    expect(hostFocus).not.toHaveBeenCalled();
    lower.release();
    expect(originFocus).not.toHaveBeenCalled();
  });

  it('returns only after the last deduplicated modal lease is released', () => {
    const fixture = page();
    const origin = button(fixture.document);
    origin.focus();
    const first = modal(fixture.document);
    const second = modal(fixture.document);
    const focus = vi.spyOn(origin, 'focus');
    first.release();
    expect(focus).not.toHaveBeenCalled();
    expect(second.host.isConnected).toBe(true);
    second.release();
    expect(focus).toHaveBeenCalledOnce();
    expect(fixture.document.activeElement).toBe(origin);
  });
});

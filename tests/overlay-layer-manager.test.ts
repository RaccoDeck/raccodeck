// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NETSUITE_MENU_SAFE_Z_INDEX_MAX,
  Z_INDEX,
} from '../src/core/ui-kit/z-index';
import {
  applyOverlayLayer,
  claimOverlay,
  disposeOverlayRuntime,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  OVERLAY_LAYER_BANDS,
  OVERLAY_TOP_LAYER,
  overlayLayerCss,
  overlayLayerStyle,
  prepareOverlayRuntime,
  resolveOverlayLayer,
} from '../src/core/ui-kit/overlay-layer-manager';

describe('overlay layer manager', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('exposes ordered semantic bands capped below NetSuite menus', () => {
    expect(OVERLAY_LAYER_BANDS.inline).toEqual({
      baseZIndex: Z_INDEX.inline,
      maxZIndex: Z_INDEX.inline,
    });
    expect(OVERLAY_LAYER_BANDS.sticky.maxZIndex).toBeLessThan(
      OVERLAY_LAYER_BANDS.panel.baseZIndex,
    );
    expect(OVERLAY_LAYER_BANDS.panel.maxZIndex).toBeLessThan(
      OVERLAY_LAYER_BANDS.overlay.baseZIndex,
    );
    expect(OVERLAY_LAYER_BANDS.overlay.maxZIndex).toBeLessThan(
      OVERLAY_LAYER_BANDS.modal.baseZIndex,
    );
    expect(OVERLAY_LAYER_BANDS.modal.maxZIndex).toBeLessThan(
      OVERLAY_LAYER_BANDS.critical.baseZIndex,
    );
    expect(OVERLAY_LAYER_BANDS.critical.maxZIndex).toBe(
      NETSUITE_MENU_SAFE_Z_INDEX_MAX,
    );
  });

  it('resolves bounded local depth without crossing semantic bands', () => {
    expect(resolveOverlayLayer(OVERLAY_LAYER.panel, { depth: 0 }).zIndex).toBe(
      Z_INDEX.panel,
    );
    expect(resolveOverlayLayer(OVERLAY_LAYER.panel, { depth: 9 }).zIndex).toBe(
      Z_INDEX.overlay - 1,
    );
    expect(() =>
      resolveOverlayLayer(OVERLAY_LAYER.panel, { depth: 10 }),
    ).toThrow('between 0 and 9');
    expect(() =>
      resolveOverlayLayer(OVERLAY_LAYER.sticky, { depth: -1 }),
    ).toThrow('between 0 and 7');
    expect(() =>
      resolveOverlayLayer(OVERLAY_LAYER.modal, { depth: 0.5 }),
    ).toThrow('integer');
  });

  it('exposes no above-menu exception API and never resolves beyond the safe ceiling', () => {
    const maximumDepth =
      OVERLAY_LAYER_BANDS.critical.maxZIndex -
      OVERLAY_LAYER_BANDS.critical.baseZIndex;

    expect(resolveOverlayLayer(OVERLAY_LAYER.critical, {
      depth: maximumDepth,
    }).zIndex).toBe(NETSUITE_MENU_SAFE_Z_INDEX_MAX);
    expect(() =>
      resolveOverlayLayer(OVERLAY_LAYER.critical, {
        depth: maximumDepth + 1,
      }),
    ).toThrow();
  });

  it('produces dependency-free helpers for React styles and CSS templates', () => {
    const style = overlayLayerStyle(OVERLAY_LAYER.overlay, { depth: 2 });

    expect(style).toEqual({ zIndex: Z_INDEX.overlay + 2 });
    expect(Object.isFrozen(style)).toBe(true);
    expect(overlayLayerCss(OVERLAY_LAYER.modal, { depth: 1 })).toBe(
      `z-index: ${Z_INDEX.modal + 1};`,
    );
  });

  it('applies diagnostic DOM state and restores the exact baseline', () => {
    const element = document.createElement('aside');
    element.style.zIndex = '7';
    element.setAttribute('data-nsp-overlay-layer', 'legacy');
    document.body.append(element);

    const dispose = applyOverlayLayer(element, OVERLAY_LAYER.panel, {
      depth: 2,
    });

    expect(element.style.zIndex).toBe(String(Z_INDEX.panel + 2));
    expect(element.getAttribute('data-nsp-overlay-layer')).toBe('panel');
    expect(element.getAttribute('data-nsp-overlay-depth')).toBe('2');

    dispose();
    dispose();

    expect(element.style.zIndex).toBe('7');
    expect(element.getAttribute('data-nsp-overlay-layer')).toBe('legacy');
    expect(element.hasAttribute('data-nsp-overlay-depth')).toBe(false);
  });

  it('supports overlapping DOM owners and out-of-order cleanup', () => {
    const element = document.createElement('div');
    const disposePanel = applyOverlayLayer(
      element,
      OVERLAY_LAYER.panel,
      { depth: 1 },
    );
    const disposeModal = applyOverlayLayer(
      element,
      OVERLAY_LAYER.modal,
      { depth: 2 },
    );

    expect(element.style.zIndex).toBe(String(Z_INDEX.modal + 2));

    disposePanel();
    expect(element.style.zIndex).toBe(String(Z_INDEX.modal + 2));
    expect(element.getAttribute('data-nsp-overlay-layer')).toBe('modal');

    disposeModal();
    expect(element.style.zIndex).toBe('');
    expect(element.hasAttribute('data-nsp-overlay-layer')).toBe(false);
    expect(element.hasAttribute('data-nsp-overlay-depth')).toBe(false);
  });

  it('creates one menu-safe portal under documentElement and removes it when empty', () => {
    const panel = claimOverlay({
      document,
      owner: 'record-inspector',
      slot: 'main',
      layer: OVERLAY_LAYER.panel,
    });
    const overlay = claimOverlay({
      document,
      owner: 'transaction-map',
      slot: 'journey',
      layer: OVERLAY_LAYER.overlay,
    });
    const roots = document.querySelectorAll('[data-nsp-overlay-portal="1"]');
    const root = roots[0] as HTMLElement;

    expect(roots).toHaveLength(1);
    expect(root.parentElement).toBe(document.documentElement);
    expect(root.style.display).toBe('contents');
    expect(root.style.position).toBe('');
    expect(root.style.getPropertyValue('inset')).toBe('');
    expect(root.style.pointerEvents).toBe('');
    expect(root.style.zIndex).toBe('');
    expect(root.style.getPropertyValue('isolation')).toBe('');
    expect(panel.host.style.zIndex).toBe(String(Z_INDEX.panel));
    expect(overlay.host.style.zIndex).toBe(String(Z_INDEX.overlay));
    expect(Number(panel.host.style.zIndex)).toBeLessThan(
      Number(overlay.host.style.zIndex),
    );
    expect(root.getAttribute('data-nsp-overlay-ceiling')).toBe(
      String(NETSUITE_MENU_SAFE_Z_INDEX_MAX),
    );
    expect(panel.host.style.pointerEvents).toBe('auto');
    expect(panel.host.getAttribute('data-nsp-overlay-owner')).toBe(
      'record-inspector',
    );
    expect(panel.host.getAttribute('data-nsp-overlay-slot')).toBe('main');
    expect(panel.host.getAttribute('data-nsp-overlay-layer')).toBe('panel');
    expect(panel.host.getAttribute('data-nsp-overlay-lane')).toBe('free');

    panel.release();
    expect(root.isConnected).toBe(true);
    overlay.release();
    expect(root.isConnected).toBe(false);
  });

  it('promotes an explicit manual-popover claim into the browser top layer and cleans it up', () => {
    const showDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'showPopover');
    const hideDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidePopover');
    const showPopover = vi.fn(function showPopover(this: HTMLElement) {
      this.setAttribute('data-test-popover-open', '1');
    });
    const hidePopover = vi.fn(function hidePopover(this: HTMLElement) {
      this.removeAttribute('data-test-popover-open');
    });
    Object.defineProperty(HTMLElement.prototype, 'showPopover', { configurable: true, value: showPopover });
    Object.defineProperty(HTMLElement.prototype, 'hidePopover', { configurable: true, value: hidePopover });
    try {
      const lease = claimOverlay({
        document,
        owner: 'role-account-switcher',
        slot: 'role-menu',
        layer: OVERLAY_LAYER.overlay,
        lane: OVERLAY_LANE.free,
        topLayer: OVERLAY_TOP_LAYER.manualPopover,
      });

      expect(lease.topLayer).toBe(OVERLAY_TOP_LAYER.manualPopover);
      expect(lease.host.getAttribute('popover')).toBe('manual');
      expect(lease.host.getAttribute('data-nsp-overlay-top-layer')).toBe('manual-popover');
      expect(lease.host.getAttribute('data-test-popover-open')).toBe('1');
      expect(lease.host.style.inset).toBe('auto');
      expect(showPopover).toHaveBeenCalledTimes(1);

      lease.release();
      expect(hidePopover).toHaveBeenCalledTimes(1);
      expect(lease.host.isConnected).toBe(false);
    } finally {
      if (showDescriptor) Object.defineProperty(HTMLElement.prototype, 'showPopover', showDescriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
      if (hideDescriptor) Object.defineProperty(HTMLElement.prototype, 'hidePopover', hideDescriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, 'hidePopover');
    }
  });

  it('rolls back the claim when manual popover top-layer support is unavailable', () => {
    const showDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'showPopover');
    const hideDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidePopover');
    Object.defineProperty(HTMLElement.prototype, 'showPopover', { configurable: true, value: undefined });
    Object.defineProperty(HTMLElement.prototype, 'hidePopover', { configurable: true, value: undefined });
    try {
      expect(() => claimOverlay({
        document,
        owner: 'role-account-switcher',
        slot: 'unsupported',
        layer: OVERLAY_LAYER.overlay,
        topLayer: OVERLAY_TOP_LAYER.manualPopover,
      })).toThrow('Manual popover top layer is unavailable');
      expect(document.querySelector('[data-nsp-overlay-owner="role-account-switcher"]')).toBeNull();
      expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
    } finally {
      if (showDescriptor) Object.defineProperty(HTMLElement.prototype, 'showPopover', showDescriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
      if (hideDescriptor) Object.defineProperty(HTMLElement.prototype, 'hidePopover', hideDescriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, 'hidePopover');
    }
  });

  it('deduplicates owner/slot claims with reference-counted leases', () => {
    const first = claimOverlay({
      document,
      owner: 'command-center',
      slot: 'primary',
      layer: OVERLAY_LAYER.modal,
      depth: 1,
    });
    const duplicate = claimOverlay({
      document,
      owner: 'command-center',
      slot: 'primary',
      layer: OVERLAY_LAYER.modal,
      depth: 1,
    });

    expect(duplicate).not.toBe(first);
    expect(duplicate.host).toBe(first.host);
    expect(duplicate.lane).toBe(OVERLAY_LANE.free);
    expect(
      document.querySelectorAll(
        '[data-nsp-overlay-owner="command-center"][data-nsp-overlay-slot="primary"]',
      ),
    ).toHaveLength(1);
    expect(() =>
      claimOverlay({
        document,
        owner: 'command-center',
        slot: 'primary',
        layer: OVERLAY_LAYER.panel,
      }),
    ).toThrow('different contract');

    first.release();
    expect(first.released).toBe(true);
    expect(duplicate.released).toBe(false);
    expect(duplicate.host.isConnected).toBe(true);

    duplicate.release();
    duplicate.release();
    expect(duplicate.host.isConnected).toBe(false);
    expect(
      document.querySelector('[data-nsp-overlay-portal="1"]'),
    ).toBeNull();
  });

  it('shares flex/gap lane containers at the resolved external layer', () => {
    const first = claimOverlay({
      document,
      owner: 'notice-a',
      slot: 'toast',
      layer: OVERLAY_LAYER.panel,
      lane: OVERLAY_LANE.topEnd,
    });
    const second = claimOverlay({
      document,
      owner: 'notice-b',
      slot: 'toast',
      layer: OVERLAY_LAYER.panel,
      lane: OVERLAY_LANE.topEnd,
    });
    const lane = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-lane="top-end"]:not([data-nsp-overlay-owner])',
    )!;

    expect(first.host.parentElement).toBe(lane);
    expect(second.host.parentElement).toBe(lane);
    expect(lane.style.position).toBe('fixed');
    expect(lane.style.display).toBe('flex');
    expect(lane.style.flexDirection).toBe('column');
    expect(lane.style.gap).toBe('8px');
    expect(lane.style.pointerEvents).toBe('none');
    expect(lane.style.zIndex).toBe(String(Z_INDEX.panel));
    expect(lane.getAttribute('data-nsp-overlay-layer')).toBe('panel');
    expect(lane.style.top).toBe('16px');
    expect(lane.style.right).toBe('16px');
    expect(first.host.style.position).toBe('relative');
    expect(first.host.style.pointerEvents).toBe('auto');

    first.host.style.top = '27px';
    first.host.style.transform = 'scale(1.1)';
    first.release();
    expect(first.host.style.position).toBe('');
    expect(first.host.style.pointerEvents).toBe('');
    expect(first.host.style.top).toBe('');
    expect(first.host.style.transform).toBe('');
    expect(lane.isConnected).toBe(true);

    second.release();
    expect(lane.isConnected).toBe(false);
  });

  it('separates identical lanes by resolved layer so external ordering stays real', () => {
    const panel = claimOverlay({
      document,
      owner: 'panel-notice',
      slot: 'toast',
      layer: OVERLAY_LAYER.panel,
      depth: 2,
      lane: OVERLAY_LANE.bottomEnd,
    });
    const overlay = claimOverlay({
      document,
      owner: 'overlay-notice',
      slot: 'toast',
      layer: OVERLAY_LAYER.overlay,
      lane: OVERLAY_LANE.bottomEnd,
    });
    const modal = claimOverlay({
      document,
      owner: 'modal-notice',
      slot: 'toast',
      layer: OVERLAY_LAYER.modal,
      lane: OVERLAY_LANE.bottomEnd,
    });
    const lanes = Array.from(document.querySelectorAll<HTMLElement>(
      '[data-nsp-overlay-lane="bottom-end"]:not([data-nsp-overlay-owner])',
    ));

    expect(lanes).toHaveLength(3);
    expect(panel.host.parentElement).not.toBe(overlay.host.parentElement);
    expect(overlay.host.parentElement).not.toBe(modal.host.parentElement);
    expect(panel.host.parentElement?.style.zIndex).toBe(
      String(Z_INDEX.panel + 2),
    );
    expect(overlay.host.parentElement?.style.zIndex).toBe(
      String(Z_INDEX.overlay),
    );
    expect(modal.host.parentElement?.style.zIndex).toBe(
      String(Z_INDEX.modal),
    );
    expect(
      lanes.map((lane) => Number(lane.style.zIndex)).sort((a, b) => a - b),
    ).toEqual([Z_INDEX.panel + 2, Z_INDEX.overlay, Z_INDEX.modal]);
    expect(
      lanes.every(
        (lane) =>
          Number(lane.style.zIndex) <= NETSUITE_MENU_SAFE_Z_INDEX_MAX,
      ),
    ).toBe(true);

    panel.release();
    overlay.release();
    modal.release();
  });

  it('lays out bottom-center surfaces and keeps free claims directly in the portal', () => {
    const centered = claimOverlay({
      document,
      owner: 'status',
      slot: 'progress',
      layer: OVERLAY_LAYER.panel,
      lane: OVERLAY_LANE.bottomCenter,
    });
    const free = claimOverlay({
      document,
      owner: 'explorer',
      slot: 'drawer',
      layer: OVERLAY_LAYER.overlay,
      lane: OVERLAY_LANE.free,
    });
    const portal = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-portal="1"]',
    )!;
    const lane = centered.host.parentElement as HTMLElement;

    expect(lane.style.bottom).toBe('16px');
    expect(lane.style.left).toBe('50%');
    expect(lane.style.transform).toBe('translateX(-50%)');
    expect(lane.style.flexDirection).toBe('column-reverse');
    expect(lane.style.alignItems).toBe('center');
    expect(free.host.parentElement).toBe(portal);
    expect(free.host.style.position).toBe('fixed');

    centered.release();
    free.release();
  });

  it('keeps only the top equal-depth modal interactive and restores exact state', () => {
    const first = claimOverlay({
      document,
      owner: 'first-feature',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
    });
    first.host.setAttribute('inert', 'original-inert');
    first.host.setAttribute('aria-hidden', 'false');
    const second = claimOverlay({
      document,
      owner: 'second-feature',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
    });

    expect(first.host.getAttribute('inert')).toBe('');
    expect(first.host.getAttribute('aria-hidden')).toBe('true');
    expect(second.host.hasAttribute('inert')).toBe(false);
    expect(second.host.hasAttribute('aria-hidden')).toBe(false);

    second.release();
    expect(first.host.getAttribute('inert')).toBe('original-inert');
    expect(first.host.getAttribute('aria-hidden')).toBe('false');
    first.release();
    expect(first.host.getAttribute('inert')).toBe('original-inert');
    expect(first.host.getAttribute('aria-hidden')).toBe('false');
  });

  it('uses modal depth before claim order when choosing the top modal', () => {
    const high = claimOverlay({
      document,
      owner: 'high-modal',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
      depth: 5,
    });
    const laterLow = claimOverlay({
      document,
      owner: 'low-modal',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
      depth: 0,
    });

    expect(high.host.hasAttribute('inert')).toBe(false);
    expect(laterLow.host.hasAttribute('inert')).toBe(true);
    expect(laterLow.host.getAttribute('aria-hidden')).toBe('true');

    high.release();
    expect(laterLow.host.hasAttribute('inert')).toBe(false);
    expect(laterLow.host.hasAttribute('aria-hidden')).toBe(false);
    laterLow.release();
  });

  it('restores suppressed modal attributes during out-of-order cleanup', () => {
    const first = claimOverlay({
      document,
      owner: 'modal-a',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
    });
    first.host.setAttribute('aria-hidden', 'false');
    const middle = claimOverlay({
      document,
      owner: 'modal-b',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
    });
    middle.host.setAttribute('inert', 'preexisting');
    const top = claimOverlay({
      document,
      owner: 'modal-c',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
    });

    expect(first.host.getAttribute('aria-hidden')).toBe('true');
    expect(middle.host.getAttribute('aria-hidden')).toBe('true');
    middle.release();
    expect(middle.host.isConnected).toBe(false);
    expect(middle.host.getAttribute('inert')).toBe('preexisting');
    expect(middle.host.hasAttribute('aria-hidden')).toBe(false);
    expect(top.host.hasAttribute('inert')).toBe(false);

    top.release();
    expect(first.host.getAttribute('aria-hidden')).toBe('false');
    expect(first.host.hasAttribute('inert')).toBe(false);
    first.release();
  });
  it('restores deep Shadow DOM focus through the modal stack and back to the page', () => {
    const pageButton = document.createElement('button');
    document.body.append(pageButton);
    pageButton.focus();
    const first = claimOverlay({
      document,
      owner: 'modal-focus-a',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
    });
    const shadowHost = document.createElement('div');
    const shadowRoot = shadowHost.attachShadow({ mode: 'open' });
    const firstInput = document.createElement('input');
    shadowRoot.append(firstInput);
    first.host.append(shadowHost);
    firstInput.focus();
    expect(shadowRoot.activeElement).toBe(firstInput);

    const second = claimOverlay({
      document,
      owner: 'modal-focus-b',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
    });
    expect(document.activeElement).toBe(second.host);

    second.release();
    expect(shadowRoot.activeElement).toBe(firstInput);
    first.release();
    expect(document.activeElement).toBe(pageButton);
  });

  it('routes Escape only to the current top modal close contract', () => {
    const requests: string[] = [];
    const first = claimOverlay({
      document,
      owner: 'escape-a',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
      onRequestClose: () => requests.push('first'),
    });
    const second = claimOverlay({
      document,
      owner: 'escape-b',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
      onRequestClose: () => requests.push('second'),
    });
    const firstEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });

    second.host.dispatchEvent(firstEscape);
    expect(requests).toEqual(['second']);
    expect(firstEscape.defaultPrevented).toBe(true);

    second.release();
    const secondEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    first.host.dispatchEvent(secondEscape);
    expect(requests).toEqual(['second', 'first']);

    first.release();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(requests).toEqual(['second', 'first']);
  });

  it('leaves Escape from a focused native NetSuite menu untouched', () => {
    const requests: string[] = [];
    const nativeMenu = document.createElement('button');
    document.body.append(nativeMenu);
    const modal = claimOverlay({
      document,
      owner: 'escape-owned-modal',
      slot: 'dialog',
      layer: OVERLAY_LAYER.modal,
      onRequestClose: () => requests.push('modal'),
    });
    nativeMenu.focus();
    let bubbledToBody = 0;
    const observeEscape = () => {
      bubbledToBody += 1;
    };
    document.body.addEventListener('keydown', observeEscape);
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });

    nativeMenu.dispatchEvent(escape);

    expect(requests).toEqual([]);
    expect(escape.defaultPrevented).toBe(false);
    expect(bubbledToBody).toBe(1);
    document.body.removeEventListener('keydown', observeEscape);
    modal.release();
  });
  it('keeps the portal, lanes, and ordinary claims at the safe ceiling', () => {
    const deepestCritical = claimOverlay({
      document,
      owner: 'session-notice',
      slot: 'expiry',
      layer: OVERLAY_LAYER.critical,
      lane: OVERLAY_LANE.bottomEnd,
      depth:
        NETSUITE_MENU_SAFE_Z_INDEX_MAX -
        OVERLAY_LAYER_BANDS.critical.baseZIndex,
    });
    const portal = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-portal="1"]',
    )!;
    const lane = deepestCritical.host.parentElement as HTMLElement;

    expect(portal.style.display).toBe('contents');
    expect(portal.style.zIndex).toBe('');
    expect(deepestCritical.zIndex).toBe(
      NETSUITE_MENU_SAFE_Z_INDEX_MAX,
    );
    expect(Number(deepestCritical.host.style.zIndex)).toBeLessThanOrEqual(
      NETSUITE_MENU_SAFE_Z_INDEX_MAX,
    );
    expect(lane.style.zIndex).toBe(
      String(NETSUITE_MENU_SAFE_Z_INDEX_MAX),
    );
    expect(lane.getAttribute('data-nsp-overlay-layer')).toBe('critical');
    deepestCritical.release();
  });

  it('isolates portal singleton state between documents', () => {
    const firstDocument = document.implementation.createHTMLDocument('First');
    const secondDocument =
      document.implementation.createHTMLDocument('Second');
    const first = claimOverlay({
      document: firstDocument,
      owner: 'feature',
      slot: 'panel',
      layer: OVERLAY_LAYER.panel,
    });
    const second = claimOverlay({
      document: secondDocument,
      owner: 'feature',
      slot: 'panel',
      layer: OVERLAY_LAYER.panel,
    });
    const firstPortal = firstDocument.querySelector(
      '[data-nsp-overlay-portal="1"]',
    );
    const secondPortal = secondDocument.querySelector(
      '[data-nsp-overlay-portal="1"]',
    );

    expect(firstPortal).not.toBeNull();
    expect(secondPortal).not.toBeNull();
    expect(firstPortal).not.toBe(secondPortal);
    expect(first.host.ownerDocument).toBe(firstDocument);
    expect(second.host.ownerDocument).toBe(secondDocument);

    first.release();
    expect(
      firstDocument.querySelector('[data-nsp-overlay-portal="1"]'),
    ).toBeNull();
    expect(
      secondDocument.querySelector('[data-nsp-overlay-portal="1"]'),
    ).toBe(secondPortal);

    second.release();
    expect(
      secondDocument.querySelector('[data-nsp-overlay-portal="1"]'),
    ).toBeNull();
  });
  it('replaces a stale direct portal and its zombie hosts after reinjection', () => {
    const reloadedDocument =
      document.implementation.createHTMLDocument('Reloaded extension');
    const stalePortal = reloadedDocument.createElement('div');
    stalePortal.setAttribute('data-nsp-overlay-portal', '1');
    const zombieHost = reloadedDocument.createElement('div');
    zombieHost.setAttribute('data-nsp-overlay-owner', 'old-runtime');
    zombieHost.setAttribute('data-nsp-overlay-slot', 'zombie');
    stalePortal.append(zombieHost);
    reloadedDocument.documentElement.append(stalePortal);

    const lease = claimOverlay({
      document: reloadedDocument,
      owner: 'new-runtime',
      slot: 'panel',
      layer: OVERLAY_LAYER.panel,
    });
    const portals = Array.from(
      reloadedDocument.documentElement.children,
    ).filter(
      (child) => child.getAttribute('data-nsp-overlay-portal') === '1',
    );

    expect(stalePortal.isConnected).toBe(false);
    expect(zombieHost.isConnected).toBe(false);
    expect(portals).toHaveLength(1);
    expect(portals[0]).not.toBe(stalePortal);
    expect(portals[0]).toContain(lease.host);

    lease.release();
    expect(lease.host.isConnected).toBe(false);
    expect(
      Array.from(reloadedDocument.documentElement.children).filter(
        (child) => child.getAttribute('data-nsp-overlay-portal') === '1',
      ),
    ).toHaveLength(0);
  });

  it('prepares a reloaded document by removing only direct zombie portals without requiring a claim', () => {
    const reloadedDocument =
      document.implementation.createHTMLDocument('Reloaded extension');
    const stalePortal = reloadedDocument.createElement('div');
    stalePortal.setAttribute('data-nsp-overlay-portal', '1');
    const zombieHost = reloadedDocument.createElement('div');
    zombieHost.id = 'nsp-command-center';
    zombieHost.setAttribute('data-nsp-overlay-owner', 'command-center');
    zombieHost.setAttribute('data-nsp-overlay-slot', 'workbench');
    stalePortal.append(zombieHost);
    reloadedDocument.documentElement.append(stalePortal);

    const nativeContainer = reloadedDocument.createElement('section');
    const nestedLookalike = reloadedDocument.createElement('div');
    nestedLookalike.setAttribute('data-nsp-overlay-portal', '1');
    nativeContainer.append(nestedLookalike);
    reloadedDocument.body.append(nativeContainer);

    prepareOverlayRuntime(reloadedDocument);

    expect(stalePortal.isConnected).toBe(false);
    expect(zombieHost.isConnected).toBe(false);
    expect(nestedLookalike.isConnected).toBe(true);
    expect(
      Array.from(reloadedDocument.documentElement.children).filter(
        (child) => child.getAttribute('data-nsp-overlay-portal') === '1',
      ),
    ).toHaveLength(0);

    prepareOverlayRuntime(reloadedDocument);

    expect(nestedLookalike.isConnected).toBe(true);
    expect(
      Array.from(reloadedDocument.documentElement.children).filter(
        (child) => child.getAttribute('data-nsp-overlay-portal') === '1',
      ),
    ).toHaveLength(0);
  });

  it('preserves the current runtime portal and its live claims during preparation', () => {
    const activeDocument =
      document.implementation.createHTMLDocument('Active extension');
    const lease = claimOverlay({
      document: activeDocument,
      owner: 'command-center',
      slot: 'workbench',
      layer: OVERLAY_LAYER.modal,
    });
    const portal = activeDocument.querySelector<HTMLElement>(
      '[data-nsp-overlay-portal="1"]',
    )!;

    prepareOverlayRuntime(activeDocument);
    prepareOverlayRuntime(activeDocument);

    expect(portal.isConnected).toBe(true);
    expect(lease.host.isConnected).toBe(true);
    expect(lease.host.parentElement).toBe(portal);
    expect(
      activeDocument.querySelectorAll(
        '[data-nsp-overlay-owner="command-center"][data-nsp-overlay-slot="workbench"]',
      ),
    ).toHaveLength(1);

    lease.release();
    expect(portal.isConnected).toBe(false);
  });

  it('tombstones a disposed runtime while a fresh module realm can claim the same document', async () => {
    const reloadedDocument =
      document.implementation.createHTMLDocument('Disposed extension');
    const closeRequests: string[] = [];
    const staleLease = claimOverlay({
      document: reloadedDocument,
      owner: 'command-center',
      slot: 'workbench',
      layer: OVERLAY_LAYER.modal,
      onRequestClose: () => closeRequests.push('stale'),
    });
    const stalePortal = reloadedDocument.querySelector<HTMLElement>(
      '[data-nsp-overlay-portal="1"]',
    )!;

    disposeOverlayRuntime(reloadedDocument);

    expect(stalePortal.isConnected).toBe(false);
    expect(staleLease.host.isConnected).toBe(false);
    expect(
      reloadedDocument.querySelector('[data-nsp-overlay-portal="1"]'),
    ).toBeNull();
    const unownedEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    reloadedDocument.dispatchEvent(unownedEscape);
    expect(unownedEscape.defaultPrevented).toBe(false);
    expect(closeRequests).toEqual([]);

    const disposedLease = claimOverlay({
      document: reloadedDocument,
      owner: 'command-center',
      slot: 'workbench',
      layer: OVERLAY_LAYER.modal,
      onRequestClose: () => closeRequests.push('fresh'),
    });
    expect(disposedLease.released).toBe(true);
    expect(disposedLease.host.isConnected).toBe(false);
    expect(
      reloadedDocument.querySelector('[data-nsp-overlay-portal="1"]'),
    ).toBeNull();
    expect(() => disposedLease.release()).not.toThrow();

    vi.resetModules();
    const freshManager = await import(
      '../src/core/ui-kit/overlay-layer-manager'
    );
    const freshLease = freshManager.claimOverlay({
      document: reloadedDocument,
      owner: 'command-center',
      slot: 'workbench',
      layer: freshManager.OVERLAY_LAYER.modal,
      onRequestClose: () => closeRequests.push('fresh'),
    });
    const freshPortal = reloadedDocument.querySelector<HTMLElement>(
      '[data-nsp-overlay-portal="1"]',
    )!;

    staleLease.release();
    staleLease.release();

    expect(staleLease.released).toBe(true);
    expect(freshLease.host.isConnected).toBe(true);
    expect(freshLease.host.parentElement).toBe(freshPortal);
    expect(
      reloadedDocument.querySelectorAll('[data-nsp-overlay-portal="1"]'),
    ).toHaveLength(1);

    const freshEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    freshLease.host.dispatchEvent(freshEscape);

    expect(freshEscape.defaultPrevented).toBe(true);
    expect(closeRequests).toEqual(['fresh']);

    freshLease.release();
    expect(freshPortal.isConnected).toBe(false);
    expect(
      reloadedDocument.querySelector('[data-nsp-overlay-portal="1"]'),
    ).toBeNull();
  });
});

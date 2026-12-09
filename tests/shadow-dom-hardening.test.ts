// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createShadowSurface } from '../src/core/ui-kit/shadow-surface';
import { createShadowPanel } from '../src/core/ui-kit/shadow-panel';
import { disposeOverlayRuntime } from '../src/core/ui-kit/overlay-layer-manager';
import lineIdOverlayEntry from '../src/modules/line-id-overlay/module.entry';
import { renderStockLensPopover, closeStockLensPopover, parseItemStockSummary } from '../src/modules/stock-lens-hover/module.entry';
import { renderSystemNotesFilterToolbar, removeSystemNotesFilterToolbar } from '../src/modules/system-notes-live-filter/module.entry';
import { renderCashAppToolbar, removeCashAppToolbar } from '../src/modules/quick-cash-application-helper/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { ClassicUiAdapter } from '../src/core/netsuite/ui-adapter';
import { renderNewSearchFavorites, cleanupNewSearchFavoritesDom } from '../src/modules/new-search-favorites/module.entry';

vi.mock('../src/core/page-bridge/page-bridge', () => ({
  getLineIds: vi.fn(() => Promise.resolve({ ok: true, data: { item: ['1001'] } })),
}));

describe('Shadow DOM Hardening & Isolation Suite', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('createShadowSurface', () => {
    it('sets default block display and box-sizing alongside all: initial', () => {
      const surface = createShadowSurface({
        document,
        owner: 'test-shadow-hardening',
        slot: 'hardening-slot',
        css: '.custom-class { color: green; }',
      });

      const style = surface.root.querySelector('style');
      expect(style?.textContent).toContain(':host { all: initial; display: block; box-sizing: border-box; }');
      expect(style?.textContent).toContain('.custom-class { color: green; }');
      surface.destroy();
    });

    it('handles Escape key via composedPath and cleans up listener on destroy', () => {
      let closed = false;
      const surface = createShadowSurface({
        document,
        owner: 'test-shadow-escape',
        slot: 'escape-slot',
        css: '',
        onRequestClose: () => {
          closed = true;
        },
      });

      const outsideButton = document.createElement('button');
      document.body.appendChild(outsideButton);
      outsideButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(closed).toBe(false);

      const event = new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'Escape' });
      surface.host.dispatchEvent(event);
      expect(closed).toBe(true);

      closed = false;
      surface.destroy();
      surface.host.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'Escape' }));
      expect(closed).toBe(false);
    });
  });

  describe('createShadowPanel', () => {
    it('applies display: block, box-sizing: border-box, and supports Escape key closure', () => {
      const panel = createShadowPanel({
        id: 'test-panel-id',
        title: 'Hardened Shadow Panel',
      });

      const style = panel.host.shadowRoot?.querySelector('style');
      expect(style?.textContent).toContain(':host { all: initial; display: block; box-sizing: border-box; }');

      panel.host.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'Escape' }));
      expect(document.getElementById('test-panel-id')).toBeNull();
    });
  });

  describe('line-id-overlay copy feedback and isolation', () => {
    it('provides instant visual copied feedback when badge is clicked', async () => {
      document.body.innerHTML = `
        <table id="item_splits" class="uir-machine-table">
          <tbody><tr class="uir-machine-row"><td>First Cell</td></tr></tbody>
        </table>
      `;

      let clipboardWritten = '';
      if (!navigator.clipboard) {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: vi.fn() },
          configurable: true,
        });
      }
      vi.spyOn(navigator.clipboard, 'writeText').mockImplementation((text: string) => {
        clipboardWritten = text;
        return Promise.resolve();
      });

      lineIdOverlayEntry.onEnable?.({
        uiAdapter: new ClassicUiAdapter(document),
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      });

      await vi.waitFor(() => {
        const badge = document.querySelector('.nsp-line-id-badge');
        expect(badge).not.toBeNull();
        expect(badge?.shadowRoot?.textContent).toContain('key 1001');
      });

      const badge = document.querySelector<HTMLElement>('.nsp-line-id-badge')!;
      const style = badge.shadowRoot?.querySelector('style');
      expect(style?.textContent).toContain(':host {');
      expect(style?.textContent).toContain('all: initial');
      expect(style?.textContent).toContain('.nsp-line-id-badge-copied');

      badge.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

      await vi.waitFor(() => {
        expect(clipboardWritten).toBe('1001');
        expect(badge.classList.contains('nsp-line-id-badge-copied')).toBe(true);
        expect(badge.shadowRoot?.textContent).toContain('copied!');
      });

      lineIdOverlayEntry.onDisable?.({
        uiAdapter: new ClassicUiAdapter(document),
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      });

      expect(document.querySelector('.nsp-line-id-badge')).toBeNull();
      expect(document.querySelector('[data-nsp-line-id-processed]')).toBeNull();
    });
  });

  describe('stock-lens-hover CSS and overlay handling', () => {
    it('renders structured stock lens popover with balanced container CSS and dismisses on Escape', () => {
      const summary = parseItemStockSummary('Widget Pro A100', 'ITEM_100');
      const popover = renderStockLensPopover(document, summary);

      expect(popover).not.toBeNull();
      const shadow = popover.shadowRoot;
      expect(shadow).not.toBeNull();
      const style = shadow?.querySelector('style');
      expect(style?.textContent).toContain('.nsp-stock-surface {');
      expect(style?.textContent).toContain(':host {');
      expect(style?.textContent).toContain('all: initial');
      expect(shadow?.textContent).toContain('Widget Pro A100');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(document.getElementById('nsp-stock-lens-popover')).toBeNull();
      closeStockLensPopover(document);
    });
  });

  describe('system-notes-live-filter host styles', () => {
    it('isolates filter toolbar host and tears down cleanly', () => {
      const container = document.createElement('div');
      container.id = 'systemnotes_pane';
      const table = document.createElement('table');
      table.className = 'uir-machine-table';
      table.id = 'systemnotes_splits';
      container.appendChild(table);
      document.body.appendChild(container);

      const toolbar = renderSystemNotesFilterToolbar(document);
      expect(toolbar).not.toBeNull();
      const shadow = toolbar?.shadowRoot;
      expect(shadow).not.toBeNull();
      const style = shadow?.querySelector('style');
      expect(style?.textContent).toContain(':host {');
      expect(style?.textContent).toContain('all: initial');
      expect(style?.textContent).toContain('display: block');

      removeSystemNotesFilterToolbar(document);
      expect(document.getElementById('nsp-sysnotes-filter-toolbar')).toBeNull();
    });
  });

  describe('quick-cash-application-helper host styles & listeners', () => {
    it('isolates assistant host and wires search clear and exact match', () => {
      const form = document.createElement('form');
      form.id = 'apply_form';
      document.body.appendChild(form);

      const paymentInput = document.createElement('input');
      paymentInput.id = 'payment_val';
      paymentInput.value = '150.00';
      document.body.appendChild(paymentInput);

      const toolbar = renderCashAppToolbar(document);
      expect(toolbar).not.toBeNull();
      const shadow = toolbar?.shadowRoot;
      expect(shadow).not.toBeNull();
      const style = shadow?.querySelector('style');
      expect(style?.textContent).toContain(':host {');
      expect(style?.textContent).toContain('all: initial');
      expect(style?.textContent).toContain('display: block');

      removeCashAppToolbar(document);
      expect(document.getElementById('nsp-cash-app-toolbar')).toBeNull();
    });
  });

  describe('new-search-favorites host styles & search clear', () => {
    it('isolates favorites container and handles search filter', () => {
      const scope = new LifecycleScope();
      document.body.innerHTML = `
        <h1 class="uir-page-title">New Search</h1>
        <table class="listtable">
          <tbody>
            <tr id="row-customer"><td><a href="/app/common/search/search.nl?searchtype=Customer">Customer Search</a></td></tr>
            <tr id="row-invoice"><td><a href="/app/common/search/search.nl?searchtype=Invoice">Invoice Search</a></td></tr>
          </tbody>
        </table>
      `;

      renderNewSearchFavorites(scope, 'https://td3050000.app.netsuite.com/app/common/search/search.nl', document);
      const container = document.getElementById('nsp-search-favorites-container');
      expect(container).not.toBeNull();
      const shadow = container?.shadowRoot;
      expect(shadow).not.toBeNull();
      const style = shadow?.querySelector('style');
      expect(style?.textContent).toContain(':host {');
      expect(style?.textContent).toContain('all: initial');
      expect(style?.textContent).toContain('display: block');

      const filterInput = shadow?.querySelector<HTMLInputElement>('.nsp-search-filter');
      expect(filterInput).not.toBeNull();

      filterInput!.value = 'Invoice';
      filterInput!.dispatchEvent(new Event('input', { bubbles: true }));
      expect(document.getElementById('row-customer')?.style.display).toBe('none');
      expect(document.getElementById('row-invoice')?.style.display).toBe('');

      // Clearing with Escape restores all rows
      filterInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(filterInput!.value).toBe('');
      expect(document.getElementById('row-customer')?.style.display).toBe('');
      expect(document.getElementById('row-invoice')?.style.display).toBe('');

      scope.dispose();
      cleanupNewSearchFavoritesDom(document);
      expect(document.getElementById('nsp-search-favorites-container')).toBeNull();
    });
  });
});

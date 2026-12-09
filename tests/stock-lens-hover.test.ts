// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { stockLensHoverManifest } from '../src/modules/stock-lens-hover/module.manifest';
import {
  attachStockLensTriggers,
  cleanupStockLensHover,
  closeStockLensPopover,
  isInventoryRelatedPage,
  parseItemStockSummary,
  renderStockLensPopover,
  serializeStockMarkdown,
} from '../src/modules/stock-lens-hover/module.entry';

describe('stock-lens-hover', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanupStockLensHover(document);
    document.documentElement.innerHTML = '';
  });

  it('declares expected manifest configuration', () => {
    expect(stockLensHoverManifest).toMatchObject({
      categoryKey: 'categoryNavigation',
      defaultEnabled: false,
      id: 'stock-lens-hover',
      pack: 'record-fields',
      riskLevel: 'read',
      runtime: 'content',
      surface: 'inline',
      type: 'manual',
      version: '0.1.0',
    });
    expect(stockLensHoverManifest.settings?.length).toBe(2);
  });

  it('detects inventory related transactions and item pages', () => {
    expect(isInventoryRelatedPage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1')).toBe(true);
    expect(isInventoryRelatedPage('https://td3050000.app.netsuite.com/app/accounting/transactions/purchord.nl?id=2')).toBe(true);
    expect(isInventoryRelatedPage('https://td3050000.app.netsuite.com/app/common/item/item.nl?id=3')).toBe(true);
    expect(isInventoryRelatedPage('https://google.com')).toBe(false);
  });

  it('keeps inventory unknown when only an item label is available', () => {
    const summary = parseItemStockSummary('ASSEMBLY-WIDGET-01', 'ITEM_99');
    expect(summary.itemId).toBe('ITEM_99');
    expect(summary.totalAvailable).toBeUndefined();
    expect(summary.totalOnHand).toBeUndefined();
    expect(summary.totalCommitted).toBeUndefined();
    expect(summary.totalOnOrder).toBeUndefined();
    expect(summary.locations).toEqual([]);
    expect(summary.provenance?.state).toBe('unknown');
    expect(parseItemStockSummary('Label only').itemId).toBe('');

    const md = serializeStockMarkdown(summary);
    expect(md).toContain('# Stock Breakdown: ASSEMBLY-WIDGET-01');
    expect(md).toContain('**Available:** Unknown');
    expect(md).not.toContain('Main Warehouse');
    expect(md).not.toContain('115');
  });

  it('attaches triggers and renders stock popover on item hover with theme segregation', () => {
    document.body.innerHTML = `
      <table class="uir-list-table">
        <tr>
          <td class="uir-item-name"><a href="/app/common/item/item.nl?id=50">WIDGET-ALPHA</a></td>
        </tr>
      </table>
    `;

    const count = attachStockLensTriggers(document, { triggerMode: 'hover' });
    expect(count).toBeGreaterThan(0);

    const target = document.querySelector('.uir-item-name a') as HTMLElement;
    target?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));

    const popover = document.getElementById('nsp-stock-lens-popover');
    expect(popover).toBeTruthy();
    expect(popover?.shadowRoot?.querySelector('[data-inventory-title]')?.textContent).toBe('Server inventory');
    expect(popover?.shadowRoot?.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('loading');
    expect(popover?.shadowRoot?.querySelector('.nsp-inventory__status')?.textContent).toBe('Reading server inventory…');
    expect(popover?.shadowRoot?.querySelector('.nsp-avail-val')).toBeNull();
    expect(popover?.shadowRoot?.querySelector('table')).toBeNull();
    expect(popover?.shadowRoot?.querySelector('style')?.textContent).not.toContain('!important');

    const style = document.querySelector('[data-nsp-native-bridge="stock-lens-hover"]');
    expect(style).toBeTruthy();
    const css = style?.textContent ?? '';
    expect(css).toContain('[data-nsp-stock-lens-hover]');
    expect(target.hasAttribute('data-nsp-stock-lens-hover')).toBe(true);

    closeStockLensPopover(document);
    expect(document.getElementById('nsp-stock-lens-popover')).toBeNull();
    cleanupStockLensHover(document);
    expect(target.hasAttribute('data-nsp-stock-lens-hover')).toBe(false);
  });

  it('handles click-away and Escape dismissals properly with Shadow DOM', () => {
    const summary = parseItemStockSummary('ITEM-DISMISS-TEST');
    const popover = renderStockLensPopover(document, summary);
    expect(document.getElementById('nsp-stock-lens-popover')).toBeTruthy();

    // Escape closes popover
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.getElementById('nsp-stock-lens-popover')).toBeNull();

    // Click outside closes popover
    renderStockLensPopover(document, summary);
    expect(document.getElementById('nsp-stock-lens-popover')).toBeTruthy();
    const outside = document.createElement('div');
    document.body.append(outside);
    outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.getElementById('nsp-stock-lens-popover')).toBeNull();
  });
});

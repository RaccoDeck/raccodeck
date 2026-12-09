// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  evaluateStockHud,
  StockLruCache,
  type ItemStockAvailability,
} from '../src/modules/sales-order-quick-stock-hud/stock-calculator';
import {
  isSalesOrderPage,
  removeSalesOrderHuds,
  renderStockHudElement,
} from '../src/modules/sales-order-quick-stock-hud/module.entry';

describe('sales-order-quick-stock-hud engine', () => {
  it('correctly evaluates in-stock status', () => {
    const item: ItemStockAvailability = {
      itemId: 'item_1',
      itemText: 'Widget A',
      quantityRequested: 5,
      quantityAvailable: 20,
      quantityOnHand: 25,
      quantityCommitted: 5,
    };
    const res = evaluateStockHud(item);
    expect(res.status).toBe('in-stock');
    expect(res.shortfall).toBe(0);
  });

  it('correctly evaluates limited-stock status', () => {
    const item: ItemStockAvailability = {
      itemId: 'item_2',
      itemText: 'Widget B',
      quantityRequested: 10,
      quantityAvailable: 6,
      quantityOnHand: 15,
      quantityCommitted: 9,
    };
    const res = evaluateStockHud(item);
    expect(res.status).toBe('limited-stock');
    expect(res.shortfall).toBe(4);
  });

  it('correctly evaluates out-of-stock status', () => {
    const item: ItemStockAvailability = {
      itemId: 'item_3',
      itemText: 'Widget C',
      quantityRequested: 2,
      quantityAvailable: 0,
      quantityOnHand: 10,
      quantityCommitted: 10,
    };
    const res = evaluateStockHud(item);
    expect(res.status).toBe('out-of-stock');
    expect(res.shortfall).toBe(2);
  });

  it('manages LRU cache correctly with capacity limits', () => {
    const cache = new StockLruCache(2, 60000);
    const itemA: ItemStockAvailability = { itemId: 'a', itemText: 'A', quantityRequested: 1, quantityAvailable: 5, quantityOnHand: 5, quantityCommitted: 0 };
    const itemB: ItemStockAvailability = { itemId: 'b', itemText: 'B', quantityRequested: 1, quantityAvailable: 2, quantityOnHand: 2, quantityCommitted: 0 };
    const itemC: ItemStockAvailability = { itemId: 'c', itemText: 'C', quantityRequested: 1, quantityAvailable: 8, quantityOnHand: 8, quantityCommitted: 0 };

    cache.set('a', itemA);
    cache.set('b', itemB);
    expect(cache.size).toBe(2);

    // Access 'a' so 'b' becomes oldest
    expect(cache.get('a')).not.toBeNull();

    // Adding 'c' should evict 'b'
    cache.set('c', itemC);
    expect(cache.size).toBe(2);
    expect(cache.get('b')).toBeNull();
    expect(cache.get('a')).not.toBeNull();
    expect(cache.get('c')).not.toBeNull();
  });
});

describe('sales-order-quick-stock-hud DOM & UI', () => {
  it('matches sales order and estimate URLs', () => {
    expect(isSalesOrderPage('https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=10')).toBe(true);
    expect(isSalesOrderPage('https://123456.app.netsuite.com/app/accounting/transactions/estimate.nl?id=10')).toBe(true);
    expect(isSalesOrderPage('https://123456.app.netsuite.com/app/accounting/transactions/purchord.nl?id=10')).toBe(false);
  });

  it('renders and removes HUD elements in DOM', () => {
    const item: ItemStockAvailability = {
      itemId: 'item_1',
      itemText: 'Widget A',
      quantityRequested: 5,
      quantityAvailable: 20,
      quantityOnHand: 25,
      quantityCommitted: 5,
    };
    const evaluated = evaluateStockHud(item);
    const hud = renderStockHudElement(document, evaluated);

    expect(hud.className).toBe('nsp-so-stock-hud');
    expect(hud.shadowRoot?.querySelector('[data-stock-label]')?.textContent).toBe('Page avail');
    expect(hud.shadowRoot?.querySelector('[data-stock-value]')?.textContent).toBe('20');
    expect(hud.shadowRoot?.querySelector('[data-stock-trigger]')?.getAttribute('aria-label')).toContain('Page avail: 20');
    expect(hud.textContent).toBe('');

    document.body.append(hud);
    expect(document.querySelectorAll('.nsp-so-stock-hud').length).toBe(1);

    removeSalesOrderHuds(document);
    expect(document.querySelectorAll('.nsp-so-stock-hud').length).toBe(0);
  });
});

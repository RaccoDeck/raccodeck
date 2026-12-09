// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/platform/contracts';
import { parseItemStockSummary, renderStockLensPopover, cleanupStockLensHover, serializeStockMarkdown } from '../src/modules/stock-lens-hover/module.entry';
import { analyzeThreeWayMatch, evaluateMatchLine, type BillMatchLine } from '../src/modules/three-way-match-helper/match-comparator';
import { parseVendorBillLines, renderMatchHeaderBadge, updateVendorBillMatchPills } from '../src/modules/three-way-match-helper/module.entry';
import { analyzeWorkOrderShortages, evaluateComponentLine } from '../src/modules/work-order-shortage-radar/shortage-detector';
import { parseComponentLinesFromDom, renderShortageBadge, highlightShortageRowsInDom } from '../src/modules/work-order-shortage-radar/module.entry';
import { evaluateStockHud, StockLruCache } from '../src/modules/sales-order-quick-stock-hud/stock-calculator';
import salesStockHud, { parseItemStockFromRow, updateSalesOrderRowsHud, removeSalesOrderHuds } from '../src/modules/sales-order-quick-stock-hud/module.entry';

const scopes: LifecycleScope[] = [];
afterEach(async () => {
  for (const scope of scopes.splice(0)) await scope.dispose();
  cleanupStockLensHover(document);
  removeSalesOrderHuds(document);
  vi.useRealTimers();
  document.documentElement.innerHTML = '<head></head><body></body>';
  document.documentElement.removeAttribute('lang');
});

function fixture(fields: Record<string, string>, doc = document): HTMLTableRowElement {
  doc.body.innerHTML = '<h1 class="uir-page-title">Synthetic fixture</h1><table id="item_splits"><tbody><tr id="item_row_1" class="uir-machine-row"></tr></tbody></table>';
  const row = doc.querySelector<HTMLTableRowElement>('tr')!;
  for (const [name, text] of Object.entries(fields)) {
    const cell = doc.createElement('td');
    cell.dataset.nsField = name;
    cell.textContent = text;
    row.append(cell);
  }
  return row;
}

const completeMatch: BillMatchLine = { lineNumber: 1, item: 'Synthetic', billedQty: 2, billedRate: 5, poQty: 2, poRate: 5, receivedQty: 2 };

describe('Stock Lens observation boundary', () => {
  it('never manufactures quantities or locations from a name', () => {
    const stock = parseItemStockSummary('Synthetic widget');
    const root = renderStockLensPopover(document, stock).shadowRoot!;
    expect(root.querySelectorAll('.nsp-stock-val')).toHaveLength(4);
    expect(Array.from(root.querySelectorAll('.nsp-stock-val')).every((value) => value.textContent === 'Unknown')).toBe(true);
    expect(root.querySelector('.nsp-avail')).toBeNull();
    expect(root.querySelector('table')).toBeNull();
    expect(stock.itemId).toBe('');
    expect(stock.provenance).toMatchObject({ source: 'item-label-only', state: 'unknown' });
  });

  it('preserves explicitly supplied true zero and legitimate location values', () => {
    const stock = {
      itemId: 'synthetic-42', itemNumber: 'Synthetic widget', totalAvailable: 0,
      totalOnHand: 5, totalCommitted: 5, totalOnOrder: 0,
      locations: [{ locationName: 'Synthetic location', available: 0, onHand: 5, committed: 5, onOrder: 0 }],
    };
    const root = renderStockLensPopover(document, stock).shadowRoot!;
    expect(root.querySelector('.nsp-avail-val')?.textContent).toBe('0');
    expect(root.querySelector('tbody')?.textContent).toContain('Synthetic location');
    expect(serializeStockMarkdown(stock)).toContain('**Available:** 0');
  });

  it('does not publish stale observations as current inventory in the popover or copied summary', () => {
    const stock = {
      itemId: 'synthetic-42', itemNumber: 'Synthetic widget', totalAvailable: 99,
      locations: [{ locationName: 'Old location', available: 99, onHand: 99, committed: 0, onOrder: 0 }],
      provenance: { source: 'synthetic-reference', asOf: '2026-01-01T00:00:00Z', state: 'stale' as const },
    };
    const root = renderStockLensPopover(document, stock).shadowRoot!;
    expect(root.querySelector('.nsp-avail-val')).toBeNull();
    expect(root.querySelector('table')).toBeNull();
    expect(serializeStockMarkdown(stock)).toContain('**Available:** Unknown');
    expect(serializeStockMarkdown(stock)).not.toContain('99');
  });
});

describe('three-way observed references', () => {
  it.each(['billedQty', 'billedRate', 'poQty', 'poRate', 'receivedQty'] as const)('never matches missing or invalid %s', (field) => {
    for (const value of [undefined, NaN, Infinity, -1]) {
      const evaluated = evaluateMatchLine({ ...completeMatch, [field]: value });
      expect(evaluated.status).toBe('unmatched');
      expect(evaluated.qtyVariancePercent).toBeUndefined();
      expect(evaluated.rateVariancePercent).toBeUndefined();
      expect(evaluated.provenance?.state).toBe('incomplete');
    }
  });

  it('preserves true zero and makes a mixed result incomplete', () => {
    expect(evaluateMatchLine({ ...completeMatch, billedQty: 0, billedRate: 0, poQty: 0, poRate: 0, receivedQty: 0 }).status).toBe('exact-match');
    const summary = analyzeThreeWayMatch([completeMatch, { ...completeMatch, lineNumber: 2, receivedQty: undefined }]);
    expect(summary).toMatchObject({ matchedCount: 1, unmatchedCount: 1, discrepancyCount: 0, overallVerdict: 'incomplete' });
    expect(summary.provenance?.state).toBe('incomplete');
    expect(renderMatchHeaderBadge(document, summary).textContent).not.toContain('Conforme');
    expect(analyzeThreeWayMatch([]).overallVerdict).toBe('incomplete');
  });

  it('checks the ordered quantity while accepting a conforming partial receipt', () => {
    expect(evaluateMatchLine({ ...completeMatch, poQty: 0 }).status).toBe('quantity-discrepancy');
    expect(evaluateMatchLine({ ...completeMatch, poQty: 1 }).qtyVariancePercent).toBe(100);
    expect(evaluateMatchLine({ ...completeMatch, poQty: 10 }).status).toBe('exact-match');
  });

  it('preserves stale provenance and cannot declare an old reference matched', () => {
    const provenance = { source: 'synthetic-reference', asOf: '2026-01-01T00:00:00Z', state: 'stale' as const };
    const line = evaluateMatchLine({ ...completeMatch, provenance });
    expect(line.status).toBe('unmatched');
    expect(line.provenance).toEqual(provenance);
    expect(analyzeThreeWayMatch([line]).provenance).toEqual(provenance);
  });

  it.each([
    ['en-US', '1,234.50', '3.50'], ['fr-FR', '1\u202f234,50', '3,50'],
  ])('reads native %s values and ignores its own rendered pill on rescan', (locale, quantity, rate) => {
    document.documentElement.lang = locale;
    fixture({ item: 'Synthetic', quantity, rate, orderquantity: quantity, porate: rate, quantityreceived: quantity });
    const first = parseVendorBillLines(document);
    expect(first[0]).toMatchObject({ billedQty: 1234.5, billedRate: 3.5, poQty: 1234.5, poRate: 3.5, receivedQty: 1234.5 });
    const summary = analyzeThreeWayMatch(first);
    updateVendorBillMatchPills(document, summary);
    expect(parseVendorBillLines(document)[0].billedRate).toBe(3.5);
    expect(summary.overallVerdict).toBe('matched');
    expect(summary.provenance?.state).toBe('estimated');
  });

  it('keeps missing native reference cells unknown and renders a neutral pill', () => {
    fixture({ item: 'Synthetic', quantity: '2', rate: '5', orderquantity: '2', porate: '5' });
    const lines = parseVendorBillLines(document);
    expect(lines[0].receivedQty).toBeUndefined();
    const summary = analyzeThreeWayMatch(lines);
    updateVendorBillMatchPills(document, summary);
    const pill = document.querySelector<HTMLElement>('.nsp-3way-match-pill')!;
    expect(pill.textContent).not.toBe('Match PO');
    expect(pill.style.backgroundColor).toBe('#64748b');
  });

  it.each([['en-US', '$5.00', 'USD 5.00'], ['fr-FR', '5,00 €', 'EUR 5,00']])('preserves bounded displayed currency adornments in %s rate cells', (locale, rate, poRate) => {
    document.documentElement.lang = locale;
    fixture({ item: 'Synthetic', quantity: '2', rate, orderquantity: '2', porate: poRate, quantityreceived: '2' });
    const lines = parseVendorBillLines(document);
    expect(lines[0]).toMatchObject({ billedRate: 5, poRate: 5 });
    expect(analyzeThreeWayMatch(lines).overallVerdict).toBe('matched');
    document.querySelector('[data-ns-field="rate"]')!.textContent = `${rate} invalid`;
    expect(parseVendorBillLines(document)[0].billedRate).toBeUndefined();
  });
});

describe('shortage observation boundary', () => {
  it('keeps missing, invalid and ambiguous quantities unknown rather than ready', () => {
    for (const quantityAvailable of [undefined, NaN, Infinity]) {
      const result = evaluateComponentLine({ lineNumber: 1, item: 'Synthetic', quantityRequired: 2, quantityAvailable });
      expect(result.severity).toBe('unknown');
      expect(result.coverageRatio).toBeUndefined();
      expect(result.missingQuantity).toBeUndefined();
    }
    fixture({ item: 'Synthetic', quantity: '1,234' });
    const line = parseComponentLinesFromDom(document)[0];
    expect(line.quantityRequired).toBeUndefined();
    expect(line.quantityAvailable).toBeUndefined();
    expect(analyzeWorkOrderShortages([line]).overallStatus).toBe('incomplete');
    expect(evaluateComponentLine({ lineNumber: 1, item: 'Invalid requirement', quantityRequired: -1, quantityAvailable: 2 }).severity).toBe('unknown');
  });

  it('preserves true zero, records known stockouts, and exposes mixed unknowns', () => {
    expect(evaluateComponentLine({ lineNumber: 1, item: 'Zero', quantityRequired: 0, quantityAvailable: 0 }).severity).toBe('ready');
    const summary = analyzeWorkOrderShortages([
      { lineNumber: 1, item: 'Ready', quantityRequired: 2, quantityAvailable: 2 },
      { lineNumber: 2, item: 'Unknown', quantityRequired: 2 },
    ]);
    expect(summary).toMatchObject({ overallStatus: 'incomplete', readyCount: 1, unknownCount: 1 });
    expect(renderShortageBadge(document, summary).textContent).not.toContain('100%');
    const critical = analyzeWorkOrderShortages([...summary.evaluatedLines, { lineNumber: 3, item: 'Zero availability', quantityRequired: 2, quantityAvailable: 0 }]);
    expect(critical.overallStatus).toBe('critical-shortage');
    expect(critical.unknownCount).toBe(1);
    expect(critical.provenance?.state).toBe('incomplete');
    const negativeBalance = evaluateComponentLine({ lineNumber: 1, item: 'Negative balance', quantityRequired: 2, quantityAvailable: -1 });
    expect(negativeBalance).toMatchObject({ severity: 'stockout', quantityAvailable: -1, coverageRatio: 0, missingQuantity: 2 });
  });

  it.each([['en', '1,234.50'], ['fr', '1 234,50']])('reads %s values without filling a missing availability column', (locale, quantity) => {
    document.documentElement.lang = locale;
    fixture({ item: 'Synthetic', quantity });
    const line = parseComponentLinesFromDom(document)[0];
    expect(line.quantityRequired).toBe(1234.5);
    expect(line.quantityAvailable).toBeUndefined();
    expect(line.quantityOnHand).toBeUndefined();
  });

  it('does not turn an unrelated fourth numeric cell into a missing required quantity', () => {
    fixture({ item: 'Synthetic', description: 'Example', quantityonhand: '5', quantityavailable: '5' });
    const line = parseComponentLinesFromDom(document)[0];
    expect(line.quantityRequired).toBeUndefined();
    expect(line.quantityAvailable).toBe(5);
    expect(evaluateComponentLine(line).severity).toBe('unknown');
  });

  it('retains a quantity fallback only when the table header identifies the required column', () => {
    document.body.innerHTML = '<table id="item_splits"><thead><tr><th>Item</th><th>Quantity Required</th><th>Available</th></tr></thead><tbody><tr id="item_row_1"><td data-ns-field="item">Synthetic</td><td>2</td><td data-ns-field="available">5</td></tr></tbody></table>';
    expect(parseComponentLinesFromDom(document)[0]).toMatchObject({ quantityRequired: 2, quantityAvailable: 5 });
  });

  it('removes an obsolete shortage highlight when a row becomes unknown', () => {
    const row = fixture({ item: 'Synthetic', quantity: '2', quantityavailable: '0' });
    highlightShortageRowsInDom(document, analyzeWorkOrderShortages(parseComponentLinesFromDom(document)));
    expect(row.classList.contains('nsp-wo-stockout-row')).toBe(true);
    row.querySelector('[data-ns-field="quantityavailable"]')!.remove();
    highlightShortageRowsInDom(document, analyzeWorkOrderShortages(parseComponentLinesFromDom(document)));
    expect(row.classList.contains('nsp-wo-stockout-row')).toBe(false);
    expect(row.style.backgroundColor).toBe('');
  });

  it('preserves stale stock provenance instead of promoting it to ready', () => {
    const provenance = { source: 'synthetic-reference', asOf: '2026-01-01T00:00:00Z', state: 'stale' as const };
    const line = evaluateComponentLine({ lineNumber: 1, item: 'Synthetic', quantityRequired: 2, quantityAvailable: 5, provenance });
    expect(line.severity).toBe('unknown');
    expect(line.provenance).toEqual(provenance);
    expect(analyzeWorkOrderShortages([line]).provenance).toEqual(provenance);
  });
});

describe('sales stock observation and cache boundaries', () => {
  it('does not substitute requested, on-hand or committed values when cells are absent', () => {
    const row = fixture({ item: 'Synthetic', quantity: '0' });
    const stock = parseItemStockFromRow(row)!;
    expect(stock).toMatchObject({ quantityRequested: 0 });
    expect(stock.quantityAvailable).toBeUndefined();
    expect(stock.quantityOnHand).toBeUndefined();
    expect(stock.quantityCommitted).toBeUndefined();
    expect(evaluateStockHud(stock).status).toBe('unknown');
    expect(evaluateStockHud({ ...stock, quantityAvailable: 0 }).status).toBe('in-stock');
  });

  it('overwrites a known cache entry with a current missing availability and ignores its own HUD label', () => {
    const row = fixture({ item: 'Synthetic', quantity: '2', quantityavailable: '5' });
    const cache = new StockLruCache();
    const writes = vi.spyOn(cache, 'set');
    updateSalesOrderRowsHud(document, cache);
    expect(row.querySelector('.nsp-so-stock-hud')?.shadowRoot?.textContent).toContain('5');
    row.querySelector('[data-ns-field="quantityavailable"]')!.remove();
    updateSalesOrderRowsHud(document, cache);
    const cached = cache.get(writes.mock.lastCall![0])!;
    expect(cache.size).toBe(1);
    expect(cached.itemText).toBe('Synthetic');
    expect(cached.quantityAvailable).toBeUndefined();
    expect(evaluateStockHud(cached).status).toBe('unknown');
    expect(row.querySelectorAll('.nsp-so-stock-hud')).toHaveLength(1);
    expect(row.querySelector('.nsp-so-stock-hud')?.shadowRoot?.textContent).not.toContain('Page avail: 5');
    expect(row.querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('unknown');
    writes.mockRestore();
  });

  it.each([['en', '1,234.50'], ['fr', '1\u00a0234,50']])('reads complete %s quantities from native cells', (locale, quantity) => {
    document.documentElement.lang = locale;
    const row = fixture({ item: 'Synthetic', quantity, quantityavailable: quantity });
    const stock = parseItemStockFromRow(row)!;
    expect(stock.quantityRequested).toBe(1234.5);
    expect(stock.quantityAvailable).toBe(1234.5);
    expect(evaluateStockHud(stock).status).toBe('in-stock');
  });

  it('does not alias a Quantity Available header as the missing requested quantity', () => {
    document.body.innerHTML = '<table id="item_splits"><thead><tr class="uir-machine-header-row"><th>Item</th><th>Quantity Available</th></tr></thead><tbody><tr id="item_row_1"><td>Synthetic</td><td>5</td></tr></tbody></table>';
    const stock = parseItemStockFromRow(document.querySelector<HTMLTableRowElement>('#item_row_1')!)!;
    expect(stock.quantityRequested).toBeUndefined();
    expect(stock.quantityAvailable).toBe(5);
    expect(evaluateStockHud(stock).status).toBe('unknown');
  });

  it('retains labeled header fallbacks for requested and available quantities', () => {
    document.body.innerHTML = '<table id="item_splits"><thead><tr class="uir-machine-header-row"><th>Item</th><th>Quantity</th><th>Available</th><th>On Hand</th><th>Committed</th></tr></thead><tbody><tr id="item_row_1"><td>Synthetic</td><td>2</td><td>5</td><td>6</td><td>1</td></tr></tbody></table>';
    const stock = parseItemStockFromRow(document.querySelector<HTMLTableRowElement>('#item_row_1')!)!;
    expect(stock).toMatchObject({ quantityRequested: 2, quantityAvailable: 5, quantityOnHand: 6, quantityCommitted: 1 });
    expect(evaluateStockHud(stock).status).toBe('in-stock');
  });

  it('expires cached observations and refuses stale or invalid results', () => {
    vi.useFakeTimers();
    const stock = { itemId: 'synthetic', itemText: 'Synthetic', quantityRequested: 2, quantityAvailable: 5 };
    const cache = new StockLruCache(2, 1000);
    cache.set(stock.itemId, stock);
    vi.advanceTimersByTime(1000);
    expect(cache.get(stock.itemId)).toBeNull();
    expect(evaluateStockHud({ ...stock, provenance: { source: 'netsuite-dom', asOf: '2026-01-01T00:00:00Z', state: 'stale' } }).status).toBe('unknown');
    expect(evaluateStockHud({ ...stock, quantityAvailable: NaN }).status).toBe('unknown');
    expect(evaluateStockHud({ ...stock, quantityRequested: -1 }).status).toBe('unknown');
    expect(evaluateStockHud({ ...stock, quantityAvailable: -1 })).toMatchObject({ status: 'out-of-stock', quantityAvailable: -1, shortfall: 2 });
  });

  it('mounts the real entry in the adapter content document and cleans its HUD', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<h1>Shell</h1><iframe id="classicIframe"></iframe>';
    document.body.dataset.pageTheme = 'next';
    const contentDocument = document.querySelector<HTMLIFrameElement>('iframe')!.contentDocument!;
    Object.defineProperty(contentDocument, 'location', { configurable: true, value: new URL('https://test123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42') });
    fixture({ item: 'Synthetic', quantity: '2' }, contentDocument);
    const uiAdapter = resolveNetSuiteUiAdapter(document);
    expect(uiAdapter.contentDocument).toBe(contentDocument);
    const scope = new LifecycleScope();
    scopes.push(scope);
    await salesStockHud.onPageLoad?.({ url: 'https://test123.app.netsuite.com/app/center/card.nl', uiAdapter, scope });
    await vi.advanceTimersByTimeAsync(400);
    expect(contentDocument.querySelector('.nsp-so-stock-hud')).not.toBeNull();
    expect(document.querySelector('.nsp-so-stock-hud')).toBeNull();
    contentDocument.querySelector('table')!.dispatchEvent(new Event('change', { bubbles: true }));
    const cacheWrites = vi.spyOn(StockLruCache.prototype, 'set');
    await scope.dispose();
    expect(contentDocument.querySelector('.nsp-so-stock-hud')).toBeNull();
    await vi.advanceTimersByTimeAsync(500);
    expect(contentDocument.querySelector('.nsp-so-stock-hud')).toBeNull();
    expect(cacheWrites).not.toHaveBeenCalled();
    cacheWrites.mockRestore();
  });
});

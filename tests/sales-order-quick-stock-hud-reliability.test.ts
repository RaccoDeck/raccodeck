// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
import JSZip from 'jszip';
import stockHud, { parseItemStockFromRow, updateSalesOrderRowsHud, removeSalesOrderHuds } from '../src/modules/sales-order-quick-stock-hud/module.entry';
import { evaluateStockHud, StockLruCache } from '../src/modules/sales-order-quick-stock-hud/stock-calculator';
import { buildVisibleTableExport, serializeVisibleTablesToExcelHtml, serializeVisibleTablesToXlsx } from '../src/modules/visible-table-exporter/visible-table-export';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/platform/contracts';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';
import { attachStockLensTriggers, cleanupStockLensHover } from '../src/modules/stock-lens-hover/module.entry';

const url = 'https://test123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
function table(headers: string[], values: string[]) {
  document.body.innerHTML = `<table id="item_splits"><thead><tr class="uir-machine-headerrow">${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody><tr id="item_row_1">${values.map(v => `<td>${v}</td>`).join('')}</tr></tbody></table>`;
  return document.querySelector<HTMLTableRowElement>('#item_row_1')!;
}
const scopes: LifecycleScope[] = [];
beforeEach(() => { (window as unknown as HappyWindow).happyDOM.setURL(url); document.documentElement.lang = 'en'; setTestLocale('en'); });
afterEach(async () => {
  for (const scope of scopes.splice(0)) await scope.dispose();
  removeSalesOrderHuds(document); document.body.innerHTML = ''; document.documentElement.removeAttribute('data-theme');
  cleanupStockLensHover(document);
  resetObserverBus(); disposeLocaleRuntime(); vi.useRealTimers(); vi.restoreAllMocks();
});
const hud = () => document.querySelector<HTMLElement>('.nsp-so-stock-hud');
const badge = () => hud()?.shadowRoot?.querySelector<HTMLElement>('[role="status"]');
function detailText(inspect?: (detail: ShadowRoot) => void): string {
  hud()!.shadowRoot!.querySelector<HTMLButtonElement>('[data-stock-trigger]')!.click();
  const detail = document.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')!.shadowRoot!;
  const text = detail.querySelector('.nsp-stock-details__text')?.textContent ?? '';
  inspect?.(detail);
  detail.querySelector<HTMLButtonElement>('button')!.click();
  return text;
}
async function settle() { await vi.advanceTimersByTimeAsync(200); }
async function enable() {
  vi.useFakeTimers();
  const scope = new LifecycleScope(); scopes.push(scope);
  const adapter = resolveNetSuiteUiAdapter(document);
  await stockHud.onPageLoad?.({ url, uiAdapter: adapter, scope });
  await settle();
  return { scope, adapter };
}

describe('Stock HUD native observation and export isolation', () => {
  it('keeps exact native cell text in capture, Excel HTML and XLSX with the HUD on', async () => {
    const row = table(['Item', 'Quantity'], ['Synthetic license', '2']);
    updateSalesOrderRowsHud(document);
    expect(row.querySelector('.nsp-so-stock-hud')).not.toBeNull();
    const capture = buildVisibleTableExport(document, url);
    expect(capture.tables[0].rows[0]).toEqual(['Synthetic license', '2']);
    expect(serializeVisibleTablesToExcelHtml(capture)).not.toContain('Stock availability unknown');
    const zip = await JSZip.loadAsync(serializeVisibleTablesToXlsx(capture));
    const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    expect(xml).toContain('Synthetic license');
    expect(xml).not.toContain('Stock:');
  });
  it('mounts in the same header-resolved item cell it read', () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']);
    updateSalesOrderRowsHud(document);
    expect(row.cells[0].querySelector('.nsp-so-stock-hud')).not.toBeNull();
    expect(row.cells[1].textContent).toBe('2');
  });
  it('reads the visible editor value instead of its empty textContent', () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '<input value="2">', '<input value="5">']);
    expect(parseItemStockFromRow(row)).toMatchObject({ quantityRequested: 2, quantityAvailable: 5 });
  });
  it('refuses duplicated availability columns and hidden values', () => {
    const row = table(['Item', 'Quantity', 'Available', 'Available'], ['Widget', '2', '5', '9']);
    expect(parseItemStockFromRow(row)?.quantityAvailable).toBeUndefined();
    row.cells[3].remove(); row.closest('table')!.querySelector('thead th:last-child')!.remove();
    row.cells[2].style.display = 'none';
    expect(parseItemStockFromRow(row)?.quantityAvailable).toBeUndefined();
  });
  it('removes an old badge when a native row becomes empty', () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']);
    updateSalesOrderRowsHud(document);
    const cell = row.cells[0];
    for (const node of [...cell.childNodes]) if (node.nodeType === 3) node.remove();
    updateSalesOrderRowsHud(document);
    expect(row.querySelector('.nsp-so-stock-hud')).toBeNull();
  });
  it.each([['en', '1,234.50'], ['fr', '1\u202f234,50']])('reads native %s quantities without using the extension UI locale', (lang, raw) => {
    document.documentElement.lang = lang;
    setTestLocale(lang === 'en' ? 'fr' : 'en');
    const row = table(['Article', 'Quantité', 'Quantité disponible'], ['Widget', raw, raw]);
    expect(parseItemStockFromRow(row)).toMatchObject({ quantityRequested: 1234.5, quantityAvailable: 1234.5 });
  });
  it.each([['', '1,234'], ['fr', '1,2oops'], ['en', '1,23']])('keeps ambiguous/invalid %s values %s unknown', (lang, raw) => {
    document.documentElement.lang = lang;
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', raw]);
    expect(evaluateStockHud(parseItemStockFromRow(row)!).status).toBe('unknown');
  });
  it('reads canonical number input values in French pages', () => {
    document.documentElement.lang = 'fr';
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '<input type="number" value="1.5">', '2,5']);
    expect(parseItemStockFromRow(row)).toMatchObject({ quantityRequested: 1.5, quantityAvailable: 2.5 });
  });
  it.each([[2, 0, 'out-of-stock'], [2, -1, 'out-of-stock'], [5, 2, 'limited-stock'], [2, 8, 'in-stock'], [0, 0, 'in-stock']])('preserves requested %s and available %s', (req, available, status) => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', String(req), String(available)]);
    expect(evaluateStockHud(parseItemStockFromRow(row)!)).toMatchObject({ status, quantityAvailable: available });
  });
  it('does not infer availability from physical or committed stock or item labels', () => {
    const row = table(['Item', 'Quantity', 'On Hand', 'Committed'], ['Service license', '2', '100', '0']);
    expect(parseItemStockFromRow(row)).toMatchObject({ itemId: '', unknownReason: 'availability-missing' });
    updateSalesOrderRowsHud(document);
    expect(detailText()).toContain('No visible available quantity');
    expect(hud()?.dataset.stockStatus).toBe('unknown');
  });
  it('does not read nested rows, owned controls or hidden supporting text', () => {
    const row = table(['Item', 'Quantity', 'Available'], ['<a href="/app/common/item/item.nl?id=5">Widget</a><span data-nsp-injected="other">Copy</span>', '2<span hidden>99</span>', '5<table><tr><td>999</td></tr></table>']);
    expect(parseItemStockFromRow(row)).toMatchObject({ itemText: 'Widget', quantityRequested: 2, quantityAvailable: 5 });
    updateSalesOrderRowsHud(document);
    expect(document.querySelectorAll('.nsp-so-stock-hud')).toHaveLength(1);
    expect(row.querySelector('[data-nsp-injected="other"]')?.textContent).toBe('Copy');
  });
  it('keeps native offsets across an owned line-number column', () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']);
    const header = row.closest('table')!.querySelector('tr')!;
    const th = document.createElement('th'); th.className = 'pt-line-number-header'; header.prepend(th);
    const td = document.createElement('td'); td.className = 'pt-line-number-cell'; row.prepend(td);
    expect(parseItemStockFromRow(row)?.quantityAvailable).toBe(8);
    updateSalesOrderRowsHud(document);
    expect(row.cells[1].querySelector('.nsp-so-stock-hud')).not.toBeNull();
  });
  it('rejects colspan layouts instead of shifting the availability column', () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']); row.cells[0].colSpan = 2;
    expect(parseItemStockFromRow(row)).toBeNull();
  });
  it('does not treat a custom field labeled Available as native availability', () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']);
    row.closest('table')!.querySelector('th:last-child')!.setAttribute('data-field-id', 'custcol_available');
    expect(parseItemStockFromRow(row)?.quantityAvailable).toBeUndefined();
  });
  it.each(['data-field-id', 'data-ns-field', 'data-ns-column-id'])('rejects a data cell with a conflicting %s even under an Available header', attribute => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']);
    row.cells[2].setAttribute(attribute, 'custcol_available');
    expect(parseItemStockFromRow(row)?.quantityAvailable).toBeUndefined();
    expect(evaluateStockHud(parseItemStockFromRow(row)!).status).toBe('unknown');
  });
  it.each(['<input value="999">', '<select><option selected>999</option></select>', '<textarea>999</textarea>'])('ignores a nested table editor when reading parent availability: %s', editor => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', `5<table><tr><td>${editor}</td></tr></table>`]);
    expect(parseItemStockFromRow(row)).toMatchObject({ quantityRequested: 2, quantityAvailable: 5 });
  });
  it('preserves stale/unknown provenance without fabricating an observation time', () => {
    const stock = { itemId: '', itemText: 'Widget', quantityRequested: 2, quantityAvailable: 8 };
    expect(evaluateStockHud(stock).provenance?.asOf).toBe('');
    for (const state of ['stale', 'unknown'] as const) expect(evaluateStockHud({ ...stock, provenance: { source: 'native', asOf: '', state } }).status).toBe('unknown');
  });
  it('keeps same-label lines separate and replaces the whole cache with the current scan', () => {
    const first = table(['Item', 'Quantity', 'Available', 'Location'], ['Widget', '2', '8', 'North']);
    const second = first.cloneNode(true) as HTMLTableRowElement; second.id = 'item_row_2'; second.cells[2].textContent = '0'; second.cells[3].textContent = 'South'; first.after(second);
    const cache = new StockLruCache(); const writes = vi.spyOn(cache, 'set');
    updateSalesOrderRowsHud(document, cache); expect(cache.size).toBe(2);
    const [firstKey, secondKey] = writes.mock.calls.map(call => call[0]); expect(firstKey).not.toBe(secondKey);
    first.cells[2].textContent = ''; second.remove(); updateSalesOrderRowsHud(document, cache);
    expect(cache.size).toBe(1); expect(cache.get(secondKey)).toBeNull();
    expect(cache.get(firstKey)?.quantityAvailable).toBeUndefined(); expect(first.querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('unknown');
    expect(parseItemStockFromRow(first)?.itemText).toBe('Widget');
  });
});

describe('Stock HUD real lifecycle contracts', () => {
  it('refreshes visible input values and native text without a table change event', async () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '<input value="2">', '8']);
    await enable();
    const input = row.querySelector('input')!; input.value = '10'; input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(); expect(hud()?.dataset.stockStatus).toBe('limited-stock');
    row.cells[2].firstChild!.textContent = '0'; await settle();
    expect(hud()?.dataset.stockStatus).toBe('out-of-stock');
  });
  it('discovers a late item table and its replacement', async () => {
    document.body.innerHTML = '<h1>Sales order</h1>'; await enable(); expect(hud()).toBeNull();
    table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']); await settle(); expect(hud()).not.toBeNull();
    table(['Item', 'Quantity', 'Available'], ['Replacement', '2', '0']); await settle(); expect(hud()?.dataset.stockStatus).toBe('out-of-stock');
  });
  it.each(['Item', 'Location', 'Units'])('invalidates %s changes until availability changes', async field => {
    const row = table(['Item', 'Quantity', 'Available', 'Location', 'Units'], ['<input value="Widget">', '2', '8', '<input value="North">', '<input value="Each">']);
    await enable();
    const index = field === 'Item' ? 0 : field === 'Location' ? 3 : 4;
    const input = row.cells[index].querySelector('input')!; input.value = 'Changed'; input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(hud()).toBeNull(); await settle();
    expect(hud()?.dataset.stockStatus).toBe('unknown');
    const details = detailText(detail => {
      for (const name of ['available', 'requested', 'committed', 'onHand']) {
        expect(detail.querySelector(`[data-stock-detail-field="${name}"] dd`)?.textContent).toBe('Unknown');
      }
    });
    expect(details).toContain('Waiting for a new visible availability');
    row.cells[2].textContent = '3'; await settle(); expect(hud()?.dataset.stockStatus).toBe('in-stock');
  });
  it('invalidates all observed lines after a body location edit', async () => {
    table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']);
    const location = document.createElement('input'); location.id = 'location'; location.value = 'North'; document.body.prepend(location);
    await enable(); location.value = 'South'; location.dispatchEvent(new Event('change', { bubbles: true })); await settle();
    expect(hud()?.dataset.stockStatus).toBe('unknown');
  });
  it.each([false, true])('invalidates a replaced body location without a change event (wrapped: %s)', async wrapped => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']);
    const container = document.createElement('div');
    container.innerHTML = '<input id="location" value="North">'; document.body.prepend(container);
    await enable(); expect(hud()?.dataset.stockStatus).toBe('in-stock');
    if (wrapped) {
      const replacement = document.createElement('div'); replacement.innerHTML = '<input id="location" value="South">';
      container.replaceWith(replacement);
    } else {
      const replacement = document.createElement('input'); replacement.id = 'location'; replacement.value = 'South';
      container.firstElementChild!.replaceWith(replacement);
    }
    await settle();
    expect(hud()?.dataset.stockStatus).toBe('unknown');
    expect(detailText()).toContain('Waiting for a new visible availability');
    row.cells[2].textContent = '3'; await settle();
    expect(hud()?.dataset.stockStatus).toBe('in-stock');
  });
  it.each(['replace', 'remove then insert'])('keeps other lines fresh when one line location control changes via %s', async operation => {
    const row = table(['Item', 'Quantity', 'Available', 'Location'], ['Widget', '2', '8', '<input name="location" value="North">']);
    const other = row.cloneNode(true) as HTMLTableRowElement; other.id = 'item_row_2'; row.after(other);
    await enable();
    const replacement = document.createElement('input'); replacement.name = 'location'; replacement.value = 'South';
    if (operation === 'replace') row.querySelector('input')!.replaceWith(replacement);
    else { row.querySelector('input')!.remove(); row.cells[3].append(replacement); }
    await settle();
    expect(row.querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('unknown');
    expect(other.querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('in-stock');
  });
  it('invalidates an item-link replacement even when the visible name is unchanged', async () => {
    const row = table(['Item', 'Quantity', 'Available'], ['<a href="/app/common/item/item.nl?id=5">Widget</a>', '2', '8']);
    await enable(); row.querySelector('a')!.setAttribute('href', '/app/common/item/item.nl?id=6'); await settle();
    expect(hud()?.dataset.stockStatus).toBe('unknown');
  });
  it('removes hidden rows and refreshes rows when they become visible again', async () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']); await enable();
    row.hidden = true; await settle(); expect(hud()).toBeNull();
    row.hidden = false; row.cells[2].textContent = '0'; await settle(); expect(hud()?.dataset.stockStatus).toBe('out-of-stock');
  });
  it('does not refresh after scope cancellation with work pending', async () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '<input value="2">', '8']); const { scope } = await enable();
    row.querySelector('input')!.dispatchEvent(new Event('input', { bubbles: true }));
    await scope.dispose(); await settle(); expect(hud()).toBeNull(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('suppresses same-cell label-only Stock Lens and restores it after HUD removal without capturing its annotation', async () => {
    const row = table(['Item', 'Quantity', 'Available'], ['<a href="/app/common/item/item.nl?id=5">Widget</a>', '2', '8']);
    row.cells[0].className = 'uir-item-name'; await enable(); attachStockLensTriggers(document);
    await settle(); expect(hud()?.dataset.stockStatus).toBe('in-stock');
    row.cells[0].dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    expect(document.getElementById('nsp-stock-lens-popover')).toBeNull();
    removeSalesOrderHuds(document); row.cells[0].dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    const popover = document.getElementById('nsp-stock-lens-popover')!;
    expect(popover.shadowRoot?.querySelector('.nsp-stock-title')?.textContent?.trim()).toBe('Widget');
    expect(popover.isConnected).toBe(true);
  });
  it('removes badges on a same-document record route change', async () => {
    table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']); await enable();
    (window as unknown as HappyWindow).happyDOM.setURL(url.replace('id=1', 'id=2'));
    window.dispatchEvent(new Event('popstate')); expect(hud()).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('rejects pending work after same-URL embedded document replacement', async () => {
    vi.useFakeTimers();
    document.body.dataset.pageTheme = 'next'; document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const frame = document.querySelector('iframe')!; const doc = frame.contentDocument!;
    Object.defineProperty(doc, 'location', { configurable: true, value: new URL(url) });
    // happy-dom does not populate this browser relationship.
    Object.defineProperty(doc.defaultView!, 'frameElement', { configurable: true, value: frame });
    doc.body.innerHTML = '<table id="item_splits"><tr id="item_row_1"><td data-ns-field="item">Widget</td><td data-ns-field="quantity">2</td><td data-ns-field="quantityavailable">8</td></tr></table>';
    const scope = new LifecycleScope(); scopes.push(scope);
    await stockHud.onPageLoad?.({ url, uiAdapter: resolveNetSuiteUiAdapter(document), scope }); await settle();
    expect(doc.querySelector('.nsp-so-stock-hud')).not.toBeNull(); expect(hud()).toBeNull();
    doc.querySelector('table')!.dispatchEvent(new Event('change', { bubbles: true }));
    Object.defineProperty(frame, 'contentDocument', { configurable: true, value: document.implementation.createHTMLDocument() });
    await settle(); expect(doc.querySelector('.nsp-so-stock-hud')).toBeNull(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    delete document.body.dataset.pageTheme;
  });
  it('coalesces event bursts, avoids self-triggered rendering and cleans on/off', async () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '<input value="2">', '8']); const { scope } = await enable();
    const original = hud(); const input = row.querySelector('input')!;
    for (let i = 0; i < 50; i++) input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(vi.getTimerCount()).toBeLessThanOrEqual(2); await settle(); expect(hud()).toBe(original);
    setTestLocale('fr'); await scope.dispose(); await settle();
    expect(hud()).toBeNull(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    expect(vi.getTimerCount()).toBe(0); expect(input.value).toBe('2');
    await enable(); expect(document.querySelectorAll('.nsp-so-stock-hud')).toHaveLength(1);
  });
  it('uses owned SVG, semantic tokens, theme binding and live status', async () => {
    table(['Item', 'Quantity', 'Available'], ['Widget', '2', '8']); document.documentElement.dataset.theme = 'dark';
    await enable(); expect(hud()?.dataset.theme).toBe('dark');
    expect(badge()?.getAttribute('aria-live')).toBe('polite'); expect(badge()?.querySelector('svg')).not.toBeNull();
    expect(badge()?.style.background).toContain('--nsp-rds-surface-info');
    expect(hud()?.textContent).toBe('');
  });
  it('refreshes French labels and formatted quantities without changing native focus or input', async () => {
    const row = table(['Item', 'Quantity', 'Available'], ['Widget', '<input value="2">', '1234.5']); await enable();
    const input = row.querySelector('input')!; input.focus(); input.setSelectionRange(0, 1);
    setTestLocale('fr');
    expect(badge()?.querySelector('[data-stock-value]')?.textContent).toBe('1\u202f234,5');
    expect(badge()?.getAttribute('aria-label')).toContain('Dispo affichée: 1\u202f234,5');
    expect(document.activeElement).toBe(input); expect(input.value).toBe('2'); expect(input.selectionEnd).toBe(1);
    expect(detailText()).toContain('stock serveur');
    row.cells[2].textContent = ''; await settle();
    expect(badge()?.querySelector('[data-stock-label]')?.textContent).toBe('Inconnu');
    expect(badge()?.getAttribute('aria-label')).toContain('Stock : inconnu');
    expect(detailText()).toContain('Aucune quantité disponible visible');
  });
});

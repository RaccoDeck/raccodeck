// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
import stockHud, { parseItemStockFromRow, renderStockHudElement, removeSalesOrderHuds } from '../src/modules/sales-order-quick-stock-hud/module.entry';
import { evaluateStockHud } from '../src/modules/sales-order-quick-stock-hud/stock-calculator';
import { readStockRow } from '../src/modules/sales-order-quick-stock-hud/row-reader';
import { setTestLocale, disposeLocaleRuntime } from '../src/ui/i18n';
import english from '../public/_locales/en/messages.json';
import french from '../public/_locales/fr/messages.json';
import translations from './sales-order-quick-stock-hud-locales.json';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/platform/contracts';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { claimOverlay, OVERLAY_LAYER } from '../src/core/ui-kit/overlay-layer-manager';
import { buildVisibleTableExport } from '../src/modules/visible-table-exporter/visible-table-export';

const fixture = readFileSync('tests/fixtures/sales-order-quick-stock-hud-native.html', 'utf8');
const row = () => document.querySelector<HTMLTableRowElement>('#item_row_1')!;
const scopes: LifecycleScope[] = [];
const url = 'https://test123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
const trigger = () => document.querySelector('.nsp-so-stock-hud')?.shadowRoot?.querySelector<HTMLButtonElement>('[data-stock-trigger]');
const detail = () => document.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')?.shadowRoot;
const restoreLabels: Array<() => void> = [];
beforeAll(() => {
  // Proposed dictionary delta through the real i18n runtime; shared locale files stay untouched.
  for (const [key, en, fr] of translations) for (const [catalogue, value] of [[english, en], [french, fr]] as const) {
    const labels = catalogue as Record<string, { message: string }>;
    const original = labels[key]; labels[key] = { message: value };
    restoreLabels.push(() => { if (original) labels[key] = original; else delete labels[key]; });
  }
});
afterAll(() => restoreLabels.forEach(restore => restore()));
beforeEach(() => {
  (window as unknown as HappyWindow).happyDOM.setURL(url);
  document.documentElement.innerHTML = fixture; document.documentElement.lang = 'en'; setTestLocale('en');
});
afterEach(async () => {
  for (const scope of scopes.splice(0)) await scope.dispose();
  removeSalesOrderHuds(document); document.body.innerHTML = ''; document.body.removeAttribute('data-theme'); document.documentElement.removeAttribute('data-theme');
  disposeLocaleRuntime(); resetObserverBus(); vi.useRealTimers(); vi.restoreAllMocks();
});
const settle = () => vi.advanceTimersByTimeAsync(200);
async function enable() {
  vi.useFakeTimers(); const scope = new LifecycleScope(); scopes.push(scope);
  await stockHud.onPageLoad?.({ url, uiAdapter: resolveNetSuiteUiAdapter(document), scope }); await settle(); return scope;
}
function classification() {
  const th = document.createElement('td'); th.dataset.nsField = 'location'; th.textContent = 'Location'; document.querySelector('tr')!.append(th);
  const td = document.createElement('td'); td.textContent = 'Classification Beta'; row().append(td); return td;
}

describe('Stock HUD native machine column contract', () => {
  it('reads the real prefixed column header shape with synthetic values and empty units', () => {
    expect(parseItemStockFromRow(row())).toMatchObject({ quantityAvailable: 17, quantityRequested: 3, quantityCommitted: 0, locationText: 'Warehouse Alpha', locationSource: 'inventorylocation' });
    expect(parseItemStockFromRow(row())?.unitsText).toBeUndefined();
  });
  it('prefers inventory location over classification location without aliasing them', () => {
    classification();
    expect(parseItemStockFromRow(row())?.locationText).toBe('Warehouse Alpha');
    row().cells[12].textContent = '';
    expect(parseItemStockFromRow(row())?.locationText).toBeUndefined();
  });
  it('retains the selected location source in context identity even when the label is identical', () => {
    const before = readStockRow(row())!;
    const header = document.querySelector<HTMLElement>('[data-nsps-id="columnheader_item_inventorylocation"]')!;
    header.setAttribute('data-nsps-id', 'columnheader_item_location'); header.textContent = 'Location';
    const after = readStockRow(row())!;
    expect(after.stock.locationText).toBe(before.stock.locationText);
    expect(after.contextKey).not.toBe(before.contextKey);
  });
  it.each(['hidden', 'duplicate', 'conflict'] as const)('does not replace %s inventory location with a classification', kind => {
    classification();
    if (kind === 'hidden') row().cells[12].hidden = true;
    if (kind === 'conflict') row().cells[12].setAttribute('data-ns-field', 'custcol_inventorylocation');
    if (kind === 'duplicate') {
      document.querySelector('tr')!.append(document.querySelector('[data-nsps-id="columnheader_item_inventorylocation"]')!.cloneNode(true));
      row().append(row().cells[12].cloneNode(true));
    }
    expect(parseItemStockFromRow(row())).toMatchObject({ locationSource: 'inventorylocation', locationText: undefined });
  });
  it('does not normalize custom or foreign sublist metadata into native item fields', () => {
    const header = document.querySelector('[data-nsps-id="columnheader_item_quantityavailable"]')!;
    header.setAttribute('data-field-id', 'custcol_quantityavailable');
    expect(parseItemStockFromRow(row())?.quantityAvailable).toBeUndefined();
    header.removeAttribute('data-field-id'); header.setAttribute('data-nsps-id', 'columnheader_expense_quantityavailable');
    expect(parseItemStockFromRow(row())?.quantityAvailable).toBeUndefined();
  });
  it('uses stable native IDs on a French page without guessing localized inventory labels', () => {
    document.documentElement.lang = 'fr';
    document.querySelector('[data-nsps-id="columnheader_item_inventorylocation"]')!.textContent = 'Libellé natif localisé';
    row().cells[8].textContent = '17,5';
    expect(parseItemStockFromRow(row())).toMatchObject({ locationText: 'Warehouse Alpha', quantityAvailable: 17.5, unitsText: undefined });
  });
  it('recognizes the observed English Inventory Location label when metadata is absent', () => {
    document.querySelector('[data-nsps-id="columnheader_item_inventorylocation"]')!.removeAttribute('data-nsps-id');
    expect(parseItemStockFromRow(row())?.locationText).toBe('Warehouse Alpha');
  });
  it('recognizes explicit native inventory-location cells without a header mapping', () => {
    document.querySelector('tr')!.remove();
    for (const [index, field] of [[0, 'item'], [8, 'quantityavailable'], [9, 'quantity'], [12, 'inventorylocation']] as const) row().cells[index].setAttribute('data-ns-field', field);
    expect(parseItemStockFromRow(row())).toMatchObject({ quantityAvailable: 17, locationText: 'Warehouse Alpha', locationSource: 'inventorylocation' });
  });
});

describe('Stock HUD compact accessible presentation', () => {
  it('groups the label and complete quantity rather than breaking their words', () => {
    const host = renderStockHudElement(document, evaluateStockHud({ itemId: '', itemText: 'Synthetic', quantityRequested: 3, quantityAvailable: 17 }));
    const root = host.shadowRoot!;
    expect(root.querySelector('[data-stock-value]')?.textContent).toBe('17');
    expect(root.querySelector('[data-stock-label]')?.textContent).toBe('Page avail');
    expect(root.querySelector<HTMLButtonElement>('[data-stock-trigger]')?.type).toBe('button');
    expect(root.querySelector('[data-stock-trigger]')?.getAttribute('aria-expanded')).toBe('false');
  });
  it.each([[-3, 2, '-3'], [17, 30, '17/30'], [0, 2, '0'], [0.0000000000001, 0, '0.0000000000001']])('preserves the complete visible value %s', (available, requested, expected) => {
    const host = renderStockHudElement(document, evaluateStockHud({ itemId: '', itemText: 'Synthetic', quantityRequested: requested, quantityAvailable: available }));
    expect(host.shadowRoot?.querySelector('[data-stock-value]')?.textContent).toBe(expected);
  });
  it('provides details through a native button and returns focus on Escape', async () => {
    const nativeLink = row().querySelector('a')!; const originalHref = nativeLink.getAttribute('href'); const nativeStyle = row().cells[0].getAttribute('style');
    await enable(); const control = trigger()!; control.focus(); control.click();
    expect(control.type).toBe('button'); expect(control.getAttribute('aria-expanded')).toBe('true');
    expect(detail()?.querySelector('[role="dialog"]')).not.toBeNull();
    const text = detail()?.querySelector('.nsp-stock-details__text')?.textContent;
    expect(detail()?.querySelector('[data-stock-detail-field="location"] dt')?.textContent).toBe('Inventory location');
    expect(detail()?.querySelector('[data-stock-detail-field="location"] dd')?.textContent).toBe('Warehouse Alpha');
    expect(detail()?.querySelector('[data-stock-detail-field="units"] dd')?.textContent).toBe('Unknown');
    expect(detail()?.querySelector('[data-stock-detail-field="available"] dd')?.textContent).toBe('17');
    expect(text).toContain('server stock');
    detail()!.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
    expect(detail()).toBeUndefined(); expect(control.getAttribute('aria-expanded')).toBe('false');
    expect(control.getRootNode()).toHaveProperty('activeElement', control);
    expect(row().querySelector('a')).toBe(nativeLink); expect(nativeLink.getAttribute('href')).toBe(originalHref); expect(row().cells[0].getAttribute('style')).toBe(nativeStyle);
  });
  it('uses French compact text and complete details through the actual locale runtime', async () => {
    await enable(); setTestLocale('fr');
    expect(trigger()?.querySelector('[data-stock-label]')?.textContent).toBe('Dispo affichée');
    trigger()!.click(); expect(detail()?.querySelector('[data-stock-detail-field="location"] dt')?.textContent).toBe('Emplacement de stock');
    expect(detail()?.querySelector('[data-stock-detail-field="location"] dd')?.textContent).toBe('Warehouse Alpha');
    expect(detail()?.textContent).toContain('Détails du stock');
    expect(detail()?.querySelector('[data-stock-detail-field="units"] dt')?.textContent).toBe('Unités de la ligne');
    expect(detail()?.querySelector('[data-stock-detail-field="units"] dd')?.textContent).toBe('Inconnu');
  });
  it('keeps exports clean with details open and releases only its own overlay on disable', async () => {
    const scope = await enable(); const other = claimOverlay({ document, owner: 'synthetic-other-panel', slot: 'panel', layer: OVERLAY_LAYER.panel });
    trigger()!.click();
    const capture = buildVisibleTableExport(document, url);
    expect(capture.tables[0].rows[0][0]).toBe('Synthetic component with a long name');
    await scope.dispose(); expect(detail()).toBeUndefined(); expect(other.released).toBe(false); other.release();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('retains keyboard focus on the replacement control after locale or quantity refresh', async () => {
    await enable(); trigger()!.click(); setTestLocale('fr');
    expect(detail()).toBeUndefined(); expect(trigger()?.getRootNode()).toHaveProperty('activeElement', trigger());
    row().cells[8].textContent = '18'; await settle(); expect(trigger()?.getRootNode()).toHaveProperty('activeElement', trigger());
  });
  it.each(['body', 'cell'] as const)('mirrors the effective %s theme into the portal while open', async ancestor => {
    const themed = ancestor === 'body' ? document.body : row().cells[0];
    themed.setAttribute('data-theme', 'dark');
    await enable(); trigger()!.click();
    const panel = document.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')!;
    expect(panel.getAttribute('data-theme')).toBe('dark');
    themed.setAttribute('data-theme', 'light'); await settle();
    expect(panel.getAttribute('data-theme')).toBe('light');
    themed.removeAttribute('data-theme'); await settle();
    expect(panel.hasAttribute('data-theme')).toBe(false);
  });
  it('keeps Escape ownership with an overlaid Command Center modal', async () => {
    await enable(); trigger()!.click();
    let closes = 0;
    const modal = claimOverlay({ document, owner: 'command-center', slot: 'test-modal', layer: OVERLAY_LAYER.modal,
      onRequestClose: () => { closes++; modal.release(); } });
    const modalButton = document.createElement('button'); modal.host.append(modalButton); modalButton.focus();
    modalButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
    expect(closes).toBe(1); expect(detail()).toBeDefined(); expect(trigger()?.getAttribute('aria-expanded')).toBe('true');
    detail()!.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
    expect(detail()).toBeUndefined(); expect(trigger()?.getRootNode()).toHaveProperty('activeElement', trigger());
  });
  it('contains overlapping native flex labels only while the detail is open', async () => {
    const native = document.createElement('div'); native.className = 'uir-field-wrapper';
    const style = document.createElement('style');
    style.textContent = '.uir-label-span { display:flex } .uir-label-text { position:static; z-index:1002 }'; document.head.append(style);
    native.innerHTML = '<span class="uir-label-span"><span class="uir-label-text">Native label</span></span>';
    const form = document.createElement('form'); form.id = 'main_form'; form.append(native); document.body.prepend(form); const original = native.outerHTML;
    await enable(); trigger()!.click();
    expect(native.querySelector('[data-nsp-overlay-native-label]')).not.toBeNull();
    detail()!.querySelector<HTMLButtonElement>('button')!.click();
    expect(native.outerHTML).toBe(original);
  });
  it.each(['row', 'route'] as const)('removes open detail after %s removal without refocusing a detached trigger', async change => {
    const observe = vi.spyOn(window.MutationObserver.prototype, 'observe');
    const disconnect = vi.spyOn(window.MutationObserver.prototype, 'disconnect');
    await enable(); const oldControl = trigger()!; oldControl.click();
    const discoveryIndex = observe.mock.calls.findIndex(([target, options]) => target === document.body && options?.subtree === false);
    expect(discoveryIndex).toBeGreaterThanOrEqual(0); const discovery = observe.mock.contexts[discoveryIndex];
    if (change === 'row') row().remove();
    else {
      (window as unknown as HappyWindow).happyDOM.setURL(url.replace('id=1', 'id=2'));
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    await settle(); expect(detail()).toBeUndefined(); expect(oldControl.isConnected).toBe(false);
    expect(disconnect.mock.contexts).toContain(discovery);
  });
  it.each(['resize', 'Escape'] as const)('preserves native field focus and selection on external %s', async action => {
    const input = document.createElement('input'); input.value = 'Native input'; document.body.prepend(input);
    await enable(); trigger()!.click(); input.focus(); input.setSelectionRange(2, 5);
    if (action === 'resize') window.dispatchEvent(new Event('resize'));
    else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
    expect(detail()).toBeUndefined(); expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Native input'); expect(input.selectionStart).toBe(2); expect(input.selectionEnd).toBe(5);
  });
  it('releases the detail and all subscriptions on embedded document replacement', async () => {
    vi.useFakeTimers(); document.body.dataset.pageTheme = 'next'; document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const frame = document.querySelector('iframe')!; const doc = frame.contentDocument!;
    Object.defineProperty(doc, 'location', { configurable: true, value: new URL(url) });
    // Supply the browser relationship missing from happy-dom, using the real adapter.
    Object.defineProperty(doc.defaultView!, 'frameElement', { configurable: true, value: frame });
    doc.documentElement.innerHTML = fixture;
    const scope = new LifecycleScope(); scopes.push(scope);
    await stockHud.onPageLoad?.({ url, uiAdapter: resolveNetSuiteUiAdapter(document), scope }); await settle();
    const control = doc.querySelector('.nsp-so-stock-hud')!.shadowRoot!.querySelector<HTMLButtonElement>('[data-stock-trigger]')!; control.click();
    expect(doc.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')).not.toBeNull();
    doc.querySelector('table')!.dispatchEvent(new Event('change', { bubbles: true }));
    Object.defineProperty(frame, 'contentDocument', { configurable: true, value: document.implementation.createHTMLDocument() });
    await settle(); expect(doc.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0); delete document.body.dataset.pageTheme;
  });
});

describe('Selected inventory context lifecycle', () => {
  it('ignores unrelated line and body classifications when inventory location owns the context', async () => {
    const field = classification(); const body = document.createElement('input'); body.id = 'location'; body.value = 'A'; document.body.prepend(body);
    await enable(); field.textContent = 'Another classification'; body.value = 'B'; body.dispatchEvent(new Event('change', { bubbles: true })); await settle();
    expect(document.querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('in-stock');
  });
  it.each(['text', 'replacement', 'source'] as const)('invalidates unchanged availability after a selected %s change', async kind => {
    await enable();
    if (kind === 'text') row().cells[12].textContent = 'Warehouse Gamma';
    if (kind === 'replacement') row().cells[12].replaceWith(row().cells[12].cloneNode(true));
    if (kind === 'source') document.querySelector('[data-nsps-id="columnheader_item_inventorylocation"]')!.setAttribute('data-nsps-id', 'columnheader_item_location');
    await settle(); expect(document.querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('unknown');
    row().cells[8].textContent = '19'; await settle(); expect(document.querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('in-stock');
  });
  it.each(['replace', 'remove then insert'] as const)('invalidates only the selected inventory line on control %s', async operation => {
    row().cells[12].innerHTML = '<input name="inventorylocation" value="Warehouse Alpha">';
    const next = row().cloneNode(true) as HTMLTableRowElement; next.id = 'item_row_2'; row().parentElement!.append(next);
    await enable();
    const replacement = document.createElement('input'); replacement.name = 'inventorylocation'; replacement.value = 'Warehouse Delta';
    if (operation === 'replace') row().cells[12].firstElementChild!.replaceWith(replacement);
    else { row().cells[12].firstElementChild!.remove(); row().cells[12].append(replacement); }
    await settle();
    expect(row().querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('unknown');
    expect(next.querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('in-stock');
  });
  it('closes open details when the selected inventory link identity changes with the same label', async () => {
    row().cells[12].innerHTML = '<a href="/app/common/otherlists/locationtype.nl?id=101">Warehouse Alpha</a>';
    await enable(); trigger()!.click(); row().cells[12].querySelector('a')!.setAttribute('href', '/app/common/otherlists/locationtype.nl?id=102');
    await settle(); expect(detail()).toBeUndefined();
    expect(row().querySelector<HTMLElement>('.nsp-so-stock-hud')?.dataset.stockStatus).toBe('unknown');
  });
});

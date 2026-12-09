// @vitest-environment happy-dom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
const transport = vi.hoisted(() => vi.fn());
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: transport }));
import { renderStockHudElement, removeStockHud } from '../src/modules/sales-order-quick-stock-hud/presentation';
import { evaluateStockHud } from '../src/modules/sales-order-quick-stock-hud/stock-calculator';
import { attachStockLensTriggers, cleanupStockLensHover } from '../src/modules/stock-lens-hover/module.entry';
import { readNativeInventoryId, savedInventoryTransaction } from '../src/core/inventory/native-identity';
import { parseItemStockFromRow } from '../src/modules/sales-order-quick-stock-hud/row-reader';
import { inventoryFailure, type InventoryReadPayload, type InventorySnapshot } from '../src/core/inventory/contract';
import { INVENTORY_TTL_MS } from '../src/core/inventory/service';
import { resetObserverBus, getObserverBusDiagnostics } from '../src/core/observer/observer-bus';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';
import english from '../public/_locales/en/messages.json';
import french from '../public/_locales/fr/messages.json';
import translations from './stock-inventory-locales.json';

const page = 'https://inventory-test.app.netsuite.com/app/accounting/transactions/salesord.nl?id=801';
const context = { accountId: 'INVENTORY_TEST', roleId: '41', userId: '51' };
const huds: HTMLElement[] = [], restoreLabels: Array<() => void> = [];
let rate: number, available: number | null;
let enrich: (snapshot: InventorySnapshot) => InventorySnapshot;
beforeAll(() => {
  for (const [key, en, fr] of translations) for (const [catalogue, value] of [[english, en], [french, fr]] as const) {
    const labels = catalogue as Record<string, { message: string }>, original = labels[key]; labels[key] = { message: value };
    restoreLabels.push(() => { if (original) labels[key] = original; else delete labels[key]; });
  }
});
afterAll(() => restoreLabels.forEach(restore => restore()));
function snapshot(payload: InventoryReadPayload): InventorySnapshot {
  return enrich({ status: 'complete', contentUrl: payload.contentUrl, itemId: payload.itemId, context, source: 'AggregateItemLocation', basis: 'base',
    observedAt: new Date().toISOString(), itemName: 'Synthetic item', itemType: 'InvtPart', partialReason: null,
    rows: [{ locationId: '902', locationName: 'Second warehouse', available: 0, onHand: 74, committed: 0, onOrder: null, inTransit: null, backOrdered: null },
      { locationId: '901', locationName: 'Current warehouse', available, onHand: 1480, committed: 0, onOrder: null, inTransit: null, backOrdered: null }],
    units: { state: 'known', unitTypeId: '601', stockUnitId: '611', saleUnitId: '612', purchaseUnitId: '611', stockName: 'Stock length', stockAbbreviation: 'SL', stockRate: rate, baseName: 'Base length' },
    location: { status: payload.transaction ? 'resolved' : 'not-requested', locationId: payload.transaction ? '901' : null, transaction: payload.transaction ?? null } });
}
beforeEach(() => {
  (window as unknown as HappyWindow).happyDOM.setURL(page); document.body.replaceChildren(); setTestLocale('en'); rate = 74; available = 740;
  enrich = value => value;
  vi.useFakeTimers(); transport.mockReset(); transport.mockImplementation(async (command, payload) => ({ ok: true, data: command === 'stockInventoryContext'
    ? { status: 'ready', context, contentUrl: payload.contentUrl } : snapshot(payload) }));
});
afterEach(() => {
  huds.splice(0).forEach(removeStockHud); cleanupStockLensHover(document); document.body.replaceChildren();
  disposeLocaleRuntime(); resetObserverBus(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});
const settle = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
const reads = () => transport.mock.calls.filter(call => call[0] === 'stockInventoryRead').length;
const detail = () => document.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')?.shadowRoot;
function makeHud(locationId: string | null = '901', itemId = '701') {
  const hud = renderStockHudElement(document, evaluateStockHud({ itemId, itemText: 'Synthetic item', locationId: locationId ?? undefined, quantityRequested: 3,
    quantityAvailable: 37, quantityCommitted: 1, provenance: { source: 'netsuite-dom', state: 'estimated', asOf: new Date().toISOString() } }));
  huds.push(hud); document.body.append(hud); return hud;
}
const open = (hud: HTMLElement) => hud.shadowRoot!.querySelector<HTMLButtonElement>('[data-stock-trigger]')!.click();
describe('shared server stock in the real HUD and Lens surfaces', () => {
  it('loads only on explicit opening and keeps server/page quantities and units separate', async () => {
    const hud = makeHud(); document.body.append(document.createElement('span')); expect(transport).not.toHaveBeenCalled(); open(hud);
    expect(detail()?.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('loading'); await settle();
    expect(reads()).toBe(1); expect(detail()?.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe('10');
    expect(detail()?.querySelector('[data-stock-detail-field="available"] dd')?.textContent).toBe('37');
    expect(detail()?.querySelector('[data-stock-detail-field="committed"] dd')?.textContent).toBe('1');
    expect(hud.shadowRoot?.querySelector('[data-stock-label]')?.textContent).toBe('Page avail');
    expect(detail()?.querySelector('[data-inventory-conversion]')?.textContent).toBe('1 Stock length = 74 Base length');
    expect(detail()?.querySelector('tbody tr')?.getAttribute('data-inventory-location-id')).toBe('901');
    expect(detail()?.querySelectorAll('thead th[scope="col"]')).toHaveLength(7); expect(detail()?.querySelector('caption')?.textContent).toContain('Stock units');
    const units = detail()!.querySelector<HTMLSelectElement>('[data-inventory-units]')!; units.value = 'base'; units.dispatchEvent(new Event('change'));
    expect(detail()?.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe('740'); expect(reads()).toBe(1);
  });
  it('leaves ambiguous locations unselected until the user selects a real returned location', async () => {
    open(makeHud(null)); await settle(); const select = detail()!.querySelector<HTMLSelectElement>('[data-inventory-location]')!;
    expect(select.value).toBe(''); expect(detail()?.querySelector('dl [data-inventory-metric]')).toBeNull();
    select.value = '902'; select.dispatchEvent(new Event('change'));
    expect(detail()?.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe('0');
    expect(detail()?.querySelector('tbody td[data-inventory-metric="onOrder"]')?.textContent).toBe('Not reported');
  });
  it('preserves owning-card scroll across a local unit render even when rebuilding content clamps it', async () => {
    open(makeHud()); await settle(); const root = detail()!;
    const card = root.querySelector<HTMLElement>('.nsp-stock-details')!;
    const body = root.querySelector<HTMLElement>('.nsp-inventory__body')!;
    const units = root.querySelector<HTMLSelectElement>('[data-inventory-units]')!;
    const replace = body.replaceChildren.bind(body);
    vi.spyOn(body, 'replaceChildren').mockImplementation((...nodes) => { replace(...nodes); card.scrollTop = 0; });
    units.focus(); card.scrollTop = 44; const beforeReads = reads();
    units.value = 'base'; units.dispatchEvent(new Event('change'));
    expect(card.scrollTop).toBe(44); expect(root.activeElement).toBe(units);
    expect(root.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe('740');
    expect(reads()).toBe(beforeReads);
  });
  it('retains the timestamp and visible reading after three minutes, without polling, until manual refresh', async () => {
    expect(INVENTORY_TTL_MS).toBe(180000);
    open(makeHud()); await settle(); const before = detail()?.querySelector('[data-inventory-observed-at]')?.textContent;
    expect(before).toContain('Server read');
    await vi.advanceTimersByTimeAsync(35000);
    expect(detail()?.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('complete');
    await vi.advanceTimersByTimeAsync(INVENTORY_TTL_MS - 35000 + 1);
    expect(detail()?.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('stale');
    expect(detail()?.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe('10');
    expect(detail()?.querySelector('[data-inventory-observed-at]')?.textContent).toBe(before); expect(reads()).toBe(1);
    detail()!.querySelector<HTMLButtonElement>('[data-inventory-refresh]')!.click(); await settle(); expect(reads()).toBe(2);
    detail()!.querySelector<HTMLButtonElement>('.nsp-stock-details__close')!.click(); expect(vi.getTimerCount()).toBe(0);
  });
  it('reuses fresh inventory on reopen only after context validation', async () => {
    const hud = makeHud(); open(hud); await settle(); detail()!.querySelector<HTMLButtonElement>('.nsp-stock-details__close')!.click();
    await vi.advanceTimersByTimeAsync(120000);
    open(hud); await settle(); expect(reads()).toBe(1); expect(transport.mock.calls.filter(call => call[0] === 'stockInventoryContext')).toHaveLength(2);
  });
  it('does not resurrect a closed HUD after a delayed stock response', async () => {
    let finish!: (v: unknown) => void; let sent!: InventoryReadPayload;
    transport.mockImplementation(async (command, payload) => command === 'stockInventoryContext' ? { ok: true, data: { status: 'ready', context, contentUrl: page } }
      : new Promise(resolve => { finish = resolve; sent = payload; }));
    const hud = makeHud(); open(hud); await settle(); detail()!.querySelector<HTMLButtonElement>('.nsp-stock-details__close')!.click();
    finish({ ok: true, data: snapshot(sent) }); await settle(); expect(detail()).toBeUndefined(); expect(vi.getTimerCount()).toBe(0);
  });
  it('totals only fully reported metrics and keeps missing source values distinct from zero', async () => {
    open(makeHud()); await settle(); const select = detail()!.querySelector<HTMLSelectElement>('[data-inventory-location]')!;
    select.value = 'all'; select.dispatchEvent(new Event('change'));
    expect(detail()?.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe('10');
    expect(detail()?.querySelector('tfoot [data-inventory-total="onHand"]')?.textContent).toBe('21');
    expect(detail()?.querySelector('tfoot [data-inventory-total="onOrder"]')?.textContent).toBe('Incomplete');
    expect(detail()?.querySelector('[data-inventory-missing]')?.textContent).toContain('missing values are not zero');
    expect(reads()).toBe(1);
  });
  it.each(['null', 'partial', 'overflow'] as const)('does not present a misleading total for %s', async cause => {
    if (cause === 'null') available = null;
    enrich = value => {
      if (cause === 'partial') { value.status = 'partial'; value.partialReason = 'cap'; }
      if (cause === 'overflow') value.rows.forEach(row => { row.available = Number.MAX_VALUE; });
      return value;
    };
    open(makeHud()); await settle(); const select = detail()!.querySelector<HTMLSelectElement>('[data-inventory-location]')!;
    select.value = 'all'; select.dispatchEvent(new Event('change'));
    expect(detail()?.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe('Incomplete');
    expect(detail()?.querySelector('[data-inventory-metric="available"] .nsp-inventory__coverage')?.textContent).toContain(cause === 'null' ? '1/2' : '2/2');
    expect(detail()?.querySelector('tfoot [data-inventory-total="available"]')?.textContent).toBe('Incomplete');
  });
  it.each(['sales-order', 'purchase-order'] as const)('offers verified units and preserves choices on Refresh for %s', async transactionType => {
    if (transactionType === 'purchase-order') (window as unknown as HappyWindow).happyDOM.setURL(page.replace('salesord.nl', 'purchord.nl'));
    enrich = value => ({ ...value, transactionType, units: { ...value.units!, purchaseUnitId: '613',
      saleState: 'known', saleName: 'Pair', saleAbbreviation: 'pr', saleRate: 2,
      purchaseState: 'known', purchaseName: 'Box', purchaseAbbreviation: 'bx', purchaseRate: 20 } });
    open(makeHud()); await settle(); const units = detail()!.querySelector<HTMLSelectElement>('[data-inventory-units]')!;
    expect(units.value).toBe(transactionType === 'sales-order' ? 'sale' : 'purchase');
    expect(detail()?.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe(transactionType === 'sales-order' ? '370' : '37');
    expect([...units.options].map(option => option.value)).toEqual(['base', 'stock', 'sale', 'purchase']);
    expect(units.selectedOptions[0].textContent).toContain('item default');
    units.value = 'purchase'; units.dispatchEvent(new Event('change'));
    const select = detail()!.querySelector<HTMLSelectElement>('[data-inventory-location]')!; select.value = 'all'; select.dispatchEvent(new Event('change'));
    detail()!.querySelector<HTMLButtonElement>('[data-inventory-refresh]')!.click(); await settle();
    expect(units.value).toBe('purchase'); expect(select.value).toBe('all'); expect(reads()).toBe(2);
    expect(detail()?.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe('37');
  });
  it('falls back to verified stock units when the sales conversion was not reported', async () => {
    enrich = value => ({ ...value, transactionType: 'sales-order', units: { ...value.units!,
      saleState: 'unknown', saleName: null, saleAbbreviation: null, saleRate: null,
      purchaseState: 'unknown', purchaseName: null, purchaseAbbreviation: null, purchaseRate: null } });
    open(makeHud()); await settle(); const units = detail()!.querySelector<HTMLSelectElement>('[data-inventory-units]')!;
    expect(units.value).toBe('stock'); expect([...units.options].map(option => option.value)).toEqual(['base', 'stock']);
  });
  it('widens for an expanded locations table and preserves table focus and scroll on translation', async () => {
    vi.stubGlobal('innerWidth', 1280); open(makeHud()); await settle();
    const surface = detail()!.querySelector<HTMLElement>('[role="dialog"]')!, locations = detail()!.querySelector<HTMLDetailsElement>('[data-inventory-locations]')!;
    expect(surface.style.width).toBe('480px'); locations.open = true; locations.dispatchEvent(new Event('toggle'));
    expect(surface.style.width).toBe('860px');
    const scrollport = detail()!.querySelector<HTMLElement>('.nsp-inventory__table')!; scrollport.scrollLeft = 130; scrollport.scrollTop = 20; scrollport.focus(); setTestLocale('fr');
    expect(detail()!.activeElement).toBe(scrollport); expect(scrollport.scrollLeft).toBe(130); expect(scrollport.scrollTop).toBe(20);
    expect(detail()?.querySelector('tfoot th')?.textContent).toBe('Tous les emplacements affichés');
  });
  it.each(['denied', 'timeout', 'unsupported'] as const)('shows %s as unavailable data rather than zero', async failure => {
    transport.mockImplementation(async (command, payload) => ({ ok: true, data: command === 'stockInventoryContext'
      ? { status: 'ready', context, contentUrl: page } : inventoryFailure(failure, payload, context) }));
    open(makeHud()); await settle(); expect(detail()?.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe(failure);
    expect(detail()?.querySelector('[data-inventory-metric]')).toBeNull(); expect(detail()?.querySelector('[data-stock-detail-field="available"] dd')?.textContent).toBe('37');
  });
  it.each(['en', 'fr'] as const)('keeps a small positive conversion rate exact in %s', async locale => {
    setTestLocale(locale); rate = 0.0001; open(makeHud()); await settle();
    expect(detail()?.querySelector('[data-inventory-conversion]')?.textContent).toContain(locale === 'fr' ? '0,0001' : '0.0001');
    expect(detail()?.querySelector('[data-inventory-title]')?.textContent).toBe(locale === 'fr' ? 'Stock serveur' : 'Server inventory');
  });
  it.each(['underflow', 'overflow', 'null'] as const)('does not fabricate a usable quantity from %s', async kind => {
    available = kind === 'null' ? null : kind === 'underflow' ? Number.MIN_VALUE : Number.MAX_VALUE; rate = kind === 'overflow' ? Number.MIN_VALUE : 2;
    open(makeHud()); await settle(); expect(detail()?.querySelector('dl [data-inventory-metric="available"] dd')?.textContent).toBe(kind === 'null' ? 'Not reported' : 'Unknown');
  });
  it('keeps the selected control focused during actual locale updates at 320px', async () => {
    vi.stubGlobal('innerWidth', 320); open(makeHud()); await settle();
    const select = detail()!.querySelector<HTMLSelectElement>('[data-inventory-location]')!; select.focus(); setTestLocale('fr');
    expect(detail()?.activeElement).toBe(select); expect(detail()?.querySelector<HTMLElement>('[role="dialog"]')?.style.width).toBe('304px');
    expect(detail()?.querySelector('[data-inventory-refresh]')?.textContent).toBe('Actualiser');
  });
  it('shares cached item inventory with Lens outside the HUD cell and yields when a HUD arrives', async () => {
    const hud = makeHud(); open(hud); await settle(); detail()!.querySelector<HTMLButtonElement>('.nsp-stock-details__close')!.click();
    const table = document.createElement('table'); table.innerHTML = '<tbody><tr><td><a href="/app/common/item/item.nl?id=701">Synthetic item</a></td></tr></tbody>'; document.body.append(table);
    const link = table.querySelector('a')!; attachStockLensTriggers(document, { triggerMode: 'hover' }); link.dispatchEvent(new MouseEvent('mouseenter')); await settle();
    expect(reads()).toBe(1); const lens = document.querySelector('#nsp-stock-lens-popover')!;
    expect(lens.shadowRoot?.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('complete');
    const replacement = makeHud(); link.parentElement!.append(replacement); await vi.advanceTimersByTimeAsync(200);
    expect(document.querySelector('#nsp-stock-lens-popover')).toBeNull(); expect(link.getAttribute('href')).toBe('/app/common/item/item.nl?id=701');
    cleanupStockLensHover(document); huds.splice(0).forEach(removeStockHud); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('preserves the user trigger mode, native modified click, and same-cell HUD priority', async () => {
    document.body.innerHTML = '<table><tbody><tr><td><a href="/app/common/item/item.nl?id=701">Synthetic item</a></td></tr></tbody></table>';
    const link = document.querySelector('a')!; attachStockLensTriggers(document, { triggerMode: 'click' });
    link.dispatchEvent(new MouseEvent('mouseenter')); expect(transport).not.toHaveBeenCalled();
    const modified = new MouseEvent('click', { ctrlKey: true, cancelable: true }); link.dispatchEvent(modified); expect(modified.defaultPrevented).toBe(false); expect(transport).not.toHaveBeenCalled();
    const hud = makeHud(); link.parentElement!.append(hud); const click = new MouseEvent('click', { cancelable: true }); link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false); expect(transport).not.toHaveBeenCalled();
  });
  it.each(['link', 'table'] as const)('never retains server figures past retirement/expiry after removing the %s', async removed => {
    document.body.innerHTML = '<table><tbody><tr><td><a href="/app/common/item/item.nl?id=701">Synthetic item</a></td></tr></tbody></table>';
    const link = document.querySelector('a')!; attachStockLensTriggers(document, { triggerMode: 'hover' }); link.dispatchEvent(new MouseEvent('mouseenter')); await settle();
    const panel = document.querySelector('#nsp-stock-lens-popover')!; expect(panel.shadowRoot?.querySelector('[data-inventory-metric]')).not.toBeNull();
    if (removed === 'link') link.replaceWith(document.createElement('span')); else link.closest('table')!.remove();
    await vi.advanceTimersByTimeAsync(INVENTORY_TTL_MS + 1);
    if (removed === 'link') expect(document.querySelector('#nsp-stock-lens-popover')).toBeNull();
    else {
      expect(panel.shadowRoot?.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('context-changed');
      expect(panel.shadowRoot?.querySelector('[data-inventory-metric]')).toBeNull();
    }
    expect(reads()).toBe(1);
  });
  it.each(['hud', 'lens'] as const)('retires %s data if its native ancestor is removed after the cache has expired', async kind => {
    const native = document.createElement('div'); document.body.append(native);
    if (kind === 'hud') { const hud = makeHud(); native.append(hud); open(hud); }
    else {
      native.innerHTML = '<table><tbody><tr><td><a href="/app/common/item/item.nl?id=701">Synthetic item</a></td></tr></tbody></table>';
      attachStockLensTriggers(document, { triggerMode: 'hover' }); native.querySelector('a')!.dispatchEvent(new MouseEvent('mouseenter'));
    }
    await settle(); await vi.advanceTimersByTimeAsync(INVENTORY_TTL_MS + 1);
    const root = kind === 'hud' ? detail()! : document.querySelector('#nsp-stock-lens-popover')!.shadowRoot!;
    expect(root.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('stale');
    expect(root.querySelector('[data-inventory-metric]')).not.toBeNull();
    native.remove(); await vi.advanceTimersByTimeAsync(200);
    expect(root.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('context-changed');
    expect(root.querySelector('[data-inventory-metric]')).toBeNull();
    setTestLocale('fr'); root.querySelector<HTMLButtonElement>('[data-inventory-refresh]')!.click(); await settle();
    expect(root.querySelector('[data-inventory-metric]')).toBeNull(); expect(reads()).toBe(1);
    huds.splice(0).forEach(removeStockHud); cleanupStockLensHover(document);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('refuses an unbounded native ancestry instead of keeping an unobservable card', async () => {
    let parent = document.body;
    for (let depth = 0; depth < 65; depth++) { const next = document.createElement('div'); parent.append(next); parent = next; }
    const hud = makeHud(); parent.append(hud); open(hud); await settle();
    expect(detail()?.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('context-changed');
    expect(transport).not.toHaveBeenCalled();
  });
});

describe('native stock identity and saved location evidence', () => {
  function cell(html: string) { document.body.innerHTML = `<table><tbody><tr><td>${html}</td></tr></tbody></table>`; return document.querySelector('td')!; }
  it('accepts a native same-origin item link or an explicit ID control, never the label', () => {
    expect(readNativeInventoryId(cell('<a href="/app/common/item/invtitem.nl?id=701">Same label</a>'), 'item')).toBe('701');
    expect(readNativeInventoryId(cell('<input type="hidden" name="item" value="702"><span>Same label</span>'), 'item')).toBe('702');
    expect(readNativeInventoryId(cell('701'), 'item')).toBeUndefined();
  });
  it.each([
    '<a href="https://other.app.netsuite.com/app/common/item/item.nl?id=701">Item</a>',
    '<a href="/app/common/item/item.nl?id=701&id=702">Item</a>',
    '<a hidden href="/app/common/item/item.nl?id=701">Item</a>',
    '<span data-nsp-injected="test"><a href="/app/common/item/item.nl?id=701">Item</a></span>',
    '<a href="/app/common/item/item.nl?id=701">Item</a><input type="hidden" name="item" value="702">',
    '<table><tbody><tr><td><a href="/app/common/item/item.nl?id=701">Nested</a></td></tr></tbody></table>',
  ])('rejects unrelated, hidden, owned or conflicting identity: %s', html => expect(readNativeInventoryId(cell(html), 'item')).toBeUndefined());
  it('only requests saved transaction resolution in view mode, using a native stable key when present', () => {
    const td = cell('<input type="hidden" name="lineuniquekey" value="10001">');
    expect(savedInventoryTransaction(document, td.parentElement!)).toEqual({ id: '801', locationField: 'inventorylocation', lineKey: '10001' });
    (window as unknown as HappyWindow).happyDOM.setURL(page + '&e=T'); expect(savedInventoryTransaction(document, td.parentElement!)).toBeUndefined();
  });
  it('does not resolve an explicitly blank inventory location through classification or body', () => {
    document.body.innerHTML = '<table><thead><tr><th>Item</th><th>Quantity</th><th>Available</th><th>Inventory Location</th><th>Location</th></tr></thead><tbody><tr><td><a href="/app/common/item/item.nl?id=701">Item</a></td><td>3</td><td>37</td><td></td><td><a href="/app/common/otherlists/locationtype.nl?id=902">Classification</a></td></tr></tbody></table>';
    const result = parseItemStockFromRow(document.querySelector('tbody tr')!); expect(result?.itemId).toBe('701');
    expect(result?.locationId).toBeUndefined(); expect(result?.inventoryTransaction).toBeUndefined();
  });
  it.each(['line-key', 'location-source'] as const)('rejects an outdated HUD binding after a silent %s change before opening', change => {
    document.body.innerHTML = '<table><thead><tr><th>Item</th><th>Quantity</th><th>Available</th><th>Location</th></tr></thead><tbody><tr><td><a href="/app/common/item/item.nl?id=701">Item</a><input type="hidden" name="lineuniquekey" value="10001"></td><td>3</td><td>37</td><td>Warehouse</td></tr></tbody></table>';
    const row = document.querySelector<HTMLTableRowElement>('tbody tr')!;
    const stock = parseItemStockFromRow(row)!; expect(stock.inventoryTransaction?.lineKey).toBe('10001');
    const hud = renderStockHudElement(document, evaluateStockHud(stock)); huds.push(hud); row.cells[0].append(hud);
    if (change === 'line-key') row.querySelector<HTMLInputElement>('input')!.value = '10002';
    else document.querySelector('thead tr')!.lastElementChild!.textContent = 'Inventory Location';
    open(hud); expect(detail()).toBeUndefined(); expect(transport).not.toHaveBeenCalled();
  });
  it('opens a current HUD binding when only its transaction property order differs', async () => {
    document.body.innerHTML = '<table><thead><tr><th>Item</th><th>Quantity</th><th>Available</th><th>Location</th></tr></thead><tbody><tr><td><a href="/app/common/item/item.nl?id=701">Item</a><input type="hidden" name="lineuniquekey" value="10001"></td><td>3</td><td>37</td><td>Warehouse</td></tr></tbody></table>';
    const row = document.querySelector<HTMLTableRowElement>('tbody tr')!;
    const stock = parseItemStockFromRow(row)!, transaction = stock.inventoryTransaction!;
    stock.inventoryTransaction = { id: transaction.id, lineKey: transaction.lineKey, locationField: transaction.locationField };
    expect(Object.keys(stock.inventoryTransaction)).not.toEqual(Object.keys(transaction));
    const hud = renderStockHudElement(document, evaluateStockHud(stock)); huds.push(hud); row.cells[0].append(hud);
    open(hud); await settle();
    expect(detail()?.querySelector('[data-inventory-state]')?.getAttribute('data-inventory-state')).toBe('complete');
    expect(reads()).toBe(1);
  });
});

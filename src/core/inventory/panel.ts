import { createRedwoodButton } from '../ui-kit/redwood-primitives';
import { formatDate, formatNumber, subscribeToLocale, t } from '../../ui/i18n';
import { INVENTORY_METRICS, type InventoryMetric, type InventorySnapshot, type InventoryTransaction } from './contract';
import { INVENTORY_TTL_MS, inventoryFresh, type InventorySession } from './service';
import { Z_INDEX } from '../ui-kit/z-index';
import { inventoryDisplayUnits, inventoryLocationTotals, preferredInventoryUnit, type InventoryUnitBasis } from './display';
import { watchInventoryTarget } from './target-lifetime';

export const inventoryPanelCss = `
  .nsp-inventory { display: grid; grid-template-columns: minmax(0, 1fr); min-inline-size: 0; gap: var(--nsp-rds-space-sm); font: var(--nsp-rds-type-body); margin-block: var(--nsp-rds-space-sm); }
  .nsp-inventory h3, .nsp-inventory p, .nsp-inventory dl, .nsp-inventory dd { margin: 0; }
  .nsp-inventory__header { display: flex; align-items: center; gap: var(--nsp-rds-space-sm); justify-content: space-between; }
  .nsp-inventory h3 { font: var(--nsp-rds-type-body-strong); }
  .nsp-inventory__status, .nsp-inventory__metadata { color: var(--nsp-rds-text-secondary); }
  .nsp-inventory__metadata { font: var(--nsp-rds-type-caption); }
  .nsp-inventory__body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--nsp-rds-space-sm); min-inline-size: 0; }
  /* Let the grid item shrink around its own table scrollport when details opens. */
  .nsp-inventory__body > details { min-inline-size: 0; }
  .nsp-inventory__field { display: grid; gap: var(--nsp-rds-space-xs); min-inline-size: 0; }
  .nsp-inventory__field select { box-sizing: border-box; inline-size: 100%; max-inline-size: 100%; min-inline-size: 0; color: var(--nsp-rds-text-primary); background: var(--nsp-rds-field-surface); border: 1px solid var(--nsp-rds-field-border); border-radius: var(--nsp-rds-radius-sm); padding: var(--nsp-rds-space-xs); font: var(--nsp-rds-type-body); }
  .nsp-inventory__field select:focus-visible, .nsp-inventory__table:focus-visible, .nsp-inventory summary:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
  .nsp-inventory__quantities { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--nsp-rds-space-xs); }
  .nsp-inventory__quantities > div { padding: var(--nsp-rds-space-sm); min-inline-size: 0; background: var(--nsp-rds-surface-subtle); border-radius: var(--nsp-rds-radius-sm); overflow-wrap: anywhere; }
  .nsp-inventory__quantities > div:first-child { grid-column: 1 / -1; display: flex; justify-content: space-between; gap: var(--nsp-rds-space-sm); align-items: center; background: var(--nsp-rds-surface-info); }
  .nsp-inventory__quantities dt { color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); }
  .nsp-inventory__quantities dd { font: var(--nsp-rds-type-section-title); font-variant-numeric: tabular-nums; }
  .nsp-inventory__quantities > div:first-child dd { color: var(--nsp-rds-text-info); font: var(--nsp-rds-type-page-title); }
  .nsp-inventory__table { max-inline-size: 100%; max-block-size: 40vh; overflow: auto; isolation: isolate; }
  .nsp-inventory table { border-collapse: separate; border-spacing: 0; inline-size: 100%; font: var(--nsp-rds-type-caption); }
  .nsp-inventory th, .nsp-inventory td { border-block-end: 1px solid var(--nsp-rds-border-divider); padding: var(--nsp-rds-space-xs) var(--nsp-rds-space-sm); text-align: end; white-space: nowrap; }
  .nsp-inventory th:first-child { position: sticky; inset-inline-start: 0; z-index: ${Z_INDEX.sticky}; background: var(--nsp-rds-surface-base); border-inline-end: 1px solid var(--nsp-rds-border-divider); text-align: start; white-space: normal; min-inline-size: 116px; max-inline-size: 180px; overflow-wrap: anywhere; }
  .nsp-inventory thead th { background: var(--nsp-rds-surface-subtle); }
  .nsp-inventory thead th:first-child, .nsp-inventory tfoot th, .nsp-inventory tfoot td { background: var(--nsp-rds-surface-subtle); }
  .nsp-inventory__coverage { display: block; color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); }
  .nsp-inventory caption { text-align: start; padding-block: var(--nsp-rds-space-xs); color: var(--nsp-rds-text-secondary); }
  .nsp-inventory summary { cursor: pointer; font: var(--nsp-rds-type-body-strong); }
`;
const labels: Record<InventoryMetric, [string, string]> = {
  available: ['stockLensAvailable', 'Available'], onHand: ['stockLensOnHand', 'On Hand'], committed: ['stockLensCommitted', 'Committed'],
  onOrder: ['stockLensOnOrder', 'On Order'], inTransit: ['stockInventoryInTransit', 'In transit'], backOrdered: ['stockInventoryBackOrdered', 'Back ordered'],
};
const statusLabels: Record<string, [string, string]> = {
  loading: ['stockInventoryLoading', 'Reading server inventory…'], stale: ['stockInventoryStale', 'Last reading retained. Refresh for current inventory.'],
  unavailable: ['stockInventoryUnavailable', 'Server inventory is unavailable in this page context.'],
  denied: ['stockInventoryDenied', 'Access to server inventory was denied for this role.'], unsupported: ['stockInventoryUnsupported', 'This inventory source is not supported in this context.'],
  timeout: ['stockInventoryTimeout', 'The inventory reading timed out.'], 'context-changed': ['stockInventoryContextChanged', 'The page or session changed. Open the stock details again.'],
  empty: ['stockInventoryEmpty', 'No inventory rows were returned for this item. Missing locations are unknown, not zero.'],
  partial: ['stockInventoryPartial', 'Partial inventory reading. Some locations or values could not be included.'],
  identity: ['stockInventoryIdentityMissing', 'A verified native item identity is required to read server inventory.'],
};
export function createInventoryPanel(doc: Document, session: InventorySession, options: {
  itemId?: string; transaction?: InventoryTransaction; locationId?: string; target?: HTMLElement; scrollContainer?: HTMLElement;
  current: () => boolean; onChange?: () => void; showLocations?: boolean;
}) {
  const element = doc.createElement('section'); element.className = 'nsp-inventory'; element.dataset.inventoryState = 'idle';
  const header = doc.createElement('div'); header.className = 'nsp-inventory__header';
  const heading = doc.createElement('h3'); heading.dataset.inventoryTitle = '';
  const refresh = createRedwoodButton(doc, { label: '', icon: 'refresh', variant: 'ghost' }); refresh.dataset.inventoryRefresh = '';
  const status = doc.createElement('p'); status.className = 'nsp-inventory__status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  const body = doc.createElement('div'); body.className = 'nsp-inventory__body';
  const locationLabel = doc.createElement('label'); locationLabel.className = 'nsp-inventory__field';
  const locationText = doc.createElement('span'); const locationSelect = doc.createElement('select'); locationSelect.dataset.inventoryLocation = ''; locationLabel.append(locationText, locationSelect);
  const unitLabel = doc.createElement('label'); unitLabel.className = 'nsp-inventory__field';
  const unitText = doc.createElement('span'); const unitSelect = doc.createElement('select'); unitSelect.dataset.inventoryUnits = ''; unitLabel.append(unitText, unitSelect);
  const conversion = doc.createElement('p'); conversion.className = 'nsp-inventory__metadata'; conversion.dataset.inventoryConversion = '';
  const quantities = doc.createElement('dl'); quantities.className = 'nsp-inventory__quantities';
  const locations = doc.createElement('details'); locations.dataset.inventoryLocations = '';
  const summary = doc.createElement('summary'); const tableWrap = doc.createElement('div'); tableWrap.className = 'nsp-inventory__table'; tableWrap.tabIndex = 0;
  locations.append(summary, tableWrap);
  const metadata = doc.createElement('p'); metadata.className = 'nsp-inventory__metadata'; metadata.dataset.inventoryObservedAt = '';
  const scope = doc.createElement('p'); scope.className = 'nsp-inventory__metadata'; scope.dataset.inventoryScope = '';
  const missing = doc.createElement('p'); missing.className = 'nsp-inventory__metadata'; missing.dataset.inventoryMissing = '';
  header.append(heading, refresh); element.append(header, status, body, metadata, scope);
  let snapshot: InventorySnapshot | undefined, selected = '', basis: InventoryUnitBasis = 'base', state = 'idle', disposed = false, generation = 0;
  let abort: AbortController | undefined, expiry: ReturnType<typeof setTimeout> | undefined;
  let targetValid = true;
  const current = () => !disposed && targetValid && options.current();
  const clearExpiry = () => { if (expiry !== undefined) clearTimeout(expiry); expiry = undefined; };
  const label = (metric: InventoryMetric) => t(...labels[metric]);
  function render() {
    if (disposed) return;
    // Capture our owning card before replacing content can clamp or anchor its scroll.
    const ownerScrollTop = options.scrollContainer?.scrollTop;
    if (!current()) { abort?.abort(); clearExpiry(); snapshot = undefined; state = 'context-changed'; }
    let focused: Element | null | undefined;
    try { focused = (element.getRootNode() as Document | ShadowRoot).activeElement; } catch { /* Detached realms may not expose focus. */ }
    const restoreFieldFocus = focused === locationSelect || focused === unitSelect || focused === tableWrap;
    element.dataset.inventoryState = state; element.setAttribute('aria-busy', String(state === 'loading'));
    heading.textContent = t('stockInventoryTitle', 'Server inventory'); refresh.textContent = '';
    const replacement = createRedwoodButton(doc, { label: t('stockInventoryRefresh', 'Refresh'), icon: 'refresh', variant: 'ghost' });
    refresh.replaceChildren(...replacement.childNodes); refresh.setAttribute('aria-label', t('stockInventoryRefresh', 'Refresh'));
    refresh.disabled = state === 'loading' || !options.itemId || state === 'context-changed';
    status.textContent = statusLabels[state] ? t(...statusLabels[state]) : ''; status.hidden = !status.textContent;
    scope.textContent = t('stockInventoryScope', 'Locations for this item accessible to your role. Availability is not a delivery promise.');
    const scrollLeft = tableWrap.scrollLeft, scrollTop = tableWrap.scrollTop;
    metadata.textContent = ''; body.replaceChildren();
    if (!snapshot || !['complete', 'empty', 'partial', 'stale'].includes(state)) {
      if (restoreFieldFocus && !refresh.disabled) refresh.focus({ preventScroll: true });
      return;
    }
    metadata.textContent = t('stockInventoryReadAt', 'Server read') + ': ' + formatDate(snapshot.observedAt!, { dateStyle: 'short', timeStyle: 'medium' });
    if (!snapshot.rows.length) return;
    const units = inventoryDisplayUnits(snapshot);
    const chosenUnit = units.find(unit => unit.basis === basis) ?? units[0]; basis = chosenUnit.basis;
    const unitLabels: Record<InventoryUnitBasis, [string, string]> = { base: ['stockInventoryBaseUnits', 'Base units'], stock: ['stockInventoryStockUnits', 'Stock units'], sale: ['stockInventorySaleUnits', 'Sales units (item default)'], purchase: ['stockInventoryPurchaseUnits', 'Purchase units (item default)'] };
    unitText.textContent = t('stockInventoryUnits', 'Quantity units');
    unitSelect.replaceChildren();
    for (const unit of units) {
      const option = doc.createElement('option'); option.value = unit.basis;
      option.textContent = t(...unitLabels[unit.basis]) + (unit.name ? ' · ' + unit.name : '');
      unitSelect.append(option);
    }
    unitSelect.value = basis;
    conversion.textContent = basis !== 'base' ? `1 ${chosenUnit.name} = ${formatNumber(chosenUnit.rate, { maximumSignificantDigits: 21 })} ${snapshot.units?.baseName ?? t('stockInventoryBaseUnits', 'Base units')}`
      : t('stockInventoryBaseExplanation', 'Source quantities in base units. Only verified conversions are offered.');
    locationText.textContent = t('stockLensLocation', 'Location'); locationSelect.replaceChildren();
    const choose = doc.createElement('option'); choose.value = ''; choose.textContent = t('stockInventoryChooseLocation', 'Choose a location'); locationSelect.append(choose);
    const all = doc.createElement('option'); all.value = 'all'; all.textContent = t('stockInventoryAllLocations', 'All locations shown') + ` (${snapshot.rows.length})`; locationSelect.append(all);
    const ordered = [...snapshot.rows].sort((a, b) => a.locationId === selected ? -1 : b.locationId === selected ? 1 : 0);
    for (const row of ordered) { const option = doc.createElement('option'); option.value = row.locationId; option.textContent = row.locationName || row.locationId; locationSelect.append(option); }
    locationSelect.value = selected;
    const number = (value: number | null, total = false) => {
      if (value === null) return total ? t('stockInventoryIncompleteTotal', 'Incomplete') : t('stockInventoryNotReported', 'Not reported');
      const result = value / chosenUnit.rate;
      return result === null || !Number.isFinite(result) || (result === 0 && value !== 0)
        ? t('observedValueUnknown', 'Unknown') : formatNumber(result, { maximumSignificantDigits: 21 });
    };
    const totals = inventoryLocationTotals(snapshot), isTotal = selected === 'all';
    quantities.replaceChildren(); const chosen = isTotal ? Object.fromEntries(INVENTORY_METRICS.map(metric => [metric, totals[metric].value])) : snapshot.rows.find(row => row.locationId === selected);
    if (chosen) for (const metric of ['available', 'onHand', 'committed'] as const) {
      const field = doc.createElement('div'); field.dataset.inventoryMetric = metric;
      const dt = doc.createElement('dt'); dt.textContent = label(metric); const dd = doc.createElement('dd'); dd.textContent = number(chosen[metric], isTotal); field.append(dt, dd);
      if (isTotal && totals[metric].value === null) { const coverage = doc.createElement('span'); coverage.className = 'nsp-inventory__coverage'; coverage.textContent = `${totals[metric].reported}/${snapshot.rows.length} · ${t('stockInventoryLocationsReported', 'locations reporting a value')}`; field.append(coverage); }
      quantities.append(field);
    }
    const table = doc.createElement('table'); const caption = doc.createElement('caption'); caption.textContent = unitSelect.selectedOptions[0]?.textContent ?? '';
    const head = doc.createElement('thead'); const titles = doc.createElement('tr');
    for (const title of [t('stockLensLocation', 'Location'), ...INVENTORY_METRICS.map(label)]) { const th = doc.createElement('th'); th.scope = 'col'; th.textContent = title; titles.append(th); }
    head.append(titles); const tbody = doc.createElement('tbody');
    for (const row of ordered) {
      const tr = doc.createElement('tr'); tr.dataset.inventoryLocationId = row.locationId;
      const th = doc.createElement('th'); th.scope = 'row'; th.textContent = row.locationName || row.locationId; tr.append(th);
      for (const metric of INVENTORY_METRICS) { const td = doc.createElement('td'); td.dataset.inventoryMetric = metric; td.textContent = number(row[metric]); tr.append(td); }
      tbody.append(tr);
    }
    const foot = doc.createElement('tfoot'); const totalRow = doc.createElement('tr'); const totalHeading = doc.createElement('th'); totalHeading.scope = 'row'; totalHeading.textContent = t('stockInventoryAllLocations', 'All locations shown'); totalRow.append(totalHeading);
    for (const metric of INVENTORY_METRICS) { const td = doc.createElement('td'); td.dataset.inventoryTotal = metric; td.textContent = number(totals[metric].value, true); totalRow.append(td); }
    foot.append(totalRow); table.append(caption, head, tbody, foot); tableWrap.replaceChildren(table); tableWrap.setAttribute('aria-label', t('stockLensLocations', 'Stock by location'));
    summary.textContent = `${t('stockLensLocations', 'Stock by location')} (${snapshot.rows.length})`;
    missing.textContent = t('stockInventoryMissingExplanation', 'Not reported means NetSuite returned no value. Totals require a value from every location shown; missing values are not zero.')
      + (snapshot.status === 'partial' ? ' ' + t(...statusLabels.partial) : '');
    body.append(locationLabel, unitLabel, conversion, quantities); if (options.showLocations !== false) body.append(locations);
    body.append(missing);
    tableWrap.scrollLeft = scrollLeft; tableWrap.scrollTop = scrollTop;
    if (restoreFieldFocus) (focused as HTMLElement).focus({ preventScroll: true });
    options.onChange?.();
    if (options.scrollContainer && ownerScrollTop !== undefined) options.scrollContainer.scrollTop = ownerScrollTop;
  }
  async function load(refreshCache = false) {
    if (!current()) { render(); return; }
    abort?.abort(); abort = new AbortController(); clearExpiry(); const thisGeneration = ++generation;
    snapshot = undefined; state = options.itemId ? 'loading' : 'identity'; render(); options.onChange?.();
    if (!options.itemId) return;
    try {
      const result = await session.read({ itemId: options.itemId, transaction: options.transaction, refresh: refreshCache, signal: abort.signal, current });
      if (!current() || thisGeneration !== generation) return;
      snapshot = result; state = result.status;
      if (result.observedAt && !inventoryFresh(result)) state = 'stale';
      const auto = options.locationId ?? result.location.locationId;
      selected = refreshCache && (selected === 'all' || result.rows.some(row => row.locationId === selected)) ? selected
        : auto && result.rows.some(row => row.locationId === auto) ? auto : '';
      basis = refreshCache && inventoryDisplayUnits(result).some(unit => unit.basis === basis) ? basis : preferredInventoryUnit(result); render(); options.onChange?.();
      if (inventoryFresh(result)) expiry = setTimeout(() => {
        expiry = undefined; if (disposed || thisGeneration !== generation) return;
        state = current() ? 'stale' : 'context-changed'; if (state === 'context-changed') snapshot = undefined;
        render(); if (current()) options.onChange?.();
      }, Math.max(1, Date.parse(result.observedAt!) + INVENTORY_TTL_MS - Date.now()));
    } catch { if (current() && thisGeneration === generation) { state = 'unavailable'; render(); options.onChange?.(); } }
  }
  refresh.addEventListener('click', () => { void load(true); });
  locationSelect.addEventListener('change', () => { selected = locationSelect.value; render(); locationSelect.focus({ preventScroll: true }); });
  unitSelect.addEventListener('change', () => { basis = snapshot ? inventoryDisplayUnits(snapshot).find(unit => unit.basis === unitSelect.value)?.basis ?? 'base' : 'base'; render(); unitSelect.focus({ preventScroll: true }); });
  locations.addEventListener('toggle', () => { if (current()) options.onChange?.(); });
  const watch = options.target ? watchInventoryTarget(options.target, () => {
    targetValid = false; generation++; abort?.abort(); clearExpiry(); snapshot = undefined; state = 'context-changed'; render();
  }) : undefined;
  targetValid = watch?.valid ?? true;
  const unsubscribe = subscribeToLocale(render); render();
  return { element, load, destroy() { disposed = true; generation++; abort?.abort(); clearExpiry(); unsubscribe(); watch?.stop(); } };
}

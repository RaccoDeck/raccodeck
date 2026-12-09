import type { SemanticBadgeTone } from '../../core/ui-kit/semantic-badge';
import { formatDate, formatNumber, t } from '../../ui/i18n';
import type { EvaluatedStockHud, StockUnknownReason } from './stock-calculator';

/** Presentation snapshot: no stale quantities or translated-text parsing. */
export interface StockHudDetailModel {
  readonly itemId: string;
  readonly locationId?: string;
  readonly inventoryTransaction?: EvaluatedStockHud['inventoryTransaction'];
  readonly itemText: string;
  readonly tone: SemanticBadgeTone;
  readonly reason?: StockUnknownReason;
  readonly available?: number;
  readonly requested?: number;
  readonly committed?: number;
  readonly onHand?: number;
  readonly location?: string;
  readonly locationSource?: EvaluatedStockHud['locationSource'];
  readonly units?: string;
  readonly observedAt?: string;
}

export function createStockHudDetailModel(stock: EvaluatedStockHud): StockHudDetailModel {
  const stale = stock.provenance?.state === 'stale' || stock.provenance?.state === 'unknown';
  const quantity = (value?: number) => !stale && value !== undefined && Number.isFinite(value) ? value : undefined;
  return {
    itemId: stock.itemId, locationId: stock.locationId, inventoryTransaction: stock.inventoryTransaction,
    itemText: stock.itemText,
    tone: stock.status === 'out-of-stock' ? 'danger' : stock.status === 'limited-stock' ? 'warning' : stock.status === 'in-stock' ? 'info' : 'neutral',
    reason: stock.status === 'unknown' ? stock.unknownReason ?? 'unverified' : undefined,
    available: quantity(stock.quantityAvailable), requested: quantity(stock.quantityRequested),
    committed: quantity(stock.quantityCommitted), onHand: quantity(stock.quantityOnHand),
    location: stock.locationText, locationSource: stock.locationSource, units: stock.unitsText,
    observedAt: stock.provenance?.asOf && Number.isFinite(Date.parse(stock.provenance.asOf)) ? stock.provenance.asOf : undefined,
  };
}

function reasonLabel(reason: StockUnknownReason): string {
  switch (reason) {
    case 'availability-missing': return t('quickStockMissingAvailability', 'No visible available quantity on this line.');
    case 'availability-invalid': return t('quickStockInvalidAvailability', 'The available quantity cannot be read unambiguously in the page language.');
    case 'request-invalid': return t('quickStockInvalidRequest', 'The requested quantity is missing or cannot be read unambiguously.');
    case 'ambiguous-columns': return t('quickStockAmbiguousColumns', 'The line has ambiguous quantity columns.');
    case 'context-changed': return t('quickStockContextChanged', 'Item, location or units changed. Waiting for a new visible availability observation.');
    case 'stale': return t('quickStockStale', 'This observation is stale. Current availability is unknown.');
    default: return t('quickStockUnverified', 'Current availability cannot be established from this line.');
  }
}

export const stockDetailCardCss = `
  .nsp-stock-details__text { display: grid; gap: var(--nsp-rds-space-sm); margin-block-start: var(--nsp-rds-space-sm); font: var(--nsp-rds-type-body); }
  .nsp-stock-details__text dl, .nsp-stock-details__text dd, .nsp-stock-details__text p { margin: 0; }
  .nsp-stock-details__text dt { color: var(--nsp-rds-text-secondary); }
  .nsp-stock-details__text dt, .nsp-stock-details__text dd { min-inline-size: 0; overflow-wrap: anywhere; }
  .nsp-stock-details__quantities { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--nsp-rds-space-sm); }
  .nsp-stock-details__metric { min-inline-size: 0; padding: var(--nsp-rds-space-sm); border-radius: var(--nsp-rds-radius-sm); background: var(--nsp-rds-surface-subtle); }
  .nsp-stock-details__metric dt { font: var(--nsp-rds-type-caption); }
  .nsp-stock-details__metric dd { font: var(--nsp-rds-type-section-title); font-variant-numeric: tabular-nums; }
  .nsp-stock-details__available { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: var(--nsp-rds-space-sm); }
  .nsp-stock-details__available dd { font: var(--nsp-rds-type-page-title); text-align: end; }
  .nsp-stock-details__available[data-stock-detail-tone="info"] { background: var(--nsp-rds-surface-info); color: var(--nsp-rds-text-info); }
  .nsp-stock-details__available[data-stock-detail-tone="warning"] { background: var(--nsp-rds-surface-warning); color: var(--nsp-rds-text-warning); }
  .nsp-stock-details__available[data-stock-detail-tone="danger"] { background: var(--nsp-rds-surface-danger); color: var(--nsp-rds-text-danger); }
  .nsp-stock-details__text dd[data-stock-detail-missing] { color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-body); }
  .nsp-stock-details__context { display: grid; gap: var(--nsp-rds-space-xs); }
  .nsp-stock-details__context > div, .nsp-stock-details__observed > div { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--nsp-rds-space-sm); }
  .nsp-stock-details__context dd, .nsp-stock-details__observed dd { text-align: end; }
  .nsp-stock-details__reason { color: var(--nsp-rds-text-secondary); }
  .nsp-stock-details__footer { display: grid; gap: var(--nsp-rds-space-xs); padding-block-start: var(--nsp-rds-space-sm); border-block-start: 1px solid var(--nsp-rds-border-divider); color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); }
  .nsp-stock-details__footer .nsp-stock-details__observed dd { font: inherit; }
`;

export function createStockHudDetailBody(doc: Document, model: StockHudDetailModel): HTMLDivElement {
  const body = doc.createElement('div'); body.className = 'nsp-stock-details__text';
  const unknown = t('observedValueUnknown', 'Unknown');
  const field = (name: string, label: string, value: string | number | undefined) => {
    const row = doc.createElement('div'); row.dataset.stockDetailField = name;
    const dt = doc.createElement('dt'); dt.textContent = label;
    const dd = doc.createElement('dd');
    const missing = value === undefined || (typeof value === 'string' && !value.trim());
    dd.textContent = missing ? unknown : typeof value === 'number' ? formatNumber(value, { maximumSignificantDigits: 21 }) : value!;
    if (missing) dd.dataset.stockDetailMissing = '';
    row.append(dt, dd); return row;
  };
  const quantities = doc.createElement('dl'); quantities.className = 'nsp-stock-details__quantities';
  const available = field('available', t('quickStockPageAvailable', 'Page avail'), model.available);
  available.className = 'nsp-stock-details__metric nsp-stock-details__available'; available.dataset.stockDetailTone = model.tone;
  const requested = field('requested', t('quickStockRequested', 'Requested'), model.requested);
  const committed = field('committed', t('quickStockCommittedLabel', 'Committed'), model.committed);
  requested.className = committed.className = 'nsp-stock-details__metric';
  quantities.append(available, requested, committed); body.append(quantities);
  if (model.reason) {
    const reason = doc.createElement('p'); reason.className = 'nsp-stock-details__reason'; reason.textContent = reasonLabel(model.reason); body.append(reason);
  }
  const context = doc.createElement('dl'); context.className = 'nsp-stock-details__context';
  context.append(field('onHand', t('quickStockOnHandLabel', 'On Hand'), model.onHand),
    field('location', model.locationSource === 'inventorylocation' ? t('quickStockInventoryLocation', 'Inventory location') : t('quickStockLineLocation', 'Line location'), model.location),
    field('units', t('quickStockLineUnits', 'Line units'), model.units));
  const footer = doc.createElement('footer'); footer.className = 'nsp-stock-details__footer';
  const observed = doc.createElement('dl'); observed.className = 'nsp-stock-details__observed';
  const date = field('observedAt', t('quickStockObservedAt', 'Read from page'), model.observedAt);
  if (model.observedAt) {
    const time = doc.createElement('time'); time.dateTime = model.observedAt;
    time.textContent = formatDate(model.observedAt, { dateStyle: 'short', timeStyle: 'medium' }); date.querySelector('dd')!.replaceChildren(time);
  }
  observed.append(date);
  const scope = doc.createElement('p'); scope.className = 'nsp-stock-details__scope';
  scope.textContent = t('quickStockVisibleOnly', 'Visible line quantities only; server stock, unit conversion and deliverability are not verified.');
  footer.append(observed, scope); body.append(context, footer); return body;
}

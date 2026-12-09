import { isComputedVisible } from '../../core/dom/visible';
import { getNetSuiteColumnIdFromHeader } from '../../core/netsuite/dom-fields';
import { parseObservedNumber } from '../../core/utils/observed-number';
import { readNativeInventoryId, savedInventoryTransaction } from '../../core/inventory/native-identity';
import type { ItemStockAvailability, StockUnknownReason } from './stock-calculator';

export const HUD_CLASS = 'nsp-so-stock-hud';
export const OWNED = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], .nsp-so-stock-hud, .pt-line-number-cell, .pt-line-number-header, [data-nsp-sublist-line-number-cell]';
const HEADER = '.uir-machine-header-row, .uir-machine-headerrow, .uir-list-header-row, .uir-list-headerrow, .listheaderrow, [id$="_headerrow"]';
const normalize = (text: string) => text.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase();
const fields = {
  item: ['item', 'article', 'item name', 'article name'],
  quantity: ['quantity', 'quantite', 'qty', 'quantity ordered', 'quantity requested', 'quantite demandee', 'quantite commandee'],
  quantityavailable: ['quantityavailable', 'available', 'disponible', 'dispo', 'quantity available', 'qty available', 'available quantity', 'available qty', 'quantite disponible'],
  quantityonhand: ['quantityonhand', 'onhand', 'on hand', 'en main', 'quantity on hand', 'qty on hand', 'on hand quantity', 'quantite en stock'],
  quantitycommitted: ['quantitycommitted', 'committed', 'reserve', 'engage', 'committed quantity', 'quantity committed', 'qty committed', 'quantite reservee'],
  inventorylocation: ['inventorylocation', 'inventory location'],
  location: ['location', 'emplacement'],
  units: ['units', 'unit', 'unites', 'unite'],
} as const;
type Field = keyof typeof fields;
type CellRead = { cell?: HTMLTableCellElement; raw: string; ambiguous: boolean; present?: boolean; scalarLocale?: string };

function contextToken(cell?: HTMLElement): string[] {
  if (!cell) return [];
  return [...cell.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLAnchorElement>('input:not([type="hidden"]), select, a[href]')]
    .filter(node => node.closest('table') === cell.closest('table') && isComputedVisible(node, OWNED))
    .map(node => node.tagName === 'A' ? node.getAttribute('href') ?? '' : (node as HTMLInputElement | HTMLSelectElement).value);
}

/** Native visible text only, preserving spaces in localized numbers. */
function readCell(cell: HTMLElement): Omit<CellRead, 'cell'> {
  if (!isComputedVisible(cell, OWNED)) return { raw: '', ambiguous: false };
  const controls = [...cell.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')]
    .filter(el => el.closest('table') === cell.closest('table') && !el.matches('input[type="hidden"], input[type="button"], input[type="checkbox"], input[type="radio"], input[type="submit"]') && isComputedVisible(el, OWNED));
  if (controls.length > 1) return { raw: '', ambiguous: true };
  if (controls.length === 1) {
    const control = controls[0];
    const raw = control.tagName === 'SELECT'
      ? [...(control as HTMLSelectElement).selectedOptions].map(option => option.textContent ?? '').join(' ')
      : control.value;
    // HTML number inputs expose a canonical decimal value even in a French page.
    return { raw: raw.trim(), ambiguous: false, scalarLocale: control.matches('input[type="number"]') ? 'en' : undefined };
  }
  const clone = cell.cloneNode(true) as HTMLElement;
  const originals = [...cell.querySelectorAll<HTMLElement>('*')];
  const copies = [...clone.querySelectorAll<HTMLElement>('*')];
  originals.forEach((node, index) => {
    if (node.matches(`${OWNED}, script, style, noscript, template, table, input, select, textarea`) || !isComputedVisible(node, OWNED)) copies[index]?.remove();
  });
  return { raw: (clone.textContent ?? '').trim(), ambiguous: false };
}

function cells(row: HTMLTableRowElement): HTMLTableCellElement[] {
  return [...row.children].filter((cell): cell is HTMLTableCellElement => cell.matches('td, th') && !cell.matches(OWNED));
}

function declaredField(cell: HTMLElement): string | undefined {
  const declared = (cell.getAttribute('data-ns-field') ?? getNetSuiteColumnIdFromHeader(cell)
    ?? cell.id.match(/^item_(item|quantity|quantityavailable|available|quantityonhand|onhand|quantitycommitted|inventorylocation|location|units)_\d+$/i)?.[1])?.toLowerCase();
  // Only this observed native machine-header namespace supplies the sublist prefix.
  // Do not strip item_ from arbitrary/custom metadata or override stronger IDs.
  const machine = cell.getAttribute('data-nsps-id')?.match(/^columnheader_item_([a-z]+)$/i)?.[1]?.toLowerCase();
  return machine && machine in fields && declared === `item_${machine}` ? machine : declared;
}

function matches(cell: HTMLElement, field: Field, labels: boolean): boolean {
  const explicit = declaredField(cell);
  // A custom field whose label happens to be Available is not native availability.
  if (explicit) return (fields[field] as readonly string[]).includes(explicit);
  return labels && (fields[field] as readonly string[]).includes(normalize(readCell(cell).raw));
}

export function isStockDataRow(row: HTMLTableRowElement): boolean {
  return isComputedVisible(row, OWNED) && !row.matches(`${HEADER}, .uir-machine-row-blank, .uir-machine-button-row`)
    && !row.closest('thead, tfoot') && !row.querySelector(':scope > th, :scope > td.uir-new-row')
    && !/(?:^|_)blank(?:_|$)/i.test(row.id) && cells(row).length > 0
    && cells(row).every(cell => cell.colSpan === 1 && cell.rowSpan === 1);
}

export function getStockHeaderRows(table: HTMLTableElement): HTMLTableRowElement[] {
  return [...table.querySelectorAll<HTMLTableRowElement>(`tr:is(${HEADER}), tr:has(> th)`)]
    .filter(candidate => candidate.closest('table') === table);
}

export function resolveStockCell(row: HTMLTableRowElement, field: Field, headerRows?: readonly HTMLTableRowElement[]): CellRead {
  const rowCells = cells(row);
  const explicit = rowCells.filter(cell => matches(cell, field, false));
  if (explicit.length > 1) return { raw: '', ambiguous: true, present: true };
  if (explicit.length === 1) return { cell: explicit[0], ...readCell(explicit[0]), present: true };
  const table = row.closest('table');
  const headers = headerRows ?? (table ? getStockHeaderRows(table) : []);
  // Multiple header bands or spans need a column-grid reader; never guess offsets.
  const present = headers.some(header => cells(header).some(cell => matches(cell, field, true)));
  if (headers.length !== 1) return { raw: '', ambiguous: headers.length > 1, present };
  const headerCells = cells(headers[0]);
  if (headerCells.length !== rowCells.length || headerCells.some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1)) return { raw: '', ambiguous: true, present };
  const columns = headerCells.flatMap((cell, index) => matches(cell, field, true) ? [index] : []);
  if (columns.length !== 1) return { raw: '', ambiguous: columns.length > 1, present };
  const cell = rowCells[columns[0]];
  // A label-based header match cannot override conflicting native cell metadata.
  if (declaredField(cell) && !matches(cell, field, false)) return { raw: '', ambiguous: true, present: true };
  return { cell, ...readCell(cell), present: true };
}

/** An observed inventory-location column owns the context even when empty or ambiguous. */
export function resolveStockLocation(row: HTMLTableRowElement, headers?: readonly HTMLTableRowElement[]) {
  const inventory = resolveStockCell(row, 'inventorylocation', headers);
  if (inventory.present) return { ...inventory, source: 'inventorylocation' as const };
  if (inventory.ambiguous) return { ...inventory, source: undefined };
  const classification = resolveStockCell(row, 'location', headers);
  return { ...classification, source: classification.present ? 'location' as const : undefined };
}

export interface StockRowObservation {
  stock: ItemStockAvailability;
  itemCell: HTMLTableCellElement;
  availableCell?: HTMLTableCellElement;
  availableRaw: string;
  locationCell?: HTMLTableCellElement;
  contextKey: string;
}

export function readStockRow(row: HTMLTableRowElement, headerRows?: readonly HTMLTableRowElement[]): StockRowObservation | null {
  if (!isStockDataRow(row)) return null;
  const table = row.closest('table');
  const headers = headerRows ?? (table ? getStockHeaderRows(table) : []);
  const resolve = (field: Field) => resolveStockCell(row, field, headers);
  const item = resolve('item');
  if (!item.cell || item.ambiguous || !item.raw || /^(?:- None -|- Aucun -|Add|Ajouter)$/i.test(item.raw)) return null;
  const requested = resolve('quantity');
  const available = resolve('quantityavailable');
  const onHand = resolve('quantityonhand');
  const committed = resolve('quantitycommitted');
  const location = resolveStockLocation(row, headers);
  const units = resolve('units');
  const locale = row.closest('[lang]')?.getAttribute('lang') || undefined;
  const number = (value: CellRead) => value.ambiguous ? undefined : parseObservedNumber(value.raw, value.scalarLocale ?? locale);
  const quantityRequested = number(requested);
  const quantityAvailable = number(available);
  let unknownReason: StockUnknownReason | undefined;
  if (requested.ambiguous || available.ambiguous) unknownReason = 'ambiguous-columns';
  else if (!available.cell || !available.raw) unknownReason = 'availability-missing';
  else if (quantityAvailable === undefined) unknownReason = 'availability-invalid';
  else if (quantityRequested === undefined || quantityRequested < 0) unknownReason = 'request-invalid';
  const itemId = readNativeInventoryId(item.cell, 'item') ?? '';
  const locationId = location.cell && !location.ambiguous ? readNativeInventoryId(location.cell, location.source ?? 'inventorylocation') : undefined;
  // A present empty/ambiguous location owns the context; never replace it from the body or a saved line.
  const inventoryTransaction = location.ambiguous || (location.present && !location.raw) ? undefined
    : savedInventoryTransaction(row.ownerDocument, row, location.source ?? 'inventorylocation');
  const stock: ItemStockAvailability = {
    itemId, itemText: item.raw, locationId, inventoryTransaction,
    locationText: location.raw || undefined, locationSource: location.source, unitsText: units.raw || undefined,
    quantityRequested, quantityAvailable, quantityOnHand: number(onHand), quantityCommitted: number(committed),
    unknownReason,
    provenance: { source: 'netsuite-dom', asOf: new Date().toISOString(), state: unknownReason ? 'incomplete' : 'estimated' },
  };
  return {
    stock, itemCell: item.cell, availableCell: available.cell, availableRaw: available.raw, locationCell: location.cell,
    contextKey: JSON.stringify([itemId, locationId, inventoryTransaction, item.raw, location.source, location.raw, units.raw,
      ...[item.cell, location.cell, units.cell].map(contextToken)]),
  };
}

export function parseItemStockFromRow(row: HTMLTableRowElement): ItemStockAvailability | null {
  return readStockRow(row)?.stock ?? null;
}

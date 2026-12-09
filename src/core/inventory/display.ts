import { INVENTORY_METRICS, type InventoryMetric, type InventorySnapshot } from './contract';

export type InventoryUnitBasis = 'base' | 'stock' | 'sale' | 'purchase';
export interface InventoryDisplayUnit { basis: InventoryUnitBasis; name: string | null; rate: number }

/** Only conversions verified by the native reader may change source quantities. */
export function inventoryDisplayUnits(snapshot: InventorySnapshot): InventoryDisplayUnit[] {
  const units = snapshot.units;
  const choices: InventoryDisplayUnit[] = [{ basis: 'base', name: units?.baseName ?? null, rate: 1 }];
  if (!units) return choices;
  for (const [basis, state, name, rate] of [
    ['stock', units.state, units.stockName, units.stockRate],
    ['sale', units.saleState, units.saleName, units.saleRate],
    ['purchase', units.purchaseState, units.purchaseName, units.purchaseRate],
  ] as const) {
    if (state === 'known' && name && typeof rate === 'number' && Number.isFinite(rate) && rate > 0) choices.push({ basis, name, rate });
  }
  return choices;
}

export function preferredInventoryUnit(snapshot: InventorySnapshot): InventoryUnitBasis {
  const choices = inventoryDisplayUnits(snapshot);
  const preferred = snapshot.transactionType === 'sales-order' ? 'sale' : snapshot.transactionType === 'purchase-order' ? 'purchase' : 'stock';
  return choices.some(unit => unit.basis === preferred) ? preferred : choices.some(unit => unit.basis === 'stock') ? 'stock' : 'base';
}

/** Totals cover returned locations, never inaccessible locations or missing values. */
export function inventoryLocationTotals(snapshot: InventorySnapshot): Record<InventoryMetric, { value: number | null; reported: number }> {
  return Object.fromEntries(INVENTORY_METRICS.map(metric => {
    const values = snapshot.rows.map(row => row[metric]).filter((value): value is number => value !== null && Number.isFinite(value));
    const total = values.reduce((sum, value) => sum + value, 0);
    const complete = snapshot.status === 'complete' && snapshot.rows.length > 0 && values.length === snapshot.rows.length && Number.isFinite(total);
    return [metric, { value: complete ? total : null, reported: values.length }];
  })) as Record<InventoryMetric, { value: number | null; reported: number }>;
}

/** Expanded location tables get usable desktop space without overflowing mobile. */
export function inventoryPanelWidth(surface: HTMLElement, viewportWidth: number): number {
  return Math.max(0, Math.min(surface.querySelector('details[data-inventory-locations][open]') ? 860 : 480, viewportWidth - 16));
}

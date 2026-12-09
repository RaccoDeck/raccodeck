import type { ResultProvenance } from '../../core/results/result-provenance';
import type { InventoryTransaction } from '../../core/inventory/contract';

export interface ItemStockAvailability {
  itemId: string;
  itemText: string;
  inventoryTransaction?: InventoryTransaction;
  locationId?: string;
  locationText?: string;
  locationSource?: 'inventorylocation' | 'location';
  unitsText?: string;
  unknownReason?: StockUnknownReason;
  quantityRequested?: number;
  quantityAvailable?: number;
  quantityOnHand?: number;
  quantityCommitted?: number;
  quantityBackordered?: number;
  provenance?: ResultProvenance;
}

export type StockStatus = 'in-stock' | 'limited-stock' | 'out-of-stock' | 'unknown';
export type StockUnknownReason = 'availability-missing' | 'availability-invalid' | 'request-invalid' | 'ambiguous-columns' | 'context-changed' | 'stale' | 'unverified';

export interface EvaluatedStockHud extends ItemStockAvailability {
  status: StockStatus;
  shortfall?: number;
}

export function evaluateStockHud(stock: ItemStockAvailability): EvaluatedStockHud {
  const { quantityRequested: req, quantityAvailable: observedAvailable } = stock;
  const unavailable = stock.provenance?.state === 'stale' || stock.provenance?.state === 'unknown';
  if (req === undefined || observedAvailable === undefined || !Number.isFinite(req) || !Number.isFinite(observedAvailable) || req < 0 || unavailable) {
    return {
      ...stock, status: 'unknown', shortfall: undefined,
      unknownReason: stock.provenance?.state === 'stale' ? stock.unknownReason ?? 'stale' : stock.unknownReason ?? 'unverified',
      provenance: { source: stock.provenance?.source ?? 'provided-values', asOf: stock.provenance?.asOf ?? '', state: unavailable ? stock.provenance!.state : 'incomplete' },
    };
  }
  // Retain signed availability in the result; a negative balance covers no units.
  const avail = Math.max(0, observedAvailable);
  const shortfall = Math.max(0, req - avail);

  let status: StockStatus = 'in-stock';
  if (req > 0 && avail <= 0) {
    status = 'out-of-stock';
  } else if (req > 0 && avail < req) {
    status = 'limited-stock';
  }

  return {
    ...stock,
    status,
    shortfall,
    unknownReason: undefined,
    provenance: { source: stock.provenance?.source ?? 'provided-values', asOf: stock.provenance?.asOf ?? '', state: 'estimated' },
  };
}

export class StockLruCache {
  private cache = new Map<string, { data: ItemStockAvailability; expiresAt: number }>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries = 100, ttlMs = 300000) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  get(key: string): ItemStockAvailability | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    // Refresh MRU order
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.data;
  }

  set(key: string, data: ItemStockAvailability): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { data, expiresAt: Date.now() + this.ttlMs });
  }

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }
}

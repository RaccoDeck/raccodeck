/** Narrow read contract. Quantities are source base units; null is unknown. */
export interface InventoryContext { accountId: string; roleId: string; userId: string }
export interface InventoryTransaction { id: string; lineKey?: string; locationField: 'inventorylocation' | 'location' }
export interface InventoryReadPayload { contentUrl: string; itemId: string; expectedContext: InventoryContext; transaction?: InventoryTransaction }
export type InventoryFailure = 'unavailable' | 'denied' | 'unsupported' | 'timeout' | 'context-changed';
export interface InventoryContextResult { status: 'ready' | InventoryFailure; context: InventoryContext | null; contentUrl: string }
export const INVENTORY_METRICS = ['available', 'onHand', 'committed', 'onOrder', 'inTransit', 'backOrdered'] as const;
export type InventoryMetric = typeof INVENTORY_METRICS[number];
export type InventoryRow = { locationId: string; locationName: string | null } & Record<InventoryMetric, number | null>;
export type InventoryUnitState = 'known' | 'unknown' | 'denied' | 'unsupported';
export type InventoryTransactionType = 'sales-order' | 'purchase-order' | null;
export interface InventoryUnits {
  state: InventoryUnitState;
  unitTypeId: string | null; stockUnitId: string | null; saleUnitId: string | null; purchaseUnitId: string | null;
  stockName: string | null; stockAbbreviation: string | null; stockRate: number | null; baseName: string | null;
  saleState?: InventoryUnitState; saleName?: string | null; saleAbbreviation?: string | null; saleRate?: number | null;
  purchaseState?: InventoryUnitState; purchaseName?: string | null; purchaseAbbreviation?: string | null; purchaseRate?: number | null;
}
export interface InventoryLocationResolution {
  status: 'resolved' | 'ambiguous' | 'unavailable' | 'not-requested'; locationId: string | null;
  transaction: InventoryTransaction | null;
}
export interface InventorySnapshot {
  status: 'complete' | 'empty' | 'partial' | InventoryFailure;
  contentUrl: string; itemId: string; context: InventoryContext | null;
  source: 'AggregateItemLocation'; basis: 'base'; observedAt: string | null;
  itemName: string | null; itemType: string | null; rows: InventoryRow[]; units: InventoryUnits | null;
  partialReason: 'cap' | 'duplicates' | 'invalid-rows' | null;
  location: InventoryLocationResolution;
  transactionType?: InventoryTransactionType;
}
type Obj = Record<string, unknown>;
const object = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const owns = (v: Obj, key: string) => Object.prototype.hasOwnProperty.call(v, key);
const isOneOf = (value: unknown, choices: readonly unknown[]) => choices.includes(value);
const keys = (v: Obj, required: string[], optional: string[] = []) => required.every(k => owns(v, k)) && Object.keys(v).every(k => required.includes(k) || optional.includes(k));
export const inventoryId = (v: unknown): v is string => typeof v === 'string' && /^[1-9]\d{0,19}$/.test(v);
// Session user identity may be signed; record and role identities remain positive.
const inventorySessionUserId = (v: unknown): v is string => typeof v === 'string' && v.trim() === v && /^-?[1-9]\d{0,19}$/.test(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 512 && !/[\u0000-\u001f\u007f]/.test(v);
const namedText = (v: unknown): v is string => text(v) && v.trim().length > 0;
const nullableText = (v: unknown) => v === null || text(v);
const nullableId = (v: unknown) => v === null || inventoryId(v);
const metric = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v));
const positiveRate = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
// Exact membership rejects non-string values as well as unknown strings.
const unitStates: readonly unknown[] = ['known', 'unknown', 'denied', 'unsupported'];
function optionalUnitConversion(u: Obj, kind: 'sale' | 'purchase'): boolean {
  const fields = [kind + 'State', kind + 'Name', kind + 'Abbreviation', kind + 'Rate'];
  const has = (key: string) => owns(u, key);
  if (!fields.some(has)) return true; // Legacy snapshots have no additional conversion groups.
  if (!fields.every(has)) return false;
  const [state, name, abbreviation, rate] = fields.map(key => u[key]);
  return unitStates.includes(state) && nullableText(abbreviation)
    && (state === 'known' ? inventoryId(u.unitTypeId) && inventoryId(u[kind + 'UnitId']) && namedText(name) && namedText(u.baseName) && positiveRate(rate)
      : name === null && abbreviation === null && rate === null);
}
export function inventoryUrl(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 32768) return false;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && !u.port && /(^|\.)netsuite(?:-staging)?\.com$/i.test(u.hostname); } catch { return false; }
}
/** A display preference derived from the correlated native page, not a transaction lookup. */
export function inventoryTransactionType(contentUrl: string): InventoryTransactionType {
  if (!inventoryUrl(contentUrl)) return null;
  const path = new URL(contentUrl).pathname.toLowerCase();
  return path === '/app/accounting/transactions/salesord.nl' ? 'sales-order'
    : path === '/app/accounting/transactions/purchord.nl' ? 'purchase-order' : null;
}
export function isInventoryContext(v: unknown): v is InventoryContext {
  return object(v) && keys(v, ['accountId', 'roleId', 'userId']) && typeof v.accountId === 'string'
    && /^[a-z\d_-]{1,80}$/i.test(v.accountId) && inventoryId(v.roleId) && inventorySessionUserId(v.userId);
}
export const sameInventoryContext = (a: InventoryContext | null, b: InventoryContext | null) => !!a && !!b && a.accountId === b.accountId && a.roleId === b.roleId && a.userId === b.userId;
export function isInventoryTransaction(v: unknown): v is InventoryTransaction {
  return object(v) && keys(v, ['id', 'locationField'], ['lineKey']) && inventoryId(v.id)
    && (v.lineKey === undefined || inventoryId(v.lineKey)) && isOneOf(v.locationField, ['inventorylocation', 'location']);
}
/** Property order may change across Chrome.scripting; identity and schema may not. */
export function sameInventoryTransaction(a: unknown, b: unknown): boolean {
  if (a == null || b == null) return a == null && b == null;
  return isInventoryTransaction(a) && isInventoryTransaction(b)
    && a.id === b.id && a.lineKey === b.lineKey && a.locationField === b.locationField;
}
export function isInventoryPayload(command: string, v: unknown): v is Record<string, unknown> {
  if (!object(v) || !inventoryUrl(v.contentUrl)) return false;
  if (command === 'stockInventoryContext') return keys(v, ['contentUrl']);
  return command === 'stockInventoryRead' && keys(v, ['contentUrl', 'itemId', 'expectedContext'], ['transaction'])
    && inventoryId(v.itemId) && isInventoryContext(v.expectedContext) && (v.transaction === undefined || isInventoryTransaction(v.transaction));
}
const failures: string[] = ['unavailable', 'denied', 'unsupported', 'timeout', 'context-changed'];
export function isInventoryResult(command: string, v: unknown, payload?: Record<string, unknown>): boolean {
  if (!object(v) || typeof v.status !== 'string' || !inventoryUrl(v.contentUrl) || (payload && v.contentUrl !== payload.contentUrl)
    || !(v.context === null || isInventoryContext(v.context))) return false;
  if (v.context && !new URL(v.contentUrl).hostname.toLowerCase().startsWith((v.context as InventoryContext).accountId.toLowerCase().replace(/_/g, '-') + '.')) return false;
  if (command === 'stockInventoryContext') return keys(v, ['status', 'context', 'contentUrl'])
    && (v.status === 'ready' ? isInventoryContext(v.context) : failures.includes(v.status));
  if (command !== 'stockInventoryRead') return false;
  if (!keys(v, ['status', 'contentUrl', 'itemId', 'context', 'source', 'basis', 'observedAt', 'itemName', 'itemType', 'rows', 'units', 'partialReason', 'location'], ['transactionType'])
    || (owns(v, 'transactionType') && v.transactionType !== inventoryTransactionType(v.contentUrl as string))
    || !inventoryId(v.itemId) || (payload && v.itemId !== payload.itemId) || v.source !== 'AggregateItemLocation' || v.basis !== 'base'
    || !nullableText(v.itemName) || !nullableText(v.itemType) || !Array.isArray(v.rows) || v.rows.length > 1000) return false;
  if (payload?.expectedContext && v.status !== 'context-changed' && v.context && !sameInventoryContext(v.context as InventoryContext, payload.expectedContext as InventoryContext)) return false;
  if (!object(v.location) || !keys(v.location, ['status', 'locationId', 'transaction']) || !nullableId(v.location.locationId)
    || !isOneOf(v.location.status, ['resolved', 'ambiguous', 'unavailable', 'not-requested'])
    || (v.location.status === 'resolved') !== (v.location.locationId !== null)
    || !(v.location.transaction === null || isInventoryTransaction(v.location.transaction))
    || (payload && !sameInventoryTransaction(v.location.transaction, payload.transaction))) return false;
  if (v.units !== null) {
    const u = v.units;
    if (!object(u) || !keys(u, ['state', 'unitTypeId', 'stockUnitId', 'saleUnitId', 'purchaseUnitId', 'stockName', 'stockAbbreviation', 'stockRate', 'baseName'],
      ['saleState', 'saleName', 'saleAbbreviation', 'saleRate', 'purchaseState', 'purchaseName', 'purchaseAbbreviation', 'purchaseRate'])
      || !unitStates.includes(u.state)
      || !['unitTypeId', 'stockUnitId', 'saleUnitId', 'purchaseUnitId'].every(k => nullableId(u[k]))
      || !['stockName', 'stockAbbreviation', 'baseName'].every(k => nullableText(u[k]))
      || !(u.stockRate === null || positiveRate(u.stockRate))
      || (u.state === 'known' ? !u.unitTypeId || !u.stockUnitId || !u.stockName || u.stockRate === null : u.stockRate !== null)
      || !optionalUnitConversion(u, 'sale') || !optionalUnitConversion(u, 'purchase')) return false;
    const knownRates = new Map<unknown, unknown>();
    for (const kind of ['stock', 'sale', 'purchase']) {
      const unitId = u[kind + 'UnitId'], rate = u[kind + 'Rate'];
      // Validated above: only known conversions have a non-null rate.
      if (rate == null) continue;
      if (knownRates.has(unitId) && knownRates.get(unitId) !== rate) return false;
      knownRates.set(unitId, rate);
    }
  }
  const seen = new Set<string>();
  if (!v.rows.every(row => object(row) && keys(row, ['locationId', 'locationName', ...INVENTORY_METRICS]) && inventoryId(row.locationId)
    && !seen.has(row.locationId) && !!seen.add(row.locationId) && nullableText(row.locationName) && INVENTORY_METRICS.every(k => metric(row[k])))) return false;
  const success = ['complete', 'empty', 'partial'].includes(v.status);
  if (success) return isInventoryContext(v.context) && typeof v.observedAt === 'string' && Number.isFinite(Date.parse(v.observedAt))
    && v.itemName !== null && v.itemType !== null && v.units !== null
    && (v.status === 'partial' ? isOneOf(v.partialReason, ['cap', 'duplicates', 'invalid-rows']) : v.partialReason === null)
    && (v.status === 'empty' ? v.rows.length === 0 : v.status === 'partial' || v.rows.length > 0);
  return failures.includes(v.status) && v.rows.length === 0 && v.observedAt === null && v.units === null && v.partialReason === null
    && v.itemName === null && v.itemType === null && v.location.locationId === null;
}
export function inventoryFailure(status: InventoryFailure, payload: InventoryReadPayload, context: InventoryContext | null = null): InventorySnapshot {
  return { status, contentUrl: payload.contentUrl, itemId: payload.itemId, context, source: 'AggregateItemLocation', basis: 'base', observedAt: null,
    itemName: null, itemType: null, rows: [], units: null, partialReason: null, transactionType: inventoryTransactionType(payload.contentUrl),
    location: { status: payload.transaction ? 'unavailable' : 'not-requested', locationId: null, transaction: payload.transaction ?? null } };
}

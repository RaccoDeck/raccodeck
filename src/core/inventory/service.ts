import { runPageBridgeCommand } from '../page-bridge/page-bridge';
import { inventoryFailure, inventoryId, isInventoryResult, isInventoryTransaction, sameInventoryContext, sameInventoryTransaction, type InventoryContext, type InventoryContextResult,
  type InventoryReadPayload, type InventorySnapshot, type InventoryTransaction } from './contract';

export const INVENTORY_TTL_MS = 180_000;
const MAX_ITEMS = 50;
export function inventoryFresh(snapshot: InventorySnapshot, now = Date.now()): boolean {
  const at = snapshot.observedAt ? Date.parse(snapshot.observedAt) : NaN;
  return ['complete', 'empty', 'partial'].includes(snapshot.status) && Number.isFinite(at) && at <= now && now < at + INVENTORY_TTL_MS;
}
export function captureInventoryOwner(doc: Document): () => boolean {
  const owners: Array<{ doc: Document; root: Element; body: HTMLElement; url: string; frame: HTMLIFrameElement | null }> = [];
  try {
    let current: Document | undefined = doc;
    while (current) {
      const frame = current.defaultView?.frameElement as HTMLIFrameElement | null;
      owners.push({ doc: current, root: current.documentElement, body: current.body, url: current.location.href, frame });
      current = frame?.ownerDocument;
    }
  } catch { return () => false; }
  return () => {
    try { return owners.every(o => o.doc.defaultView?.document === o.doc && o.doc.documentElement === o.root && o.doc.body === o.body
      && o.body.isConnected && o.doc.location.href === o.url && (!o.frame || (o.frame.isConnected && o.frame.contentDocument === o.doc))); } catch { return false; }
  };
}
interface Flight { promise: Promise<InventorySnapshot>; waiters: Set<() => boolean> }
interface Entry { revision: number; cached?: InventorySnapshot; flights: Map<string, Flight> }
interface State { owner: () => boolean; leases: number; context: InventoryContext | null; contextSequence: number; appliedSequence: number; items: Map<string, Entry> }
const states = new WeakMap<Document, State>();
export interface InventoryReadOptions {
  itemId: string; transaction?: InventoryTransaction; refresh?: boolean; signal?: AbortSignal; current?: () => boolean;
}
function freeze(snapshot: InventorySnapshot): InventorySnapshot {
  snapshot.rows.forEach(Object.freeze); Object.freeze(snapshot.rows);
  if (snapshot.context) Object.freeze(snapshot.context); if (snapshot.units) Object.freeze(snapshot.units);
  if (snapshot.location.transaction) Object.freeze(snapshot.location.transaction); Object.freeze(snapshot.location);
  return Object.freeze(snapshot);
}
/** Module/document lifetime lease; each panel supplies its own cancellable rendering lifetime. */
export function acquireInventorySession(doc: Document) {
  let state = states.get(doc);
  if (!state || !state.owner()) {
    state = { owner: captureInventoryOwner(doc), leases: 0, context: null, contextSequence: 0, appliedSequence: 0, items: new Map() };
    states.set(doc, state);
  }
  const shared = state; shared.leases++; let disposed = false;
  const live = () => !disposed && states.get(doc) === shared && shared.owner();
  return {
    async read(options: InventoryReadOptions): Promise<InventorySnapshot> {
      if (!inventoryId(options.itemId)) throw new Error('A verified native item identity is required.');
      if (options.transaction !== undefined && !isInventoryTransaction(options.transaction)) throw new Error('A verified native transaction identity is required.');
      const current = () => live() && !options.signal?.aborted && (options.current?.() ?? true);
      const contentUrl = doc.location.href;
      let payload: InventoryReadPayload = { contentUrl, itemId: options.itemId, expectedContext: shared.context ?? { accountId: '', roleId: '', userId: '' },
        ...(options.transaction ? { transaction: { ...options.transaction } } : {}) };
      if (!current()) return inventoryFailure('context-changed', payload);
      const sequence = ++shared.contextSequence;
      const checkPayload = { contentUrl };
      const check = await runPageBridgeCommand<InventoryContextResult>('stockInventoryContext', checkPayload, 3_000);
      if (!current()) return inventoryFailure('context-changed', payload);
      const checkedContext = check.ok && isInventoryResult('stockInventoryContext', check.data, checkPayload) ? check.data : undefined;
      if (!checkedContext || checkedContext.status !== 'ready' || !checkedContext.context) {
        shared.items.clear();
        return inventoryFailure(checkedContext && checkedContext.status !== 'ready' ? checkedContext.status : 'unavailable', payload);
      }
      const context = checkedContext.context;
      if (sequence < shared.appliedSequence && !sameInventoryContext(context, shared.context)) return inventoryFailure('context-changed', payload);
      shared.appliedSequence = Math.max(sequence, shared.appliedSequence);
      if (!sameInventoryContext(shared.context, context)) { shared.items.clear(); shared.context = context; }
      payload = { ...payload, expectedContext: context };
      const itemKey = options.itemId + '|AggregateItemLocation:base:v1';
      // Fixed field order from the strictly validated, captured descriptor isolates each line.
      const transaction = payload.transaction;
      const transactionKey = JSON.stringify(transaction ? [transaction.id, transaction.locationField, transaction.lineKey ?? null] : null);
      let entry = shared.items.get(itemKey);
      if (!entry) { entry = { revision: 0, flights: new Map() }; shared.items.set(itemKey, entry); }
      else { shared.items.delete(itemKey); shared.items.set(itemKey, entry); }
      while (shared.items.size > MAX_ITEMS) shared.items.delete(shared.items.keys().next().value!);
      if (options.refresh) { entry.revision++; entry.cached = undefined; entry.flights.clear(); }
      const cached = entry.cached;
      if (cached && inventoryFresh(cached) && sameInventoryTransaction(cached.location.transaction, transaction)) return cached;
      if (cached && !inventoryFresh(cached)) entry.cached = undefined;
      let flight = entry.flights.get(transactionKey);
      if (!flight) {
        const revision = entry.revision, ownedEntry = entry;
        const waiters = new Set<() => boolean>();
        const accepted = () => states.get(doc) === shared && shared.owner() && shared.items.get(itemKey) === ownedEntry
          && ownedEntry.revision === revision && sameInventoryContext(shared.context, context) && [...waiters].some(waiter => waiter());
        // One event-loop turn admits concurrent consumers; closing them prevents dispatch.
        const promise = Promise.resolve().then(async () => {
          if (!accepted()) return inventoryFailure('context-changed', payload);
          const response = await runPageBridgeCommand<InventorySnapshot>('stockInventoryRead', { ...payload }, 25_000);
          if (!accepted()) return inventoryFailure('context-changed', payload);
          if (!response.ok || !isInventoryResult('stockInventoryRead', response.data, { ...payload })) return inventoryFailure('unavailable', payload);
          const snapshot = response.data;
          if (snapshot.status === 'context-changed') { shared.items.clear(); return snapshot; }
          if (inventoryFresh(snapshot)) { ownedEntry.cached = freeze(snapshot); return ownedEntry.cached; }
          return snapshot.observedAt ? inventoryFailure('timeout', payload) : snapshot;
        }).finally(() => { if (ownedEntry.flights.get(transactionKey)?.promise === promise) ownedEntry.flights.delete(transactionKey); });
        flight = { promise, waiters }; entry.flights.set(transactionKey, flight);
      }
      flight.waiters.add(current);
      try { const result = await flight.promise; return current() ? result : inventoryFailure('context-changed', payload); }
      finally { flight.waiters.delete(current); }
    },
    dispose() {
      if (disposed) return; disposed = true;
      if (--shared.leases === 0) { shared.items.clear(); if (states.get(doc) === shared) states.delete(doc); }
    },
  };
}
export type InventorySession = ReturnType<typeof acquireInventorySession>;

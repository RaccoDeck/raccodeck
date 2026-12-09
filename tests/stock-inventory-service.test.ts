// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
const transport = vi.hoisted(() => vi.fn());
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: transport }));
import { acquireInventorySession, inventoryFresh, type InventorySession } from '../src/core/inventory/service';
import type { InventoryContext, InventoryReadPayload, InventorySnapshot, InventoryTransaction } from '../src/core/inventory/contract';

const page = 'https://inventory-test.app.netsuite.com/app/accounting/transactions/salesord.nl?id=801';
let context: InventoryContext;
const sessions: InventorySession[] = [];
const session = () => { const result = acquireInventorySession(document); sessions.push(result); return result; };
const counts = (command: string) => transport.mock.calls.filter(call => call[0] === command).length;
const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function snapshot(payload: InventoryReadPayload): InventorySnapshot {
  return { status: 'complete', contentUrl: payload.contentUrl, itemId: payload.itemId, context: { ...context }, source: 'AggregateItemLocation', basis: 'base',
    observedAt: new Date().toISOString(), itemName: 'Synthetic item', itemType: 'InvtPart', partialReason: null,
    rows: [{ locationId: '901', locationName: 'Synthetic warehouse', available: 0, onHand: 74, committed: 0, onOrder: null, inTransit: null, backOrdered: null }],
    units: { state: 'known', unitTypeId: '601', stockUnitId: '611', saleUnitId: '612', purchaseUnitId: '611', stockName: 'Stock length', stockAbbreviation: 'SL', stockRate: 74, baseName: 'Base length' },
    location: { status: payload.transaction ? 'resolved' : 'not-requested', locationId: payload.transaction ? '901' : null, transaction: payload.transaction ?? null } };
}
beforeEach(() => {
  (window as unknown as HappyWindow).happyDOM.setURL(page); document.body.replaceChildren();
  vi.useFakeTimers(); vi.setSystemTime('2026-02-03T10:00:00Z'); context = { accountId: 'INVENTORY_TEST', roleId: '41', userId: '51' };
  transport.mockReset(); transport.mockImplementation(async (command: string, payload: InventoryReadPayload) => ({ ok: true, data: command === 'stockInventoryContext'
    ? { status: 'ready', context: { ...context }, contentUrl: payload.contentUrl } : snapshot(payload) }));
});
afterEach(() => { sessions.splice(0).forEach(s => s.dispose()); vi.useRealTimers(); });
describe('shared inventory memory service', () => {
  it('reuses fresh stock only after a new native context check and never starts work at acquire', async () => {
    const a = session(), b = session(); expect(transport).not.toHaveBeenCalled();
    const first = await a.read({ itemId: '701' }); const second = await b.read({ itemId: '701' });
    expect(second).toBe(first); expect(counts('stockInventoryContext')).toBe(2); expect(counts('stockInventoryRead')).toBe(1);
    expect(Object.isFrozen(first.rows[0])).toBe(true); expect(vi.getTimerCount()).toBe(0);
  });
  it('mutualizes simultaneous same-context reads', async () => {
    const [a, b] = await Promise.all([session().read({ itemId: '701' }), session().read({ itemId: '701' })]);
    expect(a).toBe(b); expect(counts('stockInventoryRead')).toBe(1);
  });
  it('caches independently verified conversion groups without changing the base quantities', async () => {
    transport.mockImplementation(async (command, payload) => {
      const data = snapshot(payload);
      return { ok: true, data: command === 'stockInventoryContext' ? { status: 'ready', context, contentUrl: page } : {
        ...data, transactionType: 'sales-order', units: { ...data.units, saleState: 'known', saleName: 'Sale pack', saleAbbreviation: 'SP', saleRate: 37,
          purchaseUnitId: '613', purchaseState: 'known', purchaseName: 'Purchase roll', purchaseAbbreviation: 'PR', purchaseRate: 148 } } };
    });
    const s = session(), first = await s.read({ itemId: '701' });
    expect(first.status).toBe('complete'); expect(first.transactionType).toBe('sales-order');
    expect(first.units).toMatchObject({ stockRate: 74, saleRate: 37, purchaseRate: 148 }); expect(Object.isFrozen(first.units)).toBe(true);
    expect(first.rows[0]).toMatchObject({ available: 0, onHand: 74, onOrder: null });
    vi.setSystemTime(Date.now() + 120000); expect(await s.read({ itemId: '701' })).toBe(first); expect(counts('stockInventoryRead')).toBe(1);
  });
  it('accepts a Chrome-reordered response and reopens its cache regardless of request key order', async () => {
    const transaction = { id: '801', locationField: 'inventorylocation' as const, lineKey: '10001' };
    const reordered = { id: '801', lineKey: '10001', locationField: 'inventorylocation' as const };
    transport.mockImplementation(async (command, payload) => ({ ok: true, data: command === 'stockInventoryContext'
      ? { status: 'ready', context, contentUrl: page } : { ...snapshot(payload), location: { status: 'resolved', locationId: '901', transaction: reordered } } }));
    const s = session(); const first = await s.read({ itemId: '701', transaction });
    expect(first.status).toBe('complete');
    expect(await s.read({ itemId: '701', transaction })).toBe(first);
    expect(await s.read({ itemId: '701', transaction: reordered })).toBe(first);
    expect(counts('stockInventoryContext')).toBe(3); expect(counts('stockInventoryRead')).toBe(1);
    for (const changed of [{ ...reordered, lineKey: '10002' }, { ...reordered, id: '802' }, { ...reordered, locationField: 'location' as const }]) {
      expect((await s.read({ itemId: '701', transaction: changed })).status).toBe('unavailable');
    }
    expect(counts('stockInventoryRead')).toBe(4);
  });
  it('shares concurrent reordered transaction requests while isolating another line', async () => {
    const transaction = { id: '801', locationField: 'inventorylocation' as const, lineKey: '10001' };
    const reordered = { id: '801', lineKey: '10001', locationField: 'inventorylocation' as const };
    const [a, b, other] = await Promise.all([session().read({ itemId: '701', transaction }),
      session().read({ itemId: '701', transaction: reordered }), session().read({ itemId: '701', transaction: { ...reordered, lineKey: '10002' } })]);
    expect(a.status).toBe('complete'); expect(a).toBe(b); expect(other).not.toBe(a);
    expect(other.location.transaction?.lineKey).toBe('10002'); expect(counts('stockInventoryRead')).toBe(2);
  });
  it('rejects malformed descriptors before they can reuse either a transaction or transaction-free cache', async () => {
    const s = session(), transaction = { id: '801', locationField: 'inventorylocation' as const, lineKey: '10001' };
    for (const valid of [transaction, undefined]) {
      await s.read({ itemId: '701', transaction: valid });
      const contextReads = counts('stockInventoryContext'), stockReads = counts('stockInventoryRead');
      for (const malformed of [{ ...transaction, extra: true }, { ...transaction, id: '0' }, { ...transaction, lineKey: '0' },
        { ...transaction, locationField: 'body' }, { ...transaction, locationField: ['inventorylocation'] }, [transaction], {}, null]) {
        await expect(s.read({ itemId: '701', transaction: malformed as unknown as InventoryTransaction }))
          .rejects.toThrow('A verified native transaction identity is required.');
      }
      expect(counts('stockInventoryContext')).toBe(contextReads); expect(counts('stockInventoryRead')).toBe(stockReads);
    }
  });
  it.each(['roleId', 'userId'] as const)('invalidates the whole cache after a native %s change', async key => {
    const s = session(); const first = await s.read({ itemId: '701' }); context[key] = '99';
    const second = await s.read({ itemId: '701' }); expect(second).not.toBe(first); expect(second.context?.[key]).toBe('99'); expect(counts('stockInventoryRead')).toBe(2);
  });
  it.each(['-6', '51'])('reuses a signed-user cache only until the session changes to %s', async nextUser => {
    context.userId = '-5'; const s = session(); const first = await s.read({ itemId: '701' });
    expect(first.status).toBe('complete'); expect(first.context?.userId).toBe('-5');
    expect(await s.read({ itemId: '701' })).toBe(first);
    expect(counts('stockInventoryContext')).toBe(2); expect(counts('stockInventoryRead')).toBe(1);
    context.userId = nextUser; const second = await s.read({ itemId: '701' });
    expect(second.status).toBe('complete'); expect(second.context?.userId).toBe(nextUser); expect(second).not.toBe(first);
    expect(counts('stockInventoryRead')).toBe(2);
    transport.mockImplementation(async (command, payload) => command === 'stockInventoryContext'
      ? { ok: true, data: { status: 'ready', context: { ...context }, contentUrl: payload.contentUrl } } : { ok: true, data: first });
    expect((await s.read({ itemId: '701', refresh: true })).status).toBe('unavailable');
  });
  it('never reuses signed-user stock after an invalid native context response', async () => {
    context.userId = '-5'; const s = session();
    for (const userId of ['0', '-0', '-05', '-5.0', ' -5', 0, NaN, -5.5, {}, ['-5']]) {
      expect((await s.read({ itemId: '701' })).status).toBe('complete');
      const stockReads = counts('stockInventoryRead');
      transport.mockResolvedValueOnce({ ok: true, data: { status: 'ready', context: { ...context, userId }, contentUrl: page } });
      const result = await s.read({ itemId: '701' }); expect(result.status).toBe('unavailable'); expect(result.rows).toEqual([]);
      expect(counts('stockInventoryRead')).toBe(stockReads);
    }
  });
  it('fails closed when the native context is unavailable instead of reusing cached stock', async () => {
    const s = session(); await s.read({ itemId: '701' });
    transport.mockResolvedValueOnce({ ok: true, data: { status: 'unavailable', context: null, contentUrl: page } });
    const result = await s.read({ itemId: '701' }); expect(result.status).toBe('unavailable'); expect(result.rows).toEqual([]);
    await s.read({ itemId: '701' }); expect(counts('stockInventoryRead')).toBe(2);
  });
  it.each([null, {}, { status: ['ready'], context: null, contentUrl: page }])('fails closed for malformed context data %j', async data => {
    transport.mockResolvedValueOnce({ ok: true, data }); expect((await session().read({ itemId: '701' })).status).toBe('unavailable');
    expect(counts('stockInventoryRead')).toBe(0);
  });
  it('does not reuse a saved location resolution across line keys or a label-only Lens request', async () => {
    const s = session(); const transaction = { id: '801', locationField: 'inventorylocation' as const, lineKey: '10001' };
    await s.read({ itemId: '701', transaction }); await s.read({ itemId: '701', transaction: { ...transaction, lineKey: '10002' } });
    await s.read({ itemId: '701' }); expect(counts('stockInventoryRead')).toBe(3);
  });
  it('refresh bypasses a fresh cache', async () => {
    const s = session(); await s.read({ itemId: '701' }); await s.read({ itemId: '701', refresh: true }); expect(counts('stockInventoryRead')).toBe(2);
  });
  it('does not renew the age of cached stock and refuses expired/future readings', async () => {
    const s = session(); const first = await s.read({ itemId: '701' }); vi.setSystemTime(Date.now() + 179999);
    expect(await s.read({ itemId: '701' })).toBe(first); vi.setSystemTime(Date.now() + 1); expect(inventoryFresh(first)).toBe(false);
    expect(await s.read({ itemId: '701' })).not.toBe(first); expect(counts('stockInventoryRead')).toBe(2);
    expect(inventoryFresh({ ...first, observedAt: new Date(Date.now() + 1).toISOString() })).toBe(false);
  });
  it('reopens a closed consumer after two minutes without stock work until three minutes expire', async () => {
    const s = session(), closed = new AbortController();
    const first = await s.read({ itemId: '701', signal: closed.signal }); closed.abort();
    await vi.advanceTimersByTimeAsync(120000);
    expect(counts('stockInventoryContext')).toBe(1); expect(counts('stockInventoryRead')).toBe(1); expect(vi.getTimerCount()).toBe(0);
    expect(await s.read({ itemId: '701', signal: new AbortController().signal })).toBe(first);
    expect(counts('stockInventoryContext')).toBe(2); expect(counts('stockInventoryRead')).toBe(1);
    await vi.advanceTimersByTimeAsync(60000); expect(counts('stockInventoryRead')).toBe(1);
    expect(await s.read({ itemId: '701' })).not.toBe(first); expect(counts('stockInventoryRead')).toBe(2);
  });
  it('purges still-fresh stock when the final module session is disposed', async () => {
    const a = session(), b = session(); const first = await a.read({ itemId: '701' }); a.dispose();
    expect(await b.read({ itemId: '701' })).toBe(first); expect(counts('stockInventoryRead')).toBe(1); b.dispose();
    const remounted = session(); expect(counts('stockInventoryRead')).toBe(1);
    expect(await remounted.read({ itemId: '701' })).not.toBe(first); expect(counts('stockInventoryRead')).toBe(2); expect(vi.getTimerCount()).toBe(0);
  });
  it('bounds the item cache to 50 entries with least-recently-used eviction', async () => {
    const s = session(); for (let i = 0; i < 51; i++) await s.read({ itemId: String(700 + i) });
    await s.read({ itemId: '750' }); expect(counts('stockInventoryRead')).toBe(51);
    await s.read({ itemId: '700' }); expect(counts('stockInventoryRead')).toBe(52);
  });
  it('does not begin the stock stage after the sole consumer closes during context loading', async () => {
    let resolve!: (v: unknown) => void; transport.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const controller = new AbortController(); const result = session().read({ itemId: '701', signal: controller.signal }); controller.abort();
    resolve({ ok: true, data: { status: 'ready', context, contentUrl: page } }); expect((await result).status).toBe('context-changed'); expect(counts('stockInventoryRead')).toBe(0);
  });
  it('one consumer closing does not discard a shared query needed by another', async () => {
    let resolve!: (v: unknown) => void; let sent!: InventoryReadPayload;
    transport.mockImplementation(async (command, payload) => command === 'stockInventoryContext' ? { ok: true, data: { status: 'ready', context, contentUrl: page } }
      : new Promise(r => { sent = payload; resolve = r; }));
    const controller = new AbortController(), s = session(), other = session();
    const a = s.read({ itemId: '701', signal: controller.signal }), b = other.read({ itemId: '701' }); await tick(); controller.abort(); s.dispose();
    resolve({ ok: true, data: snapshot(sent) }); expect((await a).status).toBe('context-changed'); expect((await b).status).toBe('complete'); expect(counts('stockInventoryRead')).toBe(1);
  });
  it('a refresh supersedes the prior in-flight result for the same item', async () => {
    let resolve!: (v: unknown) => void; let sent!: InventoryReadPayload;
    transport.mockImplementation(async (command, payload) => command === 'stockInventoryContext' ? { ok: true, data: { status: 'ready', context, contentUrl: page } }
      : counts('stockInventoryRead') === 1 ? new Promise(r => { sent = payload; resolve = r; }) : { ok: true, data: snapshot(payload) });
    const s = session(), old = s.read({ itemId: '701' }); await tick(); const fresh = await s.read({ itemId: '701', refresh: true });
    resolve({ ok: true, data: snapshot(sent) }); expect((await old).status).toBe('context-changed'); expect(fresh.status).toBe('complete');
    expect(await s.read({ itemId: '701' })).toBe(fresh);
  });
  it('retires document navigation and final session disposal before any subsequent stage', async () => {
    const s = session(); await s.read({ itemId: '701' }); (window as unknown as HappyWindow).happyDOM.setURL(page + '&changed=T');
    expect((await s.read({ itemId: '701' })).status).toBe('context-changed'); expect(counts('stockInventoryContext')).toBe(1);
    s.dispose(); expect((await s.read({ itemId: '701' })).status).toBe('context-changed');
  });
  it('validates the response identity and never caches a denial or malformed response as zero', async () => {
    const s = session(); transport.mockImplementation(async (command, payload) => command === 'stockInventoryContext'
      ? { ok: true, data: { status: 'ready', context, contentUrl: page } } : { ok: true, data: { ...snapshot(payload), itemId: '999' } });
    expect((await s.read({ itemId: '701' })).status).toBe('unavailable'); await s.read({ itemId: '701' }); expect(counts('stockInventoryRead')).toBe(2);
  });
});

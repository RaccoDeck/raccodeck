// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
import { Window as FixtureWindow } from 'happy-dom';
import { buildPageReadMainWorldSource } from '../src/core/page-bridge/page-read-main-world';
import { PAGE_READ_MAIN_WORLD_SOURCE, validatePageReadPayload, validatePageReadBridgeResult } from '../src/core/messaging/page-read-operations';
import type { InventorySnapshot, InventoryContextResult } from '../src/core/inventory/contract';

const page = 'https://inventory-test.app.netsuite.com/app/accounting/transactions/salesord.nl?id=801';
const context = { accountId: 'INVENTORY_TEST', roleId: '41', userId: '51' };
const payload = () => ({ contentUrl: window.location.href, itemId: '701', expectedContext: { ...context } });
const stockRow = (location = 901) => ({ item: 701, location, locationname: 'Synthetic warehouse', quantityonhand: 1480,
  quantityavailable: 740, quantitycommitted: 0, quantityonorder: null, quantityintransit: null, quantitybackordered: -74 });
let raw: Record<string, unknown>[], item: Record<string, unknown>, uoms: Record<string, unknown>[], lines: Record<string, unknown>[];
let user: { id: unknown; role: string }; let runSuiteQL: ReturnType<typeof vi.fn>; let loader: ReturnType<typeof vi.fn>;
beforeEach(() => {
  (window as unknown as HappyWindow).happyDOM.setURL(page); document.body.replaceChildren();
  raw = [stockRow()]; user = { id: context.userId, role: context.roleId };
  item = { id: 701, itemid: 'Synthetic spool', itemtype: 'InvtPart', unitstype: 601, stockunit: 611, saleunit: 612, purchaseunit: 611 };
  uoms = [{ internalid: 610, unitstype: 601, unitname: 'Base length', abbreviation: 'BL', conversionrate: 1, baseunit: 'T' },
    { internalid: 611, unitstype: 601, unitname: 'Stock length', abbreviation: 'SL', conversionrate: 74, baseunit: 'F' }];
  lines = [{ item: 701, uniquekey: 10001, inventorylocation: 901, location: 902, inventorysubsidiary: 71, subsidiary: 71, units: 611 }];
  runSuiteQL = vi.fn(({ query }: { query: string }) => ({ asMappedResults: () => query.includes('FROM AggregateItemLocation') ? raw
    : query.includes('FROM UnitsTypeUom') ? uoms : query.includes('FROM TransactionLine') ? lines : [item] }));
  loader = vi.fn((names: string[], success: (...args: unknown[]) => void) => success(...names.map(name => name === 'N/runtime'
    ? { accountId: context.accountId, getCurrentUser: () => user } : name === 'N/query' ? { runSuiteQL } : undefined)));
  vi.stubGlobal('require', loader); vi.stubGlobal('__nspRequire', vi.fn(() => { throw new Error('Forbidden bootstrap'); }));
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Forbidden REST'); }));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function execute(command: 'stockInventoryContext' | 'stockInventoryRead' = 'stockInventoryRead', input: Record<string, unknown> = payload(), expiresAt = Date.now() + 25000) {
  const envelope = { command, payload: input, correlationId: 'inventory-read-fixture', expiresAt, pageUrl: window.location.href, source: PAGE_READ_MAIN_WORLD_SOURCE } as const;
  const result = await window.eval(buildPageReadMainWorldSource(envelope));
  expect(validatePageReadBridgeResult(command, result.result, input)).toBe(true);
  expect(result.result.ok).toBe(true); return result.result.data as InventorySnapshot & InventoryContextResult;
}
describe('actual packaged inventory reader and typed receiver', () => {
  it('checks native account/user/role without loading query or bootstrapping', async () => {
    expect(await execute('stockInventoryContext', { contentUrl: page })).toEqual({ status: 'ready', context, contentUrl: page });
    expect(loader.mock.calls.map(call => call[0])).toEqual([['N/runtime']]); expect(runSuiteQL).not.toHaveBeenCalled();
    expect(window.fetch).not.toHaveBeenCalled(); expect(document.querySelector('iframe')).toBeNull();
  });
  it.each([-5, '-5'])('normalizes signed native session user %j through the real reader and receiver', async nativeId => {
    user.id = nativeId;
    const signedContext = { ...context, userId: '-5' }, input = { ...payload(), expectedContext: signedContext };
    expect(await execute('stockInventoryContext', { contentUrl: page })).toEqual({ status: 'ready', context: signedContext, contentUrl: page });
    expect(runSuiteQL).not.toHaveBeenCalled(); expect(validatePageReadPayload('stockInventoryRead', input)).toBe(true);
    const result = await execute('stockInventoryRead', input);
    expect(result.status).toBe('complete'); expect(result.context).toEqual(signedContext);
    expect(result.rows[0].locationId).toBe('901'); expect(runSuiteQL.mock.calls[0][0].params).toEqual(['701']);
    runSuiteQL.mockImplementation(() => { throw { name: 'INSUFFICIENT_PERMISSION' }; });
    const denied = await execute('stockInventoryRead', input);
    expect(denied.status).toBe('denied'); expect(denied.rows).toEqual([]); expect(denied.context).toEqual(signedContext);
  });
  it('rejects malformed session users in native identity, expectedContext and response validation', async () => {
    for (const userId of [0, -0, NaN, Infinity, -Infinity, 1.5, -5.5, Number.MAX_SAFE_INTEGER + 1, -(Number.MAX_SAFE_INTEGER + 1),
      {}, { toString: () => '-5' }, ['-5'], null, undefined, true, '', '0', '-0', '+5', '05', '-05', '-5.0', '-5e0', ' -5', '-5 ',
      '-5\n', '-5\r', '-5\u2028', '-5\t', '--5', 'NaN', '999999999999999999999']) {
      user.id = userId;
      const native = await execute('stockInventoryContext', { contentUrl: page });
      expect(native.status).toBe('unavailable'); expect(native.context).toBeNull();
      const malformed = { ...context, userId }, input = { ...payload(), expectedContext: malformed };
      expect(validatePageReadPayload('stockInventoryRead', input)).toBe(false);
      await expect(execute('stockInventoryRead', input)).rejects.toThrow('Invalid direct page read envelope');
      expect(validatePageReadBridgeResult('stockInventoryContext', { ok: true, data: { status: 'ready', context: malformed, contentUrl: page } }, { contentUrl: page })).toBe(false);
    }
    // Native safe integers are normalized only at their source, never coerced on the wire.
    for (const userId of [5, -5]) {
      const malformed = { ...context, userId };
      expect(validatePageReadPayload('stockInventoryRead', { ...payload(), expectedContext: malformed })).toBe(false);
      await expect(execute('stockInventoryRead', { ...payload(), expectedContext: malformed })).rejects.toThrow('Invalid direct page read envelope');
      expect(validatePageReadBridgeResult('stockInventoryContext', { ok: true, data: { status: 'ready', context: malformed, contentUrl: page } }, { contentUrl: page })).toBe(false);
    }
    expect(runSuiteQL).not.toHaveBeenCalled();
  });
  it('keeps role, item, transaction, line and location identities strictly positive for a signed user', async () => {
    user.id = -5;
    const input = { ...payload(), expectedContext: { ...context, userId: '-5' } };
    for (const malformed of [{ ...input, itemId: '-701' }, { ...input, expectedContext: { ...input.expectedContext, roleId: '-41' } },
      { ...input, transaction: { id: '-801', locationField: 'location' } },
      { ...input, transaction: { id: '801', locationField: 'location', lineKey: '-10001' } }]) {
      expect(validatePageReadPayload('stockInventoryRead', malformed)).toBe(false);
      await expect(execute('stockInventoryRead', malformed)).rejects.toThrow('Invalid direct page read envelope');
    }
    user.role = '-41'; expect((await execute('stockInventoryContext', { contentUrl: page })).status).toBe('unavailable');
    expect(runSuiteQL).not.toHaveBeenCalled(); user.role = context.roleId;
    const result = await execute('stockInventoryRead', input);
    expect(validatePageReadBridgeResult('stockInventoryRead', { ok: true, data: { ...result, rows: [{ ...result.rows[0], locationId: '-901' }] } }, input)).toBe(false);
    raw = [stockRow(-901)]; const invalidLocation = await execute('stockInventoryRead', input);
    expect(invalidLocation.status).toBe('partial'); expect(invalidLocation.rows).toEqual([]);
  });
  it.each(['-6', '51'])('retires a signed session user change to %s before and during queries', async nextUser => {
    const input = { ...payload(), expectedContext: { ...context, userId: '-5' } };
    user.id = nextUser; expect((await execute('stockInventoryRead', input)).status).toBe('context-changed'); expect(runSuiteQL).not.toHaveBeenCalled();
    user.id = -5;
    const original = runSuiteQL.getMockImplementation()! as (options: { query: string }) => unknown;
    runSuiteQL.mockImplementation((options: { query: string }) => { const result = original(options); user.id = nextUser; return result; });
    const result = await execute('stockInventoryRead', input);
    expect(result.status).toBe('context-changed'); expect(result.rows).toEqual([]); expect(runSuiteQL).toHaveBeenCalledTimes(1);
  });
  it('uses fixed parameterized SQL, preserves base values/null/zero/sign, and proves the stock rate', async () => {
    const result = await execute(); expect(result.status).toBe('complete');
    expect(result.rows[0]).toMatchObject({ locationId: '901', onHand: 1480, available: 740, committed: 0, onOrder: null, backOrdered: -74 });
    expect(result.units).toMatchObject({ state: 'known', stockRate: 74, stockName: 'Stock length', baseName: 'Base length' });
    const queries = runSuiteQL.mock.calls.map(call => call[0]); expect(queries).toHaveLength(3);
    expect(queries[0].params).toEqual(['701']); expect(queries[1].params).toEqual(['601', '611', '612']); expect(queries[2].params).toEqual(['701']);
    expect(queries[2].query).toContain('ORDER BY location) WHERE ROWNUM <= 1001');
    expect(queries.every(call => !call.query.includes('701'))).toBe(true); expect(window.fetch).not.toHaveBeenCalled();
  });
  it.each([undefined, null])('does not use a legacy require fallback when native require is %s', async missing => {
    vi.stubGlobal('require', missing); expect((await execute()).status).toBe('unavailable'); expect(runSuiteQL).not.toHaveBeenCalled();
    expect((window as unknown as { __nspRequire: unknown }).__nspRequire).not.toHaveBeenCalled(); expect(document.querySelector('iframe')).toBeNull();
  });
  it.each(['role', 'user'] as const)('rejects expected %s changes before stock query', async kind => {
    if (kind === 'role') user.role = '42'; else user.id = '52';
    expect((await execute()).status).toBe('context-changed'); expect(runSuiteQL).not.toHaveBeenCalled();
  });
  it('retires a changed role between synchronous queries without delivering old rows', async () => {
    const original = runSuiteQL.getMockImplementation()! as (options: { query: string }) => unknown;
    runSuiteQL.mockImplementation((options: { query: string }) => { const result = original(options); user.role = '42'; return result; });
    const result = await execute(); expect(result.status).toBe('context-changed'); expect(result.rows).toEqual([]); expect(runSuiteQL).toHaveBeenCalledTimes(1);
  });
  it.each(['denied', 'unsupported', 'unavailable'] as const)('distinguishes %s from empty inventory', async status => {
    runSuiteQL.mockImplementation(() => { throw Object.assign(new Error('Synthetic failure'), { name: status === 'denied' ? 'INSUFFICIENT_PERMISSION' : status === 'unsupported' ? 'SSS_INVALID_SRCH_COL' : 'Error' }); });
    const result = await execute(); expect(result.status).toBe(status); expect(result.rows).toEqual([]); expect(result.observedAt).toBeNull();
  });
  it('distinguishes a successful empty response from zero and absent metrics', async () => {
    raw = []; expect((await execute()).status).toBe('empty'); raw = [stockRow()]; raw[0].quantityavailable = 0;
    expect((await execute()).rows[0].available).toBe(0); delete raw[0].quantityonorder;
    const partial = await execute(); expect(partial.status).toBe('partial'); expect(partial.partialReason).toBe('invalid-rows'); expect(partial.rows).toEqual([]);
  });
  it('keeps 1000 rows with an explicit partial cap when the 1001 sentinel exists', async () => {
    raw = Array.from({ length: 1001 }, (_, i) => stockRow(2000 + i)); const result = await execute();
    expect(result.status).toBe('partial'); expect(result.partialReason).toBe('cap'); expect(result.rows).toHaveLength(1000);
  });
  it('never calls duplicate location totals complete or sums them', async () => {
    raw = [stockRow(), stockRow(), stockRow(902)]; const result = await execute();
    expect(result.status).toBe('partial'); expect(result.partialReason).toBe('duplicates'); expect(result.rows.map(r => r.locationId)).toEqual(['902']);
  });
  it('removes an ambiguous location duplicated by the 1001st sentinel', async () => {
    raw = Array.from({ length: 1000 }, (_, i) => stockRow(2000 + i)); raw.push(stockRow(2999));
    const result = await execute(); expect(result.status).toBe('partial'); expect(result.partialReason).toBe('cap');
    expect(result.rows).toHaveLength(999); expect(result.rows.some(row => row.locationId === '2999')).toBe(false);
  });
  it.each([0, -74, Infinity, null])('refuses conversion with invalid stock rate %s', async rate => {
    uoms[1].conversionrate = rate; const result = await execute(); expect(result.status).toBe('complete'); expect(result.units?.stockRate).toBeNull();
  });
  it('keeps source quantities when unit metadata is denied', async () => {
    const original = runSuiteQL.getMockImplementation()! as (options: { query: string }) => unknown;
    runSuiteQL.mockImplementation((options: { query: string }) => { if (options.query.includes('UnitsTypeUom')) throw { name: 'INSUFFICIENT_PERMISSION' }; return original(options); });
    const result = await execute(); expect(result.units?.state).toBe('denied'); expect(result.rows[0].available).toBe(740);
  });
  it('verifies distinct stock, sale and purchase factors against one base with bounded parameterized SQL', async () => {
    item.purchaseunit = 613;
    uoms.push({ internalid: 612, unitstype: 601, unitname: 'Sale pack', abbreviation: 'SP', conversionrate: 37, baseunit: 'F' },
      { internalid: 613, unitstype: 601, unitname: 'Purchase roll', abbreviation: 'PR', conversionrate: 148, baseunit: 'F' });
    const result = await execute();
    expect(result.units).toMatchObject({ state: 'known', stockRate: 74, saleState: 'known', saleName: 'Sale pack', saleAbbreviation: 'SP', saleRate: 37,
      purchaseState: 'known', purchaseName: 'Purchase roll', purchaseAbbreviation: 'PR', purchaseRate: 148, baseName: 'Base length' });
    expect(result.rows[0]).toMatchObject({ available: 740, onOrder: null, committed: 0, backOrdered: -74 });
    const query = runSuiteQL.mock.calls.find(call => call[0].query.includes('UnitsTypeUom'))![0];
    expect(query.params).toEqual(['601', '611', '612', '613']); expect(query.query).toContain('internalid IN (?, ?, ?)');
    expect(query.query).toContain('ORDER BY internalid) WHERE ROWNUM <= 5'); expect(query.query).not.toContain('COALESCE'); expect(runSuiteQL).toHaveBeenCalledTimes(3);
  });
  it('verifies shared base-unit IDs once and allows sale/purchase metadata without a stock unit', async () => {
    item.stockunit = item.saleunit = item.purchaseunit = 610; uoms = [uoms[0]];
    let result = await execute();
    expect(result.units).toMatchObject({ state: 'known', stockRate: 1, saleState: 'known', saleRate: 1, purchaseState: 'known', purchaseRate: 1 });
    expect(runSuiteQL.mock.calls[1][0].params).toEqual(['601', '610']);
    item.stockunit = null; result = await execute();
    expect(result.units).toMatchObject({ state: 'unknown', stockRate: null, saleState: 'known', saleRate: 1, purchaseState: 'known', purchaseRate: 1 });
  });
  it.each([0, -1, NaN, Infinity, '37', null])('rejects invalid sale factor %j without discarding verified stock and purchase factors', async rate => {
    uoms.push({ internalid: 612, unitstype: 601, unitname: 'Sale pack', abbreviation: 'SP', conversionrate: rate, baseunit: 'F' });
    const result = await execute();
    expect(result.units).toMatchObject({ state: 'known', stockRate: 74, saleState: 'unknown', saleRate: null, saleName: null, purchaseState: 'known', purchaseRate: 74 });
    expect(result.rows[0].available).toBe(740);
  });
  it.each(['missing', 'duplicate', 'duplicate-id', 'rate', 'type', 'name', 'sentinel'])('does not verify conversions with invalid base metadata: %s', async issue => {
    if (issue === 'missing') uoms.shift();
    else if (issue === 'duplicate') uoms.push({ ...uoms[0], internalid: 619 });
    else if (issue === 'duplicate-id') uoms.push({ ...uoms[0], baseunit: 'F' });
    else if (issue === 'rate') uoms[0].conversionrate = 2;
    else if (issue === 'type') uoms[0].unitstype = 699;
    else if (issue === 'name') uoms[0].unitname = '';
    else uoms.push(...Array.from({ length: 3 }, () => ({ ...uoms[1] })));
    const result = await execute();
    expect(result.units).toMatchObject({ state: 'unknown', stockRate: null, saleState: 'unknown', saleRate: null, purchaseState: 'unknown', purchaseRate: null });
    expect(result.rows[0].available).toBe(740);
  });
  it('refuses duplicate sale rows independently and preserves known stock/purchase metadata', async () => {
    const sale = { internalid: 612, unitstype: 601, unitname: 'Sale pack', abbreviation: 'SP', conversionrate: 37, baseunit: 'F' };
    uoms.push(sale, { ...sale }); const result = await execute();
    expect(result.units).toMatchObject({ state: 'known', stockRate: 74, saleState: 'unknown', saleRate: null, purchaseState: 'known', purchaseRate: 74 });
  });
  it.each(['denied', 'unsupported'])('keeps base quantities and explicit %s states when all requested unit metadata fails', async state => {
    const original = runSuiteQL.getMockImplementation()! as (options: { query: string }) => unknown;
    runSuiteQL.mockImplementation((options: { query: string }) => { if (options.query.includes('UnitsTypeUom')) throw { name: state === 'denied' ? 'INSUFFICIENT_PERMISSION' : 'SSS_INVALID_SRCH_COL' }; return original(options); });
    const result = await execute(); expect(result.units).toMatchObject({ state, stockRate: null, saleState: state, saleRate: null, purchaseState: state, purchaseRate: null });
    expect(result.rows[0]).toMatchObject({ available: 740, onOrder: null, committed: 0 });
  });
  it.each([['salesord', 'sales-order'], ['purchord', 'purchase-order'], ['estimate', null], ['trnfrord', null]] as const)('correlates %s page context without changing transaction identity or query scope', async (route, transactionType) => {
    (window as unknown as HappyWindow).happyDOM.setURL(page.replace('salesord.nl', route + '.nl'));
    const result = await execute(); expect(result.transactionType).toBe(transactionType);
    expect(result.location.transaction).toBeNull(); expect(runSuiteQL).toHaveBeenCalledTimes(3);
    expect(validatePageReadBridgeResult('stockInventoryRead', { ok: true, data: { ...result, transactionType: ['sales-order'] } }, payload())).toBe(false);
    expect(validatePageReadBridgeResult('stockInventoryRead', { ok: true, data: { ...result, transactionType: transactionType === 'sales-order' ? 'purchase-order' : 'sales-order' } }, payload())).toBe(false);
  });
  it('validates complete optional conversion groups while preserving legacy response shapes', async () => {
    uoms.push({ internalid: 612, unitstype: 601, unitname: 'Sale pack', abbreviation: 'SP', conversionrate: 37, baseunit: 'F' });
    const result = await execute(); expect(result.units?.saleState).toBe('known');
    for (const change of [{ saleState: ['known'] }, { saleState: 'unknown' }, { saleRate: 0 }, { saleRate: Infinity }, { saleRate: '37' }, { saleUnitId: null },
      { saleName: '' }, { baseName: null }, { purchaseState: 'known', purchaseRate: null }, { purchaseRate: 148 }, { arbitraryRate: 37 }]) {
      expect(validatePageReadBridgeResult('stockInventoryRead', { ok: true, data: { ...result, units: { ...result.units, ...change } } }, payload())).toBe(false);
    }
    const legacy = { ...result, units: { ...result.units } } as Record<string, unknown>;
    delete legacy.transactionType;
    for (const key of ['saleState', 'saleName', 'saleAbbreviation', 'saleRate', 'purchaseState', 'purchaseName', 'purchaseAbbreviation', 'purchaseRate']) delete (legacy.units as Record<string, unknown>)[key];
    expect(validatePageReadBridgeResult('stockInventoryRead', { ok: true, data: legacy }, payload())).toBe(true);
    (legacy.units as Record<string, unknown>).saleState = 'unknown';
    expect(validatePageReadBridgeResult('stockInventoryRead', { ok: true, data: legacy }, payload())).toBe(false);
  });
  it('resolves repeated saved items only if every candidate has the same effective location', async () => {
    const input = { ...payload(), transaction: { id: '801', locationField: 'inventorylocation' } };
    lines.push({ ...lines[0], uniquekey: 10002 }); expect((await execute('stockInventoryRead', input)).location.locationId).toBe('901');
    lines[1].inventorylocation = 902; expect((await execute('stockInventoryRead', input)).location.status).toBe('ambiguous');
    lines[1].inventorylocation = null; expect((await execute('stockInventoryRead', input)).location.locationId).toBeNull();
  });
  it('checks item identity and a native stable line key without index/name matching', async () => {
    const input = { ...payload(), transaction: { id: '801', lineKey: '10001', locationField: 'inventorylocation' } };
    expect((await execute('stockInventoryRead', input)).location.locationId).toBe('901');
    expect(runSuiteQL.mock.calls.at(-1)?.[0].params).toEqual(['801', '701', '10001']);
    lines[0].item = 702; expect((await execute('stockInventoryRead', input)).location.status).toBe('ambiguous');
  });
  it('accepts Chrome scripting transaction key order at the real response boundary', async () => {
    const input = { ...payload(), transaction: { id: '801', locationField: 'inventorylocation', lineKey: '10001' } };
    const result = await execute('stockInventoryRead', input);
    expect(result.status).toBe('complete'); expect(runSuiteQL).toHaveBeenCalledTimes(4);
    // Chrome.scripting serializes this object in a different property order from the request.
    const transaction = { id: '801', lineKey: '10001', locationField: 'inventorylocation' };
    expect(Object.keys(transaction)).not.toEqual(Object.keys(input.transaction));
    const wire = { ok: true, data: { ...result, location: { ...result.location, transaction } } };
    expect(validatePageReadBridgeResult('stockInventoryRead', wire, input)).toBe(true);
  });
  it('still rejects changed or malformed transaction fields on either side of the response boundary', async () => {
    const input = { ...payload(), transaction: { id: '801', locationField: 'inventorylocation', lineKey: '10001' } };
    const result = await execute('stockInventoryRead', input);
    for (const transaction of [
      { id: '802', lineKey: '10001', locationField: 'inventorylocation' },
      { id: '801', lineKey: '10002', locationField: 'inventorylocation' },
      { id: '801', lineKey: '10001', locationField: 'location' },
      { id: '801', locationField: 'inventorylocation' },
      { ...input.transaction, extra: true }, { ...input.transaction, id: ['801'] },
      { ...input.transaction, lineKey: ['10001'] }, { ...input.transaction, locationField: ['inventorylocation'] },
      { ...input.transaction, id: '0' }, { ...input.transaction, lineKey: '0' }, [input.transaction], null,
    ]) {
      const wire = { ok: true, data: { ...result, location: { ...result.location, transaction } } };
      expect(validatePageReadBridgeResult('stockInventoryRead', wire, input)).toBe(false);
      expect(validatePageReadBridgeResult('stockInventoryRead', { ok: true, data: result }, { ...input, transaction })).toBe(false);
    }
  });
  it('does not query saved transaction lines in edit mode', async () => {
    (window as unknown as HappyWindow).happyDOM.setURL(page + '&e=T');
    const result = await execute('stockInventoryRead', { ...payload(), transaction: { id: '801', locationField: 'inventorylocation' } });
    expect(result.location.status).toBe('unavailable'); expect(runSuiteQL.mock.calls.some(call => call[0].query.includes('TransactionLine'))).toBe(false);
  });
  it('rejects malformed caller SQL/URL/context/identity in both validators before module loading', async () => {
    for (const input of [{ ...payload(), sql: 'SELECT * FROM Item' }, { ...payload(), itemId: '701 OR 1=1' },
      { ...payload(), expectedContext: { ...context, extra: true } }, { ...payload(), contentUrl: 'https://example.com/' },
      { ...payload(), transaction: { id: '801', locationField: 'body' } }, { ...payload(), transaction: { id: '801', locationField: ['location'] } }]) {
      expect(validatePageReadPayload('stockInventoryRead', input)).toBe(false);
      await expect(execute('stockInventoryRead', input)).rejects.toThrow('Invalid direct page read envelope');
    }
    expect(loader).not.toHaveBeenCalled();
  });
  it('times out native module loading and ignores the late callback', async () => {
    vi.useFakeTimers(); let late: ((...args: unknown[]) => void) | undefined;
    loader.mockImplementation((_names, done) => { late = done; }); const promise = execute();
    await vi.advanceTimersByTimeAsync(2001); expect((await promise).status).toBe('timeout'); late?.({ accountId: context.accountId, getCurrentUser: () => user });
    await Promise.resolve(); expect(runSuiteQL).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it('rejects a same-URL document body replacement during native module loading', async () => {
    loader.mockImplementation((_names, done) => { document.body.replaceWith(document.createElement('body')); done({ accountId: context.accountId, getCurrentUser: () => user }); });
    expect((await execute()).status).toBe('context-changed'); expect(runSuiteQL).not.toHaveBeenCalled();
  });
  it('uses only an existing unique Classic iframe correlated to the exact requested document', async () => {
    const settings = (window as unknown as HappyWindow).happyDOM.settings, prior = settings.disableIframePageLoading;
    settings.disableIframePageLoading = true;
    const child = new FixtureWindow({ url: page }); Object.assign(child, { require: loader });
    try {
      (window as unknown as HappyWindow).happyDOM.setURL('https://inventory-test.app.netsuite.com/next/');
      const frame = document.createElement('iframe'); frame.id = 'classicIframe'; frame.src = page;
      Object.defineProperties(frame, { contentDocument: { configurable: true, get: () => child.document }, contentWindow: { configurable: true, get: () => child } });
      document.body.append(frame);
      expect((await execute('stockInventoryRead', { ...payload(), contentUrl: page })).status).toBe('complete');
      loader.mockClear(); const duplicate = document.createElement('iframe'); duplicate.id = 'classicIframe'; document.body.append(duplicate);
      expect((await execute('stockInventoryRead', { ...payload(), contentUrl: page })).status).toBe('unavailable'); expect(loader).not.toHaveBeenCalled();
    } finally { settings.disableIframePageLoading = prior; await child.happyDOM.close(); }
  });
  it('rejects a replaced Classic iframe document while native modules are pending', async () => {
    const settings = (window as unknown as HappyWindow).happyDOM.settings, prior = settings.disableIframePageLoading;
    settings.disableIframePageLoading = true;
    const child = new FixtureWindow({ url: page }), replacement = new FixtureWindow({ url: page });
    try {
      (window as unknown as HappyWindow).happyDOM.setURL('https://inventory-test.app.netsuite.com/next/');
      const frame = document.createElement('iframe'); frame.id = 'classicIframe'; frame.src = page; let currentChild = child;
      Object.defineProperties(frame, { contentDocument: { get: () => currentChild.document }, contentWindow: { get: () => currentChild } }); document.body.append(frame);
      Object.assign(child, { require: (_names: string[], done: (...modules: unknown[]) => void) => { currentChild = replacement; done({ accountId: context.accountId, getCurrentUser: () => user }); } });
      expect((await execute('stockInventoryRead', { ...payload(), contentUrl: page })).status).toBe('context-changed'); expect(runSuiteQL).not.toHaveBeenCalled();
    } finally { settings.disableIframePageLoading = prior; await child.happyDOM.close(); await replacement.happyDOM.close(); }
  });
  it('rejects a synchronous query that returns after the deadline, without starting another query', async () => {
    vi.useFakeTimers(); runSuiteQL.mockImplementation(() => { vi.setSystemTime(Date.now() + 26000); return { asMappedResults: () => [item] }; });
    expect((await execute()).status).toBe('timeout'); expect(runSuiteQL).toHaveBeenCalledTimes(1);
  });
  it('rejects coerced result enums, duplicate wire rows and identity mismatches', async () => {
    const result = await execute();
    for (const invalid of [{ ...result, status: ['complete'] }, { ...result, units: { ...result.units, state: ['known'] } },
      { ...result, location: { ...result.location, status: ['not-requested'] } }, { ...result, rows: [...result.rows, ...result.rows] },
      { ...result, context: { ...context, userId: '99' } }]) {
      expect(validatePageReadBridgeResult('stockInventoryRead', { ok: true, data: invalid }, payload())).toBe(false);
    }
  });
});

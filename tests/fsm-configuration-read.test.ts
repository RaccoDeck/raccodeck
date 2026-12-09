// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validatePageReadBridgeResult } from '../src/core/messaging/page-read-operations';
import type { FsmConfigurationListResult, FsmConfigurationReadResult } from '../src/core/page-bridge/fsm-configuration-contract';

const context = { accountId: 'TEST_SB1', roleId: '1042' };
type Result<T> = { ok: true; data: T } | { ok: false; error: string };
async function execute<T>(command: 'listFsmConfigurations' | 'readFsmConfiguration', payload: Record<string, unknown> = {}): Promise<Result<T>> {
  const envelope = { command, payload, correlationId: 'fsm-read-test', expiresAt: Date.now() + 5_000, pageUrl: window.location.href, source: 'netsuite-powertoys-page-read-main' };
  const source = readFileSync('public/page-bridge.js', 'utf8');
  const exactSource = readFileSync('src/core/page-bridge/fsm-exact-source.js', 'utf8');
  const result = await window.eval(`(async function(){const __NSP_FSM_EXACT_SOURCE__=${exactSource};const __NSP_DIRECT_PAGE_READ__=Object.freeze(${JSON.stringify(envelope).replace(/</g, '\\u003c')});return ${source}}())`);
  expect(validatePageReadBridgeResult(command, result.result, payload)).toBe(true);
  return result.result;
}

function install(options: {
  rows?: Array<Record<string, unknown>>;
  current?: { id: string; type: string } | null;
  metadata?: Array<{ internalid: string; scriptid: string }> | Error;
  record?: Record<string, unknown>;
  searchError?: Error;
  loadError?: Error;
} = {}) {
  const recordData: Record<string, unknown> = { name: 'Config', externalid: '', isinactive: false, custrecord_nx_json: '{\r\n "value": 9007199254740993, "x": "</script>"\r\n}', ...options.record };
  vi.stubGlobal('fetch', vi.fn(async () => {
    const encode = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const fields = ['name', 'externalid', 'isinactive', 'custrecord_nx_json'].map(key => recordData[key] === null ? '' : '<'+key+'>'+encode(key === 'isinactive' ? (recordData[key] ? 'T' : 'F') : recordData[key])+'</'+key+'>').join('');
    return new Response('<nsResponse><record id="12" recordType="customrecord_nx_configuration">'+fields+'</record></nsResponse>', {headers:{'content-type':'text/xml'}});
  }));
  const runtime = { accountId: context.accountId, getCurrentUser: vi.fn(() => ({ role: context.roleId })) };
  const getRange = vi.fn(() => (options.rows ?? []).map((row) => ({ id: row.internalid, getValue: ({ name }: { name: string }) => row[name] })));
  const create = vi.fn(() => {
    if (options.searchError) throw options.searchError;
    return { run: () => ({ getRange }) };
  });
  const load = vi.fn(() => {
    if (options.loadError) throw options.loadError;
    return { id: '12', type: 'customrecord_nx_configuration', getValue: ({ fieldId }: { fieldId: string }) => recordData[fieldId] };
  });
  const runSuiteQL = vi.fn(() => {
    if (options.metadata instanceof Error) throw options.metadata;
    return { asMappedResults: () => options.metadata ?? [{ internalid: '842', scriptid: 'customrecord_nx_configuration' }] };
  });
  const modules: Record<string, unknown> = {
    'N/runtime': runtime,
    'N/search': { create, createColumn: (value: unknown) => value, Sort: { ASC: 'ASC' } },
    'N/currentRecord': { get: () => options.current ?? null },
    'N/query': { runSuiteQL },
    'N/record': { load },
    'N/url': { resolveRecord: ({recordId}: {recordId: string}) => '/app/common/custom/custrecordentry.nl?rectype=842&id='+recordId },
  };
  (window as any).require = vi.fn((names: string[], resolve: (...values: unknown[]) => void, reject: (e: Error) => void) => {
    if (names.some((name) => !modules[name])) reject(new Error('MODULE_DOES_NOT_EXIST'));
    else resolve(...names.map((name) => modules[name]));
  });
  return { create, getRange, load, runtime, runSuiteQL, recordData, modules };
}
function row(id: string, isInactive: boolean, name = 'Same label') {
  return { internalid: id, name, isinactive: isInactive, externalid: '' };
}
beforeEach(() => {
  vi.restoreAllMocks();
  (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/center/card.nl');
  delete (window as any).require;
  delete (window as any).__nspRequire;
  document.body.replaceChildren();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('FSM one-shot account catalogue runtime', () => {
  it('reads metadata including inactive rows with deterministic ID pagination and no JSON searches', async () => {
    const api = install({ rows: [row('12', false), row('20', true), row('30', false)] });
    const result = await execute<FsmConfigurationListResult>('listFsmConfigurations', { pageSize: 2 });
    expect(result).toMatchObject({ ok: true, data: { status: 'incomplete', context, nextCursor: '20', items: [{ id: '12', isInactive: false }, { id: '20', isInactive: true }] } });
    expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ type: 'customrecord_nx_configuration', columns: [{ name: 'internalid', sort: 'ASC' }, 'name', 'isinactive', 'externalid'] }));
    expect(api.getRange).toHaveBeenCalledWith({ start: 0, end: 3 });
    expect(api.load).not.toHaveBeenCalled();
    expect(api.runSuiteQL).not.toHaveBeenCalled();
  });
  it('uses a high-water ID instead of page offsets', async () => {
    const api = install({ rows: [row('30', true)] });
    expect(await execute('listFsmConfigurations', { cursor: '20' })).toMatchObject({ ok: true, data: { status: 'complete', nextCursor: null, items: [{ id: '30' }] } });
    expect(JSON.stringify(api.create.mock.calls[0])).toContain('internalidnumber');
    expect(JSON.stringify(api.create.mock.calls[0])).toContain('20');
  });
  it('uses the same strict provenance recognition as the host for malformed backup UUIDs', async () => {
    install({ rows: [{ ...row('12', true), externalid: 'raccodeck:fsm:v1:12:backup:46ca1e82-f732-0494-1238-19e18bf56a63:source:12' }] });
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { items: [{ id: '12', version: null }] } });
  });
  it('prefers the technically verified visible saved instance even when inactive', async () => {
    (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=842&id=12');
    const api = install({ rows: [row('12', true)], current: { id: '12', type: 'customrecord_nx_configuration' } });
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { status: 'complete', currentRecordId: '12' } });
    expect(api.runSuiteQL).not.toHaveBeenCalled();
  });
  it('resolves an account-specific rectype through fixed parameterized metadata, never the title', async () => {
    (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=842&id=12');
    document.title = 'Un nom localisé';
    const api = install({ rows: [row('12', true)] });
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { currentRecordId: '12', status: 'complete' } });
    expect(api.runSuiteQL).toHaveBeenCalledWith({ query: 'SELECT internalid, scriptid FROM customrecordtype WHERE LOWER(scriptid) = ?', params: ['customrecord_nx_configuration'] });
  });
  it('does not select an unrelated custom type with a similar title or numeric rectype', async () => {
    (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=3987&id=12');
    document.title = 'FSM Configuration';
    install({ rows: [row('20', false)] });
    const result = await execute<FsmConfigurationListResult>('listFsmConfigurations');
    expect(result.ok && result.data.currentRecordId).toBeUndefined();
    expect(result).toMatchObject({ ok: true, data: { status: 'complete' } });
  });
  it('retains catalogue data and suspends automatic selection when current-page metadata is denied', async () => {
    (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=842&id=12');
    install({ rows: [row('20', false)], metadata: new Error('metadata unavailable') });
    const result = await execute<FsmConfigurationListResult>('listFsmConfigurations');
    expect(result).toMatchObject({ ok: true, data: { status: 'incomplete', nextCursor: null, items: [{ id: '20' }], context } });
    expect(result.ok && result.data.currentRecordId).toBeUndefined();
  });
  it('distinguishes empty, denied and unavailable without hidden navigation', async () => {
    install();
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { status: 'empty', context } });
    install({ searchError: Object.assign(new Error('restricted'), { name: 'INSUFFICIENT_PERMISSION' }) });
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { status: 'denied', items: [] } });
    delete (window as any).require;
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { status: 'unavailable', context: null } });
    expect(document.querySelector('iframe')).toBeNull();
  });
  it('loads catalogue via fallback window.__nspRequire when window.require is not present on the page', async () => {
    const api = install({ rows: [row('12', false)] });
    (window as any).__nspRequire = (window as any).require;
    delete (window as any).require;
    const result = await execute<FsmConfigurationListResult>('listFsmConfigurations');
    expect(result).toMatchObject({ ok: true, data: { status: 'complete', items: [{ id: '12' }] } });
    expect(document.querySelector('iframe')).toBeNull();
  });
  it('resolves current record via nlapiGetRecordType on edit pages without requiring SuiteQL queries', async () => {
    (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=842&id=12&e=T');
    (window as any).nlapiGetRecordType = () => 'customrecord_nx_configuration';
    (window as any).nlapiGetRecordId = () => '12';
    const api = install({ rows: [row('12', true)] });
    const result = await execute<FsmConfigurationListResult>('listFsmConfigurations');
    expect(result).toMatchObject({ ok: true, data: { currentRecordId: '12', status: 'complete' } });
    expect(api.runSuiteQL).not.toHaveBeenCalled();
    delete (window as any).nlapiGetRecordType;
    delete (window as any).nlapiGetRecordId;
  });
  it('exposes duplicate or out-of-order search results as incomplete rather than a trustworthy catalogue', async () => {
    install({ rows: [row('20', false), row('12', false)] });
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { status: 'incomplete', nextCursor: null } });
  });
  it('does not treat a generic current-record type as proof of an unrelated custom record', async () => {
    (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=842&id=12');
    install({ current: { id: '12', type: 'customrecord' }, rows: [row('12', true)] });
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { status: 'complete', currentRecordId: '12' } });
  });
  it('retains earlier rows when a later metadata field becomes inaccessible', async () => {
    const broken = Object.defineProperty(row('20', false), 'name', { get: () => { throw new Error('field inaccessible'); } });
    install({ rows: [row('12', false), broken] });
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { status: 'incomplete', items: [{ id: '12' }], nextCursor: null } });
  });
  it('rechecks account identity on every page and after a module callback', async () => {
    const api = install({ rows: [row('12', false)] });
    api.runtime.getCurrentUser.mockImplementationOnce(() => ({ role: '1042' })).mockImplementation(() => ({ role: '3' }));
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { status: 'unavailable', items: [] } });
    expect(api.create).not.toHaveBeenCalled();
  });
  it('does not launch metadata queries after the optional current-record capability changes context', async () => {
    (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=842&id=12');
    const api = install({ rows: [row('12', true)] });
    api.modules['N/currentRecord'] = { get: () => { api.runtime.accountId = 'OTHER'; return null; } };
    expect(await execute('listFsmConfigurations')).toMatchObject({ ok: true, data: { status: 'unavailable', items: [] } });
    expect(api.runSuiteQL).not.toHaveBeenCalled();
  });
  it('bounds missing module callbacks and does not process late arrivals', async () => {
    vi.useFakeTimers();
    let late: ((module: unknown) => void) | undefined;
    (window as any).require = vi.fn((_names: string[], resolve: (module: unknown) => void) => { late = resolve; });
    const operation = execute('listFsmConfigurations');
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await operation).toMatchObject({ ok: true, data: { status: 'unavailable', context: null } });
    late?.({ accountId: context.accountId, getCurrentUser: () => ({ role: '1042' }) });
    expect((window as any).require).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('FSM exact record read runtime', () => {
  it('loads exact source including long data and unsafe text as inert data', async () => {
    const source = '{\r\n "value": 9007199254740993, "content": "</script><img onerror=alert(1)>"' + ' '.repeat(1_100_000) + '}';
    const api = install({ record: { custrecord_nx_json: source, isinactive: true } });
    expect(await execute('readFsmConfiguration', { id: '12', context })).toEqual({ ok: true, data: { status: 'complete', context, snapshot: { context, source, id: '12', name: 'Config', externalId: '', version: null, isInactive: true } } });
    expect(api.load).toHaveBeenCalledExactlyOnceWith({ type: 'customrecord_nx_configuration', id: '12', isDynamic: false });
    expect(document.querySelector('img')).toBeNull();
  });
  it('rejects stale account/role before loading and after asynchronous reads', async () => {
    const api = install();
    expect(await execute('readFsmConfiguration', { id: '12', context: { ...context, roleId: '3' } })).toMatchObject({ ok: true, data: { status: 'unavailable', snapshot: null } });
    expect(api.load).not.toHaveBeenCalled();
    api.load.mockImplementation(() => {
      api.runtime.accountId = 'OTHER';
      return { id: '12', type: 'customrecord_nx_configuration', getValue: () => '' };
    });
    expect(await execute('readFsmConfiguration', { id: '12', context })).toMatchObject({ ok: true, data: { status: 'unavailable', snapshot: null } });
  });
  it('never truncates missing, oversized or wire-oversized source', async () => {
    for (const source of [null, 'x'.repeat(5_000_001), '"'.repeat(3_000_000)]) {
      install({ record: { custrecord_nx_json: source } });
      expect(await execute('readFsmConfiguration', { id: '12' })).toMatchObject({ ok: true, data: { status: 'incomplete', snapshot: null } });
    }
  });
  it('classifies access denial and missing records without returning partial JSON', async () => {
    install({ loadError: Object.assign(new Error('restricted'), { name: 'INSUFFICIENT_PERMISSION' }) });
    expect(await execute('readFsmConfiguration', { id: '12' })).toMatchObject({ ok: true, data: { status: 'denied', snapshot: null } });
    install({ loadError: Object.assign(new Error('missing'), { name: 'RCRD_DSNT_EXIST' }) });
    expect(await execute('readFsmConfiguration', { id: '12' })).toMatchObject({ ok: true, data: { status: 'unavailable', snapshot: null } });
    install({ loadError: Object.assign(new Error('restricted'), { code: 'INSUFFICIENT_PERMISSION' }) });
    expect(await execute('readFsmConfiguration', { id: '12' })).toMatchObject({ ok: true, data: { status: 'denied', snapshot: null } });
  });
  it('uses the client promise loader and verifies its final record identity', async () => {
    const api = install({ record: { externalid: 'RACCODECK:FSM:V1:12:VERSION:2:SOURCE:12' } });
    const promise = vi.fn(async () => ({ id: '12', type: 'customrecord_nx_configuration', getValue: ({ fieldId }: { fieldId: string }) => api.recordData[fieldId] }));
    Object.assign(api.load, { promise });
    expect(await execute('readFsmConfiguration', { id: '12', context })).toMatchObject({ ok: true, data: { snapshot: { version: { kind: 'version', familyId: '12', version: 2, sourceId: '12' } } } });
    expect(api.load).not.toHaveBeenCalled();
    promise.mockResolvedValueOnce({ id: '13', type: 'customrecord_nx_configuration', getValue: () => '' });
    expect(await execute('readFsmConfiguration', { id: '12' })).toMatchObject({ ok: true, data: { status: 'unavailable', snapshot: null } });
  });
  it('does not return source when the one-shot request expires during an asynchronous load', async () => {
    vi.useFakeTimers();
    const api = install();
    Object.assign(api.load, { promise: () => new Promise((resolve) => setTimeout(() => resolve({ id: '12', type: 'customrecord_nx_configuration', getValue: () => '' }), 5_001)) });
    const operation = execute('readFsmConfiguration', { id: '12' });
    await vi.advanceTimersByTimeAsync(5_100);
    expect(await operation).toMatchObject({ ok: true, data: { status: 'unavailable', snapshot: null } });
  });
  it('rechecks the original URL before releasing data', async () => {
    const api = install();
    api.load.mockImplementation(() => {
      (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/center/card.nl?changed=T');
      return { id: '12', type: 'customrecord_nx_configuration', getValue: ({ fieldId }: { fieldId: string }) => api.recordData[fieldId] };
    });
    expect(await execute('readFsmConfiguration', { id: '12' })).toMatchObject({ ok: true, data: { status: 'unavailable', snapshot: null } });
  });
  it('rejects arbitrary type, field, and malformed identifiers in the real receiver', async () => {
    const api = install();
    await expect(execute('readFsmConfiguration', { id: '12', recordType: 'customer' })).rejects.toThrow('Invalid direct page read envelope');
    await expect(execute('listFsmConfigurations', { cursor: '12 OR 1=1' })).rejects.toThrow('Invalid direct page read envelope');
    expect(api.load).not.toHaveBeenCalled();
  });
});

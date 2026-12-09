// @vitest-environment happy-dom
import http from 'node:http';
import https from 'node:https';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPageWriteReceivers } from './helpers/page-write-receiver-modes';
const seam = vi.hoisted(() => ({ durable: {} as Record<string, any>, session: {} as Record<string, any>, execute: vi.fn(), send: vi.fn(), storageListeners: new Set<Function>() }));
const browser = vi.hoisted(() => ({
  runtime: { id: 'extension-id', sendMessage: seam.send, getURL: (s: string) => 'chrome-extension://fixture/' + s },
  i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
  storage: { local: {
    get: vi.fn(async (_keys?: string | string[] | Record<string, unknown> | null) => ({ ...seam.durable })),
    set: vi.fn(async (data: object) => { Object.assign(seam.durable, data); }),
    remove: vi.fn(async (keys: string | string[]) => { for (const key of Array.isArray(keys) ? keys : [keys]) delete seam.durable[key]; }),
  }, session: {
    get: vi.fn(async (key: string) => ({ [key]: seam.session[key] })),
    set: vi.fn(async (data: object) => { Object.assign(seam.session, data); }),
    remove: vi.fn(async (key: string) => { delete seam.session[key]; }),
  }, onChanged: { addListener: vi.fn((fn: Function) => seam.storageListeners.add(fn)), removeListener: vi.fn((fn: Function) => seam.storageListeners.delete(fn)) } },
  userScripts: { execute: seam.execute },
}));
vi.mock('wxt/browser', () => ({ browser }));
import { renderFsmAccountHost } from '../src/modules/nextservice-config-json/studio-account-host';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { runFsmMutationOperation, runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { registerFsmNativeLifetime } from '../src/core/page-bridge/fsm-native-lifetime';
import { expectedFromSnapshot, fsmMutationPayloadHash, type FsmMutationOperation } from '../src/core/page-bridge/fsm-mutation-contract';
import { validateWriteOperation, PAGE_WRITE_OPERATION_REQUEST, PAGE_WRITE_OPERATION_SOURCE } from '../src/core/messaging/page-write-operations';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { setTestLocale } from '../src/ui/i18n';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
const { original, compact } = await loadPageWriteReceivers();
const url = 'https://12345.app.netsuite.com/app/center/card.nl';
const context = { accountId: '12345', roleId: '3' };
type Row = { id: string; name: string; externalid: string; isinactive: boolean; custrecord_nx_json: string };
type Effect = { method: string; id?: string; fieldId?: string; value?: unknown };
const evidence: any[] = [];
let rows: Map<string, Row>, effects: Effect[], runtime: any, record: any, scope: LifecycleScope;
let gate: { kind: string; entered: boolean; release?: () => void }, nativeResult: any, responses: any[], lastOperation: any;
let nextId: number;
let settledRequests: number;
let beforeNative: ((operation: any) => void) | undefined;
let uninstallAudit: (() => void) | undefined;
function hold(kind: string): Promise<void> {
  if (gate.kind !== kind || gate.entered) return Promise.resolve();
  gate.entered = true;
  return new Promise(resolve => { gate.release = resolve; });
}
function snapshot(row: Row) {
  return { id: row.id, name: row.name, externalId: row.externalid, isInactive: row.isinactive, source: row.custrecord_nx_json, version: null, context };
}
beforeEach(() => {
  vi.spyOn(http, 'request').mockImplementation(() => { throw Error('Fixture forbids HTTP network'); });
  vi.spyOn(https, 'request').mockImplementation(() => { throw Error('Fixture forbids HTTPS network'); });
  (window as any).happyDOM.setURL(url); document.body.replaceChildren(); localStorage.clear(); setTestLocale('en');
  seam.durable = { featureToggles: { 'nextservice-config-json': true }, highRiskAuditLog: [] }; seam.session = {};
  scope = new LifecycleScope(); effects = []; responses = []; nativeResult = undefined; lastOperation = undefined; nextId = 20;
  seam.send.mockClear(); seam.execute.mockClear();
  settledRequests = 0;
  beforeNative = undefined; seam.storageListeners.clear();
  gate = { kind: 'none', entered: false };
  browser.storage.local.get.mockImplementation(async (keys?: string | string[] | Record<string, unknown> | null) => {
    if (Array.isArray(keys) && keys.includes('highRiskAuditLog')) await hold('auditRead');
    return { ...seam.durable };
  });
  const executor = new AuditStorageMutationExecutor(browser.storage.local as any);
  uninstallAudit = installLocalAuditStorageMutationExecutor(async mutation => { await hold('audit'); return executor.execute(mutation); });
  rows = new Map([['7', { id: '7', name: 'Base', externalid: 'customer-original', isinactive: false, custrecord_nx_json: '{"old":true}' }]]);
  runtime = { accountId: '12345', getCurrentUser: () => ({ role: 3 }) };
  const loaded = (row: Row, copy: boolean) => ({ id: row.id, type: 'customrecord_nx_configuration',
    getValue: ({ fieldId }: any) => (row as any)[fieldId],
    setValue: ({ fieldId, value }: any) => { effects.push({ method: 'setValue', id: row.id, fieldId, value }); (row as any)[fieldId] = value; },
    save: vi.fn(() => { if (copy) row.id = String(nextId++); effects.push({ method: 'save', id: row.id }); rows.set(row.id, { ...row }); return row.id; }),
  });
  record = {
    load: vi.fn(({ id }: any) => loaded({ ...rows.get(String(id))! }, false)),
    copy: vi.fn(({ id }: any) => { effects.push({ method: 'copy', id: String(id) }); return loaded({ ...rows.get(String(id))! }, true); }),
    submitFields: vi.fn(({ id, values }: any) => { effects.push({ method: 'submitFields', id: String(id), value: values }); Object.assign(rows.get(String(id))!, values); return id; }),
  };
  record.load.promise = async (args: any) => { await hold('load'); return record.load(args); };
  const search = { create: ({ filters }: any) => ({ run: () => ({ getRange: ({ start, end }: any) => Array.from(rows.values()).filter(row => filters[0][0] === 'isinactive' ? !row.isinactive : filters[0][1] === 'startswith' ? row.externalid.startsWith(filters[0][2]) : row.externalid === filters[0][2]).slice(start, end).map(row => ({ id: row.id, getValue: () => row.id })) }) }) };
  const nativeUrl = { resolveRecord: ({ recordId }: any) => '/app/common/custom/custrecordentry.nl?rectype=842&id=' + recordId };
  (window as any).require = async (_names: string[], callback: Function) => { await hold('require'); callback(record, search, runtime, nativeUrl); };
  vi.spyOn(window, 'fetch').mockImplementation(async input => {
    const sourceUrl = typeof input === 'object' && 'url' in input ? input.url : String(input);
    const id = new URL(sourceUrl, url).searchParams.get('id')!;
    await hold(id === '20' ? 'backupXml' : 'xml');
    const row = rows.get(id)!;
    const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const xml = '<nsResponse><record id="' + id + '" recordType="customrecord_nx_configuration"><name>' + esc(row.name) + '</name><externalid>' + esc(row.externalid) + '</externalid><isinactive>' + (row.isinactive ? 'T' : 'F') + '</isinactive><custrecord_nx_json>' + esc(row.custrecord_nx_json) + '</custrecord_nx_json></record></nsResponse>';
    const response = new Response(xml, { status: 200, headers: { 'content-type': 'text/xml' } }); Object.defineProperty(response, 'url', { value: new URL(sourceUrl, url).href }); return response;
  });
  seam.send.mockImplementation(async request => {
    if (request.operation.native?.phase !== 'capture' && request.operation.native?.phase !== 'release') lastOperation = request.operation;
    const actualUrl = window.location.href;
    const result = await runPageWriteOperationInBackground(request, { id: 'extension-id', tab: { id: 7, url: actualUrl }, frameId: 0, url: actualUrl });
    settledRequests++;
    if (request.operation.native?.phase !== 'capture' && request.operation.native?.phase !== 'release') responses.push(result);
    return result;
  });
});
afterEach(async () => {
  gate.release?.();
  if (seam.send.mock.calls.length) await vi.waitFor(() => expect(settledRequests).toBe(seam.send.mock.calls.length));
  await scope.dispose(); uninstallAudit?.(); vi.restoreAllMocks(); delete (window as any).require; delete (window as any).nlapiGetFieldValue; delete (window as any).nlapiSetFieldValue; document.body.replaceChildren();
});
function control<T extends HTMLElement>(root: HTMLElement, id: string): T { const element = root.querySelector<T>('[data-testid="' + id + '"]'); if (!element) throw Error('Missing actual control: ' + id); return element; }
function installNativeExecution(mode: string) {
  seam.execute.mockImplementation(async ({ js }: any) => {
    const encoded = /const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze\(([^\n]+)\);/.exec(js[0].code);
    if (!encoded) throw Error('Missing actual envelope');
    beforeNative?.(JSON.parse(encoded[1]).operation);
    const parts = js[0].code.split(original); if (parts.length !== 2) throw Error('Actual serializer must contain one frozen receiver');
    const result = await window.eval(parts[0] + (mode === 'compact' ? compact : original) + parts[1]);
    if (result?.data?.kind !== 'fsmNativeLifetime') nativeResult = result;
    return [{ frameId: 0, result }];
  });
}
async function mountAndDispatch(mode: string, kind: 'update' | 'version' | 'activate' = 'update', dispatch = true, placement: 'direct' | 'workbench' = 'direct', actualAudit = false) {
  installNativeExecution(mode);
  const container = document.createElement('div');
  if (placement === 'workbench') {
    let host = document.getElementById('nsp-command-center');
    if (!host) { host = document.createElement('div'); host.id = 'nsp-command-center'; document.body.append(host); host.attachShadow({ mode: 'open' }); }
    host.shadowRoot!.append(container);
  } else document.body.append(container);
  await renderFsmAccountHost(container, { url, scope }, { close: vi.fn(), openFeature: vi.fn(), setStatus: vi.fn(), setBusy: vi.fn(), setExpanded: vi.fn(), setBeforeLeave: vi.fn() }, {
    listConfigurations: async () => ({ ok: true, data: { items: Array.from(rows.values()).map(snapshot), status: 'complete', nextCursor: null, context, currentRecordId: '7' } }),
    readConfiguration: async ({ id }: any) => ({ ok: true, data: { status: 'complete', snapshot: snapshot(rows.get(id)!), context } }),
    beginHighRiskAction: actualAudit ? undefined : async input => { const intent = createHighRiskAuditEntryV2({ ...input, id: crypto.randomUUID(), status: 'intent-recorded', result: 'Intent recorded' }); seam.durable.highRiskAuditLog.push(intent); return intent; },
    completeHighRiskAction: actualAudit ? undefined : async (intent, outcome) => { const next = createHighRiskAuditEntryV2({ id: intent.id, actionId: intent.actionId, featureId: intent.featureId, operation: intent.operation, pageUrl: intent.pageUrl, targetUrl: intent.targetUrl, target: intent.targetLabel, role: intent.role, riskLevel: intent.riskLevel, timestamp: intent.timestamp, status: outcome.status, result: outcome.result, safeguards: outcome.safeguards ?? intent.safeguards }); seam.durable.highRiskAuditLog = [...seam.durable.highRiskAuditLog.filter((entry: any) => entry.id !== intent.id), next]; return next; },
    readAudit: async () => seam.durable.highRiskAuditLog,
    recoveryStorage: browser.storage.local as any,
    download: vi.fn(),
  });
  if (dispatch) await dispatchHost(container, kind);
  return container;
}
async function dispatchHost(container: HTMLElement, kind: 'update' | 'version' | 'activate' = 'update') {
  control<HTMLButtonElement>(container, 'fsm-source-view').click();
  if (kind !== 'activate') { const draft = control<HTMLTextAreaElement>(container, 'nextservice-draft'); draft.value = '{"new":true}'; draft.dispatchEvent(new Event('input')); }
  control<HTMLButtonElement>(container, kind === 'update' ? 'fsm-account-save' : kind === 'version' ? 'fsm-account-create' : 'fsm-account-activate').click();
  await vi.waitFor(() => expect(container.querySelector('[data-testid="fsm-account-dialog-confirm"]')).toBeTruthy());
  control<HTMLButtonElement>(container, 'fsm-account-dialog-confirm').click();
}
const cases = [
  { name: 'baseline', wait: 'none', change: 'none' },
  { name: 'require-feature-disable', wait: 'require', change: 'disable' },
  { name: 'load-scope-dispose', wait: 'load', change: 'scope' },
  { name: 'exact-source-root-replacement', wait: 'xml', change: 'root' },
  { name: 'exact-source-role-change-control', wait: 'xml', change: 'role' },
  { name: 'after-backup-scope-dispose', wait: 'backupXml', change: 'scope' },
  { name: 'after-backup-role-change-partial-control', wait: 'backupXml', change: 'role' },
  { name: 'require-storage-disable-without-dispose', wait: 'require', change: 'storage' },
  { name: 'require-expiry', wait: 'require', change: 'expiry' },
  { name: 'require-route-change', wait: 'require', change: 'route' },
];
describe.each(['original', 'compact'])('actual host/client/broker/native receiver %s', mode => {
  it.each(['direct', 'workbench'] as const)('normal enabled %s mounted producer completes its current draft', async placement => {
    const container = await mountAndDispatch(mode, 'update', true, placement, true);
    await vi.waitFor(() => expect(container.querySelector('[data-testid="fsm-account-notice"]')?.textContent).toBeTruthy());
    expect(seam.send.mock.calls.some(([request]) => request.operation.native?.phase === 'execute')).toBe(true);
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(nativeResult).toMatchObject({ ok: true, data: { status: 'success', outcome: 'updated' } });
    expect(rows.get('7')!.custrecord_nx_json).toBe('{"new":true}');
    expect(control<HTMLTextAreaElement>(container, 'nextservice-draft').value).toBe('{"new":true}');
    expect(seam.durable.highRiskAuditLog).toHaveLength(1);
    expect(seam.durable.highRiskAuditLog[0]).toMatchObject({ status: 'success', featureId: 'nextservice-config-json', actionId: 'fsmConfigurationUpdateWithBackup' });
  });
  it('known original host cannot refresh its parent during actual producer audit intent storage', async () => {
    gate.kind = 'audit';
    await mountAndDispatch(mode, 'update', true, 'workbench', true);
    await vi.waitFor(() => expect(gate.entered).toBe(true));
    const host = document.getElementById('nsp-command-center')!, parent = document.createElement('aside'); document.body.append(parent); parent.append(host);
    gate.release!();
    await vi.waitFor(() => expect(seam.durable.highRiskAuditLog.some((entry: any) => entry.status !== 'intent-recorded')).toBe(true));
    expect(effects, 'The panel owner before audit must remain the owner before dispatch').toEqual([]);
    expect(rows.get('7')!.custrecord_nx_json).toBe('{"old":true}');
  });
  it.each([3_000, 30_001])('actual producer audit wait of %i ms retains its original absolute deadline', async elapsed => {
    gate.kind = 'audit'; await mountAndDispatch(mode, 'update', true, 'workbench', true);
    await vi.waitFor(() => expect(gate.entered).toBe(true));
    const heldAt = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(heldAt + elapsed);
    gate.release!();
    await vi.waitFor(() => expect(seam.durable.highRiskAuditLog.some((entry: any) => entry.status !== 'intent-recorded')).toBe(true));
    if (elapsed > 30_000) {
      expect(effects).toEqual([]); expect(seam.send).not.toHaveBeenCalled(); expect(rows.get('7')!.custrecord_nx_json).toBe('{"old":true}');
      expect(seam.durable.highRiskAuditLog[0].status).toBe('blocked');
    } else {
      const capture = seam.send.mock.calls.find(([request]) => request.operation.native?.phase === 'capture')![0].operation.native;
      expect(capture.issuedAt).toBeLessThanOrEqual(heldAt); expect(capture.expiresAt).toBe(capture.issuedAt + 30_000);
      expect(nativeResult).toMatchObject({ ok: true, data: { status: 'success', outcome: 'updated' } });
      for (const [request] of seam.send.mock.calls) expect(request.operation.native).toMatchObject({ issuedAt: capture.issuedAt, expiresAt: capture.expiresAt });
    }
  });
  it.each([
    { wait: 'auditRead', change: 'host-parent' },
    { wait: 'require', change: 'host-clone' },
    { wait: 'require', change: 'owner-remove' },
    { wait: 'require', change: 'container-reparent' },
    { wait: 'load', change: 'scope' },
    { wait: 'xml', change: 'role' },
    { wait: 'xml', change: 'route' },
    { wait: 'require', change: 'storage' },
    { wait: 'require', change: 'expiry' },
    { wait: 'backupXml', change: 'scope' },
  ])('known shadow $wait -> $change prevents every NEXT native mutation', async scenario => {
    gate.kind = scenario.wait;
    const container = await mountAndDispatch(mode, 'update', true, 'workbench');
    await vi.waitFor(() => expect(gate.entered).toBe(true));
    const boundary = effects.length, host = document.getElementById('nsp-command-center')!, shadow = host.shadowRoot!;
    const native = (lastOperation ?? seam.send.mock.calls[0][0].operation).native;
    if (scenario.change === 'host-parent') { const parent = document.createElement('aside'); document.body.append(parent); parent.append(host); }
    if (scenario.change === 'host-clone') { const replacement = document.createElement('div'); replacement.id = host.id; const next = replacement.attachShadow({ mode: 'open' }); next.append(container.cloneNode(true)); host.replaceWith(replacement); }
    if (scenario.change === 'owner-remove') {
      container.querySelector('.nsp-fsm-account')!.remove();
      // Only a shadow observer can revoke this idle lease; document observation
      // cannot see the removed child and no native reply has resumed yet.
      await vi.waitFor(() => expect(document.documentElement.hasAttribute('data-nsp-fsm-owner-' + native.leaseId)).toBe(false));
    }
    if (scenario.change === 'container-reparent') document.body.append(container);
    if (scenario.change === 'scope') await scope.dispose();
    if (scenario.change === 'role') runtime.getCurrentUser = () => ({ role: 99 });
    if (scenario.change === 'route') window.history.replaceState(null, '', '/app/center/card.nl?changed=T');
    if (scenario.change === 'storage') { seam.durable.featureToggles['nextservice-config-json'] = false; for (const listener of [...seam.storageListeners]) listener({ featureToggles: { newValue: seam.durable.featureToggles } }, 'local'); }
    if (scenario.change === 'expiry') vi.spyOn(Date, 'now').mockReturnValue(native.expiresAt + 1);
    gate.release!();
    await vi.waitFor(() => expect(seam.send.mock.calls.some(([request]) => request.operation.native?.phase === 'release')).toBe(true));
    await vi.waitFor(() => expect(settledRequests).toBe(seam.send.mock.calls.length));
    expect(effects.slice(boundary), 'Already completed effects remain; no later native API is permitted').toEqual([]);
    expect(rows.get('7')!.custrecord_nx_json).toBe('{"old":true}');
    if (scenario.wait === 'backupXml') expect(nativeResult).toMatchObject({ ok: true, data: { status: 'partial', outcome: 'unknown', backupId: '20' } });
    expect(shadow.host).toBe(host);
  });
  it.each(['capture', 'execute'] as const)('known original host reparent before first %s observation cannot renew ownership', async phase => {
    beforeNative = operation => {
      if (operation.native?.phase !== phase) return;
      beforeNative = undefined;
      const host = document.getElementById('nsp-command-center')!, parent = document.createElement('aside'); document.body.append(parent); parent.append(host);
    };
    await mountAndDispatch(mode, 'update', true, 'workbench');
    await vi.waitFor(() => expect(seam.send.mock.calls.some(([request]) => request.operation.native?.phase === 'release')).toBe(true));
    await vi.waitFor(() => expect(settledRequests).toBe(seam.send.mock.calls.length));
    expect(effects).toEqual([]);
    if (phase === 'capture') expect(seam.send.mock.calls.some(([request]) => request.operation.native?.phase === 'execute')).toBe(false);
  });
  it('known shadow capture tags exact host/root/parents and completion restores owned primitives', async () => {
    let nodes: Node[] = [], key = '';
    beforeNative = operation => {
      if (operation.native?.phase !== 'execute') return;
      beforeNative = undefined;
      const host = document.getElementById('nsp-command-center')!, shadow = host.shadowRoot!, marker = shadow.getElementById(operation.native.leaseId)!;
      nodes = [document.documentElement, marker, marker.parentNode!, marker.parentNode!.parentNode!, host, shadow, host.parentNode!];
      key = '__nsp_fsm_' + operation.native.leaseId;
      expect(operation.native.ownerHostId).toBe('nsp-command-center');
      expect(new Set(nodes).size).toBe(7);
      nodes.forEach((node, index) => { const descriptor = Object.getOwnPropertyDescriptor(node, key)!; expect(descriptor).toMatchObject({ configurable: true, enumerable: false, writable: false }); expect(typeof descriptor.value).toBe('string'); expect(descriptor.value.endsWith('|' + index)).toBe(true); });
    };
    await mountAndDispatch(mode, 'update', true, 'workbench');
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(nativeResult).toMatchObject({ ok: true, data: { status: 'success' } });
    for (const node of nodes) expect(Object.getOwnPropertyDescriptor(node, key)).toBeUndefined();
  });
  it.each(['host', 'shadow', 'host-parent'] as const)('known shadow cleanup preserves a replaced foreign %s primitive', async role => {
    gate.kind = 'require'; await mountAndDispatch(mode, 'update', true, 'workbench');
    await vi.waitFor(() => expect(gate.entered).toBe(true));
    const host = document.getElementById('nsp-command-center')!, node = role === 'host' ? host : role === 'shadow' ? host.shadowRoot! : host.parentNode!;
    const key = '__nsp_fsm_' + lastOperation.native.leaseId;
    Object.defineProperty(node, key, { value: 'foreign-owner', configurable: true, enumerable: false });
    gate.release!(); await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(effects).toEqual([]); expect(Object.getOwnPropertyDescriptor(node, key)!.value).toBe('foreign-owner');
    Reflect.deleteProperty(node, key);
  });
  it('synchronous known-host reparent during the first setter stops the next setter/save', async () => {
    const copy = record.copy.getMockImplementation()!;
    record.copy.mockImplementation((args: any) => {
      const row = copy(args), set = row.setValue;
      row.setValue = (input: any) => { set(input); const host = document.getElementById('nsp-command-center')!, parent = document.createElement('aside'); document.body.append(parent); parent.append(host); };
      return row;
    });
    await mountAndDispatch(mode, 'update', true, 'workbench');
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(effects.map(entry => entry.method)).toEqual(['copy', 'setValue']);
    expect(rows.size).toBe(1); expect(rows.get('7')!.custrecord_nx_json).toBe('{"old":true}');
  });
  it('late A release cannot remove shadow B provenance or unlock its pending native action', async () => {
    installNativeExecution(mode);
    const host = document.createElement('div'); host.id = 'nsp-command-center'; document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' }), root = document.createElement('section'); shadow.append(root);
    const owner = { root, signal: scope.signal, isCurrent: () => root.isConnected }, operation = reviewedFixture();
    const a = registerFsmNativeLifetime(owner)!, b = registerFsmNativeLifetime(owner)!;
    for (const lease of [a, b]) expect(await runRecordWriteOperation({ ...operation, native: { ...lease.native, phase: 'capture' } })).toMatchObject({ ok: true, data: { phase: 'capture' } });
    const bNodes = [document.documentElement, shadow.getElementById(b.native.leaseId)!, root, shadow, host, document.body];
    gate.kind = 'require'; const pendingB = runRecordWriteOperation({ ...operation, native: b.native });
    await vi.waitFor(() => expect(gate.entered).toBe(true));
    a.revoke(); expect(await runRecordWriteOperation({ ...operation, native: { ...a.native, phase: 'release' } })).toMatchObject({ ok: true, data: { phase: 'release' } });
    for (const node of bNodes) expect(Object.getOwnPropertyDescriptor(node, '__nsp_fsm_' + b.native.leaseId)).toMatchObject({ configurable: true, enumerable: false });
    expect(document.documentElement.getAttribute('data-nsp-fsm-owner-' + b.native.leaseId)).toBe(b.native.leaseId);
    gate.release!(); expect(await pendingB).toMatchObject({ ok: true, data: { status: 'success' } });
    b.revoke(); await runRecordWriteOperation({ ...operation, native: { ...b.native, phase: 'release' } });
    for (const node of bNodes) expect(Object.getOwnPropertyDescriptor(node, '__nsp_fsm_' + b.native.leaseId)).toBeUndefined();
    await vi.waitFor(() => expect(seam.storageListeners.size).toBe(0));
  });
  it.each(cases)('$name: zero next mutation after invalidation', async scenario => {
    gate.kind = scenario.wait;
    const container = await mountAndDispatch(mode);
    let boundary = 0;
    if (scenario.wait !== 'none') {
      await vi.waitFor(() => expect(gate.entered).toBe(true)); boundary = effects.length;
      if (scenario.change === 'disable') { seam.durable.featureToggles['nextservice-config-json'] = false; await scope.dispose(); }
      if (scenario.change === 'scope') { await scope.dispose(); expect(container.querySelector('.nsp-fsm-account')).toBeNull(); }
      if (scenario.change === 'role') runtime.getCurrentUser = () => ({ role: 99 });
      if (scenario.change === 'storage') { seam.durable.featureToggles['nextservice-config-json'] = false; for (const listener of [...seam.storageListeners]) listener({ featureToggles: { newValue: seam.durable.featureToggles } }, 'local'); }
      if (scenario.change === 'expiry') vi.spyOn(Date, 'now').mockReturnValue(lastOperation.native.expiresAt + 1);
      if (scenario.change === 'route') window.history.replaceState(null, '', '/app/center/card.nl?changed=T');
      if (scenario.change === 'root') { const next = document.createElement('html'); next.innerHTML = '<head></head><body></body>'; next.querySelector('body')!.append(container); document.documentElement.remove(); document.append(next); }
      gate.release!();
    }
    await vi.waitFor(() => expect(responses.length).toBe(1));
    const nextEffects = effects.slice(boundary);
    const retained = Object.keys(seam.durable).filter(k => k.startsWith('nsp.fsm.recovery') || k.startsWith('fsmMutation'));
    const item: any = { mode, case: scenario.name, boundary, effects, nextEffects, nativeResult, clientResponse: responses[0], rows: Array.from(rows.values()), retained };
    if (scenario.name === 'baseline') {
      expect(nativeResult).toMatchObject({ ok: true, data: { status: 'success', outcome: 'updated' } });
      expect(rows.get('7')!.custrecord_nx_json).toBe('{"new":true}');
      const beforeRecovery = effects.length;
      const { native: _native, ...semantic } = lastOperation;
      item.recovery = await runFsmMutationOperation({ ...semantic, recoverOnly: true }, 30_000, { root: container, signal: scope.signal, isCurrent: () => container.isConnected });
      expect(item.recovery).toMatchObject({ ok: true, data: { status: 'recovered', outcome: 'updated' } });
      item.recoveryEffectCount = effects.length - beforeRecovery;
      expect(item.recoveryEffectCount).toBe(0);
    }
    evidence.push(item);
    if (scenario.name === 'after-backup-role-change-partial-control') {
      expect(nativeResult).toMatchObject({ ok: true, data: { status: 'partial', outcome: 'unknown', backupId: '20' } });
      expect(rows.get('7')!.custrecord_nx_json).toBe('{"old":true}');
      expect(rows.get('20')!.isinactive).toBe(true);
    }
    if (scenario.name === 'after-backup-scope-dispose') {
      expect(nativeResult).toMatchObject({ ok: true, data: { status: 'partial', outcome: 'unknown', backupId: '20' } });
      expect(rows.get('7')!.custrecord_nx_json).toBe('{"old":true}');
      expect(retained.some(key => key.startsWith('nsp.fsm.recovery'))).toBe(true);
    }
    if (scenario.change !== 'none') expect(nextEffects, 'No real native copy/set/save/submit may follow this invalidation').toEqual([]);
  });
  it.each(['version', 'activate'] as const)('valid real host %s and fresh read-only recovery', async kind => {
    if (kind === 'activate') rows.get('7')!.isinactive = true;
    const container = await mountAndDispatch(mode, kind);
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(nativeResult).toMatchObject({ ok: true, data: { status: 'success', outcome: kind === 'version' ? 'version-created' : 'activated' } });
    const before = effects.length;
    const { native: oldNative, ...semantic } = lastOperation;
    const recovery = await runFsmMutationOperation({ ...semantic, recoverOnly: true }, 30_000, { root: container, signal: scope.signal, isCurrent: () => container.isConnected });
    expect(recovery).toMatchObject({ ok: true, data: { status: 'recovered' } });
    expect(lastOperation.native.leaseId).not.toBe(oldNative.leaseId);
    expect(effects).toHaveLength(before);
  });
  it.each(['capture', 'execute'] as const)('root replaced before first native %s observation cannot refresh owner', async phase => {
    beforeNative = operation => {
      if (operation.native?.phase !== phase) return;
      beforeNative = undefined;
      const replacement = document.documentElement.cloneNode(true);
      document.documentElement.remove(); document.append(replacement);
    };
    await mountAndDispatch(mode);
    await vi.waitFor(() => expect(seam.send.mock.calls.some(([request]) => request.operation.native?.phase === 'release')).toBe(true));
    await vi.waitFor(() => expect(settledRequests).toBe(seam.send.mock.calls.length));
    expect(effects).toEqual([]);
    if (phase === 'capture') expect(seam.send.mock.calls.some(([request]) => request.operation.native?.phase === 'execute')).toBe(false);
  });
  it.each(['disable', 'expiry'])('%s while another real host is queued cannot start a next native mutation', async invalidation => {
    const first = await mountAndDispatch(mode, 'update', false), second = await mountAndDispatch(mode, 'update', false);
    gate.kind = 'require'; await dispatchHost(first);
    await vi.waitFor(() => expect(gate.entered).toBe(true));
    await dispatchHost(second);
    await vi.waitFor(() => expect(seam.send.mock.calls.filter(([request]) => request.operation.native?.phase === 'capture')).toHaveLength(2));
    if (invalidation === 'disable') {
      seam.durable.featureToggles['nextservice-config-json'] = false;
      for (const listener of [...seam.storageListeners]) listener({ featureToggles: { newValue: seam.durable.featureToggles } }, 'local');
    } else vi.spyOn(Date, 'now').mockReturnValue(Math.max(...seam.send.mock.calls.map(([request]) => request.operation.native.expiresAt)) + 1);
    gate.release!();
    await vi.waitFor(() => expect(seam.send.mock.calls.filter(([request]) => request.operation.native?.phase === 'release')).toHaveLength(2));
    await vi.waitFor(() => expect(settledRequests).toBe(seam.send.mock.calls.length));
    expect(effects).toEqual([]);
  });
  it('late A cleanup cannot revoke B on the same native root', async () => {
    installNativeExecution(mode);
    const root = document.createElement('div'); document.body.append(root);
    const owner = { root, signal: scope.signal, isCurrent: () => root.isConnected };
    const operation = reviewedFixture();
    const a = registerFsmNativeLifetime(owner)!, b = registerFsmNativeLifetime(owner)!;
    for (const lease of [a, b]) expect(await runRecordWriteOperation({ ...operation, native: { ...lease.native, phase: 'capture' } })).toMatchObject({ ok: true, data: { phase: 'capture' } });
    const bNodes = [document.documentElement, document.getElementById(b.native.leaseId)!, root, root.parentNode!];
    gate.kind = 'require';
    const pendingB = runRecordWriteOperation({ ...operation, native: b.native });
    await vi.waitFor(() => expect(gate.entered).toBe(true));
    a.revoke();
    expect(await runRecordWriteOperation({ ...operation, native: { ...a.native, phase: 'release' } })).toMatchObject({ ok: true, data: { phase: 'release' } });
    expect(document.documentElement.getAttribute('data-nsp-fsm-owner-' + b.native.leaseId)).toBe(b.native.leaseId);
    expect(window.eval('Object.getOwnPropertyDescriptor(document.documentElement,' + JSON.stringify('__nsp_fsm_' + b.native.leaseId) + ').enumerable')).toBe(false);
    for (const node of bNodes) expect(Object.getOwnPropertyDescriptor(node, '__nsp_fsm_' + b.native.leaseId)).toMatchObject({ enumerable: false, configurable: true });
    gate.release!(); expect(await pendingB).toMatchObject({ ok: true, data: { status: 'success' } });
    b.revoke(); await runRecordWriteOperation({ ...operation, native: { ...b.native, phase: 'release' } });
    expect(seam.storageListeners.size).toBe(0);
    for (const node of bNodes) expect(Object.getOwnPropertyDescriptor(node, '__nsp_fsm_' + b.native.leaseId)).toBeUndefined();
    for (const lease of [a, b]) {
      expect(document.documentElement.hasAttribute('data-nsp-fsm-owner-' + lease.native.leaseId)).toBe(false);
      expect(window.eval('Object.getOwnPropertyDescriptor(document.documentElement,' + JSON.stringify('__nsp_fsm_' + lease.native.leaseId) + ')')).toBeUndefined();
    }
  });
  it('attribute-only forged execution has no MAIN capture provenance', async () => {
    installNativeExecution(mode); const operation = reviewedFixture();
    const issuedAt = Date.now(); operation.native = { phase: 'execute', leaseId: 'nsp_fsm_' + 'a'.repeat(32), issuedAt, expiresAt: issuedAt + 30_000 };
    document.documentElement.setAttribute('data-nsp-fsm-owner-' + operation.native.leaseId, operation.native.leaseId);
    const result = await runPageWriteOperationInBackground({ type: PAGE_WRITE_OPERATION_REQUEST, source: PAGE_WRITE_OPERATION_SOURCE, correlationId: 'nsp_write_forged_fsm', pageUrl: url, operation, timeoutMs: 30_000 }, { id: 'extension-id', tab: { id: 7, url }, frameId: 0, url });
    expect(result?.result).toMatchObject({ ok: false }); expect(effects).toEqual([]);
    document.documentElement.removeAttribute('data-nsp-fsm-owner-' + operation.native.leaseId);
  });
  it.each(['lease', 'frame', 'duplicate-frame'])('forged capture %s result cannot authorize execute', async mismatch => {
    installNativeExecution(mode); const native = seam.execute.getMockImplementation()!;
    seam.execute.mockImplementation(async input => {
      const result = await native(input);
      if (result[0].result?.data?.phase !== 'capture') return result;
      if (mismatch === 'lease') result[0].result.data.leaseId = 'nsp_fsm_' + 'f'.repeat(32);
      if (mismatch === 'frame') result[0].frameId = 999;
      return mismatch === 'duplicate-frame' ? [result[0], result[0]] : result;
    });
    const root = document.createElement('div'); document.body.append(root);
    expect(await runFsmMutationOperation(reviewedFixture(), 30_000, { root, signal: scope.signal, isCurrent: () => root.isConnected })).toMatchObject({ ok: true, data: { status: 'blocked', outcome: 'unchanged' } });
    expect(seam.send.mock.calls.some(([request]) => request.operation.native?.phase === 'execute')).toBe(false);
    expect(effects).toEqual([]); expect(seam.storageListeners.size).toBe(0);
  });
  it('revocation within the first native setter stops every following setter/save', async () => {
    const copy = record.copy.getMockImplementation()!;
    record.copy.mockImplementation((args: any) => { const row = copy(args), set = row.setValue; row.setValue = (input: any) => { set(input); void scope.dispose(); }; return row; });
    await mountAndDispatch(mode);
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(effects.map(entry => entry.method)).toEqual(['copy', 'setValue']);
    expect(rows.size).toBe(1); expect(rows.get('7')!.custrecord_nx_json).toBe('{"old":true}');
  });
  it('synchronous owner removal is observed before the next setter without waiting for MutationObserver', async () => {
    const copy = record.copy.getMockImplementation()!;
    record.copy.mockImplementation((args: any) => { const row = copy(args), set = row.setValue; row.setValue = (input: any) => { set(input); document.querySelector('.nsp-fsm-account')!.remove(); }; return row; });
    await mountAndDispatch(mode);
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(effects.map(entry => entry.method)).toEqual(['copy', 'setValue']); expect(rows.size).toBe(1);
  });
  it('a cloned owner witness before first execute observation cannot inherit MAIN provenance', async () => {
    beforeNative = operation => {
      if (operation.native?.phase !== 'execute') return;
      beforeNative = undefined;
      const owner = document.getElementById(operation.native.leaseId)!.parentElement!;
      owner.replaceWith(owner.cloneNode(true));
    };
    await mountAndDispatch(mode);
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(responses[0].result).toMatchObject({ ok: false }); expect(effects).toEqual([]);
  });
  it.each(['marker', 'owner'] as const)('original %s moved before first execute observation cannot refresh its captured parent', async moved => {
    let movedOriginal = false;
    beforeNative = operation => {
      if (operation.native?.phase !== 'execute') return;
      beforeNative = undefined;
      const marker = document.getElementById(operation.native.leaseId)!;
      const owner = marker.parentElement!;
      const successor = document.createElement('section'); document.body.append(successor);
      successor.append(moved === 'marker' ? marker : owner);
      movedOriginal = true;
    };
    await mountAndDispatch(mode);
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(movedOriginal).toBe(true);
    expect(effects, 'Original nodes must not acquire a new owner/container at first native observation').toEqual([]);
    expect(rows.get('7')!.custrecord_nx_json).toBe('{"old":true}');
  });
  it.each(['marker', 'owner'] as const)('original %s reparented within a synchronous setter stops the next mutation', async moved => {
    const copy = record.copy.getMockImplementation()!;
    record.copy.mockImplementation((args: any) => {
      const row = copy(args), set = row.setValue;
      row.setValue = (input: any) => {
        set(input);
        const marker = document.getElementById(lastOperation.native.leaseId)!;
        const successor = document.createElement('section'); document.body.append(successor);
        successor.append(moved === 'marker' ? marker : marker.parentElement!);
      };
      return row;
    });
    await mountAndDispatch(mode);
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(effects.map(entry => entry.method)).toEqual(['copy', 'setValue']);
    expect(rows.size).toBe(1); expect(rows.get('7')!.custrecord_nx_json).toBe('{"old":true}');
  });
  it('restore-only cleanup preserves a replaced foreign descriptor', async () => {
    gate.kind = 'require'; await mountAndDispatch(mode);
    await vi.waitFor(() => expect(gate.entered).toBe(true));
    const key = '__nsp_fsm_' + lastOperation.native.leaseId;
    window.eval('Object.defineProperty(document.documentElement,' + JSON.stringify(key) + ',{value:"foreign-owner",configurable:true,enumerable:false})');
    gate.release!(); await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(effects).toEqual([]);
    expect(window.eval('Object.getOwnPropertyDescriptor(document.documentElement,' + JSON.stringify(key) + ').value')).toBe('foreign-owner');
    window.eval('delete document.documentElement[' + JSON.stringify(key) + ']');
  });
  it('capture tags all four bounded roles and normal completion cleans each original node', async () => {
    let nodes: Node[] = [], key = '';
    beforeNative = operation => {
      if (operation.native?.phase !== 'execute') return;
      beforeNative = undefined;
      const marker = document.getElementById(operation.native.leaseId)!;
      nodes = [document.documentElement, marker, marker.parentNode!, marker.parentNode!.parentNode!];
      key = '__nsp_fsm_' + operation.native.leaseId;
      expect(new Set(nodes).size).toBe(4);
      nodes.forEach((node, index) => {
        const descriptor = Object.getOwnPropertyDescriptor(node, key)!;
        expect(descriptor).toMatchObject({ configurable: true, enumerable: false, writable: false });
        expect(typeof descriptor.value).toBe('string'); expect(descriptor.value.endsWith('|' + index)).toBe(true);
      });
    };
    await mountAndDispatch(mode);
    await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(nativeResult).toMatchObject({ ok: true, data: { status: 'success' } });
    expect(nodes).toHaveLength(4);
    for (const node of nodes) expect(Object.getOwnPropertyDescriptor(node, key)).toBeUndefined();
  });
  it.each(['owner', 'container'] as const)('cleanup preserves a replaced foreign %s primitive', async role => {
    gate.kind = 'require'; await mountAndDispatch(mode);
    await vi.waitFor(() => expect(gate.entered).toBe(true));
    const marker = document.getElementById(lastOperation.native.leaseId)!;
    const node = role === 'owner' ? marker.parentNode! : marker.parentNode!.parentNode!;
    const key = '__nsp_fsm_' + lastOperation.native.leaseId;
    Object.defineProperty(node, key, { value: 'foreign-owner', configurable: true, enumerable: false });
    gate.release!(); await vi.waitFor(() => expect(responses.length).toBe(1));
    expect(effects).toEqual([]); expect(Object.getOwnPropertyDescriptor(node, key)!.value).toBe('foreign-owner');
    Reflect.deleteProperty(node, key);
  });
  it('content compares the original direct parent after native capture', async () => {
    installNativeExecution(mode);
    const originalContainer = document.createElement('div'), successor = document.createElement('section'), owner = document.createElement('article');
    document.body.append(originalContainer, successor); originalContainer.append(owner);
    beforeNative = operation => {
      if (operation.native?.phase !== 'capture') return;
      beforeNative = undefined; successor.append(owner);
    };
    expect(await runFsmMutationOperation(reviewedFixture(), 30_000, { root: owner, signal: scope.signal, isCurrent: () => owner.isConnected })).toMatchObject({ ok: true, data: { status: 'blocked', outcome: 'unchanged' } });
    expect(owner.parentNode).toBe(successor);
    expect(seam.send.mock.calls.some(([request]) => request.operation.native?.phase === 'execute')).toBe(false);
    expect(effects).toEqual([]);
  });
  it('overlapping native-root and container roles are deduplicated without renewing either identity', async () => {
    installNativeExecution(mode); const owner = document.body;
    let nodes: Node[] = [], key = '';
    beforeNative = operation => {
      if (operation.native?.phase !== 'execute') return;
      beforeNative = undefined;
      const marker = document.getElementById(operation.native.leaseId)!;
      nodes = [document.documentElement, marker, owner]; key = '__nsp_fsm_' + operation.native.leaseId;
      expect(Object.getOwnPropertyDescriptor(document.documentElement, key)!.value.endsWith('|0,3')).toBe(true);
    };
    expect(await runFsmMutationOperation(reviewedFixture(), 30_000, { root: owner, signal: scope.signal, isCurrent: () => owner.isConnected })).toMatchObject({ ok: true, data: { status: 'success', outcome: 'version-created' } });
    expect(nodes).toHaveLength(3);
    for (const node of nodes) expect(Object.getOwnPropertyDescriptor(node, key)).toBeUndefined();
  });
});

function reviewedFixture(): FsmMutationOperation {
  const row = rows.get('7')!;
  const operation: FsmMutationOperation = { kind: 'fsmConfigurationCreateVersion', operationId: crypto.randomUUID(), context, url,
    expected: expectedFromSnapshot(snapshot(row)), source: '{"version":2}', version: { name: 'Base v2', externalId: 'raccodeck:fsm:v1:7:version:2:source:7' }, audit: { intentId: crypto.randomUUID(), payloadHash: '' } };
  operation.audit.payloadHash = fsmMutationPayloadHash(operation);
  seam.durable.highRiskAuditLog.push(createHighRiskAuditEntryV2({ id: operation.audit.intentId, actionId: operation.kind, featureId: 'nextservice-config-json', operation: operation.kind,
    pageUrl: url, targetUrl: url, target: 'FSM record 7', role: '3', riskLevel: 'write', status: 'intent-recorded', result: 'Intent recorded',
    safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false, payload: { hash: operation.audit.payloadHash as `sha256:${string}`, marker: `fsm:${operation.operationId}` } } }));
  return operation;
}
it.each(['missing', 'long', 'extra', 'phase', 'token'])('rejects %s native transport lifetime before dispatch', async malformed => {
  const operation = reviewedFixture();
  const issuedAt = Date.now(); const native: any = { phase: 'execute', leaseId: 'nsp_fsm_' + 'a'.repeat(32), issuedAt, expiresAt: issuedAt + 30_000 };
  if (malformed === 'long') native.expiresAt++;
  if (malformed === 'extra') native.permission = true;
  if (malformed === 'phase') native.phase = 'save';
  if (malformed === 'token') native.leaseId = '__proto__';
  if (malformed !== 'missing') operation.native = native;
  expect(validateWriteOperation(operation)).toBe(false);
  const result = await runPageWriteOperationInBackground({ type: PAGE_WRITE_OPERATION_REQUEST, source: PAGE_WRITE_OPERATION_SOURCE, correlationId: 'nsp_write_bad_fsm_schema', pageUrl: url, operation, timeoutMs: 30_000 }, { id: 'extension-id', tab: { id: 7, url }, frameId: 0, url });
  expect(result).toBeUndefined(); expect(seam.execute).not.toHaveBeenCalled(); expect(effects).toEqual([]);
});
it('semantic callers cannot obtain a native write without a real owner', async () => {
  expect(await runFsmMutationOperation(reviewedFixture())).toMatchObject({ ok: true, data: { status: 'blocked', outcome: 'unchanged' } });
  expect(seam.send).not.toHaveBeenCalled(); expect(effects).toEqual([]);
});
it('an owner in another document is unavailable instead of being retargeted', () => {
  const other = document.implementation.createHTMLDocument('other'); const root = other.createElement('section'); other.body.append(root);
  expect(registerFsmNativeLifetime({ root, signal: scope.signal, isCurrent: () => true })).toBeUndefined();
  expect(seam.send).not.toHaveBeenCalled();
});
it.each(['foreign', 'closed', 'nested', 'duplicate'] as const)('%s shadow owner is explicitly unavailable without transport', shape => {
  const host = document.createElement('div'); host.id = shape === 'foreign' ? 'foreign-workbench' : 'nsp-command-center';
  if (shape === 'nested') { const outer = document.createElement('div'); document.body.append(outer); outer.attachShadow({ mode: 'open' }).append(host); }
  else document.body.append(host);
  if (shape === 'duplicate') { const duplicate = document.createElement('div'); duplicate.id = host.id; document.body.append(duplicate); duplicate.attachShadow({ mode: 'open' }); }
  const tree = host.attachShadow({ mode: shape === 'closed' ? 'closed' : 'open' }), root = document.createElement('section'); tree.append(root);
  expect(registerFsmNativeLifetime({ root, signal: scope.signal, isCurrent: () => true })).toBeUndefined();
  expect(seam.send).not.toHaveBeenCalled(); expect(effects).toEqual([]);
});

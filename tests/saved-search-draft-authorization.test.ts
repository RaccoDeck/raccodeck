// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn(), execute: vi.fn(), executeScript: vi.fn() }));
const browserMock = vi.hoisted(() => ({
  runtime: { id: 'extension-id', sendMessage: mocks.send },
  storage: { local: { get: mocks.get } },
  userScripts: { execute: mocks.execute as typeof mocks.execute | undefined },
  scripting: { executeScript: mocks.executeScript as typeof mocks.executeScript | undefined },
}));
vi.mock('wxt/browser', () => ({ browser: browserMock }));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  getSavedSearchDraftAuthorizationError,
  getSavedSearchDraftRuntimeError,
  getSavedSearchDraftRuntimeSignal,
  registerSavedSearchDraftRuntime,
} from '../src/core/write/saved-search-draft-authorization';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import type { SavedSearchDraftOperation } from '../src/core/page-bridge/saved-search-draft-contract';
import {
  PAGE_WRITE_OPERATION_REQUEST, PAGE_WRITE_OPERATION_RESPONSE, PAGE_WRITE_OPERATION_SOURCE,
  type PageWriteOperationRequest,
} from '../src/core/messaging/page-write-operations';
import writerEntry from '../src/modules/saved-search-draft-editor/module.entry';
import { savedSearchDraftEditorManifest } from '../src/modules/saved-search-draft-editor/module.manifest';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';

const PAGE_URL = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T';
const WRITER = 'saved-search-draft-editor';
const INSPECTOR = 'field-option-inspector';
const EXCLUSIONS = 'role-account-feature-exclusions';
const hash = 'a'.repeat(64);
const auditId = 'draft-auth-intent';
const scopes: LifecycleScope[] = [];
let state: Record<string, unknown>;

function scope(): LifecycleScope {
  const value = new LifecycleScope();
  scopes.push(value);
  return value;
}
function grant(): LifecycleScope {
  const value = scope();
  registerSavedSearchDraftRuntime(document, PAGE_URL, value);
  return value;
}
function operation(kind: SavedSearchDraftOperation['kind'] = 'savedSearchDraftSnapshot'): SavedSearchDraftOperation {
  const request = { action: 'add' as const, dropdownName: 'rffield' as const, inputId: 'inpt_rffield_15', fieldValues: ['email'], url: PAGE_URL };
  return kind === 'savedSearchDraftSnapshot' ? { ...request, kind } : { ...request, kind, expectedHash: hash, auditId, cancelMarkerId: 'nsp-draft-fixture' };
}
function intent() {
  return createHighRiskAuditEntryV2({
    id: auditId, featureId: WRITER, actionId: 'edit-current-draft', operation: 'savedSearchDraftEdit',
    riskLevel: 'write', status: 'intent-recorded', pageUrl: PAGE_URL, targetUrl: PAGE_URL,
    target: 'saved-search-draft:rffield', result: 'Intent recorded.',
    safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false, payload: { hash: `sha256:${hash}`, marker: 'saved-search-draft:add' } },
  });
}
function result(kind: SavedSearchDraftOperation['kind']) {
  return kind === 'savedSearchDraftSnapshot'
    ? { ok: true, data: { kind, action: 'add', hash } }
    : { ok: true, data: { kind, action: 'add', outcome: 'applied', affectedCount: 1, line: 0 } };
}
function request(kind: SavedSearchDraftOperation['kind']): PageWriteOperationRequest {
  return { correlationId: 'nsp_write_draft_auth', operation: operation(kind), pageUrl: PAGE_URL, source: PAGE_WRITE_OPERATION_SOURCE, type: PAGE_WRITE_OPERATION_REQUEST, timeoutMs: 2000 };
}
function sender() {
  return { id: 'extension-id', frameId: 0, tab: { id: 42, url: PAGE_URL }, url: PAGE_URL };
}
function exclude(rules: unknown[]): void {
  state = {
    featureToggles: { [WRITER]: true, [INSPECTOR]: true, [EXCLUSIONS]: true },
    featureSettings: { [EXCLUSIONS]: { policyJson: JSON.stringify({ rules }) } },
  };
}
function firefoxFallback(): ReturnType<typeof vi.fn> {
  const execute = vi.fn(async () => result('savedSearchDraftSnapshot'));
  const AsyncFunction = function () { return execute; };
  Object.defineProperty(window, 'wrappedJSObject', {
    configurable: true,
    value: { Function: vi.fn(() => () => AsyncFunction) },
  });
  mocks.send.mockImplementation(async (message: PageWriteOperationRequest) => ({
    correlationId: message.correlationId, source: PAGE_WRITE_OPERATION_RESPONSE,
    fallback: 'firefox-main', result: { ok: false, error: 'No background engine.' },
  }));
  return execute;
}

beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(PAGE_URL);
  document.body.innerHTML = '<form><input id="inpt_rffield_15"></form>';
  state = { featureToggles: { [WRITER]: true, [INSPECTOR]: true }, highRiskAuditLog: [intent()] };
  mocks.get.mockImplementation(async () => state);
  browserMock.userScripts.execute = mocks.execute;
  browserMock.scripting.executeScript = mocks.executeScript;
  vi.stubGlobal('chrome', undefined);
});
afterEach(async () => {
  await Promise.all(scopes.splice(0).map((value) => value.dispose()));
  Reflect.deleteProperty(window, 'wrappedJSObject');
  vi.unstubAllGlobals();
});

describe('explicit draft writer activation and exclusions (real storage authorization)', () => {
  it('adds a separate default-off write capability with the inspector dependency', () => {
    expect(savedSearchDraftEditorManifest).toMatchObject({
      id: WRITER, defaultEnabled: false, riskLevel: 'write', requiredFeatureIds: [INSPECTOR], cleanupRequired: true,
    });
  });

  it.each([
    {}, { [INSPECTOR]: true }, { [INSPECTOR]: true, [WRITER]: false },
    { [INSPECTOR]: false, [WRITER]: true }, { [INSPECTOR]: true, [WRITER]: 'true' }, null, [],
  ])('does not treat historical or malformed preferences as writer consent: %j', async (toggles) => {
    state = { featureToggles: toggles };
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL)).toMatch(/Enable/);
  });

  it('uses fresh storage for each check and fails closed when it is unreadable', async () => {
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL)).toBeUndefined();
    state = { featureToggles: { [INSPECTOR]: true } };
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL)).toBeDefined();
    mocks.get.mockRejectedValue(new Error('offline'));
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL)).toMatch(/could not be verified/);
    expect(mocks.get).toHaveBeenCalledTimes(3);
  });

  it.each([INSPECTOR, WRITER])('honors active exclusions of %s', async (id) => {
    exclude([{ featureIds: [id], accountIds: ['12345'] }]);
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL)).toMatch(/excluded/);
  });

  it('blocks potentially applicable unknown roles, but not unrelated or disabled rules', async () => {
    exclude([{ featureIds: [WRITER], roles: ['Administrator'], accountIds: ['12345'] }]);
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL)).toMatch(/role exclusion/);
    exclude([{ featureIds: [WRITER], roles: ['Administrator'], accountIds: ['99999'] }]);
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL)).toBeUndefined();
    exclude([{ featureIds: [WRITER], roles: ['Administrator'], enabled: false }]);
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL)).toBeUndefined();
  });

  it.each(['{', '{"rules":[null]}', '{"rules":[{"featureIds":["saved-search-draft-editor"]}]}', 3])('rejects invalid active exclusion data: %j', async (policyJson) => {
    state = {
      featureToggles: { [WRITER]: true, [INSPECTOR]: true, [EXCLUSIONS]: true },
      featureSettings: { [EXCLUSIONS]: { policyJson } },
    };
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL)).toBeDefined();
  });

  it.each(['http://12345.app.netsuite.com/app/common/search/search.nl', 'https://evil.example/app/common/search/search.nl', 'https://12345.app.netsuite.com/app/center/card.nl', 'https://12345.app.netsuite.com:444/app/common/search/search.nl'])('rejects the wrong page without reading storage: %s', async (url) => {
    expect(await getSavedSearchDraftAuthorizationError(url)).toBeDefined();
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

describe('durable draft intent authorization', () => {
  it('requires no intent for snapshots, but a matching recent V2 intent for apply', async () => {
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL, operation('savedSearchDraftApply'))).toBeUndefined();
    state.highRiskAuditLog = [];
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL, operation())).toBeUndefined();
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL, operation('savedSearchDraftApply'))).toMatch(/audit intent/);
  });

  it.each([
    { id: 'other' }, { schemaVersion: 1 }, { featureId: INSPECTOR }, { actionId: 'different-action' },
    { operation: 'savedSearchSavePreview' }, { status: 'success' }, { status: 'blocked' },
    { status: 'delegation-authorized' }, { riskLevel: 'debug' },
    { pageUrl: PAGE_URL.replace('id=42', 'id=43') }, { targetUrl: PAGE_URL.replace('id=42', 'id=43') },
    { safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false, payload: { hash: `sha256:${'b'.repeat(64)}`, marker: 'saved-search-draft:add' } } },
    { safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false, payload: { hash: `sha256:${hash}`, marker: 'saved-search-draft:remove' } } },
  ])('refuses unrelated, completed or forged intent fields: %j', async (change) => {
    state.highRiskAuditLog = [{ ...intent(), ...change }];
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL, operation('savedSearchDraftApply'))).toMatch(/audit intent/);
  });

  it.each([-31_000, 1000])('refuses an expired or future intent (%i ms)', async (offset) => {
    state.highRiskAuditLog = [{ ...intent(), timestamp: new Date(Date.now() + offset).toISOString() }];
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL, operation('savedSearchDraftApply'))).toMatch(/audit intent/);
  });

  it('rejects duplicate IDs and apply missing its intent ID rather than guessing', async () => {
    state.highRiskAuditLog = [intent(), intent()];
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL, operation('savedSearchDraftApply'))).toMatch(/audit intent/);
    state.highRiskAuditLog = [intent()];
    expect(await getSavedSearchDraftAuthorizationError(PAGE_URL, { ...operation('savedSearchDraftApply'), auditId: undefined })).toMatch(/audit intent/);
  });
});

describe('scope-owned draft editing session (real lifecycle entrypoints)', () => {
  it('exposes the existing lifetime only while its grant remains active', async () => {
    expect(getSavedSearchDraftRuntimeSignal(PAGE_URL)).toBeUndefined();
    const owningScope = grant();
    expect(getSavedSearchDraftRuntimeSignal(PAGE_URL)).toBe(owningScope.signal);
    expect(getSavedSearchDraftRuntimeSignal(PAGE_URL.replace('id=42', 'id=43'))).toBeUndefined();
    const cleanup = owningScope.dispose();
    expect(owningScope.signal.aborted).toBe(true);
    expect(getSavedSearchDraftRuntimeSignal(PAGE_URL)).toBeUndefined();
    await cleanup;
  });

  it('registers only one grant for enable/page hooks without performing any read or write', async () => {
    const owningScope = scope();
    const add = vi.spyOn(owningScope, 'add');
    const context = { url: PAGE_URL, scope: owningScope };
    await writerEntry.onEnable?.(context);
    await writerEntry.onPageLoad?.(context);
    expect(add).toHaveBeenCalledTimes(1);
    expect(getSavedSearchDraftRuntimeError(PAGE_URL)).toBeUndefined();
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    const cleanup = owningScope.dispose();
    expect(getSavedSearchDraftRuntimeError(PAGE_URL)).toBeDefined();
    await cleanup;
  });

  it('does not let old cleanup revoke a replacement scope or resurrect an aborted scope', async () => {
    const oldScope = grant();
    const currentScope = grant();
    await oldScope.dispose();
    expect(getSavedSearchDraftRuntimeError(PAGE_URL)).toBeUndefined();
    await currentScope.dispose();
    registerSavedSearchDraftRuntime(document, PAGE_URL, oldScope);
    expect(getSavedSearchDraftRuntimeError(PAGE_URL)).toBeDefined();
  });

  it('rejects navigation or replacement of the granted document root', () => {
    grant();
    window.history.replaceState(null, '', '/app/common/search/search.nl?id=43&e=T');
    expect(getSavedSearchDraftRuntimeError(PAGE_URL)).toBeDefined();
    window.history.replaceState(null, '', PAGE_URL);
    const root = document.documentElement;
    const replacement = root.cloneNode(true);
    document.removeChild(root);
    document.appendChild(replacement);
    expect(getSavedSearchDraftRuntimeError(PAGE_URL)).toBeDefined();
  });
});

describe('draft transport authorization (real boundaries; native execution stubbed)', () => {
  it.each(['savedSearchDraftSnapshot', 'savedSearchDraftApply'] as const)('blocks %s before Chrome engines or a Firefox fallback is offered', async (kind) => {
    state = { featureToggles: { [INSPECTOR]: true } };
    expect(await runPageWriteOperationInBackground(request(kind), sender())).toMatchObject({ result: { ok: false }, fallback: undefined });
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.executeScript).not.toHaveBeenCalled();
    browserMock.userScripts.execute = undefined;
    browserMock.scripting.executeScript = undefined;
    expect(await runPageWriteOperationInBackground(request(kind), sender())).toMatchObject({ result: { ok: false }, fallback: undefined });
  });

  it.each(['savedSearchDraftSnapshot', 'savedSearchDraftApply'] as const)('allows activated %s through the validated background engine', async (kind) => {
    mocks.execute.mockResolvedValue([{ frameId: 0, result: result(kind) }]);
    expect(await runPageWriteOperationInBackground(request(kind), sender())).toMatchObject({ result: result(kind) });
    expect(mocks.execute).toHaveBeenCalledOnce();
  });

  it('rejects a mismatched sender before checking feature storage', async () => {
    expect(await runPageWriteOperationInBackground(request('savedSearchDraftSnapshot'), { ...sender(), url: PAGE_URL.replace('id=42', 'id=43') })).toMatchObject({ result: { ok: false } });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('blocks apply without durable intent before either engine or Firefox fallback', async () => {
    state.highRiskAuditLog = [];
    expect(await runPageWriteOperationInBackground(request('savedSearchDraftApply'), sender())).toMatchObject({ result: { ok: false }, fallback: undefined });
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.executeScript).not.toHaveBeenCalled();
    browserMock.userScripts.execute = undefined;
    browserMock.scripting.executeScript = undefined;
    expect(await runPageWriteOperationInBackground(request('savedSearchDraftApply'), sender())).toMatchObject({ result: { ok: false }, fallback: undefined });
  });

  it('requires active content ownership even when stored toggles are enabled', async () => {
    expect(await runRecordWriteOperation(operation())).toMatchObject({ ok: false });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('stops before dispatch if the page scope is aborted during authorization', async () => {
    const owningScope = grant();
    mocks.get.mockImplementation(async () => { await owningScope.dispose(); return state; });
    expect(await runRecordWriteOperation(operation())).toMatchObject({ ok: false });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('returns an authorized snapshot through the ordinary content/background roundtrip', async () => {
    grant();
    mocks.send.mockImplementation(async (message: PageWriteOperationRequest) => ({ correlationId: message.correlationId, source: PAGE_WRITE_OPERATION_RESPONSE, result: result('savedSearchDraftSnapshot') }));
    expect(await runRecordWriteOperation(operation())).toEqual(result('savedSearchDraftSnapshot'));
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });

  it('does not launch Firefox fallback after the scope is disposed during messaging', async () => {
    const owningScope = grant();
    const execute = firefoxFallback();
    const fallback = mocks.send.getMockImplementation()!;
    mocks.send.mockImplementation(async (message) => { await owningScope.dispose(); return fallback(message); });
    expect(await runRecordWriteOperation(operation())).toMatchObject({ ok: false });
    expect(execute).not.toHaveBeenCalled();
  });

  it('rechecks storage immediately before Firefox fallback execution', async () => {
    grant();
    const execute = firefoxFallback();
    mocks.get.mockResolvedValueOnce(state).mockResolvedValueOnce(state).mockResolvedValue({ featureToggles: { [INSPECTOR]: true } });
    expect(await runRecordWriteOperation(operation())).toMatchObject({ ok: false });
    expect(execute).not.toHaveBeenCalled();
  });

  it('allows Firefox when activated and discards a result after its scope retires', async () => {
    const owningScope = grant();
    const execute = firefoxFallback();
    expect(await runRecordWriteOperation(operation())).toEqual(result('savedSearchDraftSnapshot'));
    expect(execute).toHaveBeenCalledOnce();
    execute.mockImplementation(async () => { await owningScope.dispose(); return result('savedSearchDraftSnapshot'); });
    expect(await runRecordWriteOperation(operation())).toMatchObject({ ok: false });
    expect(execute).toHaveBeenCalledTimes(2);
  });
});

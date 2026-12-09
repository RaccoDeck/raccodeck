// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window as FixtureWindow } from 'happy-dom';
import { AuditStorageMutationExecutor, runAuditStorageMutationInBackground } from '../src/core/storage/audit-storage-background';
import { FeatureStorageMutationExecutor, runFeatureStorageMutationInBackground } from '../src/core/storage/feature-storage-background';
import { isAuditStorageMutationRequest } from '../src/core/messaging/audit-storage-mutations';
import { isFeatureStorageMutationRequest } from '../src/core/messaging/feature-storage-mutations';
import { isPageReadOperationRequest } from '../src/core/messaging/page-read-operations';
import { isPageWriteOperationRequest } from '../src/core/messaging/page-write-operations';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { EDIT_AND_SAVE_STORAGE_KEY } from '../src/core/netsuite/record-edit-and-save';
import { sameRecordActionRoute } from '../src/core/netsuite/record-action-route';
import { isRecordActionIdentity, type RecordActionIdentity } from '../src/core/page-bridge/record-action-identity';
import { RECORD_EDIT_SAVE_CONTINUATION } from '../src/core/messaging/record-edit-save-continuation';
import type { RecordEditSaveNativeOperation } from '../src/core/page-bridge/record-edit-save-contract';

const api = vi.hoisted(() => ({
  send: vi.fn(), get: vi.fn(), set: vi.fn(), execute: vi.fn(), changed: vi.fn(), navigation: vi.fn(),
  // A content module cache is recreated on navigation. The actual background
  // service must survive that reset, as the browser worker does.
  worker: undefined as typeof import('../src/core/write/record-edit-save-continuation-background') | undefined,
}));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { id: 'orchestrator-document-fixture', sendMessage: api.send, getBrowserInfo: async () => ({ name: 'Chrome' }) },
  storage: { local: { get: api.get, set: api.set }, onChanged: { addListener: api.changed, removeListener: vi.fn() } },
  tabs: { onUpdated: { addListener: api.navigation } }, userScripts: { execute: api.execute },
  i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
} }));
vi.mock('../src/core/write/record-edit-save-continuation-background', async importOriginal => {
  api.worker ??= await importOriginal<typeof import('../src/core/write/record-edit-save-continuation-background')>();
  return api.worker;
});
// Select the actual registered feature and its real lazy loader. No feature,
// hook, storage policy, identity reader or native operation is substituted.
vi.mock('../src/core/content-feature-registry', async () => {
  const { registerModule } = await import('../src/platform/contracts');
  const { default: definition } = await import('../src/modules/save-and-edit-button/module.definition');
  const { default: peer } = await import('../src/modules/hide-account-info/module.definition');
  return { contentFeatureRegistry: [registerModule(definition, 'content'), registerModule(peer, 'content')] };
});

const OWNER = 'save-and-edit-button';
const salesOrderViewUrl = 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777';
const customerViewUrl = 'https://1234.app.netsuite.com/app/common/entity/custjob.nl?id=777';
let viewUrl: string, editUrl: string;
type Runtime = typeof import('../src/core/content-orchestrator');
type NativeIdentity = { accountId: string; role: number; recordType: string; recordId: number };
type Page = { window: InstanceType<typeof FixtureWindow>; documentId: string; runtimeId?: string; orchestrator?: Runtime;
  identity: NativeIdentity; tabId: number; frameId: number };
let legacyScopes: Array<{ dispose(): Promise<void> }> = [];
let pages: Page[], current: Page, state: Record<string, unknown>, writes: string[];
let edits: number, saves: number, destinationRole: number, loseSaveReturn: boolean;
let recordType: string, destinationType: string, destinationId: number, destinationAccount: string, destinationTab: number, destinationFrame: number;
let identityReads: { documentId: string; identity: RecordActionIdentity }[];
let editOperation: RecordEditSaveNativeOperation | undefined;
let navigation: Promise<void> | undefined, releaseStartup: (() => void) | undefined;
let startupGate: Promise<void> | undefined, beforeEditRead: (() => void) | undefined;
let serial = 0;

function select(page: Page) {
  current = page;
  vi.stubGlobal('window', page.window); vi.stubGlobal('document', page.window.document); vi.stubGlobal('location', page.window.location);
}
function page(url: string, editing: boolean, role = 3): Page {
  const window = new FixtureWindow({ url, settings: { navigation: {
    disableMainFrameNavigation: true, disableChildFrameNavigation: true, disableChildPageNavigation: true,
  } } });
  window.document.body.className = 'uir-classic';
  window.document.body.innerHTML = editing
    ? '<form id="native-form"><div class="uir-page-title-buttons"><input type="button" id="btn_multibutton_submitter" value="Save"></div><input id="memo" value="unchanged"></form>'
    : '<button type="button" id="edit">Edit</button>';
  const entry: Page = { window, documentId: `browser-document-${++serial}`, tabId: editing ? destinationTab : 7,
    frameId: editing ? destinationFrame : 0, identity: { accountId: editing ? destinationAccount : '1234', role,
      recordType: editing ? destinationType : recordType, recordId: editing ? destinationId : 777 } };
  (window as any).require = (_names: string[], done: Function) => done(
    { accountId: entry.identity.accountId, getCurrentUser: () => ({ role: entry.identity.role }) },
    { get: () => ({ type: entry.identity.recordType, id: entry.identity.recordId }) });
  if (editing) window.document.querySelector('#btn_multibutton_submitter')!.addEventListener('click', () => { saves++; });
  pages.push(entry); return entry;
}
async function boot(entry: Page) {
  select(entry);
  // Browser content realms do not share module globals. Reset content imports,
  // retaining the real worker service above and browser-owned storage/senders.
  vi.resetModules();
  entry.orchestrator = await import('../src/core/content-orchestrator');
  await entry.orchestrator.handlePageLoad(entry.window.location.href, { isTopFrame: entry.frameId === 0 });
}
function navigate() {
  const old = current, marker = old.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY);
  const cleanup = old.orchestrator!.disposeActiveContentFeaturesForInvalidation();
  old.window.dispatchEvent(new old.window.Event('pagehide'));
  const fresh = page(editUrl, true, destinationRole);
  expect(fresh.window.document).not.toBe(old.window.document);
  // The browser retains sessionStorage across same-tab Documents. Happy DOM
  // creates independent browsing contexts, so carry the opaque marker verbatim.
  if (marker) fresh.window.sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, marker);
  for (const [listener] of api.navigation.mock.calls) listener(fresh.tabId, { url: editUrl });
  select(fresh);
  navigation = (async () => { await cleanup; await startupGate; await boot(fresh); })();
}
function holdStartup() { startupGate = new Promise<void>(resolve => { releaseStartup = resolve; }); }
async function start() {
  await boot(current);
  const old = current;
  old.window.document.querySelector('#edit')!.addEventListener('click', () => { edits++; navigate(); });
  // Compatibility only: seed the old native flow through its real helper.
  // The public launcher now uses API resave; destination startup still exercises
  // the actual orchestrator's retirement/resume of a pre-existing native marker.
  const { LifecycleScope } = await import('../src/core/lifecycle-scope');
  const { registerRecordEditSaveRuntime } = await import('../src/core/write/record-edit-save-lifetime');
  const { resolveNetSuiteUiAdapter } = await import('../src/core/netsuite/ui-adapter');
  const { saveAndEditButtonManifest } = await import('../src/modules/save-and-edit-button/module.manifest');
  const { executeRecordEditAndSave } = await import('../src/core/netsuite/record-edit-and-save');
  const scope = new LifecycleScope(); legacyScopes.push(scope);
  const context = { url: viewUrl, scope, manifest: saveAndEditButtonManifest,
    uiAdapter: resolveNetSuiteUiAdapter(old.window.document as unknown as Document) };
  registerRecordEditSaveRuntime(context);
  await executeRecordEditAndSave(context);
  await vi.waitFor(() => expect(edits).toBe(1));
}
function setEnabled(enabled: boolean) {
  const previous = state.featureToggles;
  state.featureToggles = { [OWNER]: enabled };
  for (const [listener] of api.changed.mock.calls) listener({ featureToggles: { oldValue: previous, newValue: state.featureToggles } }, 'local');
}
async function settle() { await new Promise(resolve => setTimeout(resolve, 650)); }
function customerRoute(stageAlreadyPresent: boolean) {
  viewUrl = customerViewUrl + (stageAlreadyPresent ? '&stage=Customer' : '');
  editUrl = customerViewUrl + '&e=T&stage=Customer';
  recordType = destinationType = 'customer';
  // Configure the initial, unbooted fixture. The tested Edit still creates a
  // separate Document through navigate(), including real broker observation.
  current.window.happyDOM.setURL(viewUrl);
  current.identity.recordType = 'customer';
}
async function currentGrantStatus() {
  expect(editOperation).toBeDefined();
  const { contentUrl: _contentUrl, ...binding } = editOperation!.binding;
  // Query the actual worker in the current browser-owned scope, after checking
  // refusal. Status may sweep/verify existing authority; it never prepares or
  // claims a grant and cannot supply another native dispatch.
  return api.send({ type: RECORD_EDIT_SAVE_CONTINUATION, schemaVersion: 1, correlationId: crypto.randomUUID(),
    operation: 'status', pageUrl: current.window.location.href, auditId: editOperation!.auditId,
    binding, token: editOperation!.token, ...(current.runtimeId ? { runtimeId: current.runtimeId } : {}) });
}

beforeEach(async () => {
  pages = []; edits = 0; saves = 0; writes = []; destinationRole = 3; loseSaveReturn = false;
  viewUrl = salesOrderViewUrl; editUrl = viewUrl + '&e=T';
  recordType = destinationType = 'salesorder'; destinationId = 777; destinationAccount = '1234';
  destinationTab = 7; destinationFrame = 0; identityReads = []; editOperation = undefined;
  navigation = undefined; releaseStartup = undefined; startupGate = undefined; beforeEditRead = undefined;
  state = { featureToggles: { [OWNER]: true }, featureSettings: {}, featureSettingsVersions: {}, featureToggleMigrationVersion: 2, highRiskAuditLog: [] };
  api.get.mockReset().mockImplementation(async keys => structuredClone(keys === undefined ? state : Object.fromEntries(
    (typeof keys === 'string' ? [keys] : keys).filter((key: string) => key in state).map((key: string) => [key, state[key]]))));
  api.set.mockReset().mockImplementation(async values => { Object.assign(state, structuredClone(values)); });
  const audit = new AuditStorageMutationExecutor({ get: api.get, set: api.set });
  const preferences = new FeatureStorageMutationExecutor({ get: api.get, set: api.set });
  api.send.mockReset().mockImplementation(async request => {
    const entry = pages.find(p => request.runtimeId && p.runtimeId === request.runtimeId)
      ?? pages.find(p => p.window.location.href === (request.operation?.url ?? request.pageUrl)) ?? current;
    if (request.operation === 'register') entry.runtimeId = request.runtimeId;
    const sender = { id: 'orchestrator-document-fixture', tab: { id: entry.tabId }, frameId: entry.frameId, documentId: entry.documentId, url: entry.window.location.href };
    if (isFeatureStorageMutationRequest(request)) return runFeatureStorageMutationInBackground(request, sender, preferences);
    if (isAuditStorageMutationRequest(request)) return runAuditStorageMutationInBackground(request, sender, audit);
    if (isPageReadOperationRequest(request)) {
      if (request.command === 'recordActionIdentity' && entry.window.location.href === editUrl && beforeEditRead) {
        const change = beforeEditRead; beforeEditRead = undefined; change();
      }
      const response = await runPageReadOperationInBackground(request, sender);
      if (request.command === 'recordActionIdentity' && response?.result.ok && isRecordActionIdentity(response.result.data)) {
        identityReads.push({ documentId: entry.documentId, identity: response.result.data });
      }
      return response;
    }
    if (isPageWriteOperationRequest(request)) {
      if (request.operation.kind === 'recordEditSaveNative') {
        writes.push(request.operation.step);
        if (request.operation.step === 'edit') editOperation = request.operation;
      }
      return runPageWriteOperationInBackground(request, sender);
    }
    return api.worker!.runRecordEditSaveContinuationInBackground(request, sender);
  });
  api.execute.mockReset().mockImplementation(async injection => {
    const entry = pages.find(p => injection.target.documentIds?.includes(p.documentId)) ?? current;
    const source = injection.js[0].code;
    const result = await new Function('window', 'document', 'location', `return ${source}`)(entry.window, entry.window.document, entry.window.location);
    if (loseSaveReturn && source.includes('"step":"save"')) throw Error('Browser transport lost its Save reply');
    return [{ frameId: entry.frameId, documentId: entry.documentId, result }];
  });
  select(page(viewUrl, false));
  await import('../src/core/write/record-edit-save-continuation-background');
});
afterEach(async () => {
  for (const scope of legacyScopes) await scope.dispose(); legacyScopes = [];
  releaseStartup?.(); await navigation;
  setEnabled(false);
  for (const entry of pages) await entry.orchestrator?.disposeActiveContentFeaturesForInvalidation();
  for (const entry of pages) await entry.window.happyDOM.close();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('actual content startup across a record navigation', () => {
  it('continues Customer with unchanged stage only after actual identity reads in both Documents', async () => {
    customerRoute(true);
    expect(sameRecordActionRoute(viewUrl, editUrl)).toBe(true);
    await start(); await navigation;
    await vi.waitFor(() => expect(saves).toBe(1));
    expect(writes).toEqual(['edit', 'save']); expect(edits).toBe(1);
    for (const entry of pages) {
      expect(identityReads).toContainEqual({ documentId: entry.documentId, identity: {
        accountId: '1234', roleId: '3', recordType: 'customer', recordId: '777', contentUrl: entry.window.location.href,
      } });
    }
    await current.orchestrator!.handlePageLoad(editUrl); await settle();
    expect(saves).toBe(1); expect(writes).toEqual(['edit', 'save']);
  });
  it('uses API resave through the real launcher without native Edit navigation', async () => {
    await boot(current);
    const source = current, reload = vi.spyOn(source.window.location, 'reload').mockImplementation(() => undefined);
    const save = vi.fn(async () => 777);
    (source.window as any).require = (names: string[], done: Function) => done(...names.map(name => ({
      'N/runtime': { accountId: '1234', getCurrentUser: () => ({ role: 3 }) },
      'N/currentRecord': { get: () => ({ type: recordType, id: 777 }) },
      'N/record': { load: { promise: async () => ({ id: 777, type: recordType, save: { promise: save } }) } },
    }[name])));
    await source.orchestrator!.launchFeature(OWNER, viewUrl, undefined, { panelInput: { nativeRecordAction: 'edit-and-save' } });
    expect(save).toHaveBeenCalledOnce(); expect(reload).toHaveBeenCalledOnce(); expect(edits).toBe(0);
    expect(source.window.location.href).toBe(viewUrl);
    expect(source.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
  });

  it('continues verified Customer VIEW without stage to EDIT with a single Customer stage added', async () => {
    customerRoute(false);
    expect(sameRecordActionRoute(viewUrl, editUrl)).toBe(false);
    await start(); await navigation;
    await vi.waitFor(() => expect(saves).toBe(1));
    expect(edits).toBe(1); expect(writes).toEqual(['edit', 'save']);
    expect(current.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
    for (const entry of pages) {
      expect(identityReads).toContainEqual({ documentId: entry.documentId, identity: {
        accountId: '1234', roleId: '3', recordType: 'customer', recordId: '777', contentUrl: entry.window.location.href,
      } });
    }
    await current.orchestrator!.handlePageLoad(editUrl); await settle();
    expect(saves).toBe(1); expect(writes).toEqual(['edit', 'save']);
  });
  it.each((['id', 'type', 'origin', 'role', 'tab', 'frame', 'other-query'] as const)
    .flatMap(change => [true, false].map(stageAlreadyPresent => ({ change, stageAlreadyPresent }))))(
    'refuses Customer continuation when $change differs (existing stage: $stageAlreadyPresent)', async ({ change, stageAlreadyPresent }) => {
      customerRoute(stageAlreadyPresent);
      if (change === 'id') { editUrl = editUrl.replace('id=777', 'id=888'); destinationId = 888; }
      if (change === 'type') destinationType = 'vendor';
      if (change === 'origin') { editUrl = editUrl.replace('1234.app', '5678.app'); destinationAccount = '5678'; }
      if (change === 'role') destinationRole = 9;
      if (change === 'tab') destinationTab = 8;
      if (change === 'frame') destinationFrame = 1;
      if (change === 'other-query') editUrl += '&cf=42';
      // Non-route identity/sender changes are isolated from stage equivalence.
      expect(sameRecordActionRoute(viewUrl, editUrl)).toBe(stageAlreadyPresent && !['id', 'origin', 'other-query'].includes(change));
      await start(); await navigation; await settle();
      expect(edits).toBe(1); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
      expect(await currentGrantStatus()).toMatchObject({ ok: true, status: 'closed', claimed: false });
    },
  );
  it('boots the actual write feature on a fresh Document and delegates one Save without installing a continuation in the fixture', async () => {
    await start(); await navigation;
    await vi.waitFor(() => expect(saves).toBe(1));
    expect(writes).toEqual(['edit', 'save']); expect(edits).toBe(1);
    expect((current.window.document.querySelector('#memo') as unknown as HTMLInputElement).value).toBe('unchanged');
    await current.orchestrator!.handlePageLoad(editUrl); await settle();
    expect(saves).toBe(1); expect(writes).toEqual(['edit', 'save']);
    expect(state.highRiskAuditLog).toEqual([expect.objectContaining({ status: 'delegated-unobservable' })]);
  });
  it.each((['expired', 'revoked', 'role', 'preference-off'] as const)
    .flatMap(change => [false, true].map(customer => ({ change, customer })) ))('refuses Save when $change changes before fresh content startup (Customer: $customer)', async ({ change, customer }) => {
    if (customer) customerRoute(false);
    holdStartup(); if (change === 'role') destinationRole = 9;
    await start();
    const marker = JSON.parse(current.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)!);
    if (change === 'expired') vi.spyOn(Date, 'now').mockReturnValue(marker.expiresAt + 1);
    if (change === 'revoked') { setEnabled(false); setEnabled(true); }
    if (change === 'preference-off') setEnabled(false);
    releaseStartup!(); await navigation; await settle();
    expect(saves).toBe(0); expect(writes).toEqual(['edit']);
    if (change === 'preference-off') expect(current.window.document.querySelector('.pt-save-and-edit-btn')).toBeNull();
  });
  it('does not Save from a destination Document retired during its native identity read', async () => {
    beforeEditRead = () => {
      current.window.dispatchEvent(new current.window.Event('pagehide'));
      select(page(editUrl, true));
    };
    await start(); await navigation; await settle();
    expect(pages).toHaveLength(3); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
  });
  it.each([false, true])('never retries a Save after its transport reply is lost and startup reconciles again (Customer: %s)', async customer => {
    if (customer) customerRoute(false);
    loseSaveReturn = true; await start(); await navigation;
    await vi.waitFor(() => expect(saves).toBe(1));
    await current.orchestrator!.handlePageLoad(editUrl); await settle();
    expect(saves).toBe(1); expect(writes).toEqual(['edit', 'save']);
  });
  it('does not turn a page marker into authority or inject a form button with the preference OFF', async () => {
    state.featureToggles = { [OWNER]: false };
    select(page(editUrl, true));
    current.window.sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, JSON.stringify({
      schemaVersion: 2, token: crypto.randomUUID(), auditId: 'absent-intent', pageUrl: viewUrl, expiresAt: Date.now() + 60_000,
      binding: { accountId: '1234', roleId: '3', recordType: 'salesorder', recordId: '777', contentUrl: viewUrl },
    }));
    await boot(current); await settle();
    expect(saves).toBe(0); expect(writes).toEqual([]); expect(state.highRiskAuditLog).toEqual([]);
    expect(current.window.document.querySelector('.pt-save-and-edit-btn')).toBeNull();
  });
  it('reconciles another actual manual lifecycle without accumulating its native bridge or affecting record values', async () => {
    state.featureToggles = { [OWNER]: false, 'hide-account-info': true };
    select(page(editUrl, true));
    const native = current.window.document.createElement('div'); native.setAttribute('data-header', 'user-account');
    native.textContent = 'Fixture account'; current.window.document.body.append(native);
    await boot(current);
    expect(native.hasAttribute('data-nsp-hide-account-info')).toBe(true);
    expect(current.window.document.querySelectorAll('style[data-nsp-native-bridge="hide-account-info"]')).toHaveLength(1);
    await current.orchestrator!.handlePageLoad(editUrl);
    expect(native.hasAttribute('data-nsp-hide-account-info')).toBe(true);
    expect(current.window.document.querySelectorAll('style[data-nsp-native-bridge="hide-account-info"]')).toHaveLength(1);
    state.featureToggles = { [OWNER]: false, 'hide-account-info': false };
    await current.orchestrator!.handleFeatureTogglesChanged(editUrl);
    expect(native.hasAttribute('data-nsp-hide-account-info')).toBe(false);
    expect(current.window.document.querySelector('style[data-nsp-native-bridge="hide-account-info"]')).toBeNull();
    expect(native.textContent).toBe('Fixture account');
    expect((current.window.document.querySelector('#memo') as unknown as HTMLInputElement).value).toBe('unchanged');
    expect(writes).toEqual([]); expect(saves).toBe(0);
  });
});

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window as FixtureWindow } from 'happy-dom';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { FeatureContext } from '../src/core/feature-contract';
import { executeRecordEditAndSave, EDIT_AND_SAVE_STORAGE_KEY } from '../src/core/netsuite/record-edit-and-save';
import { installRecordEditSaveContinuation } from '../src/core/netsuite/record-edit-save-action';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { registerRecordEditSaveRuntime, getRecordEditSaveDocumentGeneration } from '../src/core/write/record-edit-save-lifetime';
import { AuditStorageMutationExecutor, runAuditStorageMutationInBackground } from '../src/core/storage/audit-storage-background';
import { isAuditStorageMutationRequest } from '../src/core/messaging/audit-storage-mutations';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { isPageReadOperationRequest } from '../src/core/messaging/page-read-operations';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { isPageWriteOperationRequest } from '../src/core/messaging/page-write-operations';
import { runRecordEditSaveContinuationInBackground } from '../src/core/write/record-edit-save-continuation-background';
import { RECORD_EDIT_SAVE_CONTINUATION } from '../src/core/messaging/record-edit-save-continuation';

const api = vi.hoisted(() => ({ send: vi.fn(), get: vi.fn(), set: vi.fn(), execute: vi.fn(), change: vi.fn(), navigation: vi.fn(), firefox: false, available: true }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { id: 'cross-document-fixture', sendMessage: api.send, getBrowserInfo: async () => ({ name: api.firefox ? 'Firefox' : 'Chrome' }) },
  storage: { local: { get: api.get, set: api.set }, onChanged: { addListener: api.change, removeListener: vi.fn() } },
  tabs: { onUpdated: { addListener: api.navigation } }, get userScripts() { return api.firefox || !api.available ? undefined : { execute: api.execute }; },
  i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
} }));

const viewUrl = 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777';
const editUrl = viewUrl + '&e=T';
type Page = { window: InstanceType<typeof FixtureWindow>; scope: LifecycleScope; context: FeatureContext; documentId: string };
let pages: Page[], current: Page, state: Record<string, unknown>, writes: string[];
let receipt: 'normal' | 'delayed' | 'lost' | 'lost-before-edit' | 'negative' | 'stale-before-edit';
let releaseReceipt: (() => void) | undefined;
let destinationUrl: string, destinationRole: number, destinationId: number, lateSave: boolean;
let lateIdentity: boolean, restoreIdentity: (() => void) | undefined;
let saves: number, editClicks: number;
let continuationResponses: Array<{ operation: string; response: any }>;
let sameDocumentNavigation: boolean, capabilityLoss: boolean, saveReturnLost: boolean;
let denyFreshRegistration: boolean, missingFreshDocumentId: boolean;
let embeddedDestination: 'none' | 'same-url' | 'different-url';
let freshFrameId: number, delayOldStatus: boolean, holdSaveAuthority: boolean, handlingSave: boolean;
let releaseOldStatus: (() => void) | undefined, releaseSaveAuthority: (() => void) | undefined;
let beforeSaveRequest: ((request: any) => void) | undefined;
let beforeSaveMain: ((entry: Page) => void) | undefined;
let lastSaveOperation: any;
let oldStatusFault: 'none' | 'reject' | 'timeout' | 'missing';
let rejectOldStatus: (() => void) | undefined, releaseSaveAmd: (() => void) | undefined;
let loseAcknowledgedEditReturn: boolean;
let holdOldStatusAuthority: boolean;
let releaseOldStatusAuthority: (() => void) | undefined;
async function executeReceiver(entry: Page, code: string) {
  const isEdit = code.includes('"step":"edit"'), isSave = code.includes('"step":"save"');
  if (isEdit && receipt === 'stale-before-edit') await new Promise<void>(resolve => { releaseReceipt = resolve; });
  if (isEdit && receipt === 'lost-before-edit') throw new Error('Fixture: transport rejected without an observable native effect');
  if (isEdit && receipt === 'negative') (entry.window as any).require = (_names: string[], done: Function) => done(
    { accountId: '1234', getCurrentUser: () => ({ role: 9 }) }, { get: () => ({ type: 'salesorder', id: 777 }) });
  if (isSave) beforeSaveMain?.(entry);
  // The actual production reader/receiver executes; only the browser transport
  // promise, never a positive receiver result, is modeled by this fixture.
  const result = await new Function('window', 'document', 'location', `return ${code}`)(entry.window, entry.window.document, entry.window.location);
  if (isEdit && receipt === 'delayed') await new Promise<void>(resolve => { releaseReceipt = resolve; });
  if ((isEdit && receipt === 'lost') || (isSave && saveReturnLost)) throw new Error('Fixture: original realm lost its transport return');
  return result;
}

function select(page: Page) {
  current = page;
  // Each content entry has its own real Window/Document. These globals model
  // which entry is executing, while background state survives navigation.
  vi.stubGlobal('window', page.window); vi.stubGlobal('document', page.window.document);
  vi.stubGlobal('location', page.window.location);
}
function page(url: string, body: string, role = 3, id = 777): Page {
  const owner = new FixtureWindow({ url, settings: { navigation: {
    disableMainFrameNavigation: true, disableChildFrameNavigation: true, disableChildPageNavigation: true,
  } } });
  owner.document.body.className = 'uir-classic'; owner.document.body.innerHTML = body;
  (owner as any).require = (_names: string[], done: Function) => done(
    { accountId: '1234', getCurrentUser: () => ({ role }) }, { get: () => ({ type: 'salesorder', id }) });
  const scope = new LifecycleScope();
  const context = { url, scope, manifest: { id: 'save-and-edit-button' } as any,
    uiAdapter: resolveNetSuiteUiAdapter(owner.document as unknown as Document) };
  const result = { window: owner, scope, context, documentId: `document-${pages.length}` };
  (owner as any).wrappedJSObject = { Function: () => () => function FixtureAsyncFunction(body: string) {
    return () => executeReceiver(result, body.replace(/^return\s+/, ''));
  } };
  pages.push(result); return result;
}
function mountSave(target = current) {
  const button = target.window.document.createElement('button');
  button.type = 'button'; button.id = 'submitter'; button.textContent = 'Save';
  button.addEventListener('click', () => { saves++; });
  const form = target.window.document.createElement('form'); form.id = 'native-record-form'; form.append(button); target.window.document.body.append(form);
}
function navigate() {
  const old = current;
  if (sameDocumentNavigation) {
    const prior = old.scope;
    old.window.happyDOM.setURL(destinationUrl); old.window.document.body.innerHTML = '<p>Same Document reinstalled</p>';
    old.scope = new LifecycleScope(); old.context = { ...old.context, url: destinationUrl, scope: old.scope,
      uiAdapter: resolveNetSuiteUiAdapter(old.window.document as unknown as Document) };
    void prior.dispose(); registerRecordEditSaveRuntime(old.context); mountSave(old); installRecordEditSaveContinuation(old.context);
    return;
  }
  const marker = old.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY);
  const fresh = page(destinationUrl, '<p>Fresh edit document</p>', destinationRole, destinationId);
  expect(fresh.window.document).not.toBe(old.window.document);
  // A same-tab navigation preserves sessionStorage; Happy DOM windows do not
  // share a browsing context, so transport the existing opaque bytes verbatim.
  if (marker) fresh.window.sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, marker);
  for (const [listener] of api.navigation.mock.calls) listener(7, { url: destinationUrl });
  select(fresh);
  void old.scope.dispose();
  registerRecordEditSaveRuntime(fresh.context);
  if (embeddedDestination !== 'none') {
    const childUrl = embeddedDestination === 'same-url' ? destinationUrl : destinationUrl.replace('/app/', '/next/app/');
    const child = page(childUrl, '<p>Separate embedded record Document</p>'); mountSave(child);
    fresh.window.document.body.innerHTML = '<main data-page-theme="next"><iframe id="classicIframe"></iframe></main>';
    const frame = fresh.window.document.querySelector('iframe')!;
    Object.defineProperties(frame, { contentDocument: { configurable: true, value: child.window.document },
      contentWindow: { configurable: true, value: child.window }, src: { configurable: true, value: childUrl } });
    const getAttribute = frame.getAttribute.bind(frame);
    vi.spyOn(frame, 'getAttribute').mockImplementation(name => name === 'src' ? childUrl : getAttribute(name));
    fresh.context = { ...fresh.context, uiAdapter: resolveNetSuiteUiAdapter(fresh.window.document as unknown as Document) };
  } else if (!lateSave) mountSave(fresh);
  if (lateIdentity) {
    const loader = (fresh.window as any).require;
    delete (fresh.window as any).require;
    restoreIdentity = () => { (fresh.window as any).require = loader; };
  }
  installRecordEditSaveContinuation(fresh.context);
}
async function start() {
  const view = current;
  view.window.document.querySelector('#edit')!.addEventListener('click', () => { editClicks++; navigate(); });
  return executeRecordEditAndSave(view.context);
}
async function settle() { await new Promise(resolve => setTimeout(resolve, 650)); }

describe.each(['chrome', 'firefox', 'firefox-private'] as const)('Edit/Save actual service boundary across a fresh content Document [%s]', mode => {
  beforeEach(() => {
    api.firefox = mode !== 'chrome'; api.available = true;
    sameDocumentNavigation = false; capabilityLoss = false; saveReturnLost = false; beforeSaveRequest = undefined; beforeSaveMain = undefined;
    denyFreshRegistration = false; missingFreshDocumentId = false;
    embeddedDestination = 'none';
    freshFrameId = 0; delayOldStatus = false; holdSaveAuthority = false; handlingSave = false; releaseOldStatus = undefined; releaseSaveAuthority = undefined;
    lastSaveOperation = undefined;
    oldStatusFault = 'none'; rejectOldStatus = undefined; releaseSaveAmd = undefined;
    loseAcknowledgedEditReturn = false;
    holdOldStatusAuthority = false; releaseOldStatusAuthority = undefined;
    pages = []; saves = 0; editClicks = 0; writes = []; continuationResponses = []; receipt = 'normal'; releaseReceipt = undefined;
    destinationUrl = editUrl; destinationRole = 3; destinationId = 777; lateSave = false;
    lateIdentity = false; restoreIdentity = undefined;
    state = { featureToggles: { 'save-and-edit-button': true }, highRiskAuditLog: [] };
    api.get.mockReset().mockImplementation(async keys => {
      if (handlingSave && holdSaveAuthority && Array.isArray(keys) && keys.includes('featureToggles')) {
        holdSaveAuthority = false; await new Promise<void>(resolve => { releaseSaveAuthority = resolve; });
      }
      return structuredClone(state);
    });
    api.set.mockReset().mockImplementation(async update => { Object.assign(state, structuredClone(update)); });
    const executor = new AuditStorageMutationExecutor({ get: api.get, set: api.set });
    api.send.mockReset().mockImplementation(async request => {
      // A queued callback still sends from its original content realm after
      // another Document becomes current. Model the browser-owned sender using
      // the private generation's captured realm; it is not page-supplied scope.
      const entry = request.runtimeId
        ? pages.find(candidate => getRecordEditSaveDocumentGeneration(candidate.window.document as unknown as Document) === request.runtimeId) ?? current
        : current;
      const sender = { id: 'cross-document-fixture', frameId: entry === pages[0] ? 0 : freshFrameId, documentId: mode === 'firefox-private' || (missingFreshDocumentId && entry !== pages[0]) ? undefined : entry.documentId,
        tab: { id: 7 }, url: entry.window.location.href };
      if (isAuditStorageMutationRequest(request)) return runAuditStorageMutationInBackground(request, sender, executor);
      if (isPageReadOperationRequest(request)) return runPageReadOperationInBackground(request, sender);
      if (isPageWriteOperationRequest(request)) {
        if (request.operation.kind === 'recordEditSaveNative') writes.push(request.operation.step);
        if (request.operation.kind === 'recordEditSaveNative' && request.operation.step === 'save') beforeSaveRequest?.(request);
        if (request.operation.kind === 'recordEditSaveNative' && request.operation.step === 'save') { handlingSave = true; lastSaveOperation = request.operation; }
        if (capabilityLoss) { api.available = false; if (api.firefox) delete (entry.window as any).wrappedJSObject; }
        const result = await runPageWriteOperationInBackground(request, sender);
        if (loseAcknowledgedEditReturn && request.operation.kind === 'recordEditSaveNative' && request.operation.step === 'edit')
          throw new Error('Fixture: acknowledged Edit lost only its outer content return');
        return result;
      }
      if (holdOldStatusAuthority && request.operation === 'status' && entry === pages[0]) {
        holdOldStatusAuthority = false;
        // Hold the storage read INSIDE the actual broker status calculation,
        // before pending becomes consumed. No status response is fabricated.
        api.get.mockImplementationOnce(async () => {
          await new Promise<void>(resolve => { releaseOldStatusAuthority = resolve; });
          return structuredClone(state);
        });
      }
      const response = await runRecordEditSaveContinuationInBackground(
        denyFreshRegistration && request.operation === 'register' && entry !== pages[0] ? { ...request, runtimeId: undefined } : request, sender);
      continuationResponses.push({ operation: request.operation, response });
      if (oldStatusFault !== 'none' && request.operation === 'status' && entry === pages[0]) {
        if (oldStatusFault === 'missing') {
          await new Promise<void>(resolve => { releaseOldStatus = resolve; });
          return { ...response, status: undefined };
        } else if (oldStatusFault === 'reject') await new Promise<void>((_resolve, reject) => {
          rejectOldStatus = () => reject(new Error('Fixture: original status transport rejected while Save remains live'));
        });
        else await new Promise<void>(() => undefined);
      }
      if (delayOldStatus && request.operation === 'status' && entry === pages[0]) {
        delayOldStatus = false; await new Promise<void>(resolve => { releaseOldStatus = resolve; });
      }
      return response;
    });
    api.execute.mockReset().mockImplementation(async injection => {
      const entry = pages.find(candidate => injection.target.documentIds?.includes(candidate.documentId)) ?? current;
      const result = await executeReceiver(entry, injection.js[0].code);
      return [{ frameId: 0, documentId: entry.documentId, result }];
    });
    select(page(viewUrl, '<button type="button" id="edit">Edit</button>'));
    registerRecordEditSaveRuntime(current.context);
  });
  afterEach(async () => {
    releaseReceipt?.();
    releaseOldStatus?.(); releaseSaveAuthority?.();
    rejectOldStatus?.(); releaseSaveAmd?.();
    releaseOldStatusAuthority?.();
    for (const entry of pages) await entry.scope.dispose();
    for (const entry of pages) await entry.window.happyDOM.close();
    vi.unstubAllGlobals(); vi.restoreAllMocks();
  });

  it('continues an acknowledged Edit into one Save in a genuinely new document', async () => {
    expect((await start()).phase).toBe('navigating-to-edit');
    await vi.waitFor(() => expect(saves).toBe(1));
    expect(editClicks).toBe(1); expect(writes).toEqual(['edit', 'save']);
    expect(current.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
    installRecordEditSaveContinuation(current.context); await settle(); expect(saves).toBe(1);
  });
  it('waits for a late native Save in the fresh document', async () => {
    lateSave = true;
    expect((await start()).phase).toBe('navigating-to-edit');
    await settle(); expect(saves).toBe(0);
    mountSave(); await vi.waitFor(() => expect(saves).toBe(1));
    expect(writes).toEqual(['edit', 'save']);
  });
  it.each(['normal', 'lost'] as const)('waits for the fresh document native identity before consuming the one Save [%s]', async outcome => {
    lateIdentity = true; receipt = outcome;
    expect((await start()).phase).toBe('navigating-to-edit');
    await settle(); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
    restoreIdentity!();
    await vi.waitFor(() => expect(saves).toBe(1));
    expect(editClicks).toBe(1); expect(writes).toEqual(['edit', 'save']);
    installRecordEditSaveContinuation(current.context); await settle(); expect(saves).toBe(1);
  });
  it.each(['expired', 'revoked', 'role', 'disposed', 'control'] as const)('never resumes after %s while the fresh native identity is unavailable', async change => {
    lateIdentity = true; receipt = 'lost';
    if (change === 'role') destinationRole = 9;
    await start(); await settle(); expect(writes).toEqual(['edit']);
    const marker = JSON.parse(current.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)!);
    if (change === 'expired') vi.spyOn(Date, 'now').mockReturnValue(marker.expiresAt + 1);
    if (change === 'revoked') {
      state.featureToggles = { 'save-and-edit-button': false };
      for (const [listener] of api.change.mock.calls) listener({ featureToggles: {
        oldValue: { 'save-and-edit-button': true }, newValue: { 'save-and-edit-button': false },
      } }, 'local');
    }
    if (change === 'disposed') await current.scope.dispose();
    restoreIdentity!();
    if (change === 'control') {
      const loader = (current.window as any).require;
      (current.window as any).require = (names: string[], done: Function) => {
        current.window.document.querySelector('#submitter')!.setAttribute('onclick', 'return false;');
        loader(names, done);
      };
    }
    await settle();
    expect(saves).toBe(0); expect(writes).toEqual(['edit']);
    if (change === 'role' || change === 'control') {
      expect(current.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
      expect(continuationResponses).toContainEqual({ operation: 'cancel', response: expect.objectContaining({ claimed: true }) });
    }
  });
  it('preserves the original deadline while native AMD resolves across its expiry', async () => {
    receipt = 'lost'; lateSave = true; await start();
    const marker = JSON.parse(current.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)!);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(marker.expiresAt - 1000);
    beforeSaveMain = entry => {
      const loader = (entry.window as any).require;
      (entry.window as any).require = (names: string[], done: Function) => { clock.mockReturnValue(marker.expiresAt + 1); loader(names, done); };
    };
    mountSave(); await settle(); expect(saves).toBe(0);
  });
  it('does not Save before delayed Edit acknowledgement, then continues once', async () => {
    receipt = 'delayed'; const pending = start();
    await vi.waitFor(() => expect(releaseReceipt).toBeTypeOf('function'));
    await settle(); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
    releaseReceipt!(); expect((await pending).phase).toBe('navigating-to-edit');
    await vi.waitFor(() => expect(saves).toBe(1));
  });
  it('keeps a merely delayed Edit result closed after its original dispatch timeout', async () => {
    receipt = 'delayed'; const pending = start();
    await vi.waitFor(() => expect(releaseReceipt).toBeTypeOf('function'));
    expect((await pending).ok).toBe(false); expect(saves).toBe(0);
    releaseReceipt!(); await settle(); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
  }, 10000);
  it('retires the old lease before a delayed old-document Edit can run, including runtime reentry', async () => {
    receipt = 'stale-before-edit'; const pending = start();
    await vi.waitFor(() => expect(releaseReceipt).toBeTypeOf('function'));
    const old = current; old.window.dispatchEvent(new old.window.Event('pagehide'));
    navigate();
    old.scope = new LifecycleScope(); old.context = { ...old.context, scope: old.scope }; registerRecordEditSaveRuntime(old.context);
    releaseReceipt!(); await pending; await settle(); expect(editClicks).toBe(0); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
  });
  it('completes conditional Save when navigation destroys the original MAIN acknowledgement', async () => {
    receipt = 'lost'; const result = await start();
    expect(editClicks).toBe(1); expect(pages).toHaveLength(2);
    expect(result.phase).toBe('navigating-to-edit');
    await vi.waitFor(() => expect(saves).toBe(1));
    expect(writes).toEqual(['edit', 'save']);
    expect(continuationResponses.filter(entry => entry.operation === 'cancel')).toHaveLength(0);
    expect(state.highRiskAuditLog).toEqual([expect.objectContaining({ status: 'delegated-unobservable',
      resultPreview: expect.stringContaining('Edit dispatch unobservable') })]);
    installRecordEditSaveContinuation(current.context); await settle(); expect(saves).toBe(1);
  });
  it('accepts manual same-record EDIT after unobservable transport without asserting a causal Edit click', async () => {
    receipt = 'lost-before-edit'; expect((await start()).phase).toBe('navigating-to-edit');
    expect(editClicks).toBe(0); expect(saves).toBe(0);
    navigate(); await vi.waitFor(() => expect(saves).toBe(1));
    expect(editClicks).toBe(0); expect(writes).toEqual(['edit', 'save']);
    expect(state.highRiskAuditLog).toEqual([expect.objectContaining({ resultPreview: expect.stringContaining('Edit dispatch unobservable') })]);
  });
  it('closes a real negative MAIN identity result before a manual valid EDIT appears', async () => {
    receipt = 'negative'; expect((await start()).ok).toBe(false); expect(editClicks).toBe(0);
    navigate(); await settle(); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
  });
  it('never treats same-Document URL/body/runtime reinstallation as fresh recovery', async () => {
    sameDocumentNavigation = true; receipt = 'lost';
    const original = current.window.document, generation = getRecordEditSaveDocumentGeneration(original as unknown as Document);
    await start(); await settle();
    expect(current.window.document).toBe(original); expect(pages).toHaveLength(1);
    expect(getRecordEditSaveDocumentGeneration(original as unknown as Document)).toBe(generation);
    expect(editClicks).toBe(1); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
  });
  it.each(['url', 'content-url', 'forged-mode'] as const)('binds final recovery claim after ready to this exact Save: %s', async change => {
    receipt = 'lost';
    beforeSaveRequest = request => {
      if (change === 'url') request.operation.url = viewUrl;
      if (change === 'content-url') request.operation.binding.contentUrl = viewUrl;
      if (change === 'forged-mode') request.operation.mode = 'native-edit-transition';
    };
    await start(); await settle();
    expect(continuationResponses).toContainEqual({ operation: 'ready', response: expect.objectContaining({ status: 'recovery-eligible' }) });
    expect(saves).toBe(0); installRecordEditSaveContinuation(current.context); await settle(); expect(saves).toBe(0);
  });
  it.each(['query', 'control', 'handler', 'form', 'form-handler', 'document', 'role', 'record'] as const)('keeps unchanged MAIN guards through AMD after the claim: %s', async change => {
    receipt = 'lost'; beforeSaveMain = entry => {
      const loader = (entry.window as any).require;
      (entry.window as any).require = (names: string[], done: Function) => loader(names, (runtime: unknown, record: unknown) => {
        const doc = entry.window.document as unknown as Document, button = doc.querySelector<HTMLButtonElement>('#submitter')!;
        if (change === 'query') entry.window.happyDOM.setURL(viewUrl);
        if (change === 'control') button.replaceWith(button.cloneNode(true));
        if (change === 'handler') button.onclick = () => undefined;
        if (change === 'form') { const form = doc.createElement('form'); form.id = 'other-form'; doc.body.append(form); form.append(button); }
        if (change === 'form-handler') button.form!.onsubmit = () => false;
        if (change === 'document') navigate();
        if (change === 'role') (runtime as any).getCurrentUser = () => ({ role: 9 });
        if (change === 'record') (record as any).get = () => ({ type: 'salesorder', id: 888 });
        done(runtime, record);
      });
    };
    await start(); await settle(); expect(editClicks).toBe(1); expect(saves).toBe(0);
    installRecordEditSaveContinuation(current.context); await settle(); expect(saves).toBe(0);
  });
  it('does not retry a conditional Save whose return is lost', async () => {
    receipt = 'lost'; saveReturnLost = true; await start();
    await vi.waitFor(() => expect(saves).toBe(1));
    installRecordEditSaveContinuation(current.context); await settle();
    expect(saves).toBe(1); expect(editClicks).toBe(1); expect(writes).toEqual(['edit', 'save']);
  });
  it('does not let a late original error/status overwrite the completed Save audit or revive authority', async () => {
    receipt = 'lost'; delayOldStatus = true; const original = start();
    await vi.waitFor(() => expect(releaseOldStatus).toBeTypeOf('function'));
    await vi.waitFor(() => expect(saves).toBe(1)); await settle();
    const finalAudit = structuredClone(state.highRiskAuditLog);
    releaseOldStatus!(); await original; await settle();
    expect(state.highRiskAuditLog).toEqual(finalAudit); expect(saves).toBe(1); expect(writes).toEqual(['edit', 'save']);
  });
  it.each(['reject', 'timeout', 'missing'] as const)('keeps an unknown original status unconfirmed while recovered Save AMD is still live: %s', async fault => {
    receipt = 'lost'; oldStatusFault = fault;
    beforeSaveMain = entry => {
      const loader = (entry.window as any).require;
      (entry.window as any).require = (names: string[], done: Function) => {
        releaseSaveAmd = () => loader(names, done);
      };
    };
    const original = start();
    await vi.waitFor(() => expect(releaseSaveAmd).toBeTypeOf('function'));
    expect(saves).toBe(0); expect(writes).toEqual(['edit', 'save']);
    if (fault === 'reject') { expect(rejectOldStatus).toBeTypeOf('function'); rejectOldStatus!(); }
    if (fault === 'missing') { expect(releaseOldStatus).toBeTypeOf('function'); releaseOldStatus!(); }
    // The timeout branch uses the production RPC's real 3-second timer. MAIN
    // remains held, then resumes inside its unchanged 5-second native deadline.
    const oldResult = await original;
    const auditBefore = (state.highRiskAuditLog as any[])[0]?.status;
    const cancelRequests = continuationResponses.filter(entry => entry.operation === 'cancel').length;
    expect(saves).toBe(0); releaseSaveAmd!();
    await vi.waitFor(() => expect(saves).toBe(1)); await settle();
    expect({ oldPhase: oldResult.phase, auditBefore, cancelRequests, auditAfter: (state.highRiskAuditLog as any[])[0]?.resultPreview }).toEqual({
      oldPhase: 'navigating-to-edit', auditBefore: 'delegation-authorized', cancelRequests: 0,
      auditAfter: expect.stringContaining('native Save delegated after verified same-record EDIT state'),
    });
    expect(writes).toEqual(['edit', 'save']); expect(saves).toBe(1);
  });
  it.each(['final-authority', 'MAIN-AMD'] as const)('reconciles original background status across consumption while Save awaits %s', async boundary => {
    receipt = 'lost'; lateSave = true; holdOldStatusAuthority = true;
    holdSaveAuthority = boundary === 'final-authority';
    if (boundary === 'MAIN-AMD') beforeSaveMain = entry => {
      const loader = (entry.window as any).require;
      (entry.window as any).require = (names: string[], done: Function) => { releaseSaveAmd = () => loader(names, done); };
    };
    const original = start();
    await vi.waitFor(() => expect(releaseOldStatusAuthority).toBeTypeOf('function'));
    expect(writes).toEqual(['edit']); mountSave();
    await vi.waitFor(() => expect(boundary === 'final-authority' ? releaseSaveAuthority : releaseSaveAmd).toBeTypeOf('function'));
    expect(saves).toBe(0); releaseOldStatusAuthority!();
    const oldResult = await original;
    const auditBefore = (state.highRiskAuditLog as any[])[0]?.status;
    const cancelRequests = continuationResponses.filter(entry => entry.operation === 'cancel').length;
    const status = continuationResponses.filter(entry => entry.operation === 'status').pop()?.response.status;
    if (boundary === 'final-authority') releaseSaveAuthority!(); else releaseSaveAmd!();
    await settle();
    expect({ status, oldPhase: oldResult.phase, auditBefore, cancelRequests, saves,
      auditAfter: (state.highRiskAuditLog as any[])[0]?.resultPreview }).toEqual({
      status: 'save-claimed-transition', oldPhase: 'navigating-to-edit', auditBefore: 'delegation-authorized', cancelRequests: 0, saves: 1,
      auditAfter: expect.stringContaining('native Save delegated after verified same-record EDIT state'),
    });
    installRecordEditSaveContinuation(current.context); await settle();
    expect(saves).toBe(1); expect(writes).toEqual(['edit', 'save']);
  });
  if (mode === 'chrome') it('preserves a genuinely acknowledged Edit after only its outer content return is lost', async () => {
    loseAcknowledgedEditReturn = true;
    const result = await start(); await settle();
    expect(continuationResponses).toContainEqual({ operation: 'status', response: expect.objectContaining({ status: 'edit-acknowledged' }) });
    expect(result.phase).toBe('navigating-to-edit'); expect(editClicks).toBe(1); expect(saves).toBe(1);
    expect(result.message).toContain('Edit requested.');
    expect(writes).toEqual(['edit', 'save']);
  });
  it('revokes a final recovery claim while its real authority read is awaiting storage', async () => {
    receipt = 'lost'; holdSaveAuthority = true; await start();
    await vi.waitFor(() => expect(releaseSaveAuthority).toBeTypeOf('function'));
    for (const enabled of [false, true]) {
      state.featureToggles = { 'save-and-edit-button': enabled };
      for (const [listener] of api.change.mock.calls) listener({ featureToggles: {
        oldValue: { 'save-and-edit-button': !enabled }, newValue: { 'save-and-edit-button': enabled },
      } }, 'local');
    }
    releaseSaveAuthority!(); await settle(); expect(saves).toBe(0);
    installRecordEditSaveContinuation(current.context); await settle(); expect(saves).toBe(0);
  });
  it.each(['cancel', 'departure-return'] as const)('revokes the already consumed recovery claim during held final authority: %s', async cause => {
    receipt = 'lost'; holdSaveAuthority = true; await start();
    await vi.waitFor(() => expect(releaseSaveAuthority).toBeTypeOf('function'));
    expect(writes).toEqual(['edit', 'save']);
    if (cause === 'cancel') {
      const { contentUrl: _url, ...binding } = lastSaveOperation.binding;
      await api.send({ type: RECORD_EDIT_SAVE_CONTINUATION, schemaVersion: 1, correlationId: crypto.randomUUID(), operation: 'cancel',
        pageUrl: current.window.location.href, auditId: lastSaveOperation.auditId, token: lastSaveOperation.token, binding,
        runtimeId: getRecordEditSaveDocumentGeneration(current.window.document as unknown as Document) });
    } else for (const [listener] of api.navigation.mock.calls) {
      listener(7, { url: editUrl.replace('777', '888') }); listener(7, { url: editUrl });
    }
    releaseSaveAuthority!(); await settle(); expect(saves).toBe(0);
    installRecordEditSaveContinuation(current.context); await settle(); expect(saves).toBe(0);
  });
  it('cannot replace a missing fresh registration with marker correlation', async () => {
    receipt = 'lost'; denyFreshRegistration = true; await start(); await settle(); expect(saves).toBe(0);
  });
  it.each(['same-url', 'different-url'] as const)('explicitly closes unsupported embedded recovery with %s', async kind => {
    receipt = 'lost'; embeddedDestination = kind; await start(); await settle();
    expect(pages).toHaveLength(3); expect(editClicks).toBe(1); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
    expect(current.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
    installRecordEditSaveContinuation(current.context); await settle(); expect(saves).toBe(0);
    expect(continuationResponses).toContainEqual({ operation: 'cancel', response: expect.objectContaining({ claimed: true }) });
  });
  it('requires a known EDIT URL for recovery even with a genuine native Save on a fresh Document', async () => {
    receipt = 'lost'; destinationUrl = viewUrl; await start(); await settle(); expect(editClicks).toBe(1); expect(saves).toBe(0);
  });
  if (mode === 'chrome') it('does not substitute a private generation for a missing Chrome browser document ID', async () => {
    receipt = 'lost'; missingFreshDocumentId = true; await start(); await settle(); expect(saves).toBe(0);
  });
  it('preserves an ordinary direct native Save on an unmarked URL', async () => {
    select(page(viewUrl, '<p>Direct edit form without URL marker</p>')); mountSave(); registerRecordEditSaveRuntime(current.context);
    expect((await executeRecordEditAndSave(current.context)).phase).toBe('save-delegated');
    expect(editClicks).toBe(0); expect(saves).toBe(1); expect(writes).toEqual(['save']);
  });
  it('never recovers a reserved Edit when the real transport capability disappears', async () => {
    capabilityLoss = true; expect((await start()).ok).toBe(false); expect(editClicks).toBe(0);
    api.available = true; navigate(); await settle(); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
  });
  it.each(['record', 'host', 'role', 'revoked', 'expired', 'route', 'frame', 'terminal', 'cancel', 'departure'] as const)('never Saves after %s changes across documents', async change => {
    lateSave = true; receipt = 'lost';
    if (change === 'record') { destinationUrl = editUrl.replace('777', '888'); destinationId = 888; }
    if (change === 'host') destinationUrl = editUrl.replace('1234.app', '5678.app');
    if (change === 'role') destinationRole = 9;
    if (change === 'route') destinationUrl += '&cf=42';
    if (change === 'frame') freshFrameId = 1;
    await start();
    if (change === 'revoked') {
      state.featureToggles = { 'save-and-edit-button': false };
      for (const [listener] of api.change.mock.calls) listener({ featureToggles: {
        oldValue: { 'save-and-edit-button': true }, newValue: { 'save-and-edit-button': false },
      } }, 'local');
      state.featureToggles = { 'save-and-edit-button': true };
      for (const [listener] of api.change.mock.calls) listener({ featureToggles: {
        oldValue: { 'save-and-edit-button': false }, newValue: { 'save-and-edit-button': true },
      } }, 'local');
    }
    if (change === 'expired') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_001);
    if (change === 'terminal') state.highRiskAuditLog = (state.highRiskAuditLog as any[]).map(entry => ({ ...entry, status: 'delegated-unobservable' }));
    if (change === 'departure') for (const [listener] of api.navigation.mock.calls) { listener(7, { url: editUrl.replace('777', '888') }); listener(7, { url: editUrl }); }
    if (change === 'cancel') {
      const marker = JSON.parse(current.window.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)!);
      const { contentUrl: _url, ...identity } = marker.binding;
      await api.send({ type: RECORD_EDIT_SAVE_CONTINUATION, schemaVersion: 1, correlationId: crypto.randomUUID(), operation: 'cancel',
        pageUrl: current.window.location.href, auditId: marker.auditId, token: marker.token, binding: identity,
        runtimeId: getRecordEditSaveDocumentGeneration(current.window.document as unknown as Document) });
    }
    mountSave(); await settle(); expect(saves).toBe(0); expect(writes).toEqual(['edit']);
  });
});

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, subscribeDomMutations } from '../src/core/observer/observer-bus';
import { watchLocationChanges } from '../src/core/navigation/location-change-watcher';
import { watchNativeControlPage } from '../src/core/netsuite/native-control-page';

const transport = vi.hoisted(() => ({ state: {} as Record<string, unknown>, send: vi.fn(), get: vi.fn(), set: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { id: 'save-edit-real-contract-test', sendMessage: transport.send },
  storage: { local: { get: transport.get, set: transport.set } },
} }));
import entry from '../src/modules/save-and-edit-button/module.entry';
import { AuditStorageMutationExecutor, runAuditStorageMutationInBackground } from '../src/core/storage/audit-storage-background';
import { isAuditStorageMutationRequest, type AuditStorageMutationRequest } from '../src/core/messaging/audit-storage-mutations';
import { FeatureStorageMutationExecutor, runFeatureStorageMutationInBackground } from '../src/core/storage/feature-storage-background';
import { isFeatureStorageMutationRequest } from '../src/core/messaging/feature-storage-mutations';
import { isHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { authorizeHighRiskDelegation } from '../src/core/storage/write-power-mode';

const URL = 'https://123.app.netsuite.com/app/crm/support/case.nl?id=12&e=T';
const nativeBody = '<span data-role-name="Role A">Role A</span><form id="native-form"><div class="uir-page-title-buttons"></div><textarea id="memo">Server text</textarea><input type="button" id="btn_multibutton_submitter" value="Save"></form><form id="other-form"></form>';
let scope: LifecycleScope, release: (() => void) | undefined, phase: string | undefined;
let witnessScope: LifecycleScope;
const witnessRecords = new Map<Document, MutationRecord[]>();
function witness(doc: Document) {
  if (witnessRecords.has(doc)) return;
  const records: MutationRecord[] = []; witnessRecords.set(doc, records);
  witnessScope.add(subscribeDomMutations('save-edit105-foreign:' + witnessRecords.size,
    mutations => records.push(...mutations), doc, { attributes: true, characterData: true }));
}
function verifyAttributeWitness(doc: Document, target: HTMLElement, attribute: string, scenario: string, from = 0) {
  const records = (witnessRecords.get(doc) ?? []).slice(from).filter(record =>
    record.type === 'attributes' && record.target === target && record.attributeName === attribute);
  expect(records.length).toBeGreaterThan(0);
  for (const record of records) expect(record.target.ownerDocument).toBe(doc);
  console.log('save-edit105-attribute-witness', JSON.stringify({ scenario, attribute, target: target.tagName,
    received: records.map(record => ({ type: record.type, attributeName: record.attributeName, exactTarget: record.target === target })) }));
}
let lose: string | undefined, afterCommit: ((request: AuditStorageMutationRequest) => void) | undefined;
let beforeExecute: ((request: AuditStorageMutationRequest) => Promise<void>) | undefined;
const calls: AuditStorageMutationRequest[] = [];
function setUrl(url: string, owner: Window = window) {
  if (owner === window) (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
  else {
    const frame = new WindowBrowserContext(owner as unknown as BrowserWindow).getBrowserFrame();
    if (!frame) throw Error('Missing actual HappyDOM browser frame'); frame.url = url;
  }
}
function native(doc: Document) { doc.body.dataset.pageTheme = 'classic'; doc.body.innerHTML = nativeBody; }
function frame() {
  const element = document.createElement('iframe'); element.id = 'classicIframe'; document.body.append(element);
  setUrl(URL, element.contentWindow!); native(element.contentDocument!); return element;
}
async function mount(embedded = false, hostRole?: string) {
  if (embedded) {
    document.body.dataset.pageTheme = 'next'; document.body.innerHTML = '<main data-ns-next-ui></main>';
    if (hostRole) { const marker = document.createElement('span'); marker.setAttribute('data-role-name', hostRole); document.body.prepend(marker); }
    frame();
  }
  else native(document);
  if (embedded) witness(document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!);
  await entry.onEnable?.({ url: URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document) });
  return embedded ? document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument! : document;
}
function button(doc = document) { return doc.querySelector<HTMLInputElement>('.pt-save-and-edit-btn')!; }
function audits() { return (transport.state.highRiskAuditLog ?? []) as Array<{ id: string; status: string; [key: string]: unknown }>; }
async function held(doc: Document, status: string) {
  phase = status; button(doc).click();
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  expect(audits()[0].status).toBe(status); return audits()[0].id;
}
async function finish(id: string, status: string) {
  release?.(); release = undefined; phase = undefined;
  await vi.waitFor(() => expect(audits().find(item => item.id === id)?.status).toBe(status));
}
describe('Save & Edit actual lifetime and audit contracts', () => {
  beforeEach(() => {
    setUrl(URL); scope = new LifecycleScope(); witnessScope = new LifecycleScope(); witnessRecords.clear();
    witness(document); phase = undefined; release = undefined; lose = undefined; afterCommit = undefined;
    calls.length = 0; transport.state = {
      featureToggles: { 'save-and-edit-button': true }, featureSettings: {},
      featureSettingsVersions: {}, featureToggleMigrationVersion: 2,
    }; beforeExecute = undefined; vi.clearAllMocks();
    transport.get.mockImplementation(async () => structuredClone(transport.state));
    transport.set.mockImplementation(async (values: Record<string, unknown>) => Object.assign(transport.state, structuredClone(values)));
    const executor = new AuditStorageMutationExecutor({ get: transport.get, set: transport.set });
    const preferences = new FeatureStorageMutationExecutor({ get: transport.get, set: transport.set });
    transport.send.mockImplementation(async (request: unknown) => {
      if (isFeatureStorageMutationRequest(request)) return runFeatureStorageMutationInBackground(request, { id: 'save-edit-real-contract-test' }, preferences);
      if (!isAuditStorageMutationRequest(request)) throw Error('Unexpected producer message protocol');
      calls.push(structuredClone(request));
      await beforeExecute?.(request);
      const response = await runAuditStorageMutationInBackground(request, { id: 'save-edit-real-contract-test' }, executor);
      afterCommit?.(request);
      if ('entry' in request.mutation && request.mutation.entry.status === lose) throw Error('Committed response lost');
      if ('entry' in request.mutation && request.mutation.entry.status === phase) await new Promise<void>(resolve => { release = resolve; });
      return response;
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    release?.(); await scope.dispose(); await entry.onDisable?.({ url: URL });
    await witnessScope.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    witnessRecords.clear();
    vi.restoreAllMocks(); document.body.replaceChildren(); document.body.hidden = false; document.body.removeAttribute('style');
    delete document.body.dataset.pageTheme; setUrl('http://localhost:3000/');
  });
  it('delegates exactly once through genuine append/authorize/final CAS with one seed', async () => {
    await mount(); const click = vi.fn(); document.getElementById('btn_multibutton_submitter')!.addEventListener('click', click);
    button().click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('delegated-unobservable'));
    expect(click).toHaveBeenCalledOnce(); expect(calls.map(call => call.mutation.type)).toEqual(['audit.append-high-risk-v2', 'audit.transition-high-risk-v2', 'audit.transition-high-risk-v2']);
    expect(audits()[0]).toSatisfy(isHighRiskAuditEntryV2);
    expect(new Set(calls.map(call => 'entry' in call.mutation && isHighRiskAuditEntryV2(call.mutation.entry) ? call.mutation.entry.id : null)).size).toBe(1);
    expect(new Set(calls.map(call => 'entry' in call.mutation && isHighRiskAuditEntryV2(call.mutation.entry) ? call.mutation.entry.timestamp : null)).size).toBe(1);
  });
  for (const embedded of [false, true]) for (const status of ['intent-recorded', 'delegation-authorized']) {
    for (const role of ['Role B', '']) it(`blocks ${embedded ? 'embedded' : 'Classic'} ${status} role => ${role || 'unknown'}`, async () => {
      const doc = await mount(embedded), click = vi.fn(); doc.getElementById('btn_multibutton_submitter')!.addEventListener('click', click);
      const id = await held(doc, status); const marker = doc.querySelector('[data-role-name]')!;
      if (role) marker.setAttribute('data-role-name', role); else marker.remove();
      await finish(id, 'blocked'); expect(click).not.toHaveBeenCalled(); expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1);
    });
    it(`blocks ${embedded ? 'embedded' : 'Classic'} ${status} host navigation`, async () => {
      const doc = await mount(embedded), click = vi.fn(); doc.getElementById('btn_multibutton_submitter')!.addEventListener('click', click);
      const id = await held(doc, status); history.pushState({}, '', '?id=13&e=T');
      await finish(id, 'blocked'); expect(click).not.toHaveBeenCalled(); expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1);
    });
  }
  for (const status of ['intent-recorded', 'delegation-authorized']) for (const change of ['body', 'control', 'form', 'handler', 'hidden', 'disabled', 'fingerprint', 'scope']) {
    it(`blocks ${status} after ${change} invalidation and retires old UI`, async () => {
      const doc = await mount(), nativeControl = doc.getElementById('btn_multibutton_submitter') as HTMLInputElement;
      const click = vi.fn(); nativeControl.addEventListener('click', click); const old = button();
      const id = await held(doc, status);
      if (change === 'body') { const body = doc.createElement('body'); body.dataset.pageTheme = 'classic'; body.innerHTML = nativeBody; doc.body.replaceWith(body); }
      if (change === 'control') nativeControl.replaceWith(nativeControl.cloneNode(true));
      if (change === 'form') doc.getElementById('other-form')!.append(nativeControl);
      if (change === 'handler') nativeControl.onclick = () => undefined;
      if (change === 'hidden') nativeControl.hidden = true;
      if (change === 'disabled') nativeControl.setAttribute('aria-disabled', 'true');
      if (change === 'fingerprint') nativeControl.setAttribute('formtarget', '_blank');
      if (change === 'scope') await scope.dispose();
      await finish(id, 'blocked'); expect(click).not.toHaveBeenCalled();
      if (['body', 'control', 'form', 'scope'].includes(change)) expect(old.isConnected).toBe(false);
    });
  }
  it('remounts a same-URL accepted iframe, leaves retired references inert and bounds 30 replacements', async () => {
    let doc = await mount(true); const baseline = getObserverBusDiagnostics().activeSubscriptions;
    const foreign = vi.fn(), removeForeign = subscribeDomMutations('save-edit-test-foreign', foreign, document);
    const historyChanged = vi.fn(), stopHistory = watchLocationChanges(historyChanged);
    try {
      for (let i = 0; i < 30; i++) {
        const old = button(doc), oldNative = doc.getElementById('btn_multibutton_submitter')!, staleEvent = new Event('click');
        const click = vi.fn(); oldNative.addEventListener('click', click);
        const previous = document.querySelector<HTMLIFrameElement>('#classicIframe')!; previous.remove(); const next = frame(); doc = next.contentDocument!;
        await vi.waitFor(() => expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1));
        expect(old.isConnected).toBe(false); old.dispatchEvent(staleEvent); expect(click).not.toHaveBeenCalled();
        expect(getObserverBusDiagnostics().activeSubscriptions).toBeLessThanOrEqual(baseline + 1);
      }
      await scope.dispose(); history.pushState({}, '', '?id=13&e=T'); expect(historyChanged).toHaveBeenCalled();
      document.body.append(document.createElement('div')); await vi.waitFor(() => expect(foreign).toHaveBeenCalled());
    } finally { removeForeign(); stopHistory(); }
  });
  it('finalizes a known intent when a native getter throws after commit', async () => {
    await mount(); const control = document.getElementById('btn_multibutton_submitter') as HTMLInputElement;
    const id = await held(document, 'intent-recorded'); const getter = vi.spyOn(control, 'form', 'get').mockImplementation(() => { throw Error('Unreadable native getter'); });
    await finish(id, 'blocked'); getter.mockRestore(); expect(calls.some(call => 'entry' in call.mutation && call.mutation.entry.status === 'delegation-authorized')).toBe(false);
  });
  for (const stage of ['intent-recorded', 'delegation-authorized', 'delegated-unobservable']) it(`reconciles exact committed ${stage} lost response without replay`, async () => {
    await mount(); const click = vi.fn(); document.getElementById('btn_multibutton_submitter')!.addEventListener('click', click); lose = stage;
    button().click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe(stage === 'delegated-unobservable' ? stage : 'blocked'));
    expect(click).toHaveBeenCalledTimes(stage === 'delegated-unobservable' ? 1 : 0);
    expect(calls.filter(call => call.mutation.type === 'audit.append-high-risk-v2')).toHaveLength(1);
  });
  for (const corruption of ['missing', 'duplicate', 'identity', 'safeguards', 'terminal', 'read-error']) it(`keeps ${corruption} recovery unresolved and never delegates`, async () => {
    await mount(); const click = vi.fn(); document.getElementById('btn_multibutton_submitter')!.addEventListener('click', click); lose = 'intent-recorded';
    afterCommit = request => {
      if (request.mutation.type !== 'audit.append-high-risk-v2') return;
      const intent = audits()[0];
      if (corruption === 'missing') transport.state.highRiskAuditLog = [];
      if (corruption === 'duplicate') transport.state.highRiskAuditLog = [intent, structuredClone(intent)];
      if (corruption === 'identity') intent.role = 'Different stored role';
      if (corruption === 'safeguards') (intent.safeguards as { payload: { marker: string } }).payload.marker = 'foreign-marker';
      if (corruption === 'terminal') intent.status = 'delegated-unobservable';
      if (corruption === 'read-error') transport.get.mockRejectedValue(Error('Unreadable ledger'));
    };
    button().click(); await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(click).not.toHaveBeenCalled(); expect(calls).toHaveLength(1);
  });
  it('keeps post-click navigation delegated-unobservable and never replays after final failure', async () => {
    await mount(); document.getElementById('btn_multibutton_submitter')!.addEventListener('click', () => history.pushState({}, '', '?id=13&e=T'));
    button().click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('delegated-unobservable'));
    expect(calls.filter(call => 'entry' in call.mutation && call.mutation.entry.status === 'delegation-authorized')).toHaveLength(1);
  });
  it('continues all native watcher cleanup removers after one actual removal throws', async () => {
    const doc = await mount(true); const before = getObserverBusDiagnostics().activeSubscriptions;
    const localScope = new LifecycleScope(); const stop = watchNativeControlPage({ url: URL, scope: localScope, uiAdapter: resolveNetSuiteUiAdapter(document) }, 'cleanup-fault-test', () => undefined);
    const failure = vi.spyOn(document, 'removeEventListener').mockImplementationOnce(() => { throw Error('Authored native cleanup fault'); });
    try { stop(); } catch { /* cleanup must continue even if it reports this error */ }
    failure.mockRestore(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(before);
    expect(doc.querySelector('.pt-save-and-edit-btn')).not.toBeNull(); await localScope.dispose();
  });
  // Added after the sealed RED snapshot: these assertions belong to GREEN only.
  for (const status of ['intent-recorded', 'delegation-authorized']) for (const change of ['replacement', 'reload']) {
    it(`blocks pending ${status} during actual local iframe ${change} and mounts current owner`, async () => {
      const doc = await mount(true), click = vi.fn(); doc.getElementById('btn_multibutton_submitter')!.addEventListener('click', click);
      const old = button(doc), setter = vi.spyOn(old, 'disabled', 'set');
      const attributes = vi.spyOn(old, 'setAttribute'), removals = vi.spyOn(old, 'removeAttribute');
      const id = await held(doc, status), prior = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
      expect(button(doc)).toBe(old); expect(old.disabled).toBe(true);
      const beforeRetirement = { disabled: old.disabled, attribute: old.getAttribute('disabled'), sets: [...setter.mock.calls] };
      const staleEvent = new Event('click');
      let next: Document;
      if (change === 'replacement') { prior.remove(); next = frame().contentDocument!; }
      else {
        prior.srcdoc = '<html><body data-page-theme="classic">' + nativeBody + '</body></html>';
        next = prior.contentDocument!; expect(next).not.toBe(doc); setUrl(URL, prior.contentWindow!); prior.dispatchEvent(new Event('load'));
      }
      await vi.waitFor(() => expect(next.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1));
      const afterRetirement = { disabled: old.disabled, attribute: old.getAttribute('disabled'), sets: [...setter.mock.calls] };
      await finish(id, 'blocked'); expect(click).not.toHaveBeenCalled(); expect(old.isConnected).toBe(false);
      old.dispatchEvent(staleEvent); expect(click).not.toHaveBeenCalled();
      console.log('save-edit105-retirement-trace', JSON.stringify({ status, change, beforeRetirement, afterRetirement,
        afterRelease: { disabled: old.disabled, attribute: old.getAttribute('disabled'), sets: [...setter.mock.calls] },
        attributeSets: attributes.mock.calls, attributeRemovals: removals.mock.calls, oldIsCurrent: old === button(next), calls: calls.length }));
      expect(button(next).disabled).toBe(false);
      // The exact RED trace attributes this synthetic realm's disabled-state
      // loss to teardown before the held response is released, not a product
      // re-enable. Keep the real no-old-write/inert/blocked/current-usable
      // contract here; Chromium/Firefox retain the old disabled property.
      expect(afterRetirement.attribute).toBeNull();
      expect(setter.mock.calls).toEqual([[true]]);
      expect(attributes.mock.calls).toEqual([['disabled', '']]); expect(removals).not.toHaveBeenCalled();
    });
  }
  for (const initial of ['', 'Role A']) it(`admits stable ${initial || 'unknown'} identity without requiring an existing record ID`, async () => {
    setUrl('https://123.app.netsuite.com/app/crm/support/case.nl?e=T'); native(document);
    if (!initial) document.querySelector('[data-role-name]')!.remove();
    await entry.onEnable?.({ scope, url: URL, uiAdapter: resolveNetSuiteUiAdapter(document) });
    const click = vi.fn(); document.getElementById('btn_multibutton_submitter')!.addEventListener('click', click);
    button().click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('delegated-unobservable')); expect(click).toHaveBeenCalledOnce();
  });
  it('revokes unknown-to-known role during an intent wait', async () => {
    native(document); document.querySelector('[data-role-name]')!.remove();
    await entry.onEnable?.({ scope, url: URL, uiAdapter: resolveNetSuiteUiAdapter(document) });
    const click = vi.fn(); document.getElementById('btn_multibutton_submitter')!.addEventListener('click', click);
    const id = await held(document, 'intent-recorded'); const role = document.createElement('span'); role.setAttribute('data-role-name', 'Role A'); document.body.prepend(role);
    await finish(id, 'blocked'); expect(click).not.toHaveBeenCalled();
  });
  it('captures property changes before an explicit gesture freshly', async () => {
    await mount(); const control = document.getElementById('btn_multibutton_submitter') as HTMLInputElement;
    const click = vi.fn(); control.onclick = click; button().click();
    await vi.waitFor(() => expect(audits()[0]?.status).toBe('delegated-unobservable')); expect(click).toHaveBeenCalledOnce();
  });
  for (const loss of ['blank', 'foreign', 'duplicate', 'null']) it(`retires ${loss} admission without src fallback and recovers one owner`, async () => {
    const doc = await mount(true), prior = document.querySelector<HTMLIFrameElement>('#classicIframe')!, old = button(doc);
    let undo: () => void = () => undefined;
    if (loss === 'blank' || loss === 'foreign') { setUrl(loss === 'blank' ? 'about:blank' : 'https://456.app.netsuite.com/app/crm/support/case.nl?e=T', prior.contentWindow!); undo = () => setUrl(URL, prior.contentWindow!); }
    if (loss === 'duplicate') { const extra = frame(); undo = () => extra.remove(); }
    if (loss === 'null') { const unavailable = vi.spyOn(prior, 'contentDocument', 'get').mockReturnValue(null); undo = () => unavailable.mockRestore(); }
    prior.dispatchEvent(new Event('load')); await vi.waitFor(() => expect(old.isConnected).toBe(false));
    undo(); prior.dispatchEvent(new Event('load')); await vi.waitFor(() => expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1));
  });
  it('handles an actual expected-status race through a second positive read without clicking', async () => {
    await mount(); lose = 'intent-recorded'; let raced = false;
    beforeExecute = async request => {
      if (raced || request.mutation.type !== 'audit.transition-high-risk-v2' || request.mutation.entry.status !== 'blocked') return;
      raced = true; const current = audits()[0]; if (!isHighRiskAuditEntryV2(current)) throw Error('Missing real current intent');
      await authorizeHighRiskDelegation(current);
    };
    const click = vi.fn(); document.getElementById('btn_multibutton_submitter')!.addEventListener('click', click);
    button().click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('blocked'));
    expect(raced).toBe(true); expect(click).not.toHaveBeenCalled();
    expect(calls.filter(call => call.mutation.type === 'audit.append-high-risk-v2')).toHaveLength(1);
  });
  it('reports a thrown native click as error through real finalization', async () => {
    await mount(); vi.spyOn(document.getElementById('btn_multibutton_submitter') as HTMLInputElement, 'click').mockImplementation(() => { throw Error('Native throw'); });
    button().click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('error'));
    expect(calls.filter(call => 'entry' in call.mutation && call.mutation.entry.status === 'error')).toHaveLength(1);
  });
  it('restores exactly one current UI after disable/re-enable and does not touch native fields', async () => {
    await mount(); const memo = document.getElementById('memo') as HTMLTextAreaElement; memo.value = 'Unsaved text';
    const old = button(); await scope.dispose(); expect(old.isConnected).toBe(false);
    scope = new LifecycleScope(); await entry.onEnable?.({ scope, url: URL, uiAdapter: resolveNetSuiteUiAdapter(document) });
    expect(document.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1); expect(memo.value).toBe('Unsaved text');
  });
  it('never resumes the original gesture after a real client timeout and late committed response', async () => {
    await mount(); const click = vi.fn(); document.getElementById('btn_multibutton_submitter')!.addEventListener('click', click);
    const id = await held(document, 'intent-recorded');
    await new Promise(resolve => setTimeout(resolve, 10_100));
    await vi.waitFor(() => expect(audits().find(item => item.id === id)?.status).toBe('blocked'));
    release?.(); release = undefined; phase = undefined;
    await new Promise(resolve => setTimeout(resolve, 30)); expect(click).not.toHaveBeenCalled();
    expect(calls.filter(call => call.mutation.type === 'audit.append-high-risk-v2')).toHaveLength(1);
  });
  it('keeps a dispatched effect unobservable when every terminal storage write fails', async () => {
    await mount(); const click = vi.fn(); document.getElementById('btn_multibutton_submitter')!.addEventListener('click', click);
    const set = transport.set.getMockImplementation()!;
    transport.set.mockImplementation(async (values: Record<string, unknown>) => {
      const items = values.highRiskAuditLog as Array<{ status: string }> | undefined;
      if (items?.[0].status === 'delegated-unobservable') throw Error('Terminal storage unavailable');
      return set(values);
    });
    button().click(); await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(click).toHaveBeenCalledOnce(); expect(audits()[0].status).toBe('delegation-authorized');
    expect(calls.filter(call => call.mutation.type === 'audit.append-high-risk-v2')).toHaveLength(1);
  });

  // 0.4.105: these regressions are written before its product correction.
  for (const status of ['intent-recorded', 'delegation-authorized']) {
    for (const target of ['frame', 'ancestor']) for (const hiddenBy of ['hidden', 'display', 'visibility']) {
      it(`revokes ${status} when host ${target} becomes ${hiddenBy} and recovers a fresh owner`, async () => {
        const doc = await mount(true), frameElement = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
        const ancestor = document.body;
        await vi.waitFor(() => expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1));
        const old = button(doc), control = doc.getElementById('btn_multibutton_submitter')!, click = vi.fn(); control.addEventListener('click', click);
        const memo = doc.getElementById('memo') as HTMLTextAreaElement; memo.value = 'Unsaved host visibility';
        const id = await held(doc, status), targetElement = target === 'frame' ? frameElement : ancestor;
        if (hiddenBy === 'hidden') targetElement.hidden = true;
        if (hiddenBy === 'display') targetElement.style.display = 'none';
        if (hiddenBy === 'visibility') targetElement.style.visibility = 'collapse';
        await finish(id, 'blocked'); expect(click).not.toHaveBeenCalled(); expect(old.isConnected).toBe(false);
        expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(0); expect(memo.value).toBe('Unsaved host visibility');
        const beforeRestore = witnessRecords.get(document)!.length;
        targetElement.hidden = false; targetElement.style.display = ''; targetElement.style.visibility = '';
        await vi.waitFor(() => expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1));
        verifyAttributeWitness(document, targetElement, hiddenBy === 'hidden' ? 'hidden' : 'style',
          `${status}:${target}:${hiddenBy}:recovery`, beforeRestore);
        expect(button(doc)).not.toBe(old); expect(button(doc).disabled).toBe(false);
        const stale = new Event('click'); old.dispatchEvent(stale); expect(click).not.toHaveBeenCalled();
      });
    }
    for (const side of ['host', 'content']) for (const transition of ['different', 'unknown', 'returned', 'unknown-to-known']) {
      it(`revokes ${status} on independent ${side} ${transition} role without an equality admission gate`, async () => {
        const doc = await mount(true, 'Host A'), roleDoc = side === 'host' ? document : doc;
        let marker = roleDoc.querySelector<HTMLElement>('[data-role-name]')!;
        if (transition === 'unknown-to-known') {
          const initial = button(doc); marker.remove();
          await vi.waitFor(() => expect(button(doc)).not.toBe(initial));
          expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1);
        }
        const old = button(doc), control = doc.getElementById('btn_multibutton_submitter')!, click = vi.fn(); control.addEventListener('click', click);
        const memo = doc.getElementById('memo') as HTMLTextAreaElement; memo.value = 'Unsaved split identity';
        const id = await held(doc, status);
        if (transition === 'unknown') marker.remove();
        else if (transition === 'unknown-to-known') { marker = roleDoc.createElement('span'); marker.setAttribute('data-role-name', 'Known now'); roleDoc.body.prepend(marker); }
        else marker.setAttribute('data-role-name', 'Changed role');
        if (transition === 'returned') {
          await vi.waitFor(() => expect(old.isConnected).toBe(false));
          expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1);
          verifyAttributeWitness(roleDoc, marker, 'data-role-name', `${status}:${side}:role-before-return`);
          marker.setAttribute('data-role-name', side === 'host' ? 'Host A' : 'Role A');
        }
        await finish(id, 'blocked'); expect(click).not.toHaveBeenCalled(); expect(old.isConnected).toBe(false);
        await vi.waitFor(() => expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1));
        expect(button(doc)).not.toBe(old); expect(button(doc).disabled).toBe(false); expect(memo.value).toBe('Unsaved split identity');
        old.dispatchEvent(new Event('click')); expect(click).not.toHaveBeenCalled();
      });
    }
    for (const embedded of [false, true]) for (const property of ['onclick', 'onsubmit', 'getter']) {
      it(`retires ${embedded ? 'embedded' : 'Classic'} ${status} after property-only ${property} failure and remounts without replay`, async () => {
        const doc = await mount(embedded), control = doc.getElementById('btn_multibutton_submitter') as HTMLInputElement;
        const old = button(doc), memo = doc.getElementById('memo') as HTMLTextAreaElement, click = vi.fn();
        memo.value = 'Unsaved property'; control.addEventListener('click', click);
        const id = await held(doc, status), form = control.form!;
        let restore: (() => void) | undefined;
        if (property === 'onclick') control.onclick = () => undefined;
        if (property === 'onsubmit') form.onsubmit = () => undefined;
        if (property === 'getter') { const getter = vi.spyOn(control, 'form', 'get').mockImplementation(() => { throw Error('Unavailable current getter'); }); restore = () => getter.mockRestore(); }
        await finish(id, 'blocked'); expect(click).not.toHaveBeenCalled(); expect(old.isConnected).toBe(false);
        if (restore) {
          expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(0); restore();
          control.setAttribute('title', 'Getter readable again');
        }
        await vi.waitFor(() => expect(doc.querySelectorAll('.pt-save-and-edit-btn')).toHaveLength(1));
        if (property === 'getter') verifyAttributeWitness(doc, control, 'title', `${status}:${embedded ? 'embedded' : 'Classic'}:getter-recovery`);
        expect(button(doc)).not.toBe(old); expect(button(doc).disabled).toBe(false); expect(memo.value).toBe('Unsaved property');
        old.dispatchEvent(new Event('click')); expect(click).not.toHaveBeenCalled();
        button(doc).click(); await vi.waitFor(() => expect(audits().some(item => item.id !== id && item.status === 'delegated-unobservable')).toBe(true));
        expect(click).toHaveBeenCalledOnce(); expect(audits().find(item => item.id === id)?.status).toBe('blocked');
      });
    }
  }
});

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { collectNetSuiteFields } from '../src/core/netsuite/dom-fields';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { AuditStorageMutationExecutor, runAuditStorageMutationInBackground } from '../src/core/storage/audit-storage-background';
import { isAuditStorageMutationRequest } from '../src/core/messaging/audit-storage-mutations';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { isPageWriteOperationRequest } from '../src/core/messaging/page-write-operations';
import { isHighRiskAuditEntryV2, type HighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { renderAdvancedFieldHelpRedwoodPopup, detachAdvancedFieldHelpEnhancer, setAdvancedFieldHelpLiveValue } from '../src/modules/advanced-field-help-panel/module.entry';
import { loadPageWriteReceivers, pageWriteReceiverModes, representPageWriteInjection } from './helpers/page-write-receiver-modes';
const calls = vi.hoisted(() => ({ send: vi.fn(), get: vi.fn(), set: vi.fn(), execute: vi.fn(), scripting: vi.fn(), browserInfo: vi.fn(), available: true }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'fixture-extension', sendMessage: calls.send, getBrowserInfo: calls.browserInfo },
  storage: { local: { get: calls.get, set: calls.set } }, get userScripts() { return calls.available ? { execute: calls.execute } : undefined; }, scripting: { executeScript: calls.scripting },
  i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({ readUiLanguagePreference: async () => ({ preference: 'auto' }), subscribeToUiLanguagePreference: () => () => undefined }));
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn(), runReadOnlySuiteQl: vi.fn() }));
const URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T';
const receivers = await loadPageWriteReceivers();
let scope: LifecycleScope; let state: Record<string, unknown>; let terminal!: () => void;
let atSeam!: () => void; let seamPhase = 'execute'; let root: ShadowRoot | undefined;
let setter: ReturnType<typeof vi.fn>; let original: HTMLInputElement;
const sender = { id: 'fixture-extension', tab: { id: 7, url: URL }, frameId: 0, documentId: 'fixture-doc', url: URL };
function audits(): HighRiskAuditEntryV2[] { const entries = state.highRiskAuditLog; return Array.isArray(entries) ? entries.filter(isHighRiskAuditEntryV2) : []; }
async function mount() {
  const field = collectNetSuiteFields(document).find(candidate => candidate.id === 'memo')!;
  const host = renderAdvancedFieldHelpRedwoodPopup(document, field, document.querySelector<HTMLElement>('[data-help-field]')!, { url: URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document) });
  document.body.append(host); root = host.shadowRoot!;
  await vi.waitFor(() => expect(root!.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!.disabled).toBe(false));
  return root;
}
function mutate(kind: string) {
  if (kind === 'node-replace') original.replaceWith(original.cloneNode(true));
  if (kind === 'id-rebind') { original.id = 'previous_memo'; document.querySelector<HTMLInputElement>('#spare')!.id = 'memo'; }
  if (kind === 'role-attribute') document.querySelector('[data-role-name]')!.setAttribute('data-role-name', 'Another role');
  if (kind === 'role-node') { const node = document.createElement('span'); node.setAttribute('data-role-name', 'Another role'); node.textContent = 'Another role'; document.querySelector('[data-role-name]')!.replaceWith(node); }
}
describe.each(pageWriteReceiverModes)('actual first-observation boundary [%s]', mode => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL); scope = new LifecycleScope();
    document.body.innerHTML = '<span data-role-name="Administrator">Administrator</span><div class="uir-field-wrapper"><label id="memo_fs_lbl" for="memo">Memo</label><input id="memo" value="before"><input id="spare" value="before"><button data-help-field="memo">Help</button></div>';
    original = document.querySelector<HTMLInputElement>('#memo')!;
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('All external fetch rejected in boundary fixture')));
    vi.mocked(runPageBridgeCommand).mockReset().mockResolvedValue({ ok: true, data: { fieldId: 'memo', options: [], value: 'before', text: 'before', canSetValue: true, canSetMandatory: true, canSetDisabled: true } });
    state = { [FEATURE_TOGGLES_STORAGE_KEY]: { 'advanced-field-help-panel': true }, highRiskAuditLog: [] };
    calls.get.mockReset().mockImplementation(async () => structuredClone(state));
    calls.set.mockReset().mockImplementation(async update => { Object.assign(state, structuredClone(update)); if (audits().some(entry => entry.status !== 'intent-recorded')) terminal?.(); });
    calls.available = true; calls.scripting.mockReset(); calls.browserInfo.mockReset().mockResolvedValue({ name: 'Chrome' });
    const auditExecutor = new AuditStorageMutationExecutor({ get: calls.get, set: calls.set });
    calls.send.mockReset().mockImplementation(request => isAuditStorageMutationRequest(request) ? runAuditStorageMutationInBackground(request, sender, auditExecutor) : runPageWriteOperationInBackground(request, sender));
    calls.execute.mockReset().mockImplementation(async injection => {
      expect(audits().some(entry => entry.status === 'intent-recorded' && injection.js[0].code.includes(entry.id))).toBe(true);
      if (!injection.js[0].code.includes('"phase":"release"')) expect(document.querySelector('[data-nsp-field-help-lease]')).not.toBeNull();
      if (injection.js[0].code.includes(`"phase":"${seamPhase}"`)) atSeam?.();
      return [{ frameId: 0, documentId: 'fixture-doc', result: await window.eval(representPageWriteInjection(injection.js[0].code, receivers, mode)) }];
    });
    setter = vi.fn((fieldId: string, value: string) => { document.getElementById(fieldId)!.setAttribute('data-native-effect', 'applied'); (document.getElementById(fieldId) as HTMLInputElement).value = value; });
    Object.assign(window, { nlapiGetFieldValue: (fieldId: string) => (document.getElementById(fieldId) as HTMLInputElement).value,
      nlapiGetFieldText: (fieldId: string) => (document.getElementById(fieldId) as HTMLInputElement).value, nlapiSetFieldValue: setter });
    atSeam = () => undefined; seamPhase = 'execute'; terminal = () => undefined;
  });
  afterEach(async () => { await scope.dispose(); detachAdvancedFieldHelpEnhancer(); document.body.replaceChildren(); ['nlapiGetFieldValue', 'nlapiGetFieldText', 'nlapiSetFieldValue', 'nlapiLookupField', 'nlapiSubmitField'].forEach(name => Reflect.deleteProperty(window, name)); vi.unstubAllGlobals(); });
  it('enabled normal case applies exactly once with real durable audit', async () => {
    const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
    expect(result.ok).toBe(true); expect(setter).toHaveBeenCalledOnce(); expect(audits()[0].status).toBe('success');
    expect(Object.getOwnPropertyNames(original).filter(key => key.startsWith('__nspFieldHelp_'))).toEqual([]);
    expect(original.getAttributeNames().filter(key => key.startsWith('data-nsp-fh-'))).toEqual([]);
  });
  it.each(['node-replace', 'id-rebind', 'role-attribute', 'role-node'])('popup prevents late setter after %s before receiver observes', async kind => {
    const ui = await mount(); atSeam = () => mutate(kind);
    const completed = new Promise<void>(resolve => { terminal = resolve; });
    ui.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-live-value"]')!.value = 'Reviewed';
    ui.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!.click(); await completed;
    const observation = { mode, kind, nativeCalls: setter.mock.calls.length, value: (document.querySelector('#memo') as HTMLInputElement).value,
      originalConnected: original.isConnected, originalValue: original.value, auditStatus: audits()[0].status, auditResult: audits()[0].resultPreview };
    expect(observation.nativeCalls).toBe(0);
    expect(audits()[0].status).toBe('error');
    expect(setter).not.toHaveBeenCalled(); expect((document.querySelector('#memo') as HTMLInputElement).value).toBe('before');
    if (setter.mock.calls.length) expect(audits()[0].resultPreview).toContain('native effect may already have happened');
  });
  it('exported producer prevents node replacement before first observation', async () => {
    atSeam = () => mutate('node-replace');
    const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
    console.log('EXPORTED_PRODUCER', JSON.stringify({ mode, nativeCalls: setter.mock.calls.length, result, auditStatus: audits()[0].status }));
    expect(result.ok).toBe(false); expect(setter).not.toHaveBeenCalled();
  });
  it('retains possible native effect in the terminal durable audit after revocation', async () => {
    setter.mockImplementation((fieldId: string, value: string) => {
      (document.getElementById(fieldId) as HTMLInputElement).value = value;
      mutate('role-attribute');
    });
    const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
    expect(result.ok).toBe(false); expect(setter).toHaveBeenCalledOnce();
    expect(original.value).toBe('Reviewed');
    expect(result).toMatchObject({ error: expect.stringContaining('native effect may already have happened') });
    expect(audits()[0].status).toBe('error');
    expect(audits()[0].resultPreview).toContain('native effect may already have happened');
  });
  it.each(['node-replace', 'id-rebind', 'role-attribute'] as const)('capture cannot refresh the original %s target', async kind => {
    seamPhase = 'capture'; atSeam = () => mutate(kind);
    const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
    expect(result.ok).toBe(false); expect(setter).not.toHaveBeenCalled();
    expect(audits()[0].status).toBe('error');
    expect(Object.getOwnPropertyNames(document.querySelector('#memo')!).filter(key => key.startsWith('__nspFieldHelp_'))).toEqual([]);
  });
  it.each(['name', 'type', 'display'] as const)('execute rejects changed native %s anchor', async kind => {
    if (kind === 'display') original.insertAdjacentHTML('afterend', '<input name="inpt_memo" value="before">');
    atSeam = () => {
      if (kind === 'name') original.name = 'another_field';
      if (kind === 'type') original.type = 'hidden';
      if (kind === 'display') document.querySelector('[name="inpt_memo"]')!.replaceWith(document.querySelector('[name="inpt_memo"]')!.cloneNode(true));
    };
    const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
    expect(result.ok).toBe(false); expect(setter).not.toHaveBeenCalled(); expect(original.value).toBe('before');
  });
  it('old capture reply cleanup preserves the new B lease on the same native control', async () => {
    const executeNative = calls.execute.getMockImplementation()!;
    let releaseA!: () => void; let releaseB!: () => void;
    let aKey = ''; let bKey = ''; let captures = 0;
    calls.execute.mockImplementation(async injection => {
      const result = await executeNative(injection);
      if (injection.js[0].code.includes('"phase":"capture"')) {
        captures += 1;
        const nativeKeys = Object.getOwnPropertyNames(original).filter(key => key.startsWith('__nspFieldHelp_'));
        if (captures === 1) {
          aKey = nativeKeys[0];
          expect(Object.getOwnPropertyDescriptor(original, aKey)).toMatchObject({ configurable: true, enumerable: false });
          return new Promise(resolve => { releaseA = () => resolve(result); });
        }
        bKey = nativeKeys.find(key => key !== aKey)!;
        return new Promise(resolve => { releaseB = () => resolve(result); });
      }
      return result;
    });
    const a = setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL,
      leaseOwner: { root: document.body, signal: scope.signal, isCurrent: () => true } });
    await vi.waitFor(() => expect(releaseA).toBeTypeOf('function')); await scope.dispose();
    const bScope = new LifecycleScope();
    const b = setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL,
      leaseOwner: { root: document.body, signal: bScope.signal, isCurrent: () => true } });
    await vi.waitFor(() => expect(releaseB).toBeTypeOf('function'));
    releaseA(); expect((await a).ok).toBe(false);
    expect(Object.hasOwn(original, aKey)).toBe(false); expect(Object.hasOwn(original, bKey)).toBe(true);
    expect(document.querySelector('[data-nsp-field-help-lease]')).not.toBeNull();
    releaseB(); expect((await b).ok).toBe(true); await bScope.dispose();
    expect(setter).toHaveBeenCalledOnce(); expect(original.value).toBe('Reviewed');
    expect(Object.getOwnPropertyNames(original).filter(key => key.startsWith('__nspFieldHelp_'))).toEqual([]);
  });
  it('preserves foreign replacement of captured primitive metadata during release', async () => {
    let key = '';
    atSeam = () => {
      key = Object.getOwnPropertyNames(original).find(name => name.startsWith('__nspFieldHelp_'))!;
      Object.defineProperty(original, key, { value: 'foreign-owner', enumerable: false, configurable: true });
    };
    const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
    expect(result.ok).toBe(false); expect(setter).not.toHaveBeenCalled(); expect(original.value).toBe('before');
    expect(Object.getOwnPropertyDescriptor(original, key)?.value).toBe('foreign-owner');
  });
  it('capture refuses an inherited provenance property without overwriting it', async () => {
    seamPhase = 'capture'; let key = '';
    atSeam = () => {
      key = '__nspFieldHelp_' + document.querySelector('[data-nsp-field-help-lease]')!.id;
      Object.defineProperty(HTMLInputElement.prototype, key, { value: 'foreign-owner', configurable: true });
    };
    try {
      const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
      expect(result.ok).toBe(false); expect(setter).not.toHaveBeenCalled();
      expect(Object.hasOwn(original, key)).toBe(false);
      expect(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, key)?.value).toBe('foreign-owner');
    } finally { Reflect.deleteProperty(HTMLInputElement.prototype, key); }
  });
  describe('actual Firefox routing and constructor', () => {
    let nativeConstructs: number;
    beforeEach(() => {
      calls.available = false; nativeConstructs = 0;
      calls.browserInfo.mockResolvedValue({ name: 'Firefox' });
      const wrappedFunction = new Proxy(window.Function, { apply(target, thisArg, args) {
        const nativeGetter = Reflect.apply(target, thisArg, args);
        return function () { const Constructor = nativeGetter(); return new Proxy(Constructor, { construct(target, args) {
          nativeConstructs += 1;
          const body = representPageWriteInjection(String(args[0]), receivers, mode);
          return Reflect.construct(target, [body]);
        } }); };
      } });
      Object.defineProperty(window, 'wrappedJSObject', { configurable: true, value: { Function: wrappedFunction } });
    });
    afterEach(() => Reflect.deleteProperty(window, 'wrappedJSObject'));
    it('detected Firefox executes real serialized receiver through native AsyncFunction', async () => {
      const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
      expect(result.ok).toBe(true); expect(nativeConstructs).toBe(3); expect(setter).toHaveBeenCalledOnce();
      expect(calls.execute).not.toHaveBeenCalled(); expect(calls.scripting).not.toHaveBeenCalled(); expect(calls.browserInfo).toHaveBeenCalledTimes(6);
      expect(audits()[0].status).toBe('success');
    });
    it('Chrome without userScripts refuses even with scripting present', async () => {
      calls.browserInfo.mockResolvedValue({ name: 'Chrome' });
      const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
      expect(result.ok).toBe(false); expect(nativeConstructs).toBe(0); expect(setter).not.toHaveBeenCalled(); expect(calls.scripting).not.toHaveBeenCalled();
    });
    it.each(['expiry', 'disabled', 'role'] as const)('does not renew or execute after browserInfo await changes %s', async reason => {
      let resolveInfo!: (info: { name: string }) => void;
      calls.browserInfo.mockImplementationOnce(() => new Promise(resolve => { resolveInfo = resolve; }));
      const pending = setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
      await vi.waitFor(() => expect(resolveInfo).toBeTypeOf('function'));
      const now = Date.now(); const clock = reason === 'expiry' ? vi.spyOn(Date, 'now').mockReturnValue(now + 6000) : undefined;
      if (reason === 'disabled') state[FEATURE_TOGGLES_STORAGE_KEY] = { 'advanced-field-help-panel': false };
      if (reason === 'role') mutate('role-attribute');
      resolveInfo({ name: 'Firefox' }); const result = await pending; clock?.mockRestore();
      expect(result.ok).toBe(false); expect(nativeConstructs).toBe(0); expect(setter).not.toHaveBeenCalled(); expect(calls.scripting).not.toHaveBeenCalled();
    });
    it.each(['sender', 'schema', 'audit'] as const)('never falls back after broker refuses %s', async reason => {
      const originalSend = calls.send.getMockImplementation()!;
      calls.send.mockImplementation(request => {
        if (isAuditStorageMutationRequest(request)) return originalSend(request);
        if (reason === 'audit') state.highRiskAuditLog = [];
        return runPageWriteOperationInBackground(reason === 'schema' ? { ...request, operation: { ...request.operation, unexpected: true } } : request,
          reason === 'sender' ? { ...sender, id: 'foreign-extension' } : sender);
      });
      const result = await setAdvancedFieldHelpLiveValue('memo', 'Reviewed', '', { beforeValue: 'before', contextUrl: URL });
      expect(result.ok).toBe(false); expect(nativeConstructs).toBe(0); expect(setter).not.toHaveBeenCalled(); expect(calls.scripting).not.toHaveBeenCalled();
    });
  });
  describe('actual View 1.0 producer and confirmation', () => {
    it.each(['empty', 'throw-after-effect', 'unknown-after-effect', 'missing-before'] as const)('retains truthful result for %s', async kind => {
      const viewUrl = URL.replace('&e=T', '');
      (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(viewUrl);
      const auditExecutor = new AuditStorageMutationExecutor({ get: calls.get, set: calls.set });
      const viewSender = { ...sender, tab: { id: 7, url: viewUrl }, url: viewUrl };
      calls.send.mockImplementation(request => isAuditStorageMutationRequest(request) ? runAuditStorageMutationInBackground(request, viewSender, auditExecutor) : runPageWriteOperationInBackground(request, viewSender));
      let stored = 'before'; let applied = false;
      Object.assign(window, { nlapiLookupField: () => kind === 'missing-before' || kind === 'unknown-after-effect' && applied ? null : stored });
      const submit = vi.fn((_type: string, _id: string, _field: string, value: string) => {
        stored = value; applied = true; if (kind === 'throw-after-effect') throw new Error('Native submission threw after effect');
      });
      Object.assign(window, { nlapiSubmitField: submit });
      Reflect.deleteProperty(window, 'require'); Reflect.deleteProperty(window, '__nspRequire');
      Object.defineProperty(window, 'confirm', { configurable: true, value: vi.fn(() => true) });
      if (kind === 'empty') {
        const viewValue = document.createElement('span'); viewValue.id = 'memo_val'; viewValue.textContent = 'before';
        original.replaceWith(viewValue);
      }
      const field = collectNetSuiteFields(document).find(candidate => candidate.id === 'memo')!;
      const host = renderAdvancedFieldHelpRedwoodPopup(document, field, document.querySelector<HTMLElement>('[data-help-field]')!, { url: viewUrl, scope, uiAdapter: resolveNetSuiteUiAdapter(document) });
      document.body.append(host); const ui = host.shadowRoot!;
      await vi.waitFor(() => expect(ui.textContent).toContain('before'));
      const completed = new Promise<void>(resolve => { terminal = resolve; });
      ui.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-view-edit-input"]')!.value = kind === 'empty' ? '' : 'Reviewed';
      ui.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-view-edit-submit"]')!.click(); await completed;
      await new Promise(resolve => setTimeout(resolve, 0));
      const observation = { mode, kind: `view-1.0:${kind}`, nativeCalls: submit.mock.calls.length, stored, applied, auditStatus: audits()[0]?.status, auditResult: audits()[0]?.resultPreview };
      expect(observation.auditStatus).not.toBe('intent-recorded');
      if (kind === 'empty') expect(Object.getOwnPropertyNames(document.getElementById('memo_val')!).filter(key => key.startsWith('__nspFieldHelp_'))).toEqual([]);
      if (kind === 'empty') { expect(submit).toHaveBeenCalledOnce(); expect(stored).toBe(''); expect(audits()[0].status).toBe('success'); expect(ui.textContent).toContain('successfully'); }
      else if (kind === 'missing-before') { expect(submit).not.toHaveBeenCalled(); expect(stored).toBe('before'); expect(audits()[0].status).toBe('error'); }
      else { expect(submit).toHaveBeenCalledOnce(); expect(stored).toBe('Reviewed'); expect(audits()[0].status).toBe('error'); expect(ui.textContent).toContain('native effect may already have happened'); }
    });
  });
  it('keeps iframe writes unavailable before and after actual frame replacement', async () => {
    const iframe = document.createElement('iframe'); iframe.id = 'classicIframe'; document.body.append(iframe);
    const inner = iframe.contentDocument!;
    Object.defineProperty(inner, 'location', { configurable: true, value: new globalThis.URL(URL) });
    Object.defineProperty(iframe.contentWindow!, 'frameElement', { configurable: true, value: iframe });
    inner.body.innerHTML = '<label id="memo_fs_lbl" for="memo">Memo</label><input id="memo" value="inner-before"><button data-help-field="memo">Help</button>';
    const innerNative = inner.querySelector<HTMLInputElement>('#memo')!;
    const field = collectNetSuiteFields(inner).find(candidate => candidate.id === 'memo')!;
    const host = renderAdvancedFieldHelpRedwoodPopup(inner, field, inner.querySelector<HTMLElement>('[data-help-field]')!, { url: URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document) });
    inner.body.append(host); const apply = host.shadowRoot!.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!;
    expect(apply.disabled).toBe(true); apply.click();
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; iframe.replaceWith(replacement);
    await new Promise(resolve => setTimeout(resolve, 0)); apply.click();
    expect(setter).not.toHaveBeenCalled(); expect(calls.send.mock.calls.some(([request]) => isPageWriteOperationRequest(request))).toBe(false); expect(audits()).toHaveLength(0);
    expect((document.querySelector('#memo') as HTMLInputElement).value).toBe('before');
    // Removing the iframe destroys Happy DOM's old realm; assert the write boundary above.
  });
});

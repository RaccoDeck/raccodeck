// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { collectNetSuiteFields } from '../src/core/netsuite/dom-fields';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { beginHighRiskAction, completeHighRiskAction } from '../src/core/storage/write-power-mode';
import { createHighRiskAuditEntryV2, type HighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { loadPageWriteReceivers, pageWriteReceiverModes, representPageWriteInjection } from './helpers/page-write-receiver-modes';
import { renderAdvancedFieldHelpRedwoodPopup, detachAdvancedFieldHelpEnhancer } from '../src/modules/advanced-field-help-panel/module.entry';

const transport = vi.hoisted(() => ({ send: vi.fn(), get: vi.fn(), execute: vi.fn(), browserInfo: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'fixture-extension', sendMessage: transport.send, getBrowserInfo: transport.browserInfo }, storage: { local: { get: transport.get } }, userScripts: { execute: transport.execute }, i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({ readUiLanguagePreference: async () => ({ preference: 'auto' }), subscribeToUiLanguagePreference: () => () => undefined }));
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn(), runReadOnlySuiteQl: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: vi.fn(), completeHighRiskAction: vi.fn() }));
const URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T';
let scope: LifecycleScope;
let intents: HighRiskAuditEntryV2[] = [];
const receivers = await loadPageWriteReceivers();
function finish(intent: HighRiskAuditEntryV2, outcome: Parameters<typeof completeHighRiskAction>[1]): HighRiskAuditEntryV2 {
  return createHighRiskAuditEntryV2({ actionId: intent.actionId, featureId: intent.featureId, id: intent.id,
    operation: intent.operation, pageUrl: intent.pageUrl, result: outcome.result, riskLevel: intent.riskLevel,
    role: intent.role, safeguards: outcome.safeguards ?? intent.safeguards, status: outcome.status,
    target: intent.targetLabel, targetUrl: intent.targetUrl, timestamp: intent.timestamp });
}
async function mount() {
  const field = collectNetSuiteFields(document).find(candidate => candidate.id === 'memo')!;
  const host = renderAdvancedFieldHelpRedwoodPopup(document, field, document.querySelector<HTMLElement>('[data-help-field]')!, {
    url: URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document),
  });
  document.body.append(host);
  const root = host.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!.disabled).toBe(false));
  return root;
}
describe('Field Help real popup waits', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL);
    scope = new LifecycleScope();
    document.body.innerHTML = '<div class="uir-field-wrapper"><label id="memo_fs_lbl" for="memo">Memo</label><input id="memo" value="before"><button data-help-field="memo">Help</button></div>';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Synthetic fixture unavailable')));
    vi.mocked(runPageBridgeCommand).mockReset().mockResolvedValue({ ok: true, data: { fieldId: 'memo', options: [], value: 'before', text: 'before', canSetValue: true, canSetMandatory: true, canSetDisabled: true } });
    intents = [];
    transport.get.mockReset().mockImplementation(async () => ({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'advanced-field-help-panel': true }, highRiskAuditLog: intents }));
    transport.browserInfo.mockReset().mockResolvedValue({ name: 'Chrome' });
    vi.mocked(beginHighRiskAction).mockReset().mockImplementation(async input => {
      const intent = createHighRiskAuditEntryV2({ ...input, status: 'intent-recorded', result: 'Intent recorded; execution pending.' });
      intents.push(intent); return intent;
    });
    vi.mocked(completeHighRiskAction).mockReset().mockImplementation(async (intent, outcome) => finish(intent, outcome));
    vi.mocked(runRecordWriteOperation).mockReset().mockResolvedValue({ ok: true, data: { kind: 'fieldHelpSetValue', fieldId: 'memo', beforeValue: 'before', afterValue: 'Reviewed', value: 'Reviewed', text: 'Reviewed', capabilityPath: 'nlapi' } });
  });
  afterEach(async () => { await scope.dispose(); detachAdvancedFieldHelpEnhancer(); document.body.replaceChildren();
    ['require', 'nlapiGetField', 'nlapiSetFieldMandatory', 'nlapiSetFieldDisabled'].forEach(name => Reflect.deleteProperty(window, name)); vi.unstubAllGlobals(); });

  it.each(['disable', 'route', 'control'] as const)('dispatches zero writes after durable audit waits across %s', async reason => {
    const root = await mount(); let release!: () => void;
    vi.mocked(beginHighRiskAction).mockImplementation(async input => {
      await new Promise<void>(resolve => { release = resolve; });
      const intent = createHighRiskAuditEntryV2({ ...input, status: 'intent-recorded', result: 'Intent recorded; execution pending.' });
      intents.push(intent); return intent;
    });
    const input = root.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-live-value"]')!;
    input.value = 'Reviewed'; input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!.click();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    if (reason === 'disable') await scope.dispose();
    if (reason === 'route') (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL.replace('42', '43'));
    if (reason === 'control') document.querySelector('#memo')!.replaceWith(document.querySelector('#memo')!.cloneNode(true));
    release(); await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledOnce());
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it('retains newer input after held clipboard text returns', async () => {
    const root = await mount(); let release!: (text: string) => void;
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: () => new Promise<string>(resolve => { release = resolve; }) } });
    try {
      root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-paste"]')!.click();
      const input = root.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-live-value"]')!;
      const focus = vi.spyOn(input, 'focus');
      input.value = 'Newest'; input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      release('Old clipboard'); await new Promise(resolve => setTimeout(resolve, 0));
      expect(input.value).toBe('Newest'); expect(runRecordWriteOperation).not.toHaveBeenCalled();
      expect(focus).not.toHaveBeenCalled();
      expect(root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-paste"]')!.getAttribute('aria-busy')).toBeNull();
    } finally { if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard); else Reflect.deleteProperty(navigator, 'clipboard'); }
  });

  it('keeps the applied native result and states unconfirmed audit finalization', async () => {
    const root = await mount(); vi.mocked(completeHighRiskAction).mockRejectedValue(new Error('finalization unavailable'));
    root.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-live-value"]')!.value = 'Reviewed';
    root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!.click();
    await vi.waitFor(() => expect(root.textContent).toContain('audit finalization was not confirmed'));
    expect(runRecordWriteOperation).toHaveBeenCalledOnce();
    expect(root.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-live-value"]')!.value).toBe('Reviewed');
  });

  describe.each(pageWriteReceiverModes)('actual client/broker/serialized receiver [%s]', mode => {
    it.each(['disable', 'close', 'route', 'role', 'control', 'expiry', 'enabled'] as const)('checks native loader lifetime after dispatch on %s', async reason => {
      const root = await mount();
      const originalControl = document.querySelector<HTMLInputElement>('#memo')!;
      const actualClient = await vi.importActual<typeof import('../src/core/page-bridge/page-write-runner')>('../src/core/page-bridge/page-write-runner');
      vi.mocked(runRecordWriteOperation).mockImplementation(actualClient.runRecordWriteOperation);
      transport.send.mockImplementation(request => runPageWriteOperationInBackground(request, { id: 'fixture-extension', tab: { id: 7, url: URL }, frameId: 0, documentId: 'fixture-doc', url: URL }));
      transport.execute.mockImplementation(async injection => [{ frameId: 0, documentId: 'fixture-doc', result: await window.eval(representPageWriteInjection(injection.js[0].code, receivers, mode)) }]);
      let deliver!: (module: unknown) => void; let value = 'before';
      const setter = vi.fn((operation: { value: string }) => { value = operation.value; });
      const module = { get: () => ({ getValue: () => value, getText: () => value, setValue: setter }) };
      let first = true;
      Object.assign(window, { require: (_names: string[], resolve: (module: unknown) => void) => {
        if (first) { first = false; deliver = resolve; } else resolve(module);
      } });
      root.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-live-value"]')!.value = 'Reviewed';
      root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!.click();
      await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
      const realNow = Date.now();
      if (reason === 'disable') await scope.dispose();
      if (reason === 'close') root.host.remove();
      if (reason === 'route') (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL.replace('42', '43'));
      if (reason === 'role') document.body.insertAdjacentHTML('beforeend', '<span data-role-name="Another role">Another role</span>');
      if (reason === 'control') document.querySelector('#memo')!.replaceWith(document.querySelector('#memo')!.cloneNode(true));
      const clock = reason === 'expiry' ? vi.spyOn(Date, 'now').mockReturnValue(realNow + 6000) : undefined;
      await new Promise(resolve => setTimeout(resolve, 0));
      deliver(module);
      await vi.mocked(runRecordWriteOperation).mock.results[0].value;
      clock?.mockRestore();
      if (reason === 'enabled') { expect(setter).toHaveBeenCalledOnce(); expect(value).toBe('Reviewed'); }
      else { expect(setter).not.toHaveBeenCalled(); expect(value).toBe('before'); }
      expect(document.querySelector('[data-nsp-field-help-lease]')).toBeNull();
      expect(Object.getOwnPropertyNames(originalControl).filter(key => key.startsWith('__nspFieldHelp_'))).toEqual([]);
    });

    it('revokes a View loader before its native submission', async () => {
      const viewUrl = URL.replace('&e=T', '');
      (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(viewUrl);
      const field = collectNetSuiteFields(document).find(candidate => candidate.id === 'memo')!;
      const host = renderAdvancedFieldHelpRedwoodPopup(document, field, document.querySelector<HTMLElement>('[data-help-field]')!, { url: viewUrl, scope });
      document.body.append(host); const root = host.shadowRoot!;
      Object.defineProperty(window, 'confirm', { configurable: true, value: vi.fn(() => true) });
      const actualClient = await vi.importActual<typeof import('../src/core/page-bridge/page-write-runner')>('../src/core/page-bridge/page-write-runner');
      vi.mocked(runRecordWriteOperation).mockImplementation(actualClient.runRecordWriteOperation);
      transport.send.mockImplementation(request => runPageWriteOperationInBackground(request, { id: 'fixture-extension', tab: { id: 7, url: viewUrl }, frameId: 0, documentId: 'fixture-doc', url: viewUrl }));
      transport.execute.mockImplementation(async injection => [{ frameId: 0, documentId: 'fixture-doc', result: await window.eval(representPageWriteInjection(injection.js[0].code, receivers, mode)) }]);
      let deliver!: (module: unknown) => void;
      Object.assign(window, { require: (_names: string[], resolve: (module: unknown) => void) => { deliver = resolve; } });
      const submitFields = vi.fn();
      root.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-view-edit-input"]')!.value = 'Reviewed';
      root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-view-edit-submit"]')!.click();
      await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
      await scope.dispose(); deliver({ load: () => ({ getValue: () => 'before' }), submitFields });
      await vi.mocked(runRecordWriteOperation).mock.results[0].value;
      expect(submitFields).not.toHaveBeenCalled();
      expect(document.querySelector('[data-nsp-field-help-lease]')).toBeNull();
    });
  });

  it('preserves an applied View effect and reports rejected terminal audit', async () => {
    const viewUrl = URL.replace('&e=T', '');
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(viewUrl);
    const field = collectNetSuiteFields(document).find(candidate => candidate.id === 'memo')!;
    const host = renderAdvancedFieldHelpRedwoodPopup(document, field, document.querySelector<HTMLElement>('[data-help-field]')!, { url: viewUrl, scope });
    document.body.append(host); const root = host.shadowRoot!;
    Object.defineProperty(window, 'confirm', { configurable: true, value: vi.fn(() => true) });
    const native = document.querySelector<HTMLInputElement>('#memo')!;
    vi.mocked(runRecordWriteOperation).mockImplementation(async operation => {
      if (operation.kind !== 'fieldHelpScopedWrite' || operation.mutation.kind !== 'fieldHelpViewValue') throw new Error('Expected precise scoped View body field request');
      const child = operation.mutation; native.value = child.value;
      return { ok: true, data: { kind: 'bodyField', recordType: child.recordType, recordId: child.recordId, fieldId: child.fieldId, beforeValue: child.beforeValue, afterValue: native.value, capabilityPath: '2.x' } };
    });
    vi.mocked(completeHighRiskAction).mockRejectedValue(new Error('Terminal persistence unavailable'));
    root.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-view-edit-input"]')!.value = 'Applied View value';
    root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-view-edit-submit"]')!.click();
    await vi.waitFor(() => expect(runRecordWriteOperation).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(root.textContent).toContain('audit finalization was not confirmed'));
    expect(native.value).toBe('Applied View value');
  });
});

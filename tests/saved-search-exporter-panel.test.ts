// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeaturePanelHelpers } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import type { BridgeResult, SavedSearchDefinitionSnapshot } from '../src/core/page-bridge/page-bridge';
import { renderSavedSearchExporterPanel } from '../src/modules/saved-search-exporter/module.entry';
import { SavedSearchTemplateStorageError, type SavedSearchTemplate } from '../src/modules/saved-search-exporter/template-storage';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference, t } from '../src/ui/i18n';

const mocks = vi.hoisted(() => ({
  readDefinition: vi.fn(), getTemplates: vi.fn(), saveTemplate: vi.fn(),
  importTemplates: vi.fn(), removeTemplate: vi.fn(), download: vi.fn(),
}));
// These are panel state tests. They do not qualify MAIN-world transport or
// background storage execution; those contracts have their own real-boundary tests.
vi.mock('../src/core/page-bridge/page-bridge', async (original) => ({
  ...await original<typeof import('../src/core/page-bridge/page-bridge')>(),
  readSavedSearchDefinition: mocks.readDefinition,
}));
vi.mock('../src/modules/saved-search-exporter/template-storage', async (original) => ({
  ...await original<typeof import('../src/modules/saved-search-exporter/template-storage')>(),
  getSavedSearchTemplates: mocks.getTemplates,
  saveSavedSearchTemplate: mocks.saveTemplate,
  importSavedSearchTemplates: mocks.importTemplates,
  removeSavedSearchTemplate: mocks.removeTemplate,
}));
vi.mock('../src/core/export/download', () => ({ downloadTextFile: mocks.download }));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'en' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));

const PAGE = 'https://1234567.app.netsuite.com/app/common/search/savedsearch.nl?id=42&searchtype=transaction';
const NEXT = 'https://1234567.app.netsuite.com/next/search/42';
const scopes: LifecycleScope[] = [];
const definition: SavedSearchDefinitionSnapshot = {
  id: '42', searchType: 'transaction', settings: [],
  filterExpression: [['mainline', 'is', 'T']],
  columns: [{ name: 'tranid', label: 'Native reference' }],
};
const template: SavedSearchTemplate = {
  id: 'fixture-template', name: 'Native fixture template', createdAt: '2026-09-12T00:00:00.000Z',
  searchType: 'transaction', model: { id: '42', searchType: 'transaction', criteria: [], columns: [] },
};
const success: BridgeResult<SavedSearchDefinitionSnapshot> = { ok: true, data: definition };
const copyIds = ['copy-code', 'copy-snippet', 'copy-json', 'copy-markdown', 'copy-templates'];
const mutationIds = ['save-template', 'import-templates'];
let clipboardDescriptor: PropertyDescriptor | undefined;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((complete, fail) => { resolve = complete; reject = fail; });
  return { promise, resolve, reject };
}
function setUrl(url: string) {
  (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
}
function clipboard(implementation: (text: string) => Promise<void> = async () => undefined) {
  const writeText = vi.fn(implementation);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return writeText;
}
function mount(url = PAGE, uiAdapter?: ReturnType<typeof resolveNetSuiteUiAdapter>) {
  const scope = new LifecycleScope(); scopes.push(scope);
  const host = document.createElement('div'); document.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const container = document.createElement('div'); shadow.append(container);
  const helpers = { close: vi.fn(), openFeature: vi.fn(async () => undefined), setBusy: vi.fn(), setStatus: vi.fn() } satisfies FeaturePanelHelpers;
  renderSavedSearchExporterPanel(container, { url, scope, ...(uiAdapter ? { uiAdapter } : {}) }, helpers);
  const element = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const node = container.querySelector<T>(`[data-testid="saved-search-${id}"]`);
    expect(node, `Missing saved-search-${id}`).not.toBeNull();
    return node!;
  };
  const button = (id: string) => element<HTMLButtonElement>(id);
  const code = (version = '21') => element<HTMLTextAreaElement>(`code-${version}`);
  return { host, shadow, container, scope, helpers, element, button, code };
}
function change(control: HTMLInputElement | HTMLTextAreaElement, value: string) {
  control.value = value; control.dispatchEvent(new Event('input', { bubbles: true }));
}
function dispatch(button: HTMLButtonElement) {
  button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}
async function ready(panel: ReturnType<typeof mount>) {
  await vi.waitFor(() => expect(panel.code().value).toContain('search.createColumn'));
  await vi.waitFor(() => expect(panel.button('copy-templates').disabled).toBe(false));
}
function assertLiveStatus(node: HTMLElement) {
  expect(node.getAttribute('role')).toBe('status');
  expect(node.getAttribute('aria-live')).toBe('polite');
  expect(node.getAttribute('aria-atomic')).toBe('true');
}

describe('Saved Search exporter panel async state and lifetime', () => {
  beforeEach(async () => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.readDefinition.mockResolvedValue(success);
    mocks.getTemplates.mockResolvedValue([template]);
    mocks.saveTemplate.mockResolvedValue([template]);
    mocks.importTemplates.mockResolvedValue([template]);
    mocks.removeTemplate.mockResolvedValue([]);
    clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    document.body.replaceChildren(); document.title = ''; setUrl(PAGE);
    resetObserverBus(); disposeLocaleRuntime(); await initializeLocale();
  });
  afterEach(async () => {
    for (const scope of scopes.splice(0)) await scope.dispose();
    await vi.waitFor(() => expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0));
    resetObserverBus(); disposeLocaleRuntime(); vi.restoreAllMocks(); vi.useRealTimers();
    if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    else Reflect.deleteProperty(navigator, 'clipboard');
    document.body.replaceChildren();
  });

  it('starts one definition read and serializes refresh, clearing every previous code format before a failed read', async () => {
    const initial = deferred<BridgeResult<SavedSearchDefinitionSnapshot>>();
    mocks.readDefinition.mockReturnValueOnce(initial.promise);
    const panel = mount();
    await vi.waitFor(() => expect(mocks.readDefinition).toHaveBeenCalledOnce());
    expect(mocks.readDefinition.mock.calls[0].slice(0, 2)).toEqual(['42', 'transaction']);
    dispatch(panel.button('load-definition'));
    expect(mocks.readDefinition).toHaveBeenCalledOnce();
    expect(panel.button('copy-code').disabled).toBe(true);
    initial.resolve(success); await ready(panel);
    const pending = deferred<BridgeResult<SavedSearchDefinitionSnapshot>>();
    mocks.readDefinition.mockReturnValueOnce(pending.promise);
    panel.button('load-definition').click();
    for (const version of ['21', '10', 'move']) expect(panel.code(version).value).toBe('');
    expect(panel.button('copy-code').disabled).toBe(true);
    expect(panel.button('download-code').disabled).toBe(true);
    dispatch(panel.button('load-definition')); expect(mocks.readDefinition).toHaveBeenCalledTimes(2);
    pending.resolve({ ok: false, error: 'RAW_ACCOUNT_DETAIL_DO_NOT_DISPLAY' });
    await vi.waitFor(() => expect(panel.button('load-definition').disabled).toBe(false));
    expect(panel.element('definition-status').textContent).not.toBe('');
    expect(panel.container.textContent).not.toContain('RAW_ACCOUNT_DETAIL_DO_NOT_DISPLAY');
    for (const version of ['21', '10', 'move']) expect(panel.code(version).value).toBe('');
    expect(panel.button('copy-code').disabled).toBe(true);
    assertLiveStatus(panel.element('definition-status'));
  });

  it('keeps aggregate busy state until independent definition and template reads both finish', async () => {
    const read = deferred<BridgeResult<SavedSearchDefinitionSnapshot>>();
    const library = deferred<SavedSearchTemplate[]>();
    mocks.readDefinition.mockReturnValue(read.promise); mocks.getTemplates.mockReturnValue(library.promise);
    const panel = mount();
    await vi.waitFor(() => expect(mocks.readDefinition).toHaveBeenCalledOnce());
    read.resolve(success);
    await vi.waitFor(() => expect(panel.code().value).toContain('search.createColumn'));
    expect(panel.helpers.setBusy).toHaveBeenLastCalledWith(true);
    library.resolve([template]);
    await vi.waitFor(() => expect(panel.helpers.setBusy).toHaveBeenLastCalledWith(false));
  });

  it.each(['scope', 'removed-host', 'navigation'] as const)('ignores a late definition after %s and keeps retired controls inert', async (end) => {
    const read = deferred<BridgeResult<SavedSearchDefinitionSnapshot>>(); mocks.readDefinition.mockReturnValue(read.promise);
    const panel = mount();
    await vi.waitFor(() => expect(mocks.readDefinition).toHaveBeenCalledOnce());
    const code = panel.code(); const load = panel.button('load-definition');
    if (end === 'scope') await panel.scope.dispose();
    else if (end === 'removed-host') panel.host.remove();
    else setUrl(PAGE.replace('id=42', 'id=43'));
    read.resolve(success);
    await vi.waitFor(() => expect(end === 'navigation' ? load.disabled : code.isConnected).toBe(end === 'navigation'));
    expect(code.value).toBe(''); dispatch(load); expect(mocks.readDefinition).toHaveBeenCalledOnce();
    await setLocalePreference('fr'); expect(code.value).toBe('');
    if (end === 'navigation') expect(load.disabled).toBe(true);
  });

  it('refuses the global definition bridge when the adapter targets an embedded Classic document', async () => {
    setUrl(NEXT);
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; frame.setAttribute('src', PAGE);
    document.body.append(frame);
    Object.defineProperty(frame.contentDocument!, 'location', { configurable: true, value: new URL(PAGE) });
    Object.defineProperty(frame.contentWindow!, 'frameElement', { configurable: true, value: frame });
    const adapter = resolveNetSuiteUiAdapter(document);
    expect(adapter.contentDocument).toBe(frame.contentDocument);
    const panel = mount(NEXT, adapter);
    await vi.waitFor(() => expect(mocks.getTemplates).toHaveBeenCalled());
    expect(panel.button('load-definition').disabled).toBe(true);
    dispatch(panel.button('load-definition'));
    expect(mocks.readDefinition).not.toHaveBeenCalled();
    expect(panel.code().value).toBe('');
    expect(panel.element('definition-status').textContent).not.toBe('');
  });

  it('shares one clipboard lock across all formats and announces success only after the clipboard resolves', async () => {
    const pending = deferred<void>(); const write = clipboard(vi.fn(() => pending.promise));
    const panel = mount(); await ready(panel);
    panel.button('copy-code').click();
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    expect(write.mock.calls[0][0]).toBe(panel.code().value);
    expect(panel.element('copy-status').textContent).not.toBe(t('inspectionCopyComplete', 'Copied'));
    for (const id of copyIds) { expect(panel.button(id).disabled).toBe(true); dispatch(panel.button(id)); }
    expect(write).toHaveBeenCalledOnce();
    await setLocalePreference('fr');
    for (const id of copyIds) expect(panel.button(id).disabled).toBe(true);
    pending.resolve();
    await vi.waitFor(() => expect(panel.element('copy-status').textContent).toBe(t('inspectionCopyComplete', 'Copied')));
    for (const id of copyIds) expect(panel.button(id).disabled).toBe(false);
    assertLiveStatus(panel.element('copy-status'));
  });

  it.each(['missing', 'rejected'] as const)('reports %s clipboard access without a false success', async (mode) => {
    if (mode === 'missing') Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    else clipboard(vi.fn(async () => { throw new Error('PRIVATE_CLIPBOARD_ERROR'); }));
    const panel = mount(); await ready(panel); panel.button('copy-code').click();
    await vi.waitFor(() => expect(panel.button('copy-code').disabled).toBe(false));
    expect(panel.element('copy-status').textContent).not.toBe('');
    expect(panel.element('copy-status').textContent).not.toBe(t('inspectionCopyComplete', 'Copied'));
    expect(panel.container.textContent).not.toContain('PRIVATE_CLIPBOARD_ERROR');
  });

  it('cancels a pending clipboard wait on disposal and never announces its late completion', async () => {
    const pending = deferred<void>(); const write = clipboard(vi.fn(() => pending.promise));
    const panel = mount(); await ready(panel);
    vi.useFakeTimers();
    const status = panel.element('copy-status'); const copy = panel.button('copy-code');
    copy.click(); await vi.advanceTimersByTimeAsync(0);
    expect(write).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(1);
    await panel.scope.dispose();
    await vi.advanceTimersByTimeAsync(0); expect(vi.getTimerCount()).toBe(0);
    const textAtClose = status.textContent; pending.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(status.textContent).toBe(textAtClose); expect(status.textContent).not.toBe(t('inspectionCopyComplete', 'Copied'));
    dispatch(copy); expect(write).toHaveBeenCalledOnce();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('treats an unavailable template library as an error and cannot copy or download an invented empty export', async () => {
    mocks.getTemplates.mockRejectedValue(new SavedSearchTemplateStorageError('read-failed', 'not-attempted', new Error('PRIVATE_STORAGE_ERROR')));
    const write = clipboard(); const panel = mount();
    await vi.waitFor(() => expect(panel.helpers.setBusy).toHaveBeenLastCalledWith(false));
    expect(panel.element('template-status').textContent).not.toBe('');
    assertLiveStatus(panel.element('template-status'));
    for (const id of ['copy-templates', 'download-templates']) { expect(panel.button(id).disabled).toBe(true); dispatch(panel.button(id)); }
    expect(write).not.toHaveBeenCalled(); expect(mocks.download).not.toHaveBeenCalled();
    expect(panel.container.textContent).not.toContain('PRIVATE_STORAGE_ERROR');
    mocks.getTemplates.mockResolvedValue([template]); panel.button('refresh-templates').click();
    await vi.waitFor(() => expect(panel.button('copy-templates').disabled).toBe(false));
  });

  it.each(['copy', 'download'] as const)('does not emit a %s artifact when the fresh template export read fails after a successful initial read', async (operation) => {
    const write = clipboard(); const panel = mount(); await ready(panel);
    expect(panel.container.textContent).toContain(template.name);
    expect(mocks.getTemplates).toHaveBeenCalledOnce();
    mocks.getTemplates.mockRejectedValueOnce(new SavedSearchTemplateStorageError('read-failed', 'not-attempted', new Error('PRIVATE_EXPORT_READ_ERROR')));

    panel.button(`${operation}-templates`).click();
    const status = panel.element(operation === 'copy' ? 'copy-status' : 'template-status');
    await vi.waitFor(() => expect(status.textContent).toBe(t('savedSearchTemplateExportFailed')));
    expect(panel.helpers.setBusy).toHaveBeenLastCalledWith(false);
    expect(mocks.getTemplates).toHaveBeenCalledTimes(2);
    expect(write).not.toHaveBeenCalled(); expect(mocks.download).not.toHaveBeenCalled();
    expect(panel.container.textContent).not.toContain('PRIVATE_EXPORT_READ_ERROR');
    expect(status.textContent).not.toBe(t('inspectionCopyComplete', 'Copied'));
    assertLiveStatus(status);
  });

  it.each(['save', 'import'] as const)('preserves the %s draft and reports a confirmed change when the subsequent library read fails, without retrying the mutation', async (operation) => {
    const panel = mount(); await ready(panel);
    const name = panel.element<HTMLInputElement>('template-name');
    const input = panel.element<HTMLTextAreaElement>('template-import');
    const payload = JSON.stringify({ format: 'raccodeck-saved-search-templates', version: 1, templates: [template] });
    change(name, 'Confirmed change draft'); change(input, payload);
    if (operation === 'save') {
      // Save owns its reread inside the storage helper. Its typed error retains
      // the confirmed acknowledgement even though no refreshed array arrived.
      mocks.saveTemplate.mockRejectedValueOnce(new SavedSearchTemplateStorageError('read-failed', 'confirmed', new Error('PRIVATE_CONFIRMED_READ_ERROR')));
    } else {
      // Import returns its acknowledgement before the panel rereads the library.
      mocks.importTemplates.mockResolvedValueOnce([template]);
      mocks.getTemplates.mockRejectedValueOnce(new SavedSearchTemplateStorageError('read-failed', 'not-attempted', new Error('PRIVATE_CONFIRMED_READ_ERROR')));
    }

    panel.button(operation === 'save' ? 'save-template' : 'import-templates').click();
    const status = panel.element('template-status');
    await vi.waitFor(() => expect(status.textContent).toBe(t('savedSearchTemplateChangedReadFailed')));
    expect(status.textContent).not.toBe(t('savedSearchTemplateUncertain'));
    expect(panel.helpers.setBusy).toHaveBeenLastCalledWith(false);
    expect(name.value).toBe('Confirmed change draft'); expect(input.value).toBe(payload);
    expect(panel.container.textContent).not.toContain('PRIVATE_CONFIRMED_READ_ERROR');
    for (const id of mutationIds) { expect(panel.button(id).disabled).toBe(true); dispatch(panel.button(id)); }
    expect(mocks.saveTemplate).toHaveBeenCalledTimes(operation === 'save' ? 1 : 0);
    expect(mocks.importTemplates).toHaveBeenCalledTimes(operation === 'import' ? 1 : 0);
    expect(mocks.getTemplates).toHaveBeenCalledTimes(operation === 'save' ? 1 : 2);
    await setLocalePreference('fr');
    expect(status.textContent).toBe(t('savedSearchTemplateChangedReadFailed'));
    expect(name.value).toBe('Confirmed change draft'); expect(input.value).toBe(payload);
    for (const id of mutationIds) expect(panel.button(id).disabled).toBe(true);

    panel.button('refresh-templates').click();
    await vi.waitFor(() => expect(panel.button('save-template').disabled).toBe(false));
    expect(panel.button('import-templates').disabled).toBe(false);
    expect(mocks.saveTemplate).toHaveBeenCalledTimes(operation === 'save' ? 1 : 0);
    expect(mocks.importTemplates).toHaveBeenCalledTimes(operation === 'import' ? 1 : 0);
    expect(name.value).toBe('Confirmed change draft'); expect(input.value).toBe(payload);
  });

  it.each(['closed', 'navigation'] as const)('does not start the follow-up template read when an import acknowledges after %s', async (end) => {
    const pending = deferred<SavedSearchTemplate[]>(); mocks.importTemplates.mockReturnValueOnce(pending.promise);
    const panel = mount(); await ready(panel);
    const signal = mocks.getTemplates.mock.calls[0][0] as AbortSignal;
    expect(signal.aborted).toBe(false);
    const input = panel.element<HTMLTextAreaElement>('template-import');
    const status = panel.element('template-status'); const importButton = panel.button('import-templates');
    const payload = JSON.stringify({ format: 'raccodeck-saved-search-templates', version: 1, templates: [template] });
    change(input, payload); importButton.click();
    expect(mocks.importTemplates).toHaveBeenCalledOnce(); expect(mocks.getTemplates).toHaveBeenCalledOnce();
    if (end === 'closed') await panel.scope.dispose();
    else setUrl(PAGE.replace('id=42', 'id=43'));
    const statusBeforeAcknowledgement = status.textContent;

    pending.resolve([template]); await pending.promise; await Promise.resolve();
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    expect(mocks.getTemplates).toHaveBeenCalledOnce();
    expect(input.value).toBe(payload);
    expect(status.textContent).not.toBe(t('savedSearchTemplateImportComplete'));
    dispatch(importButton); expect(mocks.importTemplates).toHaveBeenCalledOnce();
    if (end === 'closed') { expect(input.isConnected).toBe(false); expect(status.textContent).toBe(statusBeforeAcknowledgement); }
    else expect(importButton.disabled).toBe(true);
  });

  it.each(['save', 'import'] as const)('serializes %s against other template mutations and preserves both drafts on an unconfirmed failure', async (operation) => {
    const pending = deferred<SavedSearchTemplate[]>();
    const mutation = operation === 'save' ? mocks.saveTemplate : mocks.importTemplates;
    mutation.mockReturnValue(pending.promise);
    const panel = mount(); await ready(panel);
    const name = panel.element<HTMLInputElement>('template-name');
    const input = panel.element<HTMLTextAreaElement>('template-import');
    const payload = JSON.stringify({ format: 'raccodeck-saved-search-templates', version: 1, templates: [template] });
    change(name, 'Unsubmitted name'); change(input, payload);
    panel.button(operation === 'save' ? 'save-template' : 'import-templates').click();
    await vi.waitFor(() => expect(mutation).toHaveBeenCalledOnce());
    for (const id of mutationIds) { expect(panel.button(id).disabled).toBe(true); dispatch(panel.button(id)); }
    expect(mocks.saveTemplate).toHaveBeenCalledTimes(operation === 'save' ? 1 : 0);
    expect(mocks.importTemplates).toHaveBeenCalledTimes(operation === 'import' ? 1 : 0);
    pending.reject(new SavedSearchTemplateStorageError('mutation-unconfirmed', 'unknown', new Error('PRIVATE_MUTATION_ERROR')));
    await vi.waitFor(() => expect(panel.helpers.setBusy).toHaveBeenLastCalledWith(false));
    expect(name.value).toBe('Unsubmitted name'); expect(input.value).toBe(payload);
    expect(panel.element('template-status').textContent).not.toBe('');
    expect(panel.container.textContent).not.toContain('PRIVATE_MUTATION_ERROR');
    for (const id of mutationIds) expect(panel.button(id).disabled).toBe(true);
    await setLocalePreference('fr');
    for (const id of mutationIds) expect(panel.button(id).disabled).toBe(true);
    expect(name.value).toBe('Unsubmitted name'); expect(input.value).toBe(payload);
  });

  it('retains a visible localized uncertainty explanation through successful refresh, failed download preparation and failed refresh', async () => {
    const panel = mount(); await ready(panel);
    const name = panel.element<HTMLInputElement>('template-name');
    change(name, 'Unresolved local draft');
    mocks.saveTemplate.mockRejectedValueOnce(new SavedSearchTemplateStorageError('mutation-unconfirmed', 'unknown'));
    panel.button('save-template').click();
    const status = panel.element('template-status');
    const uncertainty = panel.element('template-uncertainty-status');
    const assertMutationLock = (): void => {
      for (const id of mutationIds) { expect(panel.button(id).disabled).toBe(true); dispatch(panel.button(id)); }
      for (const remove of panel.container.querySelectorAll<HTMLButtonElement>('[data-template-action="remove"]')) {
        expect(remove.disabled).toBe(true); dispatch(remove);
      }
      expect(mocks.saveTemplate).toHaveBeenCalledOnce();
      expect(mocks.importTemplates).not.toHaveBeenCalled(); expect(mocks.removeTemplate).not.toHaveBeenCalled();
      expect(name.value).toBe('Unresolved local draft');
    };
    const assertPersistentWarning = (): void => {
      expect(panel.element('template-uncertainty-status')).toBe(uncertainty);
      expect(uncertainty.hidden).toBe(false);
      expect(uncertainty.getAttribute('aria-hidden')).not.toBe('true');
      expect(uncertainty.textContent).toBe(t('savedSearchTemplateUncertain'));
      assertLiveStatus(uncertainty); assertMutationLock();
    };
    await vi.waitFor(() => expect(status.textContent).toBe(t('savedSearchTemplateUncertain')));
    expect(status.hidden).toBe(false); expect(uncertainty.hidden).toBe(true); assertMutationLock();

    const refresh = deferred<SavedSearchTemplate[]>(); mocks.getTemplates.mockReturnValueOnce(refresh.promise);
    panel.button('refresh-templates').click();
    expect(status.textContent).toBe(t('savedSearchTemplatesReading')); assertPersistentWarning();
    refresh.resolve([template]);
    await vi.waitFor(() => expect(panel.button('download-templates').disabled).toBe(false));
    expect(status.textContent).toBe(t('savedSearchTemplateUncertain'));
    expect(status.hidden).toBe(false); expect(uncertainty.hidden).toBe(true); assertMutationLock();

    mocks.getTemplates.mockRejectedValueOnce(new SavedSearchTemplateStorageError('read-failed', 'not-attempted'));
    panel.button('download-templates').click();
    await vi.waitFor(() => expect(status.textContent).toBe(t('savedSearchTemplateExportFailed')));
    expect(mocks.download).not.toHaveBeenCalled(); assertPersistentWarning();
    const englishWarning = uncertainty.textContent;
    await setLocalePreference('fr');
    expect(status.textContent).toBe(t('savedSearchTemplateExportFailed'));
    expect(uncertainty.textContent).not.toBe(englishWarning); assertPersistentWarning();

    const failedRefresh = deferred<SavedSearchTemplate[]>(); mocks.getTemplates.mockReturnValueOnce(failedRefresh.promise);
    panel.button('refresh-templates').click();
    expect(status.textContent).toBe(t('savedSearchTemplatesReading')); assertPersistentWarning();
    failedRefresh.reject(new SavedSearchTemplateStorageError('read-failed', 'not-attempted'));
    await vi.waitFor(() => expect(status.textContent).toBe(t('savedSearchTemplatesUnavailable')));
    assertPersistentWarning();
    await setLocalePreference('en');
    expect(status.textContent).toBe(t('savedSearchTemplatesUnavailable')); assertPersistentWarning();
    expect(uncertainty.textContent).toBe(englishWarning);
  });

  it('preserves input identity, drafts, code, expanded details, selected format and focus through real EN/FR changes', async () => {
    const panel = mount(); await ready(panel);
    const name = panel.element<HTMLInputElement>('template-name');
    const input = panel.element<HTMLTextAreaElement>('template-import');
    const variable = panel.element<HTMLInputElement>('variable-name');
    change(name, 'Factures – native name'); change(input, '{"draft":"unsubmitted"}'); change(variable, 'orderSearch');
    const loop = panel.element<HTMLInputElement>('include-loop'); loop.checked = true; loop.dispatchEvent(new Event('input', { bubbles: true }));
    const details = Array.from(panel.container.querySelectorAll('details')); details.forEach((node) => { node.open = true; });
    panel.button('version-10').click();
    const code21 = panel.code(); const code10 = panel.code('10'); const codeMove = panel.code('move');
    const values = [code21.value, code10.value, codeMove.value];
    input.focus(); input.setSelectionRange(2, 8);
    const english = panel.button('copy-code').textContent;
    await setLocalePreference('fr');
    expect(panel.button('copy-code').textContent).not.toBe(english);
    expect(panel.element('template-name')).toBe(name); expect(panel.element('template-import')).toBe(input);
    expect(panel.element('variable-name')).toBe(variable);
    expect(panel.code()).toBe(code21); expect(panel.code('10')).toBe(code10); expect(panel.code('move')).toBe(codeMove);
    expect([code21.value, code10.value, codeMove.value]).toEqual(values);
    expect(code10.hidden).toBe(false); expect(code21.hidden).toBe(true); expect(codeMove.hidden).toBe(true);
    expect(Array.from(panel.container.querySelectorAll('details'))).toEqual(details);
    expect(details.every((node) => node.open)).toBe(true);
    expect(panel.shadow.activeElement).toBe(input); expect(input.selectionStart).toBe(2); expect(input.selectionEnd).toBe(8);
    expect(name.value).toBe('Factures – native name'); expect(input.value).toBe('{"draft":"unsubmitted"}'); expect(variable.value).toBe('orderSearch');
    expect(loop.checked).toBe(true); expect(mocks.readDefinition).toHaveBeenCalledOnce();
    await setLocalePreference('en'); expect(panel.button('copy-code').textContent).toBe(english);
    expect(panel.shadow.activeElement).toBe(input); expect([code21.value, code10.value, codeMove.value]).toEqual(values);
  });
});

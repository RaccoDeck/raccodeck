// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';

const storage = vi.hoisted(() => ({
  get: vi.fn(async () => ({})),
  set: vi.fn(async (_value: Record<string, unknown>) => undefined),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    i18n: { getMessage: vi.fn(() => '') },
    storage: { local: storage },
  },
}));

import {
  delegateNativeSavedSearchAction,
  findNativeSavedSearchAction,
} from '../src/modules/saved-search-native-actions/native-saved-search-actions';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { CollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-client';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  ClassicUiAdapter,
  NextUiAdapter,
  RedwoodUiAdapter,
  resolveNetSuiteUiAdapter,
} from '../src/core/netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from '../src/core/netsuite/ui-support';
import savedSearchExporter, {
  findVisibleSavedSearchType,
  renderSavedSearchExporterPanel,
} from '../src/modules/saved-search-exporter/module.entry';
import savedSearchNativeActions, {
  findVisibleSameOriginSavedSearchResultsUrl,
  renderSavedSearchNativeActionsPanel,
} from '../src/modules/saved-search-native-actions/module.entry';
import { savedSearchExporterManifest } from '../src/modules/saved-search-exporter/module.manifest';
import savedSearchTemplates from '../src/modules/saved-search-templates/module.entry';
import { savedSearchTemplatesManifest } from '../src/modules/saved-search-templates/module.manifest';

const auditStorageExecutor = new AuditStorageMutationExecutor(storage);
installLocalAuditStorageMutationExecutor((mutation) => auditStorageExecutor.execute(mutation));
let uninstallCollectionStorageExecutor: (() => void) | undefined;
let persistedStorage: Record<string, unknown> = {};

const PAGE_URL = 'https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42';
const BLOCKED_STATUS = 'Action blocked: enable Native Saved Search Actions and Command Center, and reopen the tool on the current recognized page.';
const scopes: LifecycleScope[] = [];
let fixtureWindow: Window;
const setUrl = (url: string) => (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);

function ownedScope(): LifecycleScope {
  const scope = new LifecycleScope();
  scopes.push(scope);
  return scope;
}

async function renderLiveSavedSearch(container: HTMLElement): Promise<LifecycleScope> {
  const scope = ownedScope();
  container.dataset.nspWorkbenchHost = '';
  if (!container.isConnected) document.body.append(container);
  const context = { scope, url: document.location.href };
  await savedSearchNativeActions.onEnable?.(context);
  renderSavedSearchNativeActionsPanel(container, context);
  return scope;
}

describe('native Saved Search actions', () => {
  beforeEach(() => {
    storage.get.mockReset();
    // Dispatch uncertainty belongs to a Document's lifetime, even across
    // disable/re-enable. Each independent scenario gets a real new Document.
    fixtureWindow = new Window({ url: PAGE_URL, settings: { navigation: {
      disableChildFrameNavigation: true, disableChildPageNavigation: true, disableMainFrameNavigation: true,
    } } });
    vi.stubGlobal('window', fixtureWindow);
    vi.stubGlobal('document', fixtureWindow.document);
    vi.stubGlobal('location', fixtureWindow.location);
    vi.stubGlobal('navigator', fixtureWindow.navigator);
    vi.stubGlobal('getComputedStyle', fixtureWindow.getComputedStyle.bind(fixtureWindow));
    for (const key of [
      'Node', 'Element', 'HTMLElement', 'Document', 'DocumentFragment', 'SVGElement',
      'HTMLAnchorElement', 'HTMLButtonElement', 'HTMLInputElement', 'HTMLSelectElement',
      'HTMLTextAreaElement', 'HTMLIFrameElement', 'HTMLTableElement', 'HTMLTableRowElement',
      'HTMLTableCellElement', 'Event', 'MouseEvent', 'CustomEvent', 'MutationObserver',
    ] as const) vi.stubGlobal(key, fixtureWindow[key]);
    setUrl(PAGE_URL);
    document.documentElement.innerHTML = '<head></head><body></body>';
    persistedStorage = { featureToggles: { 'saved-search-native-actions': true, 'command-palette': true } };
    storage.get.mockImplementation(async (keys?: string | string[]) => {
      if (Array.isArray(keys)) {
        return Object.fromEntries(keys.map((key) => [key, persistedStorage[key]]));
      }
      if (typeof keys === 'string') return { [keys]: persistedStorage[keys] };
      return { ...persistedStorage };
    });
    storage.set.mockReset();
    storage.set.mockImplementation(async (value: Record<string, unknown>) => {
      Object.assign(persistedStorage, value);
    });
    const executor = new CollectionStorageMutationExecutor(storage);
    uninstallCollectionStorageExecutor =
      installLocalCollectionStorageMutationExecutor((mutation) => executor.execute(mutation));
  });

  afterEach(async () => {
    await Promise.all(scopes.splice(0).map((scope) => scope.dispose()));
    uninstallCollectionStorageExecutor?.();
    uninstallCollectionStorageExecutor = undefined;
    document.body.innerHTML = '';
    await fixtureWindow.happyDOM.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  it('retires Saved Search Templates behind the canonical exporter', () => {
    expect(savedSearchTemplates).toBe(savedSearchExporter);
    expect(savedSearchTemplatesManifest.riskLevel).toBe('write');
    expect(savedSearchTemplatesManifest.netSuiteApis).toEqual([]);
    expect(savedSearchTemplatesManifest.requiredUiCapabilities).toEqual([]);
    expect(savedSearchTemplatesManifest.uiSupport).toEqual({
      classic: 'not-applicable',
      redwood: 'not-applicable',
      next: 'not-applicable',
    });
    expect(evaluateNetSuiteUiCompatibility(
      savedSearchTemplatesManifest,
      new ClassicUiAdapter(document),
    )).toMatchObject({ allowed: false, status: 'not-applicable' });
  });
  it('declares one content-document exporter contract across UI shells', () => {
    expect(savedSearchExporterManifest.requiredUiCapabilities).toEqual(['content-document']);
    expect(savedSearchExporterManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(evaluateNetSuiteUiCompatibility(
      savedSearchExporterManifest,
      new ClassicUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'needs-uat' });
    expect(evaluateNetSuiteUiCompatibility(
      savedSearchExporterManifest,
      new RedwoodUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'needs-uat' });
    expect(evaluateNetSuiteUiCompatibility(
      savedSearchExporterManifest,
      new NextUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'needs-uat' });
  });
  it('renders in the panel owner while inspecting and delegating embedded content', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?foo=42';
    setUrl(pageUrl);
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe><section id="panel"></section></body>';
    const frame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const contentDocument = frame.contentDocument!;
    // happy-dom does not implement this browser relationship. Retain the real
    // runtime identity checks with an explicit native frame/Document fixture.
    Object.defineProperty(contentDocument.defaultView!, 'frameElement', { configurable: true, value: frame });
    Object.defineProperty(contentDocument, 'location', { configurable: true, value: new URL(pageUrl) });
    contentDocument.body.innerHTML = `
      <input name="searchtype" value="transaction">
      <button id="native-preview">Preview</button>
      <table id="results"><thead><tr><th data-column-id="tranid">Document</th></tr></thead><tbody><tr><td>SO-42</td></tr></tbody></table>
    `;
    const nativeClick = vi.fn();
    contentDocument.querySelector('#native-preview')!.addEventListener('click', nativeClick);
    const container = document.querySelector<HTMLElement>('#panel')!;
    container.dataset.nspWorkbenchHost = '';
    const scope = ownedScope();
    const context = {
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: pageUrl,
    };
    renderSavedSearchExporterPanel(container, context);

    expect(container.textContent).toContain('SO-42');
    expect(container.querySelector('[data-testid^="saved-search-native-"]')).toBeNull();
    expect(nativeClick).not.toHaveBeenCalled();
    await savedSearchNativeActions.onEnable?.(context);
    renderSavedSearchNativeActionsPanel(container, context);
    expect(container.textContent).toContain('Run native preview');
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === document)).toBe(true);
    expect(document.querySelector('#native-preview')).toBeNull();
    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Run native preview')!
      .click();
    await vi.waitFor(() => expect(nativeClick).toHaveBeenCalledOnce());
    await scope.dispose();
    expect(container.childElementCount).toBe(0);
    expect(contentDocument.querySelector('#native-preview')).not.toBeNull();
  });
  it('uses only a visible same-origin results link for an embedded preview', () => {
    document.body.innerHTML = '<a hidden href="/app/common/search/savedsearchresults.nl?searchid=1">hidden</a><a href="https://outside.example/app/common/search/savedsearchresults.nl?searchid=2">outside</a><a href="/app/common/search/savedsearchresults.nl?searchid=42">results</a>';
    expect(findVisibleSameOriginSavedSearchResultsUrl(document, 'https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42')).toBe('https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=42');
  });
  it('derives a supported search type from the visible Saved Search title', () => {
    document.body.innerHTML = '<h1>Saved Role Search</h1>';
    expect(findVisibleSavedSearchType(document)).toBe('role');
    document.body.innerHTML = '<input name="searchtype" value="customer">';
    expect(findVisibleSavedSearchType(document)).toBe('customer');
  });
  it('creates the results iframe only after explicit enabled native results loading', async () => {
    document.body.innerHTML = '<a href="/app/common/search/savedsearchresults.nl?searchid=42">results</a>';
    window.history.replaceState({}, '', '/app/common/search/savedsearch.nl?id=42');
    const container = document.createElement('div');
    const scope = await renderLiveSavedSearch(container);
    expect(container.querySelector('iframe')).toBeNull();
    container.querySelector<HTMLButtonElement>('[data-testid="saved-search-native-results"]')!.click();
    await vi.waitFor(() => expect(container.querySelector('iframe')?.getAttribute('src')).toBe('https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=42'));
    await scope.dispose();
    expect(container.querySelector('iframe')).toBeNull();
  });
  it('keeps native controls and remote results loading out of the exporter', async () => {
    document.body.innerHTML = '<button id="preview">Preview</button><a href="/app/common/search/search.nl">New</a><a href="/app/common/search/savedsearchresults.nl?searchid=42">results</a>';
    const nativeClick = vi.spyOn(document.querySelector<HTMLButtonElement>('#preview')!, 'click');
    const container = document.createElement('div');
    container.dataset.nspWorkbenchHost = '';
    document.body.append(container);
    renderSavedSearchExporterPanel(container, { scope: ownedScope(), url: PAGE_URL });
    await Promise.resolve();

    expect(container.querySelector('[data-testid^="saved-search-native-"]')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).not.toContain('Run native preview');
    expect(container.textContent).not.toContain('Load native results page');
    expect(container.textContent).not.toContain('Delegate native Save & Preview');
    expect(nativeClick).not.toHaveBeenCalled();
  });
  it('imports only versioned local templates without invoking a NetSuite action', async () => {
    storage.get.mockResolvedValueOnce({ nspSavedSearchTemplates: [] });
    storage.set.mockClear();
    document.body.innerHTML = '';
    window.history.replaceState({}, '', '/app/common/search/savedsearch.nl?id=42');
    const container = document.createElement('div'); document.body.append(container);
    renderSavedSearchExporterPanel(container, { scope: ownedScope(), url: document.location.href });
    const payload = JSON.stringify({
      format: 'netsuite-powertoys-saved-search-templates', version: 1,
      templates: [{ id: 'local', name: 'Local', createdAt: '2026-01-01', searchType: 'customer', model: { id: 'customsearch_demo', searchType: 'customer', criteria: [], columns: [] } }],
    });
    const input = container.querySelector<HTMLTextAreaElement>('textarea[placeholder="Paste a local template JSON export"]')!;
    input.value = payload;
    const importButton = container.querySelector<HTMLButtonElement>('[data-testid="saved-search-import-templates"]')!;
    await vi.waitFor(() => expect(importButton.disabled).toBe(false));
    importButton.click();
    await vi.waitFor(() => expect(container.textContent).toContain('Local templates imported. No NetSuite search was changed.'));
    expect(storage.set).toHaveBeenCalledWith(expect.objectContaining({ nspSavedSearchTemplates: expect.any(Array) }));
  });
  it('renders an in-panel preview only from already visible result rows', () => {
    document.body.innerHTML = '<table id="results"><thead><tr><th data-column-id="tranid">Document</th><th data-column-id="amount">Amount</th></tr></thead><tbody><tr><td>SO-42</td><td>100.00</td></tr></tbody></table>';
    window.history.replaceState({}, '', '/app/common/search/savedsearchresults.nl?searchid=42');
    const container = document.createElement('div'); document.body.append(container);
    renderSavedSearchExporterPanel(container, { scope: ownedScope(), url: document.location.href });
    expect(container.textContent).toContain('SO-42');
    expect(container.querySelectorAll('table')).toHaveLength(1);
  });

  it('renders a bounded in-panel definition preview from visible criteria and column tables only', () => {
    const rows = Array.from({ length: 101 }, (_value, index) => `<tr><td>Status ${index + 1}</td><td>anyof</td></tr>`).join('');
    document.body.innerHTML = `
      <table><caption>Criteria</caption><thead><tr><th>Filter</th><th>Operator</th></tr></thead><tbody>${rows}</tbody></table>
      <table><caption>Results</caption><thead><tr><th>Column</th><th>Summary</th></tr></thead><tbody><tr><td>Amount</td><td>SUM</td></tr></tbody></table>
    `;
    window.history.replaceState({}, '', '/app/common/search/savedsearch.nl?id=42');
    const container = document.createElement('div');
    document.body.append(container);

    renderSavedSearchExporterPanel(container, { scope: ownedScope(), url: document.location.href });

    const preview = container.querySelector<HTMLElement>('[data-testid="saved-search-visible-definition-preview"]')!;
    expect(preview.textContent).toContain('Status 1');
    expect(preview.textContent).toContain('Amount');
    expect(preview.textContent).toContain('first 100 visible rows');
    expect(preview.textContent).not.toContain('Status 101');
    expect(document.querySelector('[data-testid="saved-search-native-preview"]')).toBeNull();
  });
  it('finds visible preview controls while refusing Save & Preview controls', () => {
    document.body.innerHTML = `
      <button id="save-preview">Save & Preview</button>
      <button id="hidden" hidden>Preview</button>
      <button id="preview">Preview</button>
    `;

    const control = findNativeSavedSearchAction('preview', document, 'https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');

    expect(control?.id).toBe('preview');
  });

  it('accepts exact Preview/Run labels while rejecting compound lookalikes', () => {
    document.body.innerHTML = `
      <button id="history">Preview History</button>
      <button id="pdf">Preview PDF</button>
      <button id="save-copy">Save & Preview Copy</button>
      <button id="run" title="Run">Run</button>
      <button id="save-run" aria-label="Save and Run">ignored visible text</button>
    `;
    const url = 'https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42';

    expect(findNativeSavedSearchAction('preview', document, url)?.id).toBe('run');
    expect(findNativeSavedSearchAction('savePreview', document, url)?.id).toBe('save-run');
  });
  it('refuses an ambiguous write delegation when two Save & Preview controls match', async () => {
    document.body.innerHTML = `
      <button id="save-preview-primary">Save & Preview</button>
      <button id="save-preview-secondary" aria-label="Save and Run">ignored</button>
    `;
    const url = 'https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42';

    expect(findNativeSavedSearchAction('savePreview', document, url)).toBeUndefined();
    setUrl(url);
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);
    expect(container.querySelector('[data-testid="saved-search-native-savePreview"]')).toBeNull();
    expect(container.textContent).not.toContain('Delegate native Save & Preview');
  });
  it('finds only a visible new-search link and does not infer a generic New button', () => {
    document.body.innerHTML = `
      <a id="generic" href="/app/common/entity/employee.nl">New</a>
      <a id="new-search" href="/app/common/search/search.nl">New</a>
    `;

    const control = findNativeSavedSearchAction('create', document, 'https://td3050000.app.netsuite.com/app/common/search/savedsearchlist.nl');

    expect(control?.id).toBe('new-search');
  });

  it('does not discover native controls outside a Saved Search context', () => {
    document.body.innerHTML = '<button>Preview</button><a href="/app/common/search/search.nl">New</a>';

    expect(findNativeSavedSearchAction('preview', document, 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1')).toBeUndefined();
    expect(findNativeSavedSearchAction('create', document, 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1')).toBeUndefined();
  });

  it.each([
    'https://unrelated.example/app/common/search/search.nl',
    'javascript:void(0)',
    'http://td3050000.app.netsuite.com/app/common/search/search.nl',
    '/app/site/hosting/scriptlet.nl?script=1',
    'https://other.app.netsuite.com/app/common/search/search.nl',
  ])('rejects untrusted native anchor destinations: %s', (href) => {
    for (const [kind, label] of [['create', 'New Search'], ['preview', 'Preview']] as const) {
      const anchor = document.createElement('a'); anchor.href = href; anchor.textContent = label;
      document.body.replaceChildren(anchor);
      expect(findNativeSavedSearchAction(kind, document, PAGE_URL)).toBeUndefined();
    }
  });

  it('clicks the native control without exposing a public pre-click event', () => {
    document.body.innerHTML = '<button id="preview">Run</button>';
    const control = document.querySelector<HTMLButtonElement>('#preview')!;
    const events: string[] = [];
    control.addEventListener('nsp:native-saved-search-intent', () => events.push('intent'));
    control.addEventListener('click', () => events.push('click'));

    delegateNativeSavedSearchAction('preview', control);

    expect(events).toEqual(['click']);
  });

  it('renders only the matching native actions in the workbench and delegates on explicit click', async () => {
    document.body.innerHTML = `
      <button id="save-preview">Save & Preview</button>
      <button id="preview">Preview</button>
      <a id="new-search" href="/app/common/search/search.nl">New</a>
    `;
    window.history.replaceState({}, '', '/app/common/search/savedsearch.nl?id=42');
    const preview = document.querySelector<HTMLButtonElement>('#preview')!;
    const create = document.querySelector<HTMLAnchorElement>('#new-search')!;
    vi.spyOn(preview, 'click');
    const createClick = vi.spyOn(create, 'click');
    const container = document.createElement('div');

    await renderLiveSavedSearch(container);

    expect(container.querySelector('[data-testid="saved-search-native-preview"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="saved-search-native-create"]')).not.toBeNull();
    expect(container.querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
    expect(preview.click).not.toHaveBeenCalled();
    expect(createClick).not.toHaveBeenCalled();
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
    buttons.find((button) => button.textContent === 'Open native new Saved Search')?.click();
    await vi.waitFor(() => expect(createClick).toHaveBeenCalledOnce());
  });
  it('records intent and delegates visible Save & Preview on the explicit button click', async () => {
    storage.set.mockClear();
    const events: string[] = [];
    storage.set.mockImplementation(async (value: Record<string, unknown>) => {
      const status = ((value.highRiskAuditLog as Array<{ status?: string }> | undefined)?.[0]?.status);
      if (status) events.push(status);
      Object.assign(persistedStorage, value);
    });
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    setUrl('https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    nativeControl.addEventListener('click', () => events.push('click'));
    const container = document.createElement('div');

    await renderLiveSavedSearch(container);

    expect(findNativeSavedSearchAction('savePreview', document, location.href)?.id).toBe('save-preview');
    const button = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!;
    expect(container.querySelector('[data-testid="saved-search-native-save-preview-confirmation"]')).toBeNull();
    button.click();
    await vi.waitFor(() => expect(events).toEqual([
      'intent-recorded',
      'delegation-authorized',
      'click',
      'delegated-unobservable',
    ]));
    await vi.waitFor(() => expect((persistedStorage.highRiskAuditLog as any[])?.[0]?.status).toBe('delegated-unobservable'));
    expect(storage.set).toHaveBeenCalledWith(expect.objectContaining({ highRiskAuditLog: expect.any(Array) }));
    const auditWrite = storage.set.mock.calls.filter(([value]) =>
      Array.isArray((value as any).highRiskAuditLog)
    ).at(-1)?.[0] as any;
    expect(auditWrite.highRiskAuditLog[0]).toMatchObject({
      actionId: 'save-preview.delegate',
      featureId: 'saved-search-native-actions',
      operation: 'savedSearchSavePreview',
      safeguards: {
        backup: { hash: 'not-applicable', state: 'not-created' },
        dryRun: false,
        payload: {
          hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
          marker: 'saved-search-native:control-evidence',
        },
      },
      status: 'delegated-unobservable',
      targetLabel: expect.stringMatching(/^saved-search:[a-f0-9]{32}$/),
    });
    expect(JSON.stringify(storage.set.mock.calls)).not.toContain('confirmationPhrase');
  });
  it('blocks Save & Preview when the visible native control changes before the click', async () => {
    storage.set.mockClear();
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    window.history.replaceState({}, '', '/app/common/search/savedsearch.nl?id=42');
    const container = document.createElement('div');

    await renderLiveSavedSearch(container);
    const replacement = document.createElement('button');
    replacement.id = 'save-preview';
    replacement.name = 'save-preview';
    replacement.type = 'submit';
    replacement.textContent = 'Save & Preview';
    document.querySelector('#save-preview')?.replaceWith(replacement);

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!
      .click();

    await vi.waitFor(() => expect(container.textContent).toContain(BLOCKED_STATUS));
    expect(storage.set).not.toHaveBeenCalled();
  });

  it.each(['disabled', 'hidden-ancestor', 'form-method', 'form-target', 'submit-target'] as const)(
    'rejects native control/form continuity changes: %s', async (mutation) => {
      document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
      const form = document.querySelector<HTMLFormElement>('#search-form')!;
      const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
      const nativeClick = vi.spyOn(nativeControl, 'click');
      const container = document.createElement('div');
      await renderLiveSavedSearch(container);
      if (mutation === 'disabled') nativeControl.disabled = true;
      if (mutation === 'hidden-ancestor') form.hidden = true;
      if (mutation === 'form-method') form.method = 'get';
      if (mutation === 'form-target') form.target = '_blank';
      if (mutation === 'submit-target') nativeControl.setAttribute('formtarget', '_blank');

      container.querySelector<HTMLButtonElement>('[data-testid="saved-search-native-savePreview"]')!.click();

      expect(container.textContent).toContain(BLOCKED_STATUS);
      expect(nativeClick).not.toHaveBeenCalled();
      expect(storage.set).not.toHaveBeenCalled();
    },
  );

  it.each(['navigation', 'document-root', 'closed-panel', 'disposed-runtime'] as const)(
    'retires a captured native command after %s', async (mutation) => {
      document.body.innerHTML = '<button id="preview">Preview</button>';
      const nativeClick = vi.spyOn(document.querySelector<HTMLButtonElement>('#preview')!, 'click');
      const container = document.createElement('div');
      const scope = await renderLiveSavedSearch(container);
      const button = container.querySelector<HTMLButtonElement>('[data-testid="saved-search-native-preview"]')!;
      if (mutation === 'navigation') window.history.replaceState({}, '', '/app/common/search/savedsearch.nl?id=43');
      if (mutation === 'document-root') {
        const replacement = document.createElement('html');
        replacement.innerHTML = '<head></head><body></body>';
        // happy-dom's replaceWith attempts to insert a second document root.
        // Model actual root replacement without relaxing runtime identity checks.
        document.removeChild(document.documentElement);
        document.append(replacement);
      }
      if (mutation === 'closed-panel') container.remove();
      if (mutation === 'disposed-runtime') await scope.dispose();

      button.click();
      await Promise.resolve();

      expect(nativeClick).not.toHaveBeenCalled();
      expect(storage.set).not.toHaveBeenCalled();
    },
  );

  it('blocks and latches Save & Preview when local intent audit acknowledgement fails', async () => {
    storage.set.mockClear();
    storage.set.mockRejectedValueOnce(new Error('storage unavailable'));
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    window.history.replaceState({}, '', '/app/common/search/savedsearch.nl?id=42');
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    const nativeClick = vi.fn();
    nativeControl.addEventListener('click', nativeClick);
    const container = document.createElement('div');

    await renderLiveSavedSearch(container);
    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!.click();

    await vi.waitFor(() => expect(container.textContent).toContain('The local audit outcome is unresolved'));
    expect(nativeClick).not.toHaveBeenCalled();
    const button = container.querySelector<HTMLButtonElement>('[data-testid="saved-search-native-savePreview"]')!;
    expect(button.disabled).toBe(true);
    button.click();
    expect(storage.set).toHaveBeenCalledOnce();
    expect(nativeClick).not.toHaveBeenCalled();
    const reopened = document.createElement('div');
    reopened.dataset.nspWorkbenchHost = '';
    document.body.append(reopened);
    renderSavedSearchNativeActionsPanel(reopened, { scope: ownedScope(), url: PAGE_URL });
    expect(reopened.textContent).toContain('The local audit outcome is unresolved');
    expect(reopened.querySelector<HTMLButtonElement>('[data-testid="saved-search-native-savePreview"]')!.disabled).toBe(true);
  });

  it('revalidates the page-owned Save & Preview control after the intent write awaits', async () => {
    storage.set.mockClear();
    let releaseIntent: () => void = () => undefined;
    storage.set.mockImplementationOnce((value: Record<string, unknown>) => new Promise<undefined>((resolve) => {
      releaseIntent = () => {
        Object.assign(persistedStorage, value);
        resolve(undefined);
      };
    }));
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    setUrl('https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    const nativeClick = vi.fn();
    nativeControl.addEventListener('click', nativeClick);
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!.click();
    await vi.waitFor(() => expect(storage.set).toHaveBeenCalledOnce());
    const replacement = document.createElement('button');
    replacement.id = 'save-preview';
    replacement.name = 'save-preview';
    replacement.type = 'submit';
    replacement.textContent = 'Save & Preview';
    nativeControl.replaceWith(replacement);
    releaseIntent();

    await vi.waitFor(() => expect(storage.set).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(container.textContent).toContain(BLOCKED_STATUS));
    expect(nativeClick).not.toHaveBeenCalled();
  });

  it('blocks a same-node command mutation while the intent write awaits', async () => {
    storage.set.mockClear();
    let releaseIntent: () => void = () => undefined;
    storage.set.mockImplementationOnce((value: Record<string, unknown>) => new Promise<undefined>((resolve) => {
      releaseIntent = () => {
        Object.assign(persistedStorage, value);
        resolve(undefined);
      };
    }));
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    setUrl('https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    const nativeClick = vi.fn();
    nativeControl.addEventListener('click', nativeClick);
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!.click();
    await vi.waitFor(() => expect(storage.set).toHaveBeenCalledOnce());
    nativeControl.setAttribute('formaction', '/app/common/search/searchresults.nl?forged=T');
    releaseIntent();

    await vi.waitFor(() => expect(container.textContent).toContain(BLOCKED_STATUS));
    expect(nativeClick).not.toHaveBeenCalled();
    expect((storage.set.mock.calls.at(-1)?.[0] as any).highRiskAuditLog[0].status).toBe('cancelled');
  });

  it('does not dispatch the removed public pre-click event', async () => {
    storage.set.mockClear();
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    setUrl('https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');
    const form = document.querySelector<HTMLFormElement>('#search-form')!;
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    const nativeClick = vi.fn();
    nativeControl.addEventListener('nsp:native-saved-search-intent', () => {
      form.action = '/app/common/search/searchresults.nl?forged=T';
    });
    nativeControl.addEventListener('click', nativeClick);
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!.click();

    await vi.waitFor(() => expect(nativeClick).toHaveBeenCalledOnce());
    expect(form.getAttribute('action')).toBe('/app/common/search/savedsearch.nl');
    await vi.waitFor(() => expect((persistedStorage.highRiskAuditLog as any[])?.[0]?.status).toBe('delegated-unobservable'));
  });

  it('blocks Save & Preview when delegation authorization storage fails', async () => {
    storage.set.mockClear();
    storage.set
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        Object.assign(persistedStorage, value);
      })
      .mockRejectedValueOnce(new Error('authorization unavailable'))
      .mockImplementation(async (value: Record<string, unknown>) => {
        Object.assign(persistedStorage, value);
      });
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    setUrl('https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    const nativeClick = vi.fn();
    nativeControl.addEventListener('click', nativeClick);
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!.click();

    await vi.waitFor(() => expect(container.textContent).toContain(BLOCKED_STATUS));
    expect(nativeClick).not.toHaveBeenCalled();
    expect((persistedStorage.highRiskAuditLog as any[])?.[0]?.status).toBe('cancelled');
    expect(storage.set).toHaveBeenCalledTimes(3);
  });

  it('revalidates the native Save & Preview target after authorization storage', async () => {
    storage.set.mockClear();
    let releaseAuthorization: () => void = () => undefined;
    storage.set
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        Object.assign(persistedStorage, value);
      })
      .mockImplementationOnce((value: Record<string, unknown>) => new Promise<undefined>((resolve) => {
        releaseAuthorization = () => {
          Object.assign(persistedStorage, value);
          resolve(undefined);
        };
      }))
      .mockImplementation(async (value: Record<string, unknown>) => {
        Object.assign(persistedStorage, value);
      });
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    setUrl('https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    const nativeClick = vi.fn();
    nativeControl.addEventListener('click', nativeClick);
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!.click();
    await vi.waitFor(() => expect(storage.set).toHaveBeenCalledTimes(2));
    nativeControl.setAttribute('formaction', '/app/common/search/searchresults.nl?forged=T');
    releaseAuthorization();

    await vi.waitFor(() => expect((persistedStorage.highRiskAuditLog as any[])?.[0]?.status).toBe('cancelled'));
    expect(nativeClick).not.toHaveBeenCalled();
    expect(storage.set).toHaveBeenCalledTimes(3);
  });

  it('records one uncertain terminal and keeps dispatch latched when the authorized native click throws', async () => {
    storage.set.mockClear();
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    setUrl('https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    const nativeClick = vi.spyOn(nativeControl, 'click').mockImplementation(() => {
      throw new Error('native click failed');
    });
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!.click();

    await vi.waitFor(() => expect((persistedStorage.highRiskAuditLog as any[])?.[0]?.status).toBe('delegated-unobservable'));
    expect(nativeClick).toHaveBeenCalledOnce();
    expect(storage.set).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(container.textContent).toContain('Native action attempted; its completion is not observed.'));
    const button = container.querySelector<HTMLButtonElement>('[data-testid="saved-search-native-savePreview"]')!;
    expect(button.disabled).toBe(true);
    button.click();
    expect(nativeClick).toHaveBeenCalledOnce();
    expect(container.textContent).not.toContain('native click failed');
    const reopened = document.createElement('div');
    reopened.dataset.nspWorkbenchHost = '';
    document.body.append(reopened);
    renderSavedSearchNativeActionsPanel(reopened, { scope: ownedScope(), url: PAGE_URL });
    expect(reopened.querySelector<HTMLButtonElement>('[data-testid="saved-search-native-savePreview"]')!.disabled).toBe(true);
    expect(reopened.textContent).toContain('Reload the page before another delegation.');
    expect(reopened.textContent).not.toContain('No native action is performed until you choose a command.');
  });

  it('keeps Save & Preview delegation authorized when terminal storage is interrupted', async () => {
    storage.set.mockClear();
    storage.set
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        Object.assign(persistedStorage, value);
      })
      .mockImplementationOnce(async (value: Record<string, unknown>) => {
        Object.assign(persistedStorage, value);
      })
      .mockRejectedValueOnce(new Error('page unloaded'));
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    setUrl('https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    // Suppress the synthetic form's default submission to isolate audit failure
    // from the separate navigation/stale-panel behavior tested below.
    const nativeClick = vi.fn((event: Event) => event.preventDefault());
    nativeControl.addEventListener('click', nativeClick);
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!.click();

    await vi.waitFor(() => expect(storage.set).toHaveBeenCalledTimes(3));
    expect(nativeClick).toHaveBeenCalledOnce();
    expect((persistedStorage.highRiskAuditLog as any[])?.[0]?.status).toBe('delegation-authorized');
    await vi.waitFor(() => expect(container.textContent).toContain('The local audit outcome is unresolved'));
  });

  it('does not report a stale action outcome after native delegation changes the page URL', async () => {
    document.body.innerHTML = '<form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    const nativeClick = vi.fn((event: Event) => {
      event.preventDefault();
      window.history.replaceState({}, '', '/app/common/search/savedsearchresults.nl?searchid=42');
    });
    nativeControl.addEventListener('click', nativeClick);
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);

    container.querySelector<HTMLButtonElement>('[data-testid="saved-search-native-savePreview"]')!.click();

    await vi.waitFor(() => expect((persistedStorage.highRiskAuditLog as any[])?.[0]?.status).toBe('delegated-unobservable'));
    await vi.waitFor(() => expect(container.querySelector('[role="status"]')?.textContent).toBe(BLOCKED_STATUS));
    expect(nativeClick).toHaveBeenCalledOnce();
    expect(container.textContent).not.toContain('Native action attempted; its completion is not observed.');
    expect(container.querySelector<HTMLButtonElement>('[data-testid="saved-search-native-savePreview"]')!.disabled).toBe(true);
  });

  it('blocks Save & Preview when the visible role changes while intent storage awaits', async () => {
    storage.set.mockClear();
    let releaseIntent: () => void = () => undefined;
    storage.set.mockImplementationOnce((value: Record<string, unknown>) => new Promise<undefined>((resolve) => {
      releaseIntent = () => {
        Object.assign(persistedStorage, value);
        resolve(undefined);
      };
    }));
    document.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span><form id="search-form" name="search-form" method="post" action="/app/common/search/savedsearch.nl"><button id="save-preview" name="save-preview" type="submit">Save & Preview</button></form>';
    setUrl('https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42');
    const nativeControl = document.querySelector<HTMLButtonElement>('#save-preview')!;
    const nativeClick = vi.fn();
    nativeControl.addEventListener('click', nativeClick);
    const container = document.createElement('div');
    await renderLiveSavedSearch(container);

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === 'Delegate native Save & Preview')!.click();
    await vi.waitFor(() => expect(storage.set).toHaveBeenCalledOnce());
    document.querySelector('#spn_cRR_d1')!.textContent = 'Sales Manager';
    releaseIntent();

    await vi.waitFor(() => expect(container.textContent).toContain(BLOCKED_STATUS));
    expect(nativeClick).not.toHaveBeenCalled();
  });
});

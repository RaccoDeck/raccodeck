// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import fieldHelpEntry, { detachAdvancedFieldHelpEnhancer, renderAdvancedFieldHelpPanel, renderAdvancedFieldHelpRedwoodPopup } from '../src/modules/advanced-field-help-panel/module.entry';
import fieldIdEntry from '../src/modules/field-id-overlay/module.entry';
import taggerEntry from '../src/modules/record-visual-tagger/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
// These spies prohibit operations from the read-only index. They do not
// fabricate a receiver or establish installed-extension transport evidence.
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(async () => undefined), completeHighRiskAction: vi.fn(async () => undefined),
}));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));

const VIEW_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const NEXT_URL = 'https://1234567.app.netsuite.com/next/sales-order/42';
const CUSTOM_RECORD_URL = 'https://1234567.app.netsuite.com/app/common/custom/custrecordentry.nl?id=42&rectype=205';
const CUSTOM_RECORD_DISCOVERY = 'https://1234567.app.netsuite.com/app/common/custom/custrecord.nl?id=205';
const CUSTOM_RECORD_DEFINITION = 'https://1234567.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205';
const CUSTOM_RECORD_XML_URL = 'https://1234567.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205&xml=T';
const CUSTOM_RECORD_DEFINITION_NAME = 'Project reference — niveau élevé';
// Synthetic contract examples, not account captures or evidence that every
// native custom-record Fields page exposes this inert table/XML structure.
const CUSTOM_RECORD_FIELDS = `<table><tr><td><a href="custreccustfield.nl?id=91&rectype=205&e=T">Edit</a><a href="custreccustfield.nl?id=91&rectype=205">${CUSTOM_RECORD_DEFINITION_NAME}</a></td><td>custrecord157</td></tr></table>`;
const CUSTOM_RECORD_XML = '<nsResponse><record id="91"><scriptid>custrecord157</scriptid></record></nsResponse>';
const scopes = new Set<LifecycleScope>();
const fetchSpy = vi.fn();

function createScope(): LifecycleScope {
  const scope = new LifecycleScope();
  scopes.add(scope);
  return scope;
}

/** Independently authored native-markup fixture; no native Help marker and
 * no editable inputs. VIEW access must not rely on a popup or a setter API. */
function loadViewFixture(target = document): void {
  target.body.innerHTML = `
    <div class="uir-page-title"><span class="title">Sales Order #SO-FIELD-HELP</span></div>
    <span id="status_val">Paid In Full</span>
    <form id="native-record-form">
      <div class="uir-field-wrapper"><span class="uir-label" id="entity_fs_lbl">Customer</span><span id="entity_val">Acme VIP Enterprise</span></div>
      <div class="uir-field-wrapper"><span class="uir-label" id="memo_fs_lbl">Memo</span><span id="memo_val">Visible note in VIEW</span></div>
      <div class="uir-field-wrapper"><span class="uir-label" id="custbody_priority_fs_lbl">Priority</span><span id="custbody_priority_val">High</span></div>
    </form>`;
}

function loadCustomRecordViewFixture(target = document): void {
  target.body.innerHTML = `
    <div class="uir-page-title"><span class="title">Synthetic project record</span></div>
    <form id="native-record-form">
      <div class="uir-field-wrapper"><span class="uir-label" id="custrecord157_fs_lbl">Project reference on form</span><span id="custrecord157_val">Visible project</span></div>
    </form>`;
}

function mockCustomRecordDiscovery(
  discoveryHtml = CUSTOM_RECORD_FIELDS,
  metadata = { body: CUSTOM_RECORD_XML, mime: 'text/xml', status: 200 },
): void {
  fetchSpy.mockImplementation(async (url: string, options: RequestInit = {}) => {
    expect(options.credentials).toBe('same-origin');
    expect(options.redirect).toBe('error');
    expect(options.method ?? 'GET').toBe('GET');
    expect(options.signal).toBeInstanceOf(AbortSignal);
    let result: Response;
    if (url === CUSTOM_RECORD_DISCOVERY) {
      result = new Response(discoveryHtml, { headers: { 'content-type': 'text/html' } });
    } else if (url === CUSTOM_RECORD_XML_URL) {
      result = new Response(metadata.body, { headers: { 'content-type': metadata.mime }, status: metadata.status });
    } else {
      throw new Error(`Unexpected Field Help request: ${url}`);
    }
    Object.defineProperty(result, 'url', { value: url });
    return result;
  });
}

function createEmbeddedFrame() {
  const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
  const doc = frame.contentDocument!;
  Object.defineProperty(doc, 'location', { configurable: true, value: new URL(VIEW_URL) });
  loadViewFixture(doc);
  return { frame, doc };
}

function installNativeHelp(doc: Document): HTMLButtonElement {
  const help = doc.createElement('button'); help.type = 'button'; help.dataset.helpField = 'memo';
  doc.getElementById('memo_fs_lbl')!.parentElement!.append(help);
  help.addEventListener('click', () => {
    const nativeHelp = doc.createElement('div'); nativeHelp.className = 'uir-field-help';
    nativeHelp.textContent = 'Native fixture help'; doc.body.append(nativeHelp);
  });
  return help;
}

function findDeep<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T | null {
  const match = root.querySelector<T>(selector);
  if (match) return match;
  for (const child of root.querySelectorAll<HTMLElement>('*')) {
    if (!child.shadowRoot) continue;
    const inner = findDeep<T>(child.shadowRoot, selector);
    if (inner) return inner;
  }
  return null;
}

function detailRoot(panel: HTMLElement): ShadowRoot {
  const host = findDeep(panel, '[data-nsp-advanced-field-help-native-block="1"]');
  expect(host?.shadowRoot, 'The actual shared Field Help renderer should provide the detail surface').toBeTruthy();
  return host!.shadowRoot!;
}

function inspect(panel: HTMLElement, id: string): void {
  const button = findDeep<HTMLButtonElement>(panel, `[data-testid="advanced-field-help-inspect"][data-field-id="${id}"]`);
  expect(button, `Missing inspect control for ${id}`).toBeTruthy();
  button!.click();
}

function mountPanel(url = VIEW_URL) {
  const scope = createScope();
  const panel = document.createElement('div');
  panel.setAttribute('data-nsp-shadow-surface', 'field-help-test-workbench');
  document.body.append(panel);
  const context = { scope, url, uiAdapter: resolveNetSuiteUiAdapter(document) };
  renderAdvancedFieldHelpPanel(panel, context);
  return { panel, scope, context };
}

function assertNoPageOperation(): void {
  expect(runPageBridgeCommand).not.toHaveBeenCalled();
  expect(runRecordWriteOperation).not.toHaveBeenCalled();
}

describe('Field Help consolidation: VIEW inspection and coexistence', () => {
  beforeEach(async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(VIEW_URL);
    detachAdvancedFieldHelpEnhancer();
    fieldIdEntry.onDisable?.({ url: VIEW_URL });
    taggerEntry.onDisable?.({ url: VIEW_URL });
    resetObserverBus(); disposeLocaleRuntime();
    document.documentElement.lang = 'en';
    loadViewFixture();
    vi.mocked(runPageBridgeCommand).mockReset().mockResolvedValue({ ok: true, data: {
      fieldId: 'memo', canSetValue: true, canSetDisabled: true, canSetMandatory: true,
      options: [], text: 'Must not be read by the index', value: 'wrong-window',
    } });
    vi.mocked(runRecordWriteOperation).mockReset();
    fetchSpy.mockReset(); vi.stubGlobal('fetch', fetchSpy);
    await initializeLocale();
  });

  afterEach(async () => {
    detachAdvancedFieldHelpEnhancer();
    fieldIdEntry.onDisable?.({ url: VIEW_URL });
    taggerEntry.onDisable?.({ url: VIEW_URL });
    for (const scope of scopes) await scope.dispose();
    scopes.clear();
    resetObserverBus(); disposeLocaleRuntime();
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it.each(['classic', 'redwood'] as const)('opens a read-only field detail in %s VIEW without native help or APIs', (mode) => {
    if (mode === 'redwood') document.body.dataset.pageTheme = 'redwood';
    const nativeForm = document.querySelector('form')!;
    const original = nativeForm.innerHTML;
    const { panel } = mountPanel();
    expect(panel.querySelectorAll('[data-testid="advanced-field-help-inspect"]')).toHaveLength(3);
    inspect(panel, 'memo');
    const root = detailRoot(panel);
    expect(root.textContent).toContain('memo');
    expect(root.textContent).toContain('Visible note in VIEW');
    expect(root.querySelector<HTMLElement>('.nsp-afh__editor')?.hidden).toBe(true);
    for (const button of root.querySelectorAll<HTMLButtonElement>('button[data-testid^="advanced-field-help-live-set"], button[data-testid^="advanced-field-help-set-mandatory"], button[data-testid^="advanced-field-help-set-disabled"]')) {
      expect(button.disabled).toBe(true);
      button.dispatchEvent(new MouseEvent('click'));
    }
    expect(nativeForm.innerHTML).toBe(original);
    expect(fetchSpy).not.toHaveBeenCalled();
    assertNoPageOperation();
  });

  it('retains the index filter, input identity and focus when changing language and returning from details', async () => {
    const { panel } = mountPanel();
    const filter = findDeep<HTMLInputElement>(panel, '[data-testid="advanced-field-help-filter"]')!;
    expect(filter).toBeTruthy();
    filter.value = 'memo'; filter.dispatchEvent(new Event('input')); filter.focus();
    await setLocalePreference('fr');
    expect(findDeep(panel, '[data-testid="advanced-field-help-filter"]')).toBe(filter);
    expect(filter.value).toBe('memo');
    expect(document.activeElement).toBe(filter);
    inspect(panel, 'memo');
    const root = detailRoot(panel);
    expect(root.host.getAttribute('lang')).toBe('fr');
    expect(root.textContent).toContain('Visible note in VIEW');
    findDeep<HTMLButtonElement>(panel, '[data-testid="advanced-field-help-back"]')!.click();
    expect(findDeep(panel, '[data-testid="advanced-field-help-filter"]')).toBe(filter);
    expect(filter.value).toBe('memo');
    expect(document.documentElement.lang).toBe('en');
    assertNoPageOperation();
  });

  it('reads an embedded Classic VIEW field from its document without invoking the host page bridge', () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(NEXT_URL);
    document.body.innerHTML = '<main data-ns-next-ui></main>';
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    Object.defineProperty(contentDocument, 'location', { configurable: true, value: new URL(VIEW_URL) });
    loadViewFixture(contentDocument);
    const nativeForm = contentDocument.querySelector('form')!;
    const original = nativeForm.innerHTML;
    const { panel } = mountPanel(NEXT_URL);
    inspect(panel, 'memo');
    expect(detailRoot(panel).textContent).toContain('Visible note in VIEW');
    expect(contentDocument.querySelector('[data-nsp-advanced-field-help-native-block]')).toBeNull();
    expect(nativeForm.innerHTML).toBe(original);
    assertNoPageOperation();
  });

  it('reattaches native help listeners after replacing the embedded document and preserves native help on disable', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(NEXT_URL);
    document.body.innerHTML = '<main data-ns-next-ui></main>'; document.body.dataset.pageTheme = 'next';
    const first = createEmbeddedFrame();
    const firstHelp = installNativeHelp(first.doc);
    const removeOldListener = vi.spyOn(first.doc, 'removeEventListener');
    const scope = createScope();
    await fieldHelpEntry.onEnable?.({ scope, url: NEXT_URL, uiAdapter: resolveNetSuiteUiAdapter(document) });
    firstHelp.click();
    await vi.waitFor(() => expect(first.doc.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeTruthy());
    expect(first.doc.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]')?.shadowRoot
      ?.querySelector<HTMLElement>('.nsp-afh__editor')?.hidden).toBe(true);
    assertNoPageOperation();

    first.frame.remove();
    const second = createEmbeddedFrame(); const secondHelp = installNativeHelp(second.doc);
    await vi.waitFor(() => expect(removeOldListener.mock.calls.some(([event]) => event === 'click')).toBe(true));
    secondHelp.click();
    await vi.waitFor(() => expect(second.doc.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeTruthy());
    expect(second.doc.querySelectorAll('[data-nsp-advanced-field-help-native-block="1"]')).toHaveLength(1);
    await scope.dispose();
    expect(second.doc.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeNull();
    expect(second.doc.querySelector('.uir-field-help')?.textContent).toBe('Native fixture help');
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    assertNoPageOperation();
  });

  it.each(['before-click', 'during-response'] as const)(
    'rejects stale customization work when only the embedded content URL changes: %s', async (phase) => {
      (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(NEXT_URL);
      document.body.innerHTML = '<main data-ns-next-ui></main>'; document.body.dataset.pageTheme = 'next';
      const { doc } = createEmbeddedFrame();
      const adapter = resolveNetSuiteUiAdapter(document);
      const field = adapter.collectFields().find((candidate) => candidate.id === 'custbody_priority')!;
      const host = renderAdvancedFieldHelpRedwoodPopup(document, field, field.labelElement,
        { scope: createScope(), url: NEXT_URL, uiAdapter: adapter }, undefined, { readOnly: true });
      document.body.append(host);
      const root = host.shadowRoot!;
      const load = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!;
      const changeContentUrl = () => Object.defineProperty(doc, 'location', {
        configurable: true, value: new URL(VIEW_URL.replace('id=42', 'id=43')),
      });
      if (phase === 'before-click') {
        changeContentUrl(); load.click();
        expect(fetchSpy).not.toHaveBeenCalled();
      } else {
        let releaseMetadata!: (response: Response) => void;
        fetchSpy.mockResolvedValueOnce(new Response(
          '<table><tr><td><a href="/app/common/custom/bodycustfield.nl?id=12">Priority definition</a></td><td>custbody_priority</td></tr></table>',
          { headers: { 'content-type': 'text/html' } },
        )).mockImplementationOnce(() => new Promise<Response>((resolve) => { releaseMetadata = resolve; }));
        load.click();
        await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
        changeContentUrl();
        releaseMetadata(new Response('<record/>', { headers: { 'content-type': 'text/xml' } }));
        // Drain the fulfilled response stream and its UI continuation. No DOM
        // or navigation event is emitted: the callback must check the URL itself.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      expect(location.href).toBe(NEXT_URL);
      expect(field.labelElement.isConnected).toBe(true);
      expect(adapter.contentDocument).toBe(doc);
      expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBeNull();
      assertNoPageOperation();
    },
  );

  it('does not present an unknown native JET structure as a valid empty field collection', () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(NEXT_URL);
    document.body.innerHTML = '<main data-ns-next-ui><oj-form-layout><oj-input-text></oj-input-text></oj-form-layout></main>';
    document.body.dataset.pageTheme = 'next';
    const { panel } = mountPanel(NEXT_URL);
    expect(panel.querySelector('[data-testid="advanced-field-help-inspect"]')).toBeNull();
    expect(panel.textContent).not.toContain('No visible NetSuite fields were detected');
    expect(panel.textContent).toMatch(/unknown|unrecognized|not recognized|not supported|unsupported/i);
    expect(findDeep(panel, '[role="status"]')).toBeTruthy();
    assertNoPageOperation();
  });

  it('starts one automatic relation read per opened field and prevents a duplicate while it is busy', async () => {
    let resolveMetadata!: (response: Response) => void;
    fetchSpy
      .mockResolvedValueOnce(new Response(
        '<table><tr><td><a href="/app/common/custom/bodycustfield.nl?id=12">Priority definition</a></td><td>custbody_priority</td><td>List/Record</td></tr></table>',
        { headers: { 'content-type': 'text/html' } },
      ))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveMetadata = resolve; }));

    const { panel } = mountPanel();
    inspect(panel, 'custbody_priority');
    const root = detailRoot(panel);
    const refresh = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!;

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    expect(refresh.disabled).toBe(true);
    expect(refresh.getAttribute('aria-busy')).toBe('true');
    refresh.click();
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    resolveMetadata(new Response('<record id="12"/>', { headers: { 'content-type': 'text/xml' } }));
    await vi.waitFor(() => expect(refresh.getAttribute('aria-busy')).toBe('false'));
    expect(refresh.disabled).toBe(false);
    expect(refresh.textContent).toContain('Refresh');
    assertNoPageOperation();
  });

  it('shows independent localized source, Store Value and selected-destination states without guessing', async () => {
    fetchSpy
      .mockResolvedValueOnce(new Response(
        '<table><tr><td><a href="/app/common/custom/bodycustfield.nl?id=12">Priority definition</a></td><td>custbody_priority</td><td>List/Record</td></tr></table>',
        { headers: { 'content-type': 'text/html' } },
      ))
      .mockResolvedValueOnce(new Response(
        '<record id="12"><selectrecordtype>205</selectrecordtype><storevalue>F</storevalue></record>',
        { headers: { 'content-type': 'text/xml' } },
      ));

    const { panel } = mountPanel();
    inspect(panel, 'custbody_priority');
    const root = detailRoot(panel);
    const status = root.querySelector<HTMLElement>('.nsp-afh__relation-loader')!;
    const valueFor = (label: string) => Array.from(root.querySelectorAll<HTMLElement>('.nsp-afh__field-row'))
      .find((row) => row.querySelector('.nsp-afh__field-label')?.textContent === label)
      ?.querySelector<HTMLElement>('.nsp-afh__field-value')?.textContent;

    await vi.waitFor(() => expect(status.dataset.storageStatus).toBe('resolved'));
    expect(status.dataset.sourceStatus).toBe('unresolved');
    expect(status.dataset.selectedValuesStatus).toBe('not-exposed');
    expect(valueFor('Underlying source')).toBe('Unverified');
    expect(valueFor('Store Value')).toBe('No');
    expect(valueFor('Selected destinations')).toBe('Not exposed');
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    await setLocalePreference('fr');
    expect(valueFor('Source sous-jacente')).toBe('Non vérifiée');
    expect(valueFor('Stocker la valeur')).toBe('Non');
    expect(valueFor('Destinations sélectionnées')).toBe('Non exposée');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    assertNoPageOperation();
  });

  it('renders an evidenced custom-list source, Store Value and current selection automatically', async () => {
    const wrapper = document.getElementById('custbody_priority_fs_lbl')!.parentElement!;
    wrapper.dataset.fieldName = 'custbody_priority';
    const value = document.getElementById('custbody_priority_val')!;
    value.dataset.nspsType = 'field_input';
    value.innerHTML = '<span data-fieldtype="select" data-mode="view">High</span>';
    fetchSpy
      .mockResolvedValueOnce(new Response(
        '<table><tr><th>#</th><th>Description</th><th>Bundle</th><th>ID</th><th>Type</th><th>List</th></tr>'
          + '<tr><td>1</td><td><a href="/app/common/custom/bodycustfield.nl?id=12">Priority definition</a></td><td></td>'
          + '<td>custbody_priority</td><td>List/Record</td><td>Priority values</td></tr></table>',
        { headers: { 'content-type': 'text/html' } },
      ))
      .mockResolvedValueOnce(new Response(
        '<record id="12"><scriptid>custbody_priority</scriptid><fieldtype>SELECT</fieldtype>'
          + '<fldselectislist>T</fldselectislist><selectrecordtype>205</selectrecordtype>'
          + '<staticlistrecordtype>205</staticlistrecordtype><storevalue>T</storevalue></record>',
        { headers: { 'content-type': 'text/xml' } },
      ));

    const { panel } = mountPanel();
    inspect(panel, 'custbody_priority');
    const root = detailRoot(panel);
    const status = root.querySelector<HTMLElement>('.nsp-afh__relation-loader')!;
    const rowValue = (label: string) => Array.from(root.querySelectorAll<HTMLElement>('.nsp-afh__field-row'))
      .find((row) => row.querySelector('.nsp-afh__field-label')?.textContent === label)
      ?.querySelector<HTMLElement>('.nsp-afh__field-value');

    await vi.waitFor(() => expect(status.dataset.selectedValuesStatus).toBe('resolved'));
    expect(status.dataset.sourceStatus).toBe('resolved');
    expect(status.dataset.storageStatus).toBe('resolved');
    expect(rowValue('Underlying source')?.querySelector<HTMLAnchorElement>('a')?.href)
      .toBe('https://1234567.app.netsuite.com/app/common/custom/custlist.nl?id=205');
    expect(rowValue('Store Value')?.textContent).toBe('Yes');
    expect(rowValue('Selected destinations')?.querySelector<HTMLAnchorElement>('a')).toMatchObject({
      href: 'https://1234567.app.netsuite.com/app/common/custom/custlist.nl?id=205',
      textContent: 'High',
    });

    await setLocalePreference('fr');
    expect(rowValue('Source sous-jacente')?.querySelector('a')?.textContent).toBe('Priority values');
    expect(rowValue('Stocker la valeur')?.textContent).toBe('Oui');
    expect(rowValue('Destinations sélectionnées')?.querySelector('a')?.textContent).toBe('High');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    assertNoPageOperation();
  });

  it('offers the known customization list immediately and resolves an exact definition automatically', async () => {
    const { panel } = mountPanel();
    inspect(panel, 'custbody_priority');
    const root = detailRoot(panel);
    const list = root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-list"]')!;
    expect(list).toBeTruthy();
    expect(new URL(list.href).pathname).toBe('/app/common/custom/bodycustfields.nl');
    expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockResolvedValueOnce(new Response(
      '<table><tr><td><a href="/app/common/custom/bodycustfield.nl?id=12">Priority definition</a></td><td>custbody_priority</td><td>List/Record</td></tr></table>',
      { headers: { 'content-type': 'text/html' } },
    )).mockResolvedValueOnce(new Response('<record><staticlistrecordtype>14</staticlistrecordtype></record>', {
      headers: { 'content-type': 'text/xml' },
    }));
    root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!.click();
    await vi.waitFor(() => expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBeTruthy());
    const definition = root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-link"]')!;
    expect(definition.href).toBe('https://1234567.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12');
    expect(definition.target).toBe('_blank');
    expect(definition.rel).toContain('noopener');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    assertNoPageOperation();
  });

  it('keeps a list fallback and no invented direct link when customization permissions are unavailable', async () => {
    const { panel } = mountPanel();
    inspect(panel, 'custbody_priority');
    const root = detailRoot(panel);
    fetchSpy.mockResolvedValueOnce(new Response('<html><head><title>Notice</title></head><body>Permission Violation</body></html>', {
      headers: { 'content-type': 'text/html' },
    }));
    const load = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!;
    load.click();
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(load.getAttribute('aria-busy')).not.toBe('true'));
    expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBeNull();
    expect(root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-list"]')?.href)
      .toContain('/app/common/custom/bodycustfields.nl');
    expect(root.textContent).toMatch(/unavailable|permission|not found|could not/i);
    assertNoPageOperation();
  });

  it('finds an exact custom-record field automatically and preserves its native name, link identity and focus across locales', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(CUSTOM_RECORD_URL);
    loadCustomRecordViewFixture();
    const { panel } = mountPanel(CUSTOM_RECORD_URL);
    inspect(panel, 'custrecord157');
    const root = detailRoot(panel);
    const fallback = root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-list"]')!;
    const load = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!;
    const status = root.querySelector<HTMLElement>('.nsp-afh__relation-loader')!;
    expect(fallback.href).toBe('https://1234567.app.netsuite.com/app/common/custom/custrecord.nl?id=205');
    expect(fallback.textContent).toBe('Open record type — Fields tab');
    expect(load.textContent).toContain('Find field definition');
    expect(status.dataset.definitionStatus).toBe('not-read');
    expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    mockCustomRecordDiscovery();
    load.click();
    await vi.waitFor(() => expect(status.dataset.metadataStatus).toBe('recognized'));
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      'https://1234567.app.netsuite.com/app/common/custom/custrecord.nl?id=205',
      'https://1234567.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205&xml=T',
    ]);
    const definition = root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-link"]')!;
    expect(definition.href).toBe('https://1234567.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205');
    expect(definition.textContent).toBe('Project reference — niveau élevé');
    expect(definition.target).toBe('_blank'); expect(definition.rel).toContain('noopener');
    expect(status.dataset.definitionStatus).toBe('resolved');
    expect(status.dataset.sourceStatus).toBe('not-exposed');
    expect(status.textContent).toBe('Some relationship details could not be verified.');
    expect(Array.from(root.querySelectorAll('.nsp-afh__field-label'), (label) => label.textContent)).toContain('Field type');
    definition.focus();
    expect(root.activeElement).toBe(definition);
    await setLocalePreference('fr');
    expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBe(definition);
    expect(root.activeElement).toBe(definition);
    expect(definition.textContent).toBe('Project reference — niveau élevé');
    expect(load.textContent).toContain('Actualiser');
    await setLocalePreference('en');
    expect(root.activeElement).toBe(definition);
    expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBe(definition);
    expect(definition.textContent).toBe('Project reference — niveau élevé');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(document.documentElement.lang).toBe('en');
    assertNoPageOperation();
  });

  it('retains the exact custom-record definition and native name when its metadata cannot be read', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(CUSTOM_RECORD_URL);
    loadCustomRecordViewFixture();
    const { panel } = mountPanel(CUSTOM_RECORD_URL);
    inspect(panel, 'custrecord157');
    const root = detailRoot(panel);
    const load = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!;
    const status = root.querySelector<HTMLElement>('.nsp-afh__relation-loader')!;
    expect(fetchSpy).not.toHaveBeenCalled();
    mockCustomRecordDiscovery(CUSTOM_RECORD_FIELDS, { body: '<html><head><title>Notice</title></head><body>Permission violation</body></html>', mime: 'text/html', status: 403 });
    load.click();
    await vi.waitFor(() => expect(status.dataset.metadataStatus).toBe('unavailable'));
    const definition = root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-link"]')!;
    expect(definition.href).toBe('https://1234567.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205');
    expect(definition.textContent).toBe('Project reference — niveau élevé');
    expect(status.dataset.definitionStatus).toBe('resolved');
    expect(status.dataset.sourceStatus).toBe('not-read');
    expect(status.textContent).toBe('Definition found; its metadata could not be read. You can open the definition directly.');
    expect(load.disabled).toBe(false);
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([CUSTOM_RECORD_DISCOVERY, CUSTOM_RECORD_XML_URL]);
    await setLocalePreference('fr');
    expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBe(definition);
    expect(definition.textContent).toBe('Project reference — niveau élevé');
    expect(status.dataset.metadataStatus).toBe('unavailable');
    expect(status.textContent).toBe('Définition trouvée ; ses métadonnées n’ont pas pu être lues. Vous pouvez ouvrir la définition directement.');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    assertNoPageOperation();
  });

  it('preserves the discovered field type, name and definition when a later metadata refresh is refused', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(CUSTOM_RECORD_URL);
    loadCustomRecordViewFixture();
    const { panel } = mountPanel(CUSTOM_RECORD_URL);
    inspect(panel, 'custrecord157');
    const root = detailRoot(panel);
    const load = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!;
    const status = root.querySelector<HTMLElement>('.nsp-afh__relation-loader')!;
    const readFieldType = () => Array.from(root.querySelectorAll('.nsp-afh__field-row'))
      .find((row) => row.querySelector('.nsp-afh__field-label')?.textContent === 'Field type')
      ?.querySelector('.nsp-afh__field-value')?.textContent;
    mockCustomRecordDiscovery('<table><thead><tr><th scope="col">Name</th><th scope="col">Script ID</th><th scope="col">Type</th></tr></thead>'
      + '<tbody><tr><td><a href="custreccustfield.nl?id=91&rectype=205">Project reference — niveau élevé</a></td><td>custrecord157</td><td>List/Record</td></tr></tbody></table>');
    load.click();
    await vi.waitFor(() => expect(status.dataset.metadataStatus).toBe('recognized'));
    const definition = root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-link"]')!;
    expect(readFieldType()).toBe('List/Record');
    expect(definition.textContent).toBe('Project reference — niveau élevé');
    expect(definition.href).toBe('https://1234567.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205');

    mockCustomRecordDiscovery(CUSTOM_RECORD_FIELDS, { body: 'Permission violation', mime: 'text/html', status: 403 });
    load.click();
    await vi.waitFor(() => expect(status.dataset.metadataStatus).toBe('unavailable'));
    expect(status.dataset.definitionStatus).toBe('resolved');
    expect(status.textContent).toBe('Definition found; its metadata could not be read. You can open the definition directly.');
    expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBe(definition);
    expect(definition.textContent).toBe('Project reference — niveau élevé');
    expect(definition.href).toBe('https://1234567.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205');
    expect(readFieldType()).toBe('List/Record');
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      'https://1234567.app.netsuite.com/app/common/custom/custrecord.nl?id=205',
      'https://1234567.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205&xml=T',
      'https://1234567.app.netsuite.com/app/common/custom/custreccustfield.nl?id=91&rectype=205&xml=T',
    ]);
    assertNoPageOperation();
  });

  it.each([
    { scenario: 'conflicting record-type context', html: CUSTOM_RECORD_FIELDS.replaceAll('rectype=205', 'rectype=206'), outcome: 'ambiguous', message: 'Several field definitions match. Open the customization list to identify the correct field.' },
    { scenario: 'duplicate exact field rows', html: CUSTOM_RECORD_FIELDS + CUSTOM_RECORD_FIELDS, outcome: 'ambiguous', message: 'Several field definitions match. Open the customization list to identify the correct field.' },
    { scenario: 'no exact field on the page read', html: CUSTOM_RECORD_FIELDS.replace('custrecord157', 'custrecord1570'), outcome: 'not-found', message: 'No exact match on the customization page read. Other pages may contain this field.' },
  ])('keeps the record-type fallback and reports $scenario without a fabricated definition', async ({ html, outcome, message }) => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(CUSTOM_RECORD_URL);
    loadCustomRecordViewFixture();
    const { panel } = mountPanel(CUSTOM_RECORD_URL);
    inspect(panel, 'custrecord157');
    const root = detailRoot(panel);
    const load = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!;
    const status = root.querySelector<HTMLElement>('.nsp-afh__relation-loader')!;
    expect(fetchSpy).not.toHaveBeenCalled();
    mockCustomRecordDiscovery(html);
    load.click();
    await vi.waitFor(() => expect(status.dataset.definitionStatus).toBe(outcome));
    expect(status.dataset.metadataStatus).toBe('not-read');
    expect(status.textContent).toBe(message);
    expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBeNull();
    expect(root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-list"]')?.href)
      .toBe('https://1234567.app.netsuite.com/app/common/custom/custrecord.nl?id=205');
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual(['https://1234567.app.netsuite.com/app/common/custom/custrecord.nl?id=205']);
    assertNoPageOperation();
  });

  it('uses the recognized embedded custom-record content type for lookup beneath a Next host', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(NEXT_URL);
    document.body.innerHTML = '<main data-ns-next-ui></main>'; document.body.dataset.pageTheme = 'next';
    const { doc } = createEmbeddedFrame();
    Object.defineProperty(doc, 'location', { configurable: true, value: new URL(CUSTOM_RECORD_URL) });
    loadCustomRecordViewFixture(doc);
    const nativeForm = doc.querySelector('form')!;
    const original = nativeForm.innerHTML;
    const { panel, context } = mountPanel(NEXT_URL);
    expect(context.uiAdapter.contentDocument).toBe(doc);
    inspect(panel, 'custrecord157');
    const root = detailRoot(panel);
    expect(root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-list"]')?.href)
      .toBe('https://1234567.app.netsuite.com/app/common/custom/custrecord.nl?id=205');
    expect(fetchSpy).not.toHaveBeenCalled();
    mockCustomRecordDiscovery();
    root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!.click();
    await vi.waitFor(() => expect(root.querySelector<HTMLElement>('.nsp-afh__relation-loader')?.dataset.metadataStatus).toBe('recognized'));
    const definition = root.querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-link"]')!;
    expect(definition.href).toBe(CUSTOM_RECORD_DEFINITION);
    expect(definition.textContent).toBe('Project reference — niveau élevé');
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([CUSTOM_RECORD_DISCOVERY, CUSTOM_RECORD_XML_URL]);
    expect(location.href).toBe(NEXT_URL);
    expect(doc.location.href).toBe(CUSTOM_RECORD_URL);
    expect(nativeForm.innerHTML).toBe(original);
    expect(doc.querySelector('[data-nsp-advanced-field-help-native-block]')).toBeNull();
    assertNoPageOperation();
  });

  it('aborts pending customization reads when leaving a field detail', async () => {
    const { panel } = mountPanel();
    inspect(panel, 'custbody_priority');
    const root = detailRoot(panel);
    let signal: AbortSignal | undefined;
    fetchSpy.mockImplementation((_url: string, options: RequestInit = {}) => new Promise((_resolve, reject) => {
      signal = options.signal ?? undefined;
      signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    }));
    root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!.click();
    await vi.waitFor(() => expect(signal).toBeDefined());
    findDeep<HTMLButtonElement>(panel, '[data-testid="advanced-field-help-back"]')!.click();
    await vi.waitFor(() => expect(signal!.aborted).toBe(true));
    expect(findDeep(panel, '[data-nsp-advanced-field-help-native-block="1"]')).toBeNull();
    assertNoPageOperation();
  });

  it('leaves Field IDs and visual tags active after Field Help scope cleanup', async () => {
    vi.useFakeTimers();
    const fieldsScope = createScope(); const taggerScope = createScope();
    const adapter = resolveNetSuiteUiAdapter(document);
    const nativeLabels = adapter.collectFields().map((field) => ({ element: field.labelElement, html: field.labelElement.innerHTML }));
    const nativeMemo = document.getElementById('memo_val')!;
    await fieldIdEntry.onEnable?.({ scope: fieldsScope, uiAdapter: adapter, settings: { visibility: 'show_all' }, url: VIEW_URL });
    await taggerEntry.onEnable?.({ scope: taggerScope, uiAdapter: adapter, url: VIEW_URL });
    const { panel, scope, context } = mountPanel();
    await fieldHelpEntry.onEnable?.(context);
    inspect(panel, 'memo');
    await vi.advanceTimersByTimeAsync(250);
    expect(document.querySelectorAll('[data-nsp-field-id-badge="1"]')).toHaveLength(3);
    const taggerHost = document.getElementById('nsp-record-visual-tagger-container')!;
    expect(taggerHost).toBeTruthy();

    await scope.dispose(); panel.remove();
    expect(fieldsScope.signal.aborted).toBe(false); expect(taggerScope.signal.aborted).toBe(false);
    expect(document.querySelectorAll('[data-nsp-field-id-badge="1"]')).toHaveLength(3);
    expect(document.getElementById('nsp-record-visual-tagger-container')).toBe(taggerHost);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBeGreaterThan(0);

    document.getElementById('status_val')!.textContent = 'Pending Billing';
    document.getElementById('native-record-form')!.insertAdjacentHTML('beforeend', '<div class="uir-field-wrapper"><span class="uir-label" id="custbody_delayed_fs_lbl">Delayed</span><span id="custbody_delayed_val">Still visible</span></div>');
    await vi.advanceTimersByTimeAsync(250);
    expect(document.querySelectorAll('[data-nsp-field-id-badge="1"]')).toHaveLength(4);
    expect(taggerHost.shadowRoot?.querySelector('[data-testid="record-tag-status-pending"]')?.textContent).toBe('Pending Billing');
    expect(document.getElementById('memo_val')).toBe(nativeMemo);
    expect(nativeMemo.textContent).toBe('Visible note in VIEW');
    for (const { element, html } of nativeLabels) expect(element.innerHTML).toBe(html);
    assertNoPageOperation();
    await fieldsScope.dispose(); await taggerScope.dispose();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
});

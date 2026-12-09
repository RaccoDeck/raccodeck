// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
import * as observerBus from '../src/core/observer/observer-bus';
import { detachAdvancedFieldHelpEnhancer, renderAdvancedFieldHelpRedwoodPopup } from '../src/modules/advanced-field-help-panel/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(async () => undefined), completeHighRiskAction: vi.fn(async () => undefined),
}));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));

const VIEW_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
let scope: LifecycleScope;
function snapshot(canSetValue: boolean) {
  return { ok: true as const, data: { fieldId: 'memo', canSetValue, value: 'west', text: 'West', options: [
    { value: 'west', text: 'West' }, { value: 'east', text: 'East' },
  ] } };
}
function mount(editMode = false, editableInput = false, popupDocument = () => document) {
  const url = VIEW_URL + (editMode ? '&e=T' : '');
  (window as any).happyDOM.setURL(url);
  document.body.innerHTML = '<label id="memo_fs_lbl">Memo</label><button data-help-field="memo">Help</button>';
  const nativeValue = document.createElement(editableInput ? 'input' : 'span');
  nativeValue.id = 'memo';
  if ('value' in nativeValue) nativeValue.value = 'west';
  else nativeValue.textContent = 'West';
  document.body.append(nativeValue);
  const owner = popupDocument();
  const host = renderAdvancedFieldHelpRedwoodPopup(owner, {
    id: 'memo', fieldKind: editableInput ? 'input' : 'text', label: 'Memo', value: 'west',
    labelElement: document.getElementById('memo_fs_lbl')!, valueElement: nativeValue, uiMode: 'classic',
  }, document.querySelector('button')!, { url, scope });
  owner.body.append(host);
  const root = host.shadowRoot!;
  return {
    host, root,
    input: root.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-live-value"]')!,
    apply: root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!,
    search: root.querySelector<HTMLInputElement>('.nsp-afh__options-search')!,
  };
}

function mountProjectSelect(editMode = false) {
  const url = VIEW_URL + (editMode ? '&e=T' : '');
  (window as any).happyDOM.setURL(url);
  document.body.innerHTML = `
    <div class="uir-field-wrapper" data-field-name="job" data-field-type="select" data-required="false" data-mode="${editMode ? 'edit' : 'view'}">
      <span id="job_fs_lbl_uir_label"><span id="job_fs_lbl">Project</span></span>
      <span class="uir-field" data-nsps-type="field_input" data-field-type="select">
        <a href="/app/accounting/project/project.nl?id=2695">PRJ45 ERP Implementation** (Fixed Bid, Milestone)</a>
      </span>
      <button data-help-field="job">Help</button>
    </div>
  `;
  const label = document.getElementById('job_fs_lbl')!;
  const value = document.querySelector<HTMLElement>('[data-nsps-type="field_input"]')!;
  const marker = document.querySelector<HTMLElement>('[data-help-field="job"]')!;
  const host = renderAdvancedFieldHelpRedwoodPopup(document, {
    id: 'job', fieldKind: 'text', label: 'Project', value: '', labelElement: label,
    valueElement: value, uiMode: 'classic',
  }, marker, { url, scope });
  document.body.append(host);
  return { host, root: host.shadowRoot! };
}

describe('Advanced Field Help verified setter and locale lifecycle', () => {
  beforeEach(async () => {
    scope = new LifecycleScope();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('External reads unavailable in this synthetic fixture')));
    vi.mocked(runPageBridgeCommand).mockReset().mockResolvedValue({ ok: false, error: 'Unavailable fixture transport' });
    vi.mocked(runRecordWriteOperation).mockReset();
    await initializeLocale();
  });
  afterEach(async () => {
    await scope.dispose();
    detachAdvancedFieldHelpEnhancer();
    resetObserverBus(); disposeLocaleRuntime(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('shows complete field details in View mode while keeping every mutation control read-only', async () => {
    vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
      data: {
        canSetDisabled: true,
        canSetMandatory: true,
        canSetValue: true,
        disabled: false,
        fieldId: 'memo',
        options: [
          { value: '2695', text: 'PRJ45 ERP Implementation** (Fixed Bid, Milestone)' },
          { value: '2140', text: 'PRJ1 FR - Data Migration' },
        ],
        recordType: 'salesorder',
        required: true,
        text: 'PRJ45 ERP Implementation** (Fixed Bid, Milestone)',
        value: '2695',
      },
      ok: true,
    });
    const { root, apply } = mount();
    const overview = root.querySelector<HTMLElement>('[data-testid="advanced-field-help-panel-overview"]');
    const technical = overview?.querySelector<HTMLElement>('.nsp-afh__field-list');

    await vi.waitFor(() => expect(root.textContent).toContain('PRJ1 FR - Data Migration'));

    expect(overview?.hidden).toBe(false);
    expect(root.querySelector('.nsp-afh__current-value')?.textContent).toContain('2695');
    expect(root.querySelector('.nsp-afh__current-value')?.textContent).toContain('PRJ45 ERP Implementation');
    expect(technical?.textContent).toContain('Source');
    expect(technical?.textContent).toContain('Type');
    expect(technical?.textContent).toContain('Recordsalesorder');
    expect(technical?.textContent).toContain('Mandatorytrue');
    expect(technical?.textContent).toContain('Disabledfalse');
    expect(root.querySelectorAll('.nsp-afh__options tbody tr')).toHaveLength(2);
    expect(Array.from(root.querySelectorAll('.nsp-afh__options th')).map((node) => node.textContent)).toEqual(['Internal ID', 'Text']);
    expect(root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-actions"]')?.hidden).toBe(false);
    expect(root.querySelector('[data-testid="advanced-field-help-view-edit"]')).toBeTruthy();
    expect(root.querySelector<HTMLElement>('.nsp-afh__editor')?.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('.nsp-afh__flag-bar')?.hidden).toBe(true);
    expect(root.querySelector('.nsp-afh__status')?.textContent).toContain('read-only');
    expect(apply.disabled).toBe(true);
    expect(runPageBridgeCommand).toHaveBeenCalledWith('fieldHelpSnapshot', { fieldId: 'memo' }, 4500);
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it('loads View select options lazily from inert Edit HTML and caches the result', async () => {
    vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
      data: {
        canSetDisabled: true,
        canSetMandatory: true,
        canSetValue: true,
        disabled: false,
        fieldId: 'job',
        options: [],
        recordType: 'salesorder',
        required: false,
        text: '',
        value: '',
      },
      ok: true,
    });
    const encodedOptions = JSON.stringify([
      { value: '', text: '' },
      { value: '-1', text: '- New -' },
      { value: '2140', text: 'PRJ1 FR - Data Migration' },
    ]).replace(/"/g, '&quot;');
    const editHtml = `<!doctype html><html><head><title>Sales Order</title></head><body>
      <div class="uir-field-wrapper" data-field-name="job" data-field-type="select" data-mode="edit">
        <div class="ns-dropdown" data-name="job" data-options="${encodedOptions}"></div>
        <input name="job" type="hidden" value="2695">
      </div>
    </body></html>`;
    const fetchMock = vi.fn().mockResolvedValue(new Response(editHtml, {
      headers: { 'content-length': String(editHtml.length), 'content-type': 'text/html' },
      status: 200,
    }));
    vi.stubGlobal('fetch', fetchMock);

    const { root } = mountProjectSelect();
    await vi.waitFor(() => expect(runPageBridgeCommand).toHaveBeenCalled());
    await Promise.resolve();
    await Promise.resolve();

    expect(root.querySelector('.nsp-afh__current-value')?.textContent).toContain('2695');
    expect(root.querySelector('.nsp-afh__current-value')?.textContent).toContain('PRJ45 ERP Implementation');
    expect(root.querySelector('[data-testid="advanced-field-help-panel-overview"] .nsp-afh__field-list')?.textContent)
      .toContain('Typeselect');
    const optionsTab = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-options"]')!;
    expect(optionsTab.hidden).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    optionsTab.click();
    await vi.waitFor(() => expect(root.querySelectorAll('.nsp-afh__options tbody tr')).toHaveLength(2));
    expect(root.querySelector('.nsp-afh__options')?.textContent).toContain('PRJ1 FR - Data Migration');
    expect(root.querySelector('.nsp-afh__options tbody button')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requestedUrl.pathname).toBe('/app/accounting/transactions/salesord.nl');
    expect(requestedUrl.searchParams.get('id')).toBe('42');
    expect(requestedUrl.searchParams.get('e')).toBe('T');

    root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-overview"]')!.click();
    optionsTab.click();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const reopened = mountProjectSelect();
    reopened.root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-options"]')!.click();
    await vi.waitFor(() => expect(reopened.root.querySelectorAll('.nsp-afh__options tbody tr')).toHaveLength(2));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it('never loads inert Edit HTML from an actual Edit route', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { root } = mountProjectSelect(true);
    await vi.waitFor(() => expect(runPageBridgeCommand).toHaveBeenCalled());

    const optionsTab = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-options"]')!;
    expect(optionsTab.hidden).toBe(false);
    optionsTab.click();
    await Promise.resolve();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it.each([false, true])('fails closed on a failed snapshot, including native input=%s', async (editable) => {
    const { root, apply } = mount(true, editable);
    await vi.waitFor(() => expect(root.textContent).toContain('unavailable or unverified'));
    expect(apply.disabled).toBe(true);
    apply.dispatchEvent(new MouseEvent('click'));
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
    expect(root.querySelector('.nsp-afh__view-mode-badge')).toBeNull();
  });

  it('does not interpret a read-only field on an edit form as View mode or enable option writes', async () => {
    vi.mocked(runPageBridgeCommand).mockResolvedValue(snapshot(false));
    const { root, apply } = mount(true);
    await vi.waitFor(() => expect(root.querySelectorAll('tbody tr')).toHaveLength(2));
    expect(root.querySelector('.nsp-afh__view-mode-badge')).toBeNull();
    expect(apply.disabled).toBe(true);
    for (const button of root.querySelectorAll<HTMLButtonElement>('tbody button')) {
      expect(button.disabled).toBe(true);
      button.dispatchEvent(new MouseEvent('click'));
    }
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it('keeps the editor disabled until a verified snapshot on an Edit route', async () => {
    let release!: (value: ReturnType<typeof snapshot>) => void;
    vi.mocked(runPageBridgeCommand).mockReturnValue(new Promise((resolve) => { release = resolve; }));
    const { apply } = mount(true);
    expect(apply.disabled).toBe(true);
    release(snapshot(true));
    await vi.waitFor(() => expect(apply.disabled).toBe(false));
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it('activates all actions including mandatory and disabled toggles when snapshot confirms capabilities', async () => {
    vi.mocked(runPageBridgeCommand).mockResolvedValue({
      ok: true,
      data: {
        fieldId: 'memo',
        canSetValue: true,
        canSetDisabled: true,
        canSetMandatory: true,
        value: '242565618',
        text: 'Case # 7123723',
        required: false,
        disabled: false,
        options: [
          { value: '242565618', text: 'Case # 7123723' },
          { value: '999999999', text: 'Task # 1234' },
        ],
      },
    });

    const { root, apply, input } = mount(true, true);
    await vi.waitFor(() => expect(apply.disabled).toBe(false));

    expect(input.value).toBe('242565618');
    expect(apply.disabled).toBe(false);

    const mandatoryTrue = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-set-mandatory-true"]');
    const mandatoryFalse = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-set-mandatory-false"]');
    expect(mandatoryTrue?.disabled).toBe(false);
    expect(mandatoryFalse?.classList.contains('is-active')).toBe(true);

    const disabledTrue = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-set-disabled-true"]');
    const disabledFalse = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-set-disabled-false"]');
    expect(disabledTrue?.disabled).toBe(false);
    expect(disabledFalse?.classList.contains('is-active')).toBe(true);

    const statusText = root.querySelector('.nsp-afh__status')?.textContent;
    expect(statusText).not.toContain('unavailable or unverified');
    expect(statusText).toContain('Ready');
  });

  it('translates the added controls without losing input, filter or focus, and unsubscribes on close', async () => {
    vi.mocked(runPageBridgeCommand).mockResolvedValue(snapshot(true));
    const { host, root, input, apply, search } = mount(true);
    await vi.waitFor(() => expect(apply.disabled).toBe(false));
    input.value = 'Draft value'; input.focus(); input.setSelectionRange(2, 5);
    search.value = 'east'; search.dispatchEvent(new Event('input'));
    await setLocalePreference('fr');
    expect(root.querySelector('[data-testid="advanced-field-help-live-value"]')).toBe(input);
    expect(input.value).toBe('Draft value');
    expect(input.selectionStart).toBe(2); expect(input.selectionEnd).toBe(5);
    expect(root.activeElement).toBe(input);
    expect(search.value).toBe('east');
    expect(apply.textContent).toBe('Définir');
    expect(root.querySelector('.nsp-afh__options-count')?.textContent).toBe('1 sur 2');
    expect(host.lang).toBe('fr');
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
    const otherObserver = vi.fn();
    const removeOther = subscribeDomMutations('other-fixture-feature', otherObserver, document);
    host.remove();
    await vi.waitFor(() => expect(otherObserver).toHaveBeenCalled());
    await setLocalePreference('en');
    expect(host.lang).toBe('fr');
    document.body.append(document.createElement('div'));
    await vi.waitFor(() => expect(otherObserver.mock.calls.length).toBeGreaterThan(1));
    removeOther();
  });

  it('ignores a late capability response after its scope is disposed', async () => {
    let release!: (value: ReturnType<typeof snapshot>) => void;
    vi.mocked(runPageBridgeCommand).mockReturnValue(new Promise((resolve) => { release = resolve; }));
    const { apply } = mount(true);
    await scope.dispose();
    release(snapshot(true));
    await Promise.resolve(); await Promise.resolve();
    expect(apply.disabled).toBe(true);
    apply.dispatchEvent(new MouseEvent('click'));
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it('releases an iframe-hosted popup when the parent iframe disappears', async () => {
    // Observe the real registrations: popup lifetime and shared theme binding
    // independently watch the popup Document and its parent Document.
    const subscriptions = vi.spyOn(observerBus, 'subscribeDomMutations');
    let release!: (value: ReturnType<typeof snapshot>) => void;
    vi.mocked(runPageBridgeCommand).mockReturnValue(new Promise((resolve) => { release = resolve; }));
    let frame!: HTMLIFrameElement;
    const { apply } = mount(false, false, () => {
      frame = document.createElement('iframe'); document.body.append(frame);
      // Happy DOM does not populate this native browser back-reference.
      Object.defineProperty(frame.contentWindow!, 'frameElement', { configurable: true, value: frame });
      return frame.contentDocument!;
    });
    const popupRoots = subscriptions.mock.calls.filter(([id]) => id.startsWith('advanced-field-help-popup:')).map(([, , root]) => root);
    const themeRoots = subscriptions.mock.calls.filter(([id]) => id.startsWith('shadow-theme:')).map(([, , root]) => root);
    expect(popupRoots).toEqual([frame.contentDocument, document]);
    expect(themeRoots).toEqual([frame.contentDocument, document]);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(popupRoots.length + themeRoots.length);
    const nativeValue = document.getElementById('memo')!;
    const nativeMarkup = nativeValue.outerHTML;
    const nativeMarker = document.querySelector<HTMLButtonElement>('[data-help-field="memo"]')!;
    const markerMarkup = nativeMarker.outerHTML;
    expect(apply.disabled).toBe(true);
    frame.remove();
    await vi.waitFor(() => expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 0, activeSubscriptions: 0 }));
    // Happy DOM destroys the removed frame's nodes/attributes. Compare the
    // disposed state, not the pre-removal DOM, against the late response.
    const disposedMarkup = apply.outerHTML;
    release(snapshot(true)); await Promise.resolve(); await Promise.resolve();
    expect(apply.outerHTML).toBe(disposedMarkup);
    expect(document.getElementById('memo')).toBe(nativeValue);
    expect(nativeValue.outerHTML).toBe(nativeMarkup);
    expect(document.querySelector('[data-help-field="memo"]')).toBe(nativeMarker);
    expect(nativeMarker.outerHTML).toBe(markerMarkup);
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 0, activeSubscriptions: 0 });
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });
});

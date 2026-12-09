// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import {
  FORM_DOCUMENTATION_COPY_TIMEOUT_MS,
  buildFormDocumentationReport,
  renderFormFieldDocumentationGeneratorPanel,
} from '../src/modules/form-field-documentation-generator/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));

const RECORD_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const NEXT_URL = 'https://1234567.app.netsuite.com/next/sales-order/42';
const scopes = new Set<LifecycleScope>();

function form(doc = document): void {
  doc.body.innerHTML = `<fieldset><legend>Primary Information</legend>
    <div class="uir-field-wrapper"><label id="memo_fs_lbl" for="memo">Memo</label>
    <textarea id="memo" aria-describedby="memo_help">Native memo</textarea><span id="memo_help">Visible description</span></div>
    <div class="uir-field-wrapper"><label id="externalid_fs_lbl" for="externalid">External ID</label><input id="externalid" readonly value="EXT-42"></div>
    <div class="uir-field-wrapper"><label id="status_fs_lbl" for="status">Status</label><select id="status" disabled><option>Open</option></select></div>
  </fieldset>`;
}

function panel(context: Partial<FeatureContext> = {}) {
  const scope = new LifecycleScope(); scopes.add(scope);
  const container = document.createElement('div'); document.body.append(container);
  const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
  renderFormFieldDocumentationGeneratorPanel(container, { url: window.location.href, scope, ...context }, helpers);
  const button = (id: string) => container.querySelector<HTMLButtonElement>(`[data-testid="form-doc-${id}"]`)!;
  return { container, scope, helpers, button, preview: container.querySelector<HTMLTextAreaElement>('[data-testid="form-doc-preview"]')! };
}

function embedded() {
  window.location.href = NEXT_URL;
  document.body.dataset.pageTheme = 'next';
  const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
  const doc = frame.contentDocument!;
  Object.defineProperty(doc, 'location', { configurable: true, value: new URL(RECORD_URL) });
  form(doc);
  return { frame, doc, adapter: resolveNetSuiteUiAdapter(document) };
}

function clipboard() {
  let complete!: () => void;
  let reject!: (reason: Error) => void;
  const writeText = vi.fn(() => new Promise<void>((resolve, fail) => { complete = resolve; reject = fail; }));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return { writeText, complete: () => complete(), reject: () => reject(new Error('fixture denied')) };
}

describe('Form Documentation consolidation', () => {
  beforeEach(async () => {
    disposeLocaleRuntime();
    document.body.innerHTML = '';
    document.body.removeAttribute('data-page-theme');
    document.title = '';
    window.location.href = RECORD_URL;
    await initializeLocale();
  });

  afterEach(async () => {
    for (const scope of scopes) await scope.dispose();
    scopes.clear();
    resetObserverBus();
    disposeLocaleRuntime();
    vi.useRealTimers(); vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('distinguishes unknown structures from empty visible results and allows partial forms without sublists', () => {
    document.body.innerHTML = '<main>A record whose components are not recognized</main>';
    const unknown = buildFormDocumentationReport(RECORD_URL);
    expect(unknown.structure).toEqual({ fields: 'unknown', sublists: 'unknown', complete: false });
    const unknownPanel = panel();
    expect(unknownPanel.button('copy-json').disabled).toBe(true);
    expect(unknownPanel.container.textContent).toContain('not a confirmed empty form');
    expect(unknownPanel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'warning' }));
    expect(unknownPanel.button('refresh').disabled).toBe(false);

    form();
    const partial = buildFormDocumentationReport(RECORD_URL);
    expect(partial.structure).toEqual({ fields: 'available', sublists: 'unknown', complete: false });
    const partialPanel = panel();
    expect(partialPanel.button('copy-json').disabled).toBe(false);
    expect(partialPanel.container.textContent).toContain('Partial coverage');
    document.querySelector('fieldset')!.hidden = true;
    const empty = buildFormDocumentationReport(RECORD_URL);
    expect(empty.structure.fields).toBe('empty');
    expect(empty.fields).toEqual([]);
    expect(empty.capture.hiddenOrOwnedFieldsExcluded).toBe(3);
  });

  it('reads control display states and accessible descriptions in the owning iframe realm', () => {
    const { doc } = embedded();
    const report = buildFormDocumentationReport(RECORD_URL, doc);
    expect(report.fields.find((field) => field.id === 'memo')).toMatchObject({ displayType: 'normal', helpText: 'Visible description', valuePreview: 'Native memo' });
    expect(report.fields.find((field) => field.id === 'externalid')?.displayType).toBe('readonly');
    expect(report.fields.find((field) => field.id === 'status')?.displayType).toBe('disabled');
  });

  it('rejects stale host context at mount without exporting an otherwise valid content document', () => {
    form();
    const copy = clipboard();
    const mounted = panel({ url: `${RECORD_URL}&old=1` });
    expect(mounted.button('copy-json').disabled).toBe(true);
    mounted.button('copy-json').click();
    expect(copy.writeText).not.toHaveBeenCalled();
    expect(mounted.container.textContent).toContain('page target changed');
  });

  it('does not reuse a capture when Classic iframe is replaced at the same URL', async () => {
    const { frame, adapter } = embedded();
    const copy = clipboard();
    const mounted = panel({ uiAdapter: adapter });
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe';
    frame.replaceWith(replacement);
    const replacementDocument = replacement.contentDocument!;
    Object.defineProperty(replacementDocument, 'location', { configurable: true, value: new URL(RECORD_URL) });
    form(replacementDocument);
    replacementDocument.querySelector<HTMLTextAreaElement>('#memo')!.value = 'Another record document';
    mounted.button('copy-json').click();
    expect(copy.writeText).not.toHaveBeenCalled();
    expect(mounted.container.textContent).toContain('page target changed');
    expect(mounted.button('refresh').disabled).toBe(true);
    expect(mounted.preview.value).toContain('Native memo');
  });

  it('guards eventless host navigation before copy and before a queued refresh executes', () => {
    vi.useFakeTimers(); form(); const copy = clipboard();
    const mounted = panel();
    mounted.button('refresh').click();
    window.history.replaceState({}, '', `${RECORD_URL}&next=1`);
    vi.runAllTimers();
    mounted.button('copy-json').click();
    expect(copy.writeText).not.toHaveBeenCalled();
    expect(mounted.container.textContent).toContain('page target changed');
    expect(mounted.container.textContent).not.toContain('Refresh complete');
    expect(mounted.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
  });

  it('suppresses success when the content URL changes while a clipboard operation is pending', async () => {
    const { doc, adapter } = embedded(); const copy = clipboard();
    const mounted = panel({ uiAdapter: adapter });
    mounted.button('copy-markdown').click();
    expect(copy.writeText).toHaveBeenCalledTimes(1);
    Object.defineProperty(doc, 'location', { configurable: true, value: new URL(`${RECORD_URL}&other=1`) });
    copy.complete();
    await vi.waitFor(() => expect(mounted.container.textContent).toContain('page target changed'));
    expect(mounted.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    expect(mounted.button('copy-json').disabled).toBe(true);
  });

  it.each(['field-success', 'field-error', 'sublist-success'] as const)('requires fresh visible evidence after a pending clipboard result (%s)', async (scenario) => {
    form(); const copy = clipboard(); const mounted = panel();
    mounted.button('copy-json').click();
    expect(copy.writeText).toHaveBeenCalledTimes(1);
    if (scenario === 'sublist-success') {
      const table = document.createElement('table'); table.id = 'item_splits'; table.className = 'uir-machine-table';
      table.innerHTML = '<tr><th>Item</th></tr><tr><td>New loaded item</td></tr>';
      document.querySelector('fieldset')!.append(table);
    } else {
      document.querySelector<HTMLTextAreaElement>('#memo')!.value = 'Changed while clipboard was pending';
    }
    if (scenario === 'field-error') copy.reject(); else copy.complete();
    await vi.waitFor(() => expect(mounted.container.textContent).toContain('Visible form evidence changed'));
    expect(mounted.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    expect(mounted.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'warning' }));
    expect(mounted.preview.value).toContain('Native memo');
    expect(mounted.button('refresh').disabled).toBe(false);
    expect(mounted.button('copy-json').disabled).toBe(true);
    if (scenario !== 'sublist-success') {
      document.querySelector<HTMLTextAreaElement>('#memo')!.value = 'Native memo';
      mounted.button('copy-json').dispatchEvent(new Event('click'));
      expect(copy.writeText).toHaveBeenCalledTimes(1);
    }
  });

  it('cancels pending copy on feature disposal, preserving native state and a sibling panel', async () => {
    form(); const copy = clipboard();
    const native = document.querySelector('fieldset')!; const initialMarkup = native.outerHTML;
    const first = panel(); const second = panel();
    first.button('copy-markdown').click();
    await first.scope.dispose();
    copy.complete();
    await Promise.resolve(); await Promise.resolve();
    expect(first.container.childElementCount).toBe(0);
    expect(second.preview.isConnected).toBe(true);
    expect(second.button('copy-json').disabled).toBe(false);
    expect(native.outerHTML).toBe(initialMarkup);
    expect(first.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
  });

  it('owns a panel lifetime even without a parent scope and ignores a late copy after removal', async () => {
    form(); const copy = clipboard();
    const mounted = panel({ scope: undefined });
    mounted.button('copy-markdown').click();
    mounted.container.remove();
    copy.complete();
    await Promise.resolve(); await Promise.resolve();
    expect(mounted.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    await setLocalePreference('fr');
    expect(mounted.container.childElementCount).toBe(0);
  });

  it('translates controls and status in place without changing preview, selection, focus or native values', async () => {
    form(); const copy = clipboard();
    const nativeMarkup = document.querySelector('fieldset')!.outerHTML;
    const fetchSpy = vi.spyOn(window, 'fetch');
    const mounted = panel();
    mounted.preview.focus(); mounted.preview.setSelectionRange(18, 43, 'backward');
    const before = mounted.preview.value;
    await setLocalePreference('fr');
    expect(mounted.container.querySelector('[data-nsp-form-field-documentation-generator]')?.getAttribute('lang')).toBe('fr');
    expect(mounted.button('copy-markdown').textContent).toBe('Copier le Markdown');
    expect(mounted.container.textContent).toContain('Couverture partielle');
    expect(document.activeElement).toBe(mounted.preview);
    expect(mounted.preview.value).toBe(before);
    expect(mounted.preview.lang).toBe('en');
    expect([mounted.preview.selectionStart, mounted.preview.selectionEnd, mounted.preview.selectionDirection]).toEqual([18, 43, 'backward']);
    expect(mounted.button('copy-markdown').querySelector('svg')).not.toBeNull();
    expect(document.querySelector('fieldset')!.outerHTML).toBe(nativeMarkup);
    expect(fetchSpy).not.toHaveBeenCalled(); expect(copy.writeText).not.toHaveBeenCalled();
  });

  it('does not restart a pending copy on language change and reports failure in the current language', async () => {
    form(); const copy = clipboard(); const mounted = panel();
    mounted.button('copy-markdown').click();
    await setLocalePreference('fr');
    expect(mounted.button('copy-markdown').textContent).toBe('Copie…');
    mounted.button('copy-json').click();
    expect(copy.writeText).toHaveBeenCalledTimes(1);
    copy.reject();
    await vi.waitFor(() => expect(mounted.container.textContent).toContain('La copie a échoué'));
    expect(mounted.button('copy-markdown').textContent).toBe('Copier le Markdown');
    expect(mounted.button('copy-json').disabled).toBe(false);
  });

  it('never uses a selection-changing clipboard fallback when the API is unavailable', async () => {
    form();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    const execCommand = vi.fn(); Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    const mounted = panel(); mounted.preview.focus(); mounted.preview.setSelectionRange(10, 24);
    mounted.button('copy-json').click();
    await vi.waitFor(() => expect(mounted.container.textContent).toContain('No selection fallback was used'));
    expect(execCommand).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(mounted.preview);
    expect([mounted.preview.selectionStart, mounted.preview.selectionEnd]).toEqual([10, 24]);
  });

  it('bounds clipboard waiting and ignores late success after timeout without changing selection', async () => {
    vi.useFakeTimers(); form(); const copy = clipboard();
    const execCommand = vi.fn(); Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    const mounted = panel(); mounted.preview.focus(); mounted.preview.setSelectionRange(5, 20);
    mounted.button('copy-json').click();
    await vi.advanceTimersByTimeAsync(FORM_DOCUMENTATION_COPY_TIMEOUT_MS + 1);
    expect(mounted.container.textContent).toContain('Copy failed or timed out');
    expect(mounted.button('copy-json').disabled).toBe(false);
    copy.complete(); await Promise.resolve(); await Promise.resolve();
    expect(mounted.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    expect(execCommand).not.toHaveBeenCalled();
    expect([mounted.preview.selectionStart, mounted.preview.selectionEnd]).toEqual([5, 20]);
  });
});

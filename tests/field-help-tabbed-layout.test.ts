// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { NetSuiteFieldKind } from '../src/core/netsuite/dom-fields';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import {
  detachAdvancedFieldHelpEnhancer,
  renderAdvancedFieldHelpPanel,
  renderAdvancedFieldHelpRedwoodPopup,
} from '../src/modules/advanced-field-help-panel/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
// Exercise the real renderer and existing operation boundaries, not a duplicate
// tab implementation or an invented native receiver. These fixtures do not
// establish browser geometry, installed-extension or authenticated write UAT.
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(async () => undefined), completeHighRiskAction: vi.fn(async () => undefined),
}));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));

const VIEW_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const EDIT_URL = VIEW_URL + '&e=T';
const HELP = 'Select the delivery contact.\nUse the person responsible for accepting this order.\nDo not enter an account number.';
type TabId = 'overview' | 'help' | 'value' | 'options' | 'actions' | 'code' | 'scripts' | 'audit';
const scopes = new Set<LifecycleScope>();
const fetchSpy = vi.fn();

function createScope(): LifecycleScope {
  const scope = new LifecycleScope(); scopes.add(scope); return scope;
}

function tab(root: ShadowRoot, id: TabId): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(`[data-testid="advanced-field-help-tab-${id}"]`);
  expect(node, `The production renderer should register the ${id} tab`).toBeTruthy();
  return node!;
}

function panel(root: ShadowRoot, id: TabId): HTMLElement {
  const node = root.querySelector<HTMLElement>(`[data-testid="advanced-field-help-panel-${id}"]`);
  expect(node, `The production renderer should register the ${id} panel`).toBeTruthy();
  return node!;
}

function selectedTab(root: ShadowRoot): HTMLElement | null {
  return root.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
}

function clickTab(root: ShadowRoot, id: TabId): void {
  tab(root, id).click();
  expect(selectedTab(root)).toBe(tab(root, id));
  expect(panel(root, id).hidden).toBe(false);
}

function visibleTabs(root: ShadowRoot): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('[role="tab"]')).filter((node) => !node.hidden);
}

function assertNoMutationOrUnsafeFetch(): void {
  expect(runRecordWriteOperation).not.toHaveBeenCalled();
  for (const [url, options] of fetchSpy.mock.calls as Array<[string, RequestInit]>) {
    expect(url).toMatch(/^https:\/\/1234567\.app\.netsuite\.com\/app\/common\/custom\//);
    expect(options).toMatchObject({ credentials: 'same-origin', redirect: 'error' });
    expect(options.method ?? 'GET').toBe('GET');
  }
}

function observeLayout() {
  // happy-dom cannot lay out or clamp text. Supply only browser measurements
  // and ResizeObserver deliveries; the production controller decides availability.
  const observers: Array<{ notify(): void; disconnect: ReturnType<typeof vi.fn> }> = [];
  vi.stubGlobal('ResizeObserver', class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
    constructor(private callback: ResizeObserverCallback) { observers.push(this); }
    notify() { this.callback([], this as unknown as ResizeObserver); }
  });
  return observers;
}

function mount(options: {
  id?: string;
  value?: string;
  kind?: NetSuiteFieldKind;
  help?: string;
  readOnly?: boolean;
  choices?: Array<{ value: string; text: string }>;
} = {}) {
  const id = options.id ?? 'custbody_delivery_note';
  const value = options.value ?? 'Contact the loading desk';
  const kind = options.kind ?? 'input';
  const readOnly = options.readOnly ?? true;
  const url = readOnly ? VIEW_URL : EDIT_URL;
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
  const form = document.createElement('form');
  const wrapper = document.createElement('div'); wrapper.className = 'uir-field-wrapper';
  const label = document.createElement('label'); label.id = `${id}_fs_lbl`; label.textContent = 'Delivery note';
  const native = document.createElement(kind === 'textarea' ? 'textarea' : ['select', 'multiselect'].includes(kind) ? 'select' : 'input');
  native.id = id; native.setAttribute('name', id);
  if (native instanceof HTMLSelectElement) {
    native.multiple = kind === 'multiselect';
    for (const choice of options.choices ?? []) {
      const option = document.createElement('option'); option.value = choice.value; option.textContent = choice.text;
      native.append(option);
    }
  }
  native.value = value;
  const marker = document.createElement('button'); marker.type = 'button'; marker.dataset.helpField = id; marker.textContent = 'Native field help';
  wrapper.append(label, native, marker); form.append(wrapper); document.body.append(form);
  const scope = createScope();
  const host = renderAdvancedFieldHelpRedwoodPopup(document, {
    id, label: 'Delivery note', fieldKind: kind, value,
    labelElement: label, valueElement: native, uiMode: 'classic',
  }, marker, { url, scope }, { helpText: options.help ?? HELP, title: 'Field Help' }, { readOnly });
  document.body.append(host);
  return { host, root: host.shadowRoot!, native, scope };
}

describe('Field Help approved tabbed layout: production renderer', () => {
  beforeEach(async () => {
    detachAdvancedFieldHelpEnhancer(); resetObserverBus(); disposeLocaleRuntime();
    document.documentElement.lang = 'en'; document.body.innerHTML = '';
    vi.mocked(runPageBridgeCommand).mockReset().mockResolvedValue({ ok: false, error: 'Unavailable fixture transport' });
    vi.mocked(runRecordWriteOperation).mockReset();
    fetchSpy.mockReset().mockRejectedValue(new Error('Unavailable fixture transport')); vi.stubGlobal('fetch', fetchSpy);
    await initializeLocale();
  });

  afterEach(async () => {
    for (const scope of scopes) await scope.dispose();
    scopes.clear(); detachAdvancedFieldHelpEnhancer(); resetObserverBus(); disposeLocaleRuntime();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('keeps identity and current value first, native help second, and technical metadata visible without an accordion', () => {
    const { root, native } = mount();
    const section = root.querySelector<HTMLElement>('.nsp-afh')!;
    const banner = root.querySelector<HTMLElement>('.nsp-afh__banner')!;
    const dock = root.querySelector<HTMLElement>('.nsp-afh__help-dock')!;
    const scroller = root.querySelector<HTMLElement>('.nsp-afh__body')!;
    expect(section.firstElementChild).toBe(banner);
    expect(banner.nextElementSibling).toBe(dock);
    expect(banner.textContent).toContain('Delivery note');
    expect(banner.textContent).toContain('custbody_delivery_note');
    expect(banner.textContent).toContain(native.value);
    expect(dock.textContent).toContain(HELP);
    expect(scroller.contains(banner)).toBe(false); expect(scroller.contains(dock)).toBe(false);
    expect(selectedTab(root)).toBe(tab(root, 'overview'));
    expect(panel(root, 'overview').querySelector('details')).toBeNull();
    expect(panel(root, 'overview').textContent).toContain('Unknown');
    expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBeNull();
    expect(runPageBridgeCommand).not.toHaveBeenCalled();
    assertNoMutationOrUnsafeFetch();
  });

  it('only offers meaningful tabs and never fabricates options from an unsupported select', () => {
    const short = mount({ id: 'memo', help: '' });
    expect(tab(short.root, 'help').hidden).toBe(true);
    expect(tab(short.root, 'value').hidden).toBe(true);
    const shortReader = short.root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-read-value"]')!;
    expect(shortReader.hidden).toBe(true); expect(shortReader.disabled).toBe(true);
    expect(tab(short.root, 'options').hidden).toBe(true);
    expect(tab(short.root, 'actions').hidden).toBe(true);
    expect(short.root.querySelector('.nsp-afh__help-dock')?.textContent).toContain('No native help text was captured');
    const unknownSelect = mount({ id: 'custbody_priority', kind: 'select', choices: [], value: '' });
    expect(tab(unknownSelect.root, 'options').hidden).toBe(false);
    clickTab(unknownSelect.root, 'options');
    expect(panel(unknownSelect.root, 'options').textContent).toContain('not exposed');
    expect(panel(unknownSelect.root, 'options').querySelectorAll('tbody tr')).toHaveLength(0);
    expect(runPageBridgeCommand).not.toHaveBeenCalled();
    assertNoMutationOrUnsafeFetch();
  });

  it('aligns the current Value label and value vertically centered in the chip', () => {
    const { root } = mount({ id: 'memo', value: 'Aligned summary value' });
    const valueRow = root.querySelector<HTMLElement>('.nsp-afh__current-value .nsp-afh__field-row');

    expect(valueRow).toBeTruthy();
    expect(getComputedStyle(valueRow!).alignItems).toBe('center');
    assertNoMutationOrUnsafeFetch();
  });

  it('supports roving keyboard focus over available tabs with complete tab/panel associations', () => {
    const { root } = mount({ kind: 'select', choices: [{ value: '4', text: 'On hold' }], value: '4' });
    const enabled = visibleTabs(root);
    expect(enabled).toEqual([tab(root, 'overview'), tab(root, 'help'), tab(root, 'options'), tab(root, 'code')]);
    for (const button of enabled) {
      const id = button.getAttribute('aria-controls');
      expect(id).toBeTruthy();
      const controlled = root.getElementById(id!);
      expect(controlled?.getAttribute('role')).toBe('tabpanel');
      expect(controlled?.getAttribute('aria-labelledby')).toBe(button.id);
    }
    const helpFocus = vi.spyOn(tab(root, 'help'), 'focus');
    tab(root, 'overview').focus();
    tab(root, 'overview').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(root.activeElement).toBe(tab(root, 'help'));
    expect(selectedTab(root)).toBe(tab(root, 'help'));
    expect(helpFocus).toHaveBeenCalledWith({ preventScroll: true });
    tab(root, 'help').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(root.activeElement).toBe(tab(root, 'code'));
    tab(root, 'code').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(root.activeElement).toBe(tab(root, 'overview'));
    tab(root, 'overview').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    expect(root.activeElement).toBe(tab(root, 'code'));
    tab(root, 'code').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    expect(root.activeElement).toBe(tab(root, 'overview'));
    expect(enabled.filter((node) => node.tabIndex === 0)).toEqual([tab(root, 'overview')]);
    expect(runPageBridgeCommand).not.toHaveBeenCalled();
    assertNoMutationOrUnsafeFetch();
  });

  it('restores separate tab scroll offsets while preserving native help and filtered option nodes through locale changes', async () => {
    const { root } = mount({ kind: 'select', choices: [
      { value: 'west', text: 'West' }, { value: 'east', text: 'East' },
    ], value: 'west' });
    const scroller = root.querySelector<HTMLElement>('.nsp-afh__body')!;
    const dock = root.querySelector<HTMLElement>('.nsp-afh__help-dock')!;
    scroller.scrollTop = 145;
    clickTab(root, 'help'); expect(scroller.scrollTop).toBe(0); scroller.scrollTop = 320;
    clickTab(root, 'options'); expect(scroller.scrollTop).toBe(0);
    const filter = root.querySelector<HTMLInputElement>('.nsp-afh__options-search')!;
    filter.value = 'east'; filter.dispatchEvent(new Event('input')); scroller.scrollTop = 90;
    clickTab(root, 'overview'); expect(scroller.scrollTop).toBe(145);
    clickTab(root, 'help'); expect(scroller.scrollTop).toBe(320);
    await setLocalePreference('fr');
    expect(selectedTab(root)).toBe(tab(root, 'help')); expect(scroller.scrollTop).toBe(320);
    expect(root.querySelector('.nsp-afh__help-dock')).toBe(dock);
    expect(dock.textContent).toContain(HELP);
    clickTab(root, 'options'); expect(scroller.scrollTop).toBe(90);
    expect(root.querySelector('.nsp-afh__options-search')).toBe(filter); expect(filter.value).toBe('east');
    expect(root.querySelector('.nsp-afh__options-count')?.textContent).toBe('1 sur 2');
    expect(panel(root, 'options').querySelectorAll('tbody tr')).toHaveLength(1);
    expect(document.documentElement.lang).toBe('en');
    assertNoMutationOrUnsafeFetch();
  });

  it('reads the full available long value lazily and copies the raw value rather than its preview', async () => {
    const value = '  First line\n' + 'Text <img src=x onerror=alert(1)> & Unicode é.\n'.repeat(300) + 'Final line  \n';
    const { root, native } = mount({ kind: 'textarea', value });
    const full = root.querySelector<HTMLElement>('.nsp-afh__full-value')!;
    expect(tab(root, 'value').hidden).toBe(false);
    expect(full.textContent).toBe('');
    expect(root.querySelector('.nsp-afh__banner')?.textContent).not.toContain('Final line');
    clickTab(root, 'value');
    expect(full.textContent).toBe(value);
    expect(full.querySelector('img')).toBeNull();
    expect(native.value).toBe(value);
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const copy = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-copy-value"]');
    expect(copy).toBeTruthy(); copy!.click();
    await vi.waitFor(() => expect(clipboard).toHaveBeenCalledExactlyOnceWith(value));
    await vi.waitFor(() => expect(copy!.getAttribute('aria-busy')).not.toBe('true'));
    expect(root.querySelector('.nsp-afh__status')?.textContent?.length).toBeLessThan(200);
    await setLocalePreference('fr');
    expect(full.textContent).toBe(value); expect(selectedTab(root)).toBe(tab(root, 'value'));
    assertNoMutationOrUnsafeFetch();
  });

  it('keeps complete native help literal and independent from definition lookup or tab changes', async () => {
    const help = 'Native help begins.\n' + 'Explain the required business information.\n'.repeat(30) + '<html><b>Last paragraph</b></html>';
    const { root } = mount({ help });
    const dock = root.querySelector<HTMLElement>('.nsp-afh__help-dock')!;
    expect(dock.textContent).toContain('Native help begins.');
    expect(dock.textContent).not.toContain('Last paragraph');
    clickTab(root, 'help');
    const nativeHelp = panel(root, 'help').querySelector<HTMLElement>('.nsp-afh__native-help')!;
    expect(nativeHelp.textContent).toBe(help); expect(nativeHelp.querySelector('b')).toBeNull();
    clickTab(root, 'overview'); await setLocalePreference('fr'); clickTab(root, 'help');
    expect(panel(root, 'help').querySelector('.nsp-afh__native-help')).toBe(nativeHelp);
    expect(nativeHelp.textContent).toBe(help);
    assertNoMutationOrUnsafeFetch();
  });

  it.each([
    ['three explicit lines in a short viewport', 'First line\nSecond line\nThird line'],
    ['a short wrapped value in a narrow viewport', 'Ordinary words that wrap within the available half-width summary column. '.repeat(2).slice(0, 130)],
  ])('offers full reading when CSS clips %s, despite staying below the text-length threshold', async (_case, value) => {
    const observers = observeLayout();
    const { root } = mount({ id: 'memo', kind: 'textarea', value });
    const preview = root.querySelector<HTMLElement>('.nsp-afh__current-value .nsp-afh__field-value')!;
    let renderedHeight = 60;
    Object.defineProperty(preview, 'clientWidth', { configurable: true, value: 100 });
    Object.defineProperty(preview, 'scrollWidth', { configurable: true, value: 100 });
    Object.defineProperty(preview, 'clientHeight', { configurable: true, get: () => 40 });
    Object.defineProperty(preview, 'scrollHeight', { configurable: true, get: () => renderedHeight });
    expect(value.length).toBeLessThanOrEqual(140); expect(value.split('\n').length).toBeLessThanOrEqual(3);
    expect(observers).toHaveLength(1); observers[0].notify();
    await vi.waitFor(() => expect(tab(root, 'value').hidden).toBe(false));
    const readValue = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-read-value"]')!;
    expect(readValue.hidden).toBe(false); expect(readValue.disabled).toBe(false);
    readValue.click();
    expect(selectedTab(root)).toBe(tab(root, 'value'));
    expect(root.activeElement).toBe(panel(root, 'value'));
    expect(root.querySelector('.nsp-afh__full-value')?.textContent).toBe(value);
    // Expanding the available space must not remove the active reading view.
    renderedHeight = 40; observers[0].notify();
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    expect(selectedTab(root)).toBe(tab(root, 'value')); expect(tab(root, 'value').hidden).toBe(false);
    clickTab(root, 'overview');
    await vi.waitFor(() => expect(tab(root, 'value').hidden).toBe(true));
    assertNoMutationOrUnsafeFetch();
  });

  it('restores focus from a disappearing overflow shortcut and stops dimension work on disposal', async () => {
    const observers = observeLayout();
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame');
    const { root, scope } = mount({ id: 'memo', kind: 'textarea', value: 'First line\nSecond line\nThird line' });
    const preview = root.querySelector<HTMLElement>('.nsp-afh__current-value .nsp-afh__field-value')!;
    let renderedHeight = 60;
    Object.defineProperty(preview, 'clientWidth', { configurable: true, value: 100 });
    Object.defineProperty(preview, 'scrollWidth', { configurable: true, value: 100 });
    Object.defineProperty(preview, 'clientHeight', { configurable: true, get: () => 40 });
    Object.defineProperty(preview, 'scrollHeight', { configurable: true, get: () => renderedHeight });
    observers[0].notify();
    const readValue = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-read-value"]')!;
    await vi.waitFor(() => expect(readValue.hidden).toBe(false));
    readValue.focus(); renderedHeight = 40; observers[0].notify();
    await vi.waitFor(() => expect(readValue.hidden).toBe(true));
    expect(root.activeElement).toBe(tab(root, 'overview'));
    // Schedule a later overflow observation, then abort before its animation frame.
    renderedHeight = 60; observers[0].notify();
    await scope.dispose();
    expect(observers[0].disconnect).toHaveBeenCalledOnce(); expect(cancelFrame).toHaveBeenCalled();
    const markup = root.innerHTML;
    observers[0].notify();
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    expect(root.innerHTML).toBe(markup); expect(tab(root, 'value').hidden).toBe(true);
    assertNoMutationOrUnsafeFetch();
  });

  it('hides a whitespace-only duplicate summary without losing raw text or hiding distinct list display text', async () => {
    const value = '  Alpha\nBeta  \nGamma\nDelta  ';
    const textField = mount({ id: 'memo', kind: 'textarea', value });
    const textRows = textField.root.querySelectorAll<HTMLElement>('.nsp-afh__current-value .nsp-afh__field-row');
    expect(textRows).toHaveLength(2); expect(textRows[1].hidden).toBe(true);
    clickTab(textField.root, 'value');
    expect(textField.root.querySelector('.nsp-afh__full-value')?.textContent).toBe(value);
    const selectField = mount({ id: 'custbody_priority', kind: 'select', value: '4', choices: [{ value: '4', text: 'On hold' }] });
    const selectRows = selectField.root.querySelectorAll<HTMLElement>('.nsp-afh__current-value .nsp-afh__field-row');
    expect(selectRows[1].hidden).toBe(false);
    expect(selectRows[0].querySelector('.nsp-afh__field-value')?.textContent).toBe('4');
    expect(selectRows[1].querySelector('.nsp-afh__field-value')?.textContent).toBe('On hold');
    await setLocalePreference('fr');
    expect(textRows[1].hidden).toBe(true); expect(selectRows[1].hidden).toBe(false);
    expect(textField.native.value).toBe(value); assertNoMutationOrUnsafeFetch();
  });

  it('does not offer a value reader just because the localized empty placeholder is clipped', async () => {
    const observers = observeLayout();
    const { root } = mount({ id: 'memo', kind: 'textarea', value: '' });
    const preview = root.querySelector<HTMLElement>('.nsp-afh__current-value .nsp-afh__field-value')!;
    Object.defineProperty(preview, 'clientWidth', { configurable: true, value: 10 });
    Object.defineProperty(preview, 'scrollWidth', { configurable: true, value: 40 });
    Object.defineProperty(preview, 'clientHeight', { configurable: true, value: 20 });
    Object.defineProperty(preview, 'scrollHeight', { configurable: true, value: 60 });
    observers[0].notify();
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    expect(tab(root, 'value').hidden).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-read-value"]')!.hidden).toBe(true);
    assertNoMutationOrUnsafeFetch();
  });

  it('preserves textarea whitespace, selection and a blurred draft across late capabilities, tab switches and translation', async () => {
    const initialValue = '  Initial note\nSecond line  \n';
    let resolveSnapshot!: (value: Awaited<ReturnType<typeof runPageBridgeCommand>>) => void;
    vi.mocked(runPageBridgeCommand).mockReturnValue(new Promise((resolve) => { resolveSnapshot = resolve; }));
    const { root, native } = mount({ id: 'memo', kind: 'textarea', value: initialValue, readOnly: false });
    expect(runPageBridgeCommand).toHaveBeenCalledExactlyOnceWith('fieldHelpSnapshot', { fieldId: 'memo' }, 4500);
    expect(tab(root, 'actions').hidden).toBe(false);
    clickTab(root, 'actions');
    const editor = root.querySelector<HTMLTextAreaElement>('[data-testid="advanced-field-help-live-value"]')!;
    expect(editor.tagName).toBe('TEXTAREA'); expect(editor.value).toBe(initialValue);
    const draft = '  Unsent note\nKeep these newlines and trailing spaces  \n';
    editor.value = draft; editor.dispatchEvent(new Event('input')); editor.focus(); editor.setSelectionRange(3, 8);
    clickTab(root, 'help'); tab(root, 'help').focus();
    resolveSnapshot({ ok: true, data: {
      fieldId: 'memo', canSetValue: true, canSetMandatory: true, canSetDisabled: true,
      options: [], text: 'Native snapshot value', value: 'Native snapshot value',
    } });
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!.disabled).toBe(false));
    await setLocalePreference('fr');
    clickTab(root, 'actions');
    expect(root.querySelector('[data-testid="advanced-field-help-live-value"]')).toBe(editor);
    expect(editor.value).toBe(draft); expect(editor.selectionStart).toBe(3); expect(editor.selectionEnd).toBe(8);
    expect(native.value).toBe(initialValue);
    expect(runPageBridgeCommand).toHaveBeenCalledTimes(1);
    assertNoMutationOrUnsafeFetch();
  });

  it('keeps the actual read-only field index free of action tabs and page transports', () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(VIEW_URL);
    document.body.innerHTML = '<form><div class="uir-field-wrapper"><span class="uir-label" id="memo_fs_lbl">Memo</span><span id="memo_val">Visible read-only note</span></div></form>';
    const container = document.createElement('div'); document.body.append(container);
    renderAdvancedFieldHelpPanel(container, { scope: createScope(), url: VIEW_URL, uiAdapter: resolveNetSuiteUiAdapter(document) });
    container.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-inspect"][data-field-id="memo"]')!.click();
    const host = container.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]')!;
    const root = host.shadowRoot!;
    expect(tab(root, 'actions').hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('.nsp-afh__editor')?.hidden).toBe(true);
    expect(visibleTabs(root)).not.toContain(tab(root, 'actions'));
    for (const control of panel(root, 'actions').querySelectorAll<HTMLButtonElement>('button')) {
      expect(control.disabled).toBe(true); control.dispatchEvent(new MouseEvent('click'));
    }
    expect(runPageBridgeCommand).not.toHaveBeenCalled();
    assertNoMutationOrUnsafeFetch();
  });

  it('retains explicit customization lookup after moving metadata to Overview', async () => {
    fetchSpy.mockReset().mockResolvedValueOnce(new Response(
      '<table><tr><td><a href="/app/common/custom/bodycustfield.nl?id=12">Delivery note</a></td><td>custbody_delivery_note</td></tr></table>',
      { headers: { 'content-type': 'text/html' } },
    )).mockResolvedValueOnce(new Response('<record/>', { headers: { 'content-type': 'text/xml' } }));
    const { root } = mount({ id: 'custbody_delivery_note' });
    await vi.waitFor(() => expect(root.querySelector('[data-testid="advanced-field-help-customization-link"]')).toBeTruthy());
    clickTab(root, 'help'); clickTab(root, 'overview'); await setLocalePreference('fr');
    const lookup = panel(root, 'overview').querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-customization-load"]')!;
    expect(lookup).toBeTruthy();
    expect(lookup.textContent).toContain('Actualiser');
    const link = panel(root, 'overview').querySelector<HTMLAnchorElement>('[data-testid="advanced-field-help-customization-link"]')!;
    expect(link.href).toBe('https://1234567.app.netsuite.com/app/common/custom/bodycustfield.nl?id=12');
    expect(link.target).toBe('_blank'); expect(link.rel).toContain('noopener');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(root.textContent).not.toContain('Store Value: true');
    expect(runPageBridgeCommand).not.toHaveBeenCalled(); expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it('makes disposed tab controls and pending capability callbacks inert without leaking locale or observer work', async () => {
    let resolveSnapshot!: (value: Awaited<ReturnType<typeof runPageBridgeCommand>>) => void;
    vi.mocked(runPageBridgeCommand).mockReturnValue(new Promise((resolve) => { resolveSnapshot = resolve; }));
    const { root, host, scope } = mount({ id: 'memo', readOnly: false, value: 'Available text '.repeat(30) });
    const help = tab(root, 'help'); const value = tab(root, 'value');
    const scroller = root.querySelector<HTMLElement>('.nsp-afh__body')!; scroller.scrollTop = 70;
    await scope.dispose();
    const markup = root.innerHTML;
    help.dispatchEvent(new MouseEvent('click'));
    value.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    resolveSnapshot({ ok: true, data: { fieldId: 'memo', canSetValue: true, options: [], text: 'Late', value: 'Late' } });
    await Promise.resolve(); await Promise.resolve(); await setLocalePreference('fr');
    expect(root.innerHTML).toBe(markup); expect(host.lang).toBe('en'); expect(scroller.scrollTop).toBe(70);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    assertNoMutationOrUnsafeFetch();
  });

  it('provides distinct copy buttons for Value and Text in the condensed header', async () => {
    const { root } = mount({
      id: 'custbody_priority',
      kind: 'select',
      value: '4',
      choices: [{ value: '4', text: 'On hold' }],
    });

    const copyValue = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-copy-value"]');
    const copyText = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-copy-text"]');

    expect(copyValue).toBeTruthy();
    expect(copyText).toBeTruthy();

    const writeSpy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    copyValue!.click();
    await vi.waitFor(() => expect(writeSpy).toHaveBeenCalledWith('4'));

    writeSpy.mockClear();
    copyText!.click();
    await vi.waitFor(() => expect(writeSpy).toHaveBeenCalledWith('On hold'));

    // Check uniform badge tags
    const idTag = root.querySelector('.nsp-afh__id-tag');
    const valTag = root.querySelector('.nsp-afh__val-tag');
    const txtTag = root.querySelector('.nsp-afh__txt-tag');
    expect(idTag).toBeTruthy();
    expect(valTag).toBeTruthy();
    expect(txtTag).toBeTruthy();
    expect(valTag?.classList.contains('nsp-afh__badge-tag')).toBe(true);
    expect(txtTag?.classList.contains('nsp-afh__badge-tag')).toBe(true);

    // Check localized titles
    await setLocalePreference('fr');
    expect(copyText!.title).toBe('Copier le texte');
    expect(copyValue!.title).toBe('Copier la valeur');

    assertNoMutationOrUnsafeFetch();
  });

  it('allows pasting into the editor in edit mode when capability is resolved', async () => {
    let resolveSnapshot!: (value: Awaited<ReturnType<typeof runPageBridgeCommand>>) => void;
    vi.mocked(runPageBridgeCommand).mockReturnValue(new Promise((resolve) => { resolveSnapshot = resolve; }));

    const { root } = mount({ id: 'memo', kind: 'textarea', value: 'Initial text', readOnly: false });
    clickTab(root, 'actions');

    const pasteBtn = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-paste"]')!;
    const input = root.querySelector<HTMLTextAreaElement>('[data-testid="advanced-field-help-live-value"]')!;
    const applyBtn = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-live-set"]')!;

    expect(pasteBtn).toBeTruthy();
    expect(pasteBtn.disabled).toBe(true);

    resolveSnapshot({
      ok: true,
      data: {
        fieldId: 'memo',
        canSetValue: true,
        canSetMandatory: true,
        canSetDisabled: true,
        options: [],
        text: 'Initial text',
        value: 'Initial text',
      },
    });

    await vi.waitFor(() => expect(pasteBtn.disabled).toBe(false));

    vi.spyOn(navigator.clipboard, 'readText').mockResolvedValue('Pasted value from clipboard');

    pasteBtn.click();
    await vi.waitFor(() => expect(input.value).toBe('Pasted value from clipboard'));
    expect(applyBtn.disabled).toBe(false);

    assertNoMutationOrUnsafeFetch();
  });
});

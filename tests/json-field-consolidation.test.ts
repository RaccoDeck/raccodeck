// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { collectJsonFieldInspection, JSON_FIELD_CANDIDATE_LIMIT, renderJsonFieldInspectorPanel, writeJsonFieldClipboardText } from '../src/modules/json-field-inspector/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }), setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));

const PAGE = 'https://1234567.app.netsuite.com/app/common/custom/custrecordentry.nl?id=42&rectype=2';
const NEXT = 'https://1234567.app.netsuite.com/next/customer/42';
const scopes: LifecycleScope[] = [];

function setUrl(url: string): void { (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url); }
function nativeFields(doc = document): void {
  doc.body.innerHTML = '<textarea id="payload_a">{"value":"first","password":"sensitive-marker"}</textarea><textarea id="payload_b">[1,2,3]</textarea><textarea id="not_json">ordinary text</textarea>';
}
function mount(url = PAGE, adapter = resolveNetSuiteUiAdapter(document)) {
  const scope = new LifecycleScope(); scopes.push(scope);
  const panel = document.createElement('div'); document.body.append(panel);
  const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
  const context = { url, scope, uiAdapter: adapter };
  renderJsonFieldInspectorPanel(panel, context, helpers);
  return { panel, scope, context, helpers };
}
function button(panel: HTMLElement, id: string): HTMLButtonElement { return panel.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!; }
function clipboard(writeText: (value: string) => Promise<void> = vi.fn(async (_value: string): Promise<void> => undefined)) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } }); return writeText;
}

describe('JSON Field Inspector consolidation', () => {
  beforeEach(async () => {
    setUrl(PAGE); resetObserverBus(); disposeLocaleRuntime(); document.documentElement.innerHTML = '<head></head><body></body>';
    nativeFields(); await initializeLocale();
  });
  afterEach(async () => {
    for (const scope of scopes.splice(0)) await scope.dispose();
    resetObserverBus(); disposeLocaleRuntime(); vi.useRealTimers(); vi.restoreAllMocks();
    delete (navigator as unknown as { clipboard?: Clipboard }).clipboard;
    delete (document as unknown as { execCommand?: unknown }).execCommand;
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('uses shared SVG and Redwood controls without native DOM writes or external reads', () => {
    const source = document.querySelector('#payload_a')!.outerHTML;
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected fetch'));
    const { panel } = mount();
    expect(panel.querySelector('.nsp-rds-scope')).toBeTruthy();
    expect(button(panel, 'json-field-refresh').querySelector('svg')).toBeTruthy();
    expect(panel.querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
    expect(document.querySelector('#payload_a')!.outerHTML).toBe(source);
    expect(panel.textContent).toContain('[redacted]');
    expect(panel.textContent).not.toContain('sensitive-marker');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('publishes the unsupported warning to the containing workbench as well as the panel', () => {
    document.title = 'Notice';
    const { panel, helpers } = mount();
    expect(helpers.setStatus).toHaveBeenLastCalledWith({
      text: panel.querySelector('[role="status"]')?.textContent,
      tone: 'warning',
    });
    expect(button(panel, 'json-field-copy-report').disabled).toBe(true);
  });

  it('excludes RaccoDeck-owned candidates before native budgets and report counters', () => {
    const sibling = document.createElement('section'); sibling.dataset.nspInjected = 'another-inspector';
    for (let index = 0; index <= JSON_FIELD_CANDIDATE_LIMIT; index += 1) {
      const candidate = document.createElement('pre'); candidate.textContent = '{"extensionOnly":true}'; sibling.append(candidate);
    }
    document.body.prepend(sibling);
    const snapshot = collectJsonFieldInspection(document, PAGE, PAGE);
    expect(snapshot.candidates.map((candidate) => candidate.fieldId)).toEqual(['payload_a', 'payload_b']);
    expect(snapshot.report).toMatchObject({ candidateElementsExamined: 3, candidateElementsTotal: 3, hiddenOrOwnedExcluded: 0, truncated: false });
  });

  it('keeps native JSON copyable when another owned inspection surface mounts and unmounts', async () => {
    const write = clipboard(); const { panel } = mount();
    const wrapper = document.createElement('div');
    const sibling = document.createElement('section'); sibling.dataset.nspInjected = 'form-field-documentation-generator';
    const siblingPreview = document.createElement('pre'); siblingPreview.textContent = '{"extensionOnly":true}';
    sibling.append(siblingPreview); wrapper.append(sibling);
    const beforeMount = getObserverBusDiagnostics().deliveryBatches;
    document.body.append(wrapper);
    await vi.waitFor(() => expect(getObserverBusDiagnostics().deliveryBatches).toBeGreaterThan(beforeMount));
    expect(button(panel, 'json-field-copy-report').disabled).toBe(false);
    button(panel, 'json-field-copy-report').click();
    await vi.waitFor(() => expect(panel.querySelector('[role="status"]')?.textContent).toContain('copied'));
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalledWith(expect.stringContaining('extensionOnly'));
    const beforeRemoval = getObserverBusDiagnostics().deliveryBatches;
    wrapper.remove();
    await vi.waitFor(() => expect(getObserverBusDiagnostics().deliveryBatches).toBeGreaterThan(beforeRemoval));
    expect(button(panel, 'json-field-copy-report').disabled).toBe(false);
    button(panel, 'json-field-copy-report').click();
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
  });

  it('preserves selected field, preview identity, scroll and focus across EN/FR without recapturing', async () => {
    const { panel } = mount();
    panel.querySelector<HTMLButtonElement>('[data-field-id="payload_b"]')!.click();
    const preview = panel.querySelector<HTMLPreElement>('pre')!;
    preview.scrollTop = 24; preview.focus();
    const before = preview.textContent;
    document.querySelector<HTMLTextAreaElement>('#payload_b')!.value = '[4,5,6]';
    await setLocalePreference('fr');
    expect(panel.querySelector('pre')).toBe(preview);
    expect(preview.textContent).toBe(before);
    expect(preview.scrollTop).toBe(24);
    expect(document.activeElement).toBe(preview);
    expect(panel.querySelector('[data-field-id="payload_b"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(button(panel, 'json-field-refresh').textContent).toBe('Actualiser le JSON visible');
    expect(preview.getAttribute('aria-label')).toBe('Aperçu du JSON formaté');
    expect(panel.querySelector('[data-nsp-json-field-inspector]')?.getAttribute('lang')).toBe('fr');
    await setLocalePreference('en');
    expect(document.activeElement).toBe(preview);
  });

  it.each(['new-node', 'new-valid-json'] as const)('invalidates the complete report when %s appears before a copy', (variant) => {
    const write = clipboard(); const { panel } = mount();
    if (variant === 'new-node') {
      const added = document.createElement('textarea'); added.id = 'new_payload'; added.value = '{"new":true}'; document.body.append(added);
    } else document.querySelector<HTMLTextAreaElement>('#not_json')!.value = '{"new":true}';
    button(panel, 'json-field-copy-report').click();
    expect(write).not.toHaveBeenCalled();
    expect(panel.querySelector('[role="status"]')?.textContent).toContain('changed');
    expect(button(panel, 'json-field-copy-report').disabled).toBe(true);
    expect(button(panel, 'json-field-refresh').disabled).toBe(false);
  });

  it('marks source changes visibly and restores the selected field only after explicit Refresh', async () => {
    const { panel } = mount();
    panel.querySelector<HTMLButtonElement>('[data-field-id="payload_b"]')!.click();
    const source = document.querySelector<HTMLTextAreaElement>('#payload_b')!;
    source.value = '[9,8,7]'; source.dispatchEvent(new Event('input', { bubbles: true }));
    expect(panel.querySelector('[role="status"]')?.textContent).toContain('changed');
    expect(panel.querySelector('pre')?.textContent).not.toContain('9');
    button(panel, 'json-field-refresh').click();
    await vi.waitFor(() => expect(panel.querySelector('pre')?.textContent).toContain('9'));
    expect(panel.querySelector('[data-field-id="payload_b"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(button(panel, 'json-field-copy-report').disabled).toBe(false);
  });

  it('makes removed selection controls inert after Refresh and only copies the new snapshot', async () => {
    const write = clipboard(); const { panel } = mount();
    const oldSelection = panel.querySelector<HTMLButtonElement>('[data-field-id="payload_b"]')!;
    oldSelection.click();
    const source = document.querySelector<HTMLTextAreaElement>('#payload_b')!;
    source.value = '[9,8,7]'; source.dispatchEvent(new Event('input', { bubbles: true }));
    button(panel, 'json-field-refresh').click();
    await vi.waitFor(() => expect(panel.querySelector('pre')?.textContent).toContain('9'));
    expect(oldSelection.isConnected).toBe(false);
    oldSelection.dispatchEvent(new MouseEvent('click'));
    expect(panel.querySelector('pre')?.textContent).toBe(JSON.stringify([9, 8, 7], null, 2));
    panel.querySelector<HTMLButtonElement>('[data-json-field-copy]')!.click();
    await vi.waitFor(() => expect(write).toHaveBeenCalledWith(JSON.stringify([9, 8, 7], null, 2)));
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('rejects copy from a replaced source even when its ID and JSON content are identical', () => {
    const write = clipboard(); const { panel } = mount();
    const source = document.querySelector('#payload_a')!; source.replaceWith(source.cloneNode(true));
    panel.querySelector<HTMLButtonElement>('[data-json-field-copy]')!.click();
    expect(write).not.toHaveBeenCalled();
    expect(panel.querySelector('[role="status"]')?.textContent).toContain('changed');
  });

  it('suppresses success when the source changes while the clipboard is pending', async () => {
    let resolveWrite!: () => void;
    clipboard(vi.fn(() => new Promise<void>((resolve) => { resolveWrite = resolve; })));
    const { panel, helpers } = mount();
    button(panel, 'json-field-copy-report').click();
    document.querySelector<HTMLTextAreaElement>('#payload_b')!.value = '[99]';
    resolveWrite();
    await vi.waitFor(() => expect(panel.querySelector('[role="status"]')?.textContent).toContain('changed'));
    expect(helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
  });

  it('keeps a latched source invalidation after a change and revert during a pending copy', async () => {
    let resolveWrite!: () => void;
    const write = clipboard(vi.fn(() => new Promise<void>((resolve) => { resolveWrite = resolve; })));
    const { panel, helpers } = mount();
    button(panel, 'json-field-copy-report').click();
    const source = document.querySelector<HTMLTextAreaElement>('#payload_b')!;
    source.value = '[99]'; source.dispatchEvent(new Event('input', { bubbles: true }));
    source.value = '[1,2,3]'; source.dispatchEvent(new Event('input', { bubbles: true }));
    resolveWrite();
    await vi.waitFor(() => expect(button(panel, 'json-field-refresh').disabled).toBe(false));
    expect(panel.querySelector('[role="status"]')?.textContent).toContain('changed');
    expect(button(panel, 'json-field-copy-report').disabled).toBe(true);
    expect(helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    button(panel, 'json-field-copy-report').dispatchEvent(new MouseEvent('click'));
    expect(write).toHaveBeenCalledTimes(1);
    button(panel, 'json-field-refresh').click();
    await vi.waitFor(() => expect(button(panel, 'json-field-copy-report').disabled).toBe(false));
  });

  it('rejects eventless host navigation before copy and suppresses late clipboard success', async () => {
    let resolveWrite!: () => void;
    const write = clipboard(vi.fn(() => new Promise<void>((resolve) => { resolveWrite = resolve; })));
    const { panel, helpers } = mount();
    button(panel, 'json-field-copy-report').click();
    setUrl(PAGE.replace('id=42', 'id=43')); resolveWrite();
    await vi.waitFor(() => expect(panel.querySelector('[role="status"]')?.textContent).toContain('target changed'));
    expect(helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ text: expect.stringContaining('target changed'), tone: 'warning' }));
    expect(button(panel, 'json-field-refresh').disabled).toBe(true);
    button(panel, 'json-field-copy-report').dispatchEvent(new MouseEvent('click'));
    expect(write).toHaveBeenCalledTimes(1);
    expect(helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
  });

  it('keeps old iframe reports inert after the iframe is replaced', async () => {
    setUrl(NEXT); document.body.dataset.pageTheme = 'next'; document.body.innerHTML = '';
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; frame.src = PAGE; document.body.append(frame); nativeFields(frame.contentDocument!);
    const write = clipboard(); const { panel } = mount(NEXT);
    expect(panel.textContent).toContain('payload_a');
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; replacement.src = PAGE; frame.replaceWith(replacement);
    button(panel, 'json-field-copy-report').dispatchEvent(new MouseEvent('click'));
    expect(write).not.toHaveBeenCalled();
    expect(panel.querySelector('[role="status"]')?.textContent).toContain('target changed');
  });

  it('rejects eventless content URL changes even while the host, iframe and fields stay connected', () => {
    setUrl(NEXT); document.body.dataset.pageTheme = 'next'; document.body.innerHTML = '';
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; frame.src = PAGE; document.body.append(frame); nativeFields(frame.contentDocument!);
    const write = clipboard(); const { panel } = mount(NEXT);
    const captured = frame.contentDocument!.querySelector('#payload_a')!;
    frame.setAttribute('src', PAGE.replace('id=42', 'id=43'));
    expect(captured.isConnected).toBe(true);
    button(panel, 'json-field-copy-report').dispatchEvent(new MouseEvent('click'));
    expect(write).not.toHaveBeenCalled();
    expect(panel.querySelector('[role="status"]')?.textContent).toContain('target changed');
  });

  it('disposes a same-container rerender and refuses every old action', async () => {
    const write = clipboard(); const { panel, context } = mount();
    const oldRoot = panel.firstElementChild!;
    const oldCopy = button(panel, 'json-field-copy-report');
    renderJsonFieldInspectorPanel(panel, context);
    expect(oldRoot.isConnected).toBe(false);
    oldCopy.dispatchEvent(new MouseEvent('click'));
    expect(write).not.toHaveBeenCalled();
    button(panel, 'json-field-copy-report').click();
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  });

  it('becomes inert after external panel removal even without parent-scope disposal', async () => {
    const write = clipboard(); const { panel } = mount();
    const oldCopy = button(panel, 'json-field-copy-report');
    panel.remove(); oldCopy.dispatchEvent(new MouseEvent('click'));
    expect(write).not.toHaveBeenCalled();
    await setLocalePreference('fr');
    expect(panel.querySelector('[data-nsp-json-field-inspector]')).toBeNull();
    await vi.waitFor(() => expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0));
  });

  it('cleans scopes and ignores a pending clipboard after disposal without native focus fallback', async () => {
    let resolveWrite!: () => void;
    clipboard(vi.fn(() => new Promise<void>((resolve) => { resolveWrite = resolve; })));
    const execCommand = vi.fn(); Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    const { panel, scope, helpers } = mount();
    button(panel, 'json-field-copy-report').click();
    await scope.dispose(); resolveWrite(); await Promise.resolve();
    expect(panel.querySelector('[data-nsp-json-field-inspector]')).toBeNull();
    expect(helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    expect(execCommand).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0));
  });

  it('rejects missing clipboard support and pre-abort without an execCommand fallback', async () => {
    const execCommand = vi.fn(); Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    await expect(writeJsonFieldClipboardText('{}', document)).rejects.toThrow('unavailable');
    const write = clipboard(); const controller = new AbortController(); controller.abort();
    await expect(writeJsonFieldClipboardText('{}', document, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(write).not.toHaveBeenCalled(); expect(execCommand).not.toHaveBeenCalled();
  });
});

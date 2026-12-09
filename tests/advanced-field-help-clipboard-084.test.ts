// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { collectNetSuiteFields } from '../src/core/netsuite/dom-fields';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { beginHighRiskAction } from '../src/core/storage/write-power-mode';
import { detachAdvancedFieldHelpEnhancer, loadCustomFieldRelations, renderAdvancedFieldHelpRedwoodPopup } from '../src/modules/advanced-field-help-panel/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({ readUiLanguagePreference: async () => ({ preference: 'auto' }), setUiLanguagePreference: async () => undefined, subscribeToUiLanguagePreference: () => () => undefined }));
// Read-only production snapshot boundary; never dispatch Set, Apply or a native operation.
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: vi.fn(), completeHighRiskAction: vi.fn() }));

const VIEW_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
type Path = 'live' | 'view-edit';
let scope: LifecycleScope;
let hostClipboard: PropertyDescriptor | undefined;
let hostRead: ReturnType<typeof vi.fn>;

async function mount(path: Path, readText: (() => Promise<string>) | undefined) {
  const url = VIEW_URL + (path === 'live' ? '&e=T' : '');
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
  document.body.innerHTML = '<div class="uir-field-wrapper"><label id="memo_fs_lbl" for="memo">Memo</label><input id="memo" value="before"><button data-help-field="memo">Help</button></div>';
  const frame = document.createElement('iframe'); document.body.append(frame);
  const ownerDocument = frame.contentDocument!;
  const ownerWindow = ownerDocument.defaultView!;
  // Happy DOM omits this native relationship; supply the browser edge before
  // the real renderer captures its owner/frame lifetime.
  Object.defineProperty(ownerWindow, 'frameElement', { configurable: true, value: frame });
  Object.defineProperty(ownerWindow.navigator, 'clipboard', { configurable: true, value: readText ? { readText } : undefined });
  const field = collectNetSuiteFields(document).find(candidate => candidate.id === 'memo')!;
  const host = renderAdvancedFieldHelpRedwoodPopup(ownerDocument, field, document.querySelector<HTMLElement>('[data-help-field]')!, { url, scope, uiAdapter: resolveNetSuiteUiAdapter(document) });
  ownerDocument.body.append(host);
  const root = host.shadowRoot!;
  const button = root.querySelector<HTMLButtonElement>(`[data-testid="advanced-field-help-${path}-paste"]`)!;
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-testid="advanced-field-help-${path === 'live' ? 'live-value' : 'view-edit-input'}"]`)!;
  const status = root.querySelector<HTMLElement>('.nsp-afh__status')!;
  return { frame, ownerDocument, ownerWindow, root, button, input, status, host };
}

function heldRead() {
  let release!: (value: string) => void;
  const read = vi.fn(() => new Promise<string>(resolve => { release = resolve; }));
  return { read, release: (value: string) => release(value) };
}

describe.each(['live', 'view-edit'] as const)('Field Help owner clipboard (%s)', path => {
  beforeEach(async () => {
    scope = new LifecycleScope();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Synthetic external reads unavailable')));
    vi.mocked(runPageBridgeCommand).mockReset().mockResolvedValue({ ok: true, data: { fieldId: 'memo', options: [], value: 'before', text: 'before', canSetValue: true, canSetMandatory: true, canSetDisabled: true } });
    vi.mocked(runRecordWriteOperation).mockReset(); vi.mocked(beginHighRiskAction).mockReset();
    hostClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    hostRead = vi.fn().mockRejectedValue(new Error('Host clipboard must never be read'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: hostRead } });
    await initializeLocale();
  });
  afterEach(async () => {
    try {
      expect(hostRead).not.toHaveBeenCalled();
      expect(runRecordWriteOperation).not.toHaveBeenCalled(); expect(beginHighRiskAction).not.toHaveBeenCalled();
    } finally {
      await scope.dispose(); detachAdvancedFieldHelpEnhancer(); disposeLocaleRuntime();
      if (hostClipboard) Object.defineProperty(navigator, 'clipboard', hostClipboard); else Reflect.deleteProperty(navigator, 'clipboard');
      vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren();
    }
  });

  it('reads only the input owner, serializes a held/double click and preserves busy through locale refresh', async () => {
    const held = heldRead(); const fixture = await mount(path, held.read);
    const focus = vi.spyOn(fixture.input, 'focus');
    fixture.button.click(); fixture.button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(held.read).toHaveBeenCalledOnce(); expect(fixture.input.value).toBe('before');
    expect(fixture.button.disabled).toBe(true); expect(fixture.button.getAttribute('aria-busy')).toBe('true');
    expect(fixture.status.textContent).toContain('Reading clipboard');
    await setLocalePreference('fr'); expect(fixture.button.disabled).toBe(true);
    held.release('Owner text'); await vi.waitFor(() => expect(fixture.input.value).toBe('Owner text'));
    expect(focus).toHaveBeenCalledOnce(); expect(fixture.button.disabled).toBe(false);
    expect(fixture.button.hasAttribute('aria-busy')).toBe(false);
  });

  it.each(['denied', 'absent'] as const)('reports %s without modifying the editor', async reason => {
    const fixture = await mount(path, reason === 'absent' ? undefined : vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')));
    const focus = vi.spyOn(fixture.input, 'focus'); fixture.button.click();
    await vi.waitFor(() => expect(fixture.status.classList.contains('is-error')).toBe(true));
    expect(fixture.status.textContent).toContain(reason === 'absent' ? 'unavailable' : 'denied');
    expect(fixture.input.value).toBe('before'); expect(focus).not.toHaveBeenCalled();
    expect(fixture.button.disabled).toBe(false); expect(fixture.button.hasAttribute('aria-busy')).toBe(false);
  });

  it('bounds the owner wait at 2500ms and ignores its late resolve', async () => {
    const held = heldRead(); const fixture = await mount(path, held.read);
    let timeout!: () => void;
    const timerOwner: Window = fixture.ownerWindow;
    const originalSetTimeout = timerOwner.setTimeout.bind(timerOwner);
    const timers = vi.spyOn(timerOwner, 'setTimeout').mockImplementation((callback, delay, ...args) => {
      if (delay === 2500 && typeof callback === 'function') timeout = callback as () => void;
      return originalSetTimeout(callback, delay, ...args);
    });
    const clear = vi.spyOn(fixture.ownerWindow, 'clearTimeout'); const focus = vi.spyOn(fixture.input, 'focus');
    fixture.button.click(); expect(timeout).toBeTypeOf('function'); timeout();
    await vi.waitFor(() => expect(fixture.status.textContent).toContain('timed out'));
    const terminalStatus = fixture.status.textContent;
    held.release('Too late'); await Promise.resolve(); await Promise.resolve();
    expect(fixture.input.value).toBe('before'); expect(focus).not.toHaveBeenCalled(); expect(fixture.status.textContent).toBe(terminalStatus);
    expect(fixture.button.disabled).toBe(false); expect(fixture.button.hasAttribute('aria-busy')).toBe(false);
    expect(timers).toHaveBeenCalledWith(expect.any(Function), 2500); expect(clear).toHaveBeenCalled();
  });

  it.each(['input', 'dispose', 'frame', 'popup', 'native-control', 'owner-document'] as const)('ignores a held result after %s changes', async reason => {
    const held = heldRead(); const fixture = await mount(path, held.read); const focus = vi.spyOn(fixture.input, 'focus');
    fixture.button.click();
    if (reason === 'input') { fixture.input.value = 'Newer'; fixture.input.dispatchEvent(new Event('input', { bubbles: true })); }
    if (reason === 'dispose') await scope.dispose();
    if (reason === 'frame') fixture.frame.remove();
    if (reason === 'popup') fixture.host.replaceWith(fixture.host.cloneNode(true));
    if (reason === 'native-control') document.querySelector('#memo')!.replaceWith(document.querySelector('#memo')!.cloneNode(true));
    if (reason === 'owner-document') {
      const replacementFrame = document.createElement('iframe'); document.body.append(replacementFrame);
      const replacementDocument = replacementFrame.contentDocument!;
      const replacementWindow = replacementDocument.defaultView!;
      Object.defineProperty(replacementWindow, 'frameElement', { configurable: true, value: fixture.frame });
      Object.defineProperty(fixture.frame, 'contentDocument', { configurable: true, value: replacementDocument });
      Object.defineProperty(fixture.frame, 'contentWindow', { configurable: true, value: replacementWindow });
      Object.defineProperty(fixture.ownerWindow, 'frameElement', { configurable: true, value: null });
      replacementFrame.remove();
    }
    held.release('Stale clipboard'); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(fixture.input.value).toBe(reason === 'input' ? 'Newer' : 'before'); expect(focus).not.toHaveBeenCalled();
    if (reason === 'dispose' || reason === 'native-control' || reason === 'owner-document') expect(fixture.button.disabled).toBe(true);
  });

  it.each(['replace', 'value', 'extra-input'] as const)('rechecks the editor after its input listener %s before focus', async reason => {
    const fixture = await mount(path, vi.fn().mockResolvedValue('Clipboard text')); const focus = vi.spyOn(fixture.input, 'focus');
    const listener = () => {
      fixture.input.removeEventListener('input', listener);
      if (reason === 'replace') fixture.input.replaceWith(fixture.input.cloneNode(true));
      if (reason === 'value') fixture.input.value = 'Listener text';
      if (reason === 'extra-input') fixture.input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    fixture.input.addEventListener('input', listener);
    fixture.button.click(); await vi.waitFor(() => expect(fixture.button.hasAttribute('aria-busy')).toBe(false));
    expect(focus).not.toHaveBeenCalled();
    expect(fixture.input.value).toBe(reason === 'value' ? 'Listener text' : 'Clipboard text');
  });

  it('clears both owners when a held host fetch and child read share the same timer ID', async () => {
    const held = heldRead(); const fixture = await mount(path, held.read);
    const collisionId = 701;
    const hostTimerOwner: Window = window;
    const childTimerOwner: Window = fixture.ownerWindow;
    const nativeHostTimeout = hostTimerOwner.setTimeout.bind(hostTimerOwner);
    const nativeChildTimeout = childTimerOwner.setTimeout.bind(childTimerOwner);
    vi.spyOn(hostTimerOwner, 'setTimeout').mockImplementation((callback, delay, ...args) => delay === 12000 ? collisionId : nativeHostTimeout(callback, delay, ...args));
    vi.spyOn(childTimerOwner, 'setTimeout').mockImplementation((callback, delay, ...args) => delay === 2500 ? collisionId : nativeChildTimeout(callback, delay, ...args));
    const hostClear = vi.spyOn(window, 'clearTimeout'); const childClear = vi.spyOn(fixture.ownerWindow, 'clearTimeout');
    let releaseFetch!: (error: Error) => void;
    vi.mocked(fetch).mockImplementation(() => new Promise<Response>((_resolve, reject) => { releaseFetch = reject; }));
    const relation = loadCustomFieldRelations('custbody_contract', location.href, scope.signal);
    try {
      expect(releaseFetch).toBeTypeOf('function');
      fixture.button.click(); expect(held.read).toHaveBeenCalledOnce();
      detachAdvancedFieldHelpEnhancer();
      // The held fetch deliberately ignores abort until after these assertions;
      // its finally cannot conceal a lost owner entry in global cleanup.
      expect(hostClear).toHaveBeenCalledWith(collisionId); expect(childClear).toHaveBeenCalledWith(collisionId);
    } finally {
      releaseFetch(new Error('Fixture released')); await relation;
      held.release('Late clipboard'); await Promise.resolve();
    }
  });
});

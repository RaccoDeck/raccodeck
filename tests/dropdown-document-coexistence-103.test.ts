// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { watchLocationChanges } from '../src/core/navigation/location-change-watcher';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resolveNativeControlPage } from '../src/core/netsuite/native-control-page';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import ergonomics from '../src/modules/fixed-sublist-headers/module.entry';
import { attachAdvancedFieldHelpEnhancer, detachAdvancedFieldHelpEnhancer } from '../src/modules/advanced-field-help-panel/module.entry';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({ readUiLanguagePreference: async () => ({ preference: 'auto' }), subscribeToUiLanguagePreference: () => () => undefined }));
// Unavailable read transport only; no successful native receiver is manufactured.
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn(async () => ({ ok: false, error: 'Synthetic read transport unavailable' })) }));
const URL = 'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T';
const STYLE = 'style[data-nsp-native-bridge="fixed-sublist-headers"]';
let scope: LifecycleScope; let stop: (() => void) | undefined;
function fields(doc: Document): void {
  doc.body.dataset.pageTheme = 'classic';
  doc.body.innerHTML = '<form id="main_form"><div class="uir-field-wrapper"><label id="memo_fs_lbl" for="memo">Memo</label><input id="memo" value="native value"><button type="button" data-help-field="memo">Help</button></div><div class="dropdownDiv"><div class="dropdownNotSelected">Native option</div></div></form>';
}
function frame(): HTMLIFrameElement {
  const el = document.createElement('iframe'); el.id = 'classicIframe'; document.body.append(el);
  const browserFrame = new WindowBrowserContext(el.contentWindow as unknown as BrowserWindow).getBrowserFrame();
  if (!browserFrame) throw new Error('Missing HappyDOM child browser frame');
  browserFrame.url = URL;
  fields(el.contentDocument!); return el;
}
const context = () => ({ url: URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document), settings: { compactDropdownOptions: true, dropdownPixelHeight: 4 } });
function alt(doc: Document): MouseEvent {
  const Click = (doc.defaultView as Window & { MouseEvent: typeof MouseEvent }).MouseEvent;
  const event = new Click('click', { bubbles: true, cancelable: true, altKey: true });
  doc.getElementById('memo')!.dispatchEvent(event); return event;
}
describe('document notifications with real native-control entries', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL);
    document.body.innerHTML = '<main data-ns-next-ui></main>'; document.body.dataset.pageTheme = 'next';
    scope = new LifecycleScope();
  });
  afterEach(async () => {
    stop?.(); stop = undefined; await scope.dispose(); detachAdvancedFieldHelpEnhancer(); resetObserverBus();
    document.body.replaceChildren(); delete document.body.dataset.pageTheme;
    vi.restoreAllMocks();
  });
  it('retires compact styles and mounts only the new admitted document on notification', async () => {
    const first = frame(); const old = first.contentDocument!;
    await ergonomics.onPageLoad?.(context()); expect(old.querySelector(STYLE)).not.toBeNull();
    let queue = Promise.resolve();
    // Real watcher and real entry/scopes; this authored callback models the
    // orchestrator page retirement. Full runContentRuntime proof belongs to Root.
    stop = watchLocationChanges(() => { queue = queue.then(async () => {
      await scope.dispose(); scope = new LifecycleScope();
      if (resolveNativeControlPage(context())) await ergonomics.onPageLoad?.(context());
    }); });
    const next = frame(); first.remove();
    await vi.waitFor(() => expect(next.contentDocument!.querySelector(STYLE)).not.toBeNull()); await queue;
    expect(old.querySelector(STYLE)).toBeNull();
    expect(next.contentDocument!.querySelectorAll(STYLE)).toHaveLength(1);
    expect(next.contentDocument!.querySelector<HTMLInputElement>('#memo')!.value).toBe('native value');
    stop(); stop = undefined; await scope.dispose();
    expect(next.contentDocument!.querySelector(STYLE)).toBeNull();
  });
  it('handles an owning-document HTML Alt click and preserves the native Help callback', () => {
    const el = frame(); const doc = el.contentDocument!; const nativeHelp = vi.fn();
    doc.querySelector('button')!.addEventListener('click', nativeHelp);
    attachAdvancedFieldHelpEnhancer(context());
    expect(alt(doc).defaultPrevented).toBe(true); expect(nativeHelp).toHaveBeenCalledTimes(1);
    expect(doc.querySelector<HTMLInputElement>('#memo')!.value).toBe('native value');
    // HappyDOM can share HTML constructors; this is not a cross-realm RED proof.
  });
  it('does not let a same-id host click borrow the accepted child field', () => {
    const el = frame(); const doc = el.contentDocument!; const nativeHelp = vi.fn();
    doc.querySelector('button')!.addEventListener('click', nativeHelp);
    const wrapper = document.createElement('div'); wrapper.innerHTML = '<div class="uir-field-wrapper"><label for="memo">Host memo</label><input id="memo" value="host value"></div>'; document.body.append(wrapper);
    attachAdvancedFieldHelpEnhancer(context());
    expect(alt(document).defaultPrevented).toBe(false); expect(nativeHelp).not.toHaveBeenCalled();
  });
  it('rejects retired-document events immediately before the mutation observer remount', () => {
    const first = frame(); const old = first.contentDocument!; const nativeHelp = vi.fn();
    old.querySelector('button')!.addEventListener('click', nativeHelp);
    const Click = (old.defaultView as Window & { MouseEvent: typeof MouseEvent }).MouseEvent;
    const event = new Click('click', { bubbles: true, cancelable: true, altKey: true });
    const input = old.getElementById('memo')!;
    attachAdvancedFieldHelpEnhancer(context()); const next = frame(); first.remove();
    expect(resolveNativeControlPage(context())?.document).toBe(next.contentDocument);
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false); expect(nativeHelp).not.toHaveBeenCalled();
  });
  it('releases click authority at disable while preserving native callbacks', async () => {
    const el = frame(); const doc = el.contentDocument!; const nativeHelp = vi.fn();
    doc.querySelector('button')!.addEventListener('click', nativeHelp);
    attachAdvancedFieldHelpEnhancer(context()); await scope.dispose();
    expect(alt(doc).defaultPrevented).toBe(false); doc.querySelector<HTMLButtonElement>('button')!.click();
    expect(nativeHelp).toHaveBeenCalledTimes(1);
  });
});

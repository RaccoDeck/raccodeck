// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { attachAdvancedFieldHelpEnhancer, detachAdvancedFieldHelpEnhancer } from '../src/modules/advanced-field-help-panel/module.entry';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({ readUiLanguagePreference: async () => ({ preference: 'auto' }), subscribeToUiLanguagePreference: () => () => undefined }));
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: vi.fn(), completeHighRiskAction: vi.fn() }));

const HOST_URL = 'https://1234567.app.netsuite.com/next/sales-order/42';
const CHILD_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
let scope: LifecycleScope;

// Happy DOM supplies no layout: only viewport/DOMRect browser edges are controlled.
// The real native enhancer owns geometry, styles, payload replacement and teardown.
async function nativePopup(viewport: { width: number; height: number }, origin = { left: 600, top: 423 }) {
  document.body.innerHTML = '<main data-ns-next-ui></main><iframe id="classicIframe"></iframe>';
  const frame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
  const doc = frame.contentDocument!;
  Object.defineProperty(doc, 'location', { configurable: true, value: new URL(CHILD_URL) });
  Object.defineProperty(doc.defaultView!, 'innerWidth', { configurable: true, value: viewport.width });
  Object.defineProperty(doc.defaultView!, 'innerHeight', { configurable: true, value: viewport.height });
  doc.body.innerHTML = '<div class="uir-field-wrapper"><label id="memo_fs_lbl">Memo</label><span id="memo_val">Native note</span><button data-help-field="memo">Help</button></div>';
  const popup = doc.createElement('div'); popup.className = 'uir-field-help-popup'; popup.setAttribute('role', 'dialog');
  popup.setAttribute('style', `left: ${origin.left}px; top: ${origin.top}px; height: 235px; width: 420px;`);
  popup.innerHTML = '<div data-widget="WindowTitleBar" style="height: 36px;">Field Help</div><div data-widget="WindowBody" style="height: 160px; margin: 20px; padding: 12px; resize: horizontal;"><p>Native field help payload.</p></div>';
  const body = popup.querySelector<HTMLElement>('[data-widget="WindowBody"]')!;
  const originalStyles = [popup, popup.children[0] as HTMLElement, body].map(node => ({ node, style: node.getAttribute('style') }));
  const originalNodes = Array.from(body.childNodes);
  vi.spyOn(popup, 'getBoundingClientRect').mockImplementation(() => {
    const left = Number.parseFloat(popup.style.left); const top = Number.parseFloat(popup.style.top);
    const width = Number.parseFloat(popup.style.width); const height = Number.parseFloat(popup.style.height);
    return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) };
  });
  const help = doc.querySelector<HTMLButtonElement>('[data-help-field]')!;
  help.addEventListener('click', () => doc.body.append(popup));
  attachAdvancedFieldHelpEnhancer({ url: HOST_URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document) });
  help.click();
  await vi.waitFor(() => expect(body.querySelector('[data-nsp-advanced-field-help-native-block="1"]')).toBeTruthy());
  await vi.waitFor(() => expect(popup.style.top).not.toBe(`${origin.top}px`));
  return { frame, doc, popup, body, originalStyles, originalNodes };
}

describe('Field Help native popup owner viewport', () => {
  beforeEach(() => {
    scope = new LifecycleScope();
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(HOST_URL);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Synthetic external reads unavailable')));
    vi.mocked(runPageBridgeCommand).mockReset(); vi.mocked(runRecordWriteOperation).mockReset();
  });
  afterEach(async () => {
    await scope.dispose(); detachAdvancedFieldHelpEnhancer(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren();
    expect(runPageBridgeCommand).not.toHaveBeenCalled(); expect(runRecordWriteOperation).not.toHaveBeenCalled();
  });

  it('sizes and clamps inside the smaller child window, with one resize handle and exact cleanup', async () => {
    const fixture = await nativePopup({ width: 390, height: 380 });
    expect(fixture.popup.style.height).toBe('332px'); expect(fixture.popup.style.width).toBe('342px');
    expect(fixture.popup.style.left).toBe('32px'); expect(fixture.popup.style.top).toBe('32px');
    expect(fixture.popup.style.resize).toBe('both'); expect(fixture.body.style.resize).toBe('none');
    expect(fixture.popup.style.maxHeight).toBe('calc(100vh - 48px)');
    expect(fixture.popup.style.maxWidth).toBe('calc(100vw - 48px)');
    expect(fixture.body.style.getPropertyValue('--nsp-afh-available-height')).toBe('296px');
    detachAdvancedFieldHelpEnhancer();
    for (const { node, style } of fixture.originalStyles) expect(node.getAttribute('style')).toBe(style);
    expect(Array.from(fixture.body.childNodes)).toEqual(fixture.originalNodes);
    for (const selector of ['[data-nsp-advanced-field-help-native-block]', '[data-nsp-advanced-field-help-native-container]', '[data-nsp-advanced-field-help-original-style]', '[data-nsp-native-bridge="advanced-field-help-native-container"]']) expect(fixture.doc.querySelector(selector)).toBeNull();
  });

  it('restores negative coordinates to owner margins without moving the host page', async () => {
    const fixture = await nativePopup({ width: 700, height: 500 }, { left: -120, top: -200 });
    expect(fixture.popup.style.width).toBe('652px'); expect(fixture.popup.style.height).toBe('452px');
    expect(fixture.popup.style.left).toBe('16px'); expect(fixture.popup.style.top).toBe('16px');
    expect(document.documentElement.getAttribute('style')).toBeNull(); expect(document.body.getAttribute('style')).toBeNull();
  });
});

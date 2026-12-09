// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { attachAdvancedFieldHelpEnhancer, detachAdvancedFieldHelpEnhancer } from '../src/modules/advanced-field-help-panel/module.entry';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({ readUiLanguagePreference: async () => ({ preference: 'auto' }), subscribeToUiLanguagePreference: () => () => undefined }));
// An unavailable read transport and a write prohibition spy, never a fabricated
// MAIN-world receiver. Discovery, target checks, observers and rendering are real.
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn(async () => ({ ok: false, error: 'Synthetic read transport unavailable' })) }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));

const URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T';
const NEXT_URL = 'https://1234567.app.netsuite.com/next/sales-order/42';
const CARD = '[data-nsp-advanced-field-help-card="1"]';
const BLOCK = '[data-nsp-advanced-field-help-native-block="1"]';
let scope: LifecycleScope;
let originalRoot: HTMLElement;

function setUrl(url: string): void {
  (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
}

function fields(doc = document): void {
  doc.body.innerHTML = ['memo', 'other'].map(id => `<div class="uir-field-wrapper"><label id="${id}_fs_lbl" for="${id}">${id}</label><input id="${id}" value="${id} value"><button type="button" data-help-field="${id}">Help</button></div>`).join('');
}

function attach(): void {
  attachAdvancedFieldHelpEnhancer({ url: location.href, scope, uiAdapter: resolveNetSuiteUiAdapter(document) });
}

function alt(id: string, doc = document): void {
  doc.getElementById(id)!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, altKey: true }));
}

function help(id: string, doc = document): HTMLButtonElement {
  return doc.querySelector<HTMLButtonElement>(`[data-help-field="${id}"]`)!;
}

function nativePopup(doc = document): { popup: HTMLElement; body: HTMLElement; original: Node[] } {
  const popup = doc.createElement('div');
  popup.className = 'uir-field-help-popup'; popup.setAttribute('role', 'dialog');
  popup.innerHTML = '<div data-widget="WindowTitleBar">Field Help</div><div data-widget="WindowBody"><p>Native anonymous help payload.</p></div>';
  const body = popup.querySelector<HTMLElement>('[data-widget="WindowBody"]')!;
  const original = Array.from(body.childNodes);
  doc.body.append(popup);
  return { popup, body, original };
}

function cardId(doc = document): string | undefined {
  return doc.querySelector<HTMLElement>(CARD)?.querySelector<HTMLElement>(BLOCK)?.shadowRoot?.querySelector('.nsp-afh__script-id')?.textContent ?? undefined;
}

function nativeId(body: HTMLElement): string | undefined {
  return body.querySelector<HTMLElement>(BLOCK)?.shadowRoot?.querySelector('.nsp-afh__script-id')?.textContent ?? undefined;
}

function embedded(): { frame: HTMLIFrameElement; doc: Document } {
  setUrl(NEXT_URL);
  document.body.innerHTML = '<main data-ns-next-ui></main><iframe id="classicIframe"></iframe>';
  const frame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
  const doc = frame.contentDocument!;
  Object.defineProperty(doc, 'location', { configurable: true, value: new globalThis.URL(URL) });
  fields(doc);
  // Route child-window timer edges through the same deterministic test clock.
  // The production helper still chooses and cancels the owning Window.
  vi.spyOn(doc.defaultView!, 'setTimeout').mockImplementation(window.setTimeout.bind(window));
  vi.spyOn(doc.defaultView!, 'clearTimeout').mockImplementation(window.clearTimeout.bind(window));
  return { frame, doc };
}

describe('Field Help exact native attempt and 400ms fallback', () => {
  beforeEach(() => {
    vi.useFakeTimers(); setUrl(URL); scope = new LifecycleScope(); originalRoot = document.documentElement; fields();
    vi.mocked(runRecordWriteOperation).mockClear();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Synthetic external reads unavailable')));
  });
  afterEach(async () => {
    await scope.dispose(); detachAdvancedFieldHelpEnhancer(); resetObserverBus();
    expect(runRecordWriteOperation).not.toHaveBeenCalled();
    vi.clearAllTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
    if (document.documentElement !== originalRoot) {
      document.documentElement.remove(); document.append(originalRoot);
    }
    document.body.replaceChildren();
  });

  it('keeps a current Alt fallback at 400ms when native Help is absent', async () => {
    attach(); alt('memo');
    await vi.advanceTimersByTimeAsync(399); expect(document.querySelector(CARD)).toBeNull();
    await vi.advanceTimersByTimeAsync(1); expect(cardId()).toBe('memo');
  });

  it.each(['other', 'memo'])('does not let an earlier Alt fallback consume the newer %s Alt attempt', async id => {
    attach(); alt('memo'); await vi.advanceTimersByTimeAsync(200); alt(id);
    await vi.advanceTimersByTimeAsync(200); expect(document.querySelector(CARD)).toBeNull();
    await vi.advanceTimersByTimeAsync(200); expect(cardId()).toBe(id);
  });

  it('does not consume a newer direct Help click or reopen the earlier field', async () => {
    attach(); alt('memo'); await vi.advanceTimersByTimeAsync(200); help('other').click();
    await vi.advanceTimersByTimeAsync(200); expect(document.querySelector(CARD)).toBeNull();
    const fixture = nativePopup(); await vi.advanceTimersByTimeAsync(60);
    expect(nativeId(fixture.body)).toBe('other'); expect(document.querySelector(CARD)).toBeNull();
  });

  it('preserves a current native enhancement, its payload and exact teardown before the fallback', async () => {
    const unrelated = document.createElement('div'); unrelated.id = 'address_helper_popup'; unrelated.className = 'uir-summary-field-helper'; unrelated.textContent = 'Address helper'; document.body.append(unrelated);
    let fixture!: ReturnType<typeof nativePopup>;
    help('memo').addEventListener('click', () => { fixture = nativePopup(); });
    attach(); alt('memo'); await vi.advanceTimersByTimeAsync(400);
    expect(nativeId(fixture.body)).toBe('memo'); expect(document.querySelector(CARD)).toBeNull();
    expect(fixture.body.querySelector<HTMLElement>(BLOCK)?.shadowRoot?.querySelector('.nsp-afh__native-help')?.textContent).toContain('Native anonymous help payload.');
    expect(unrelated.textContent).toBe('Address helper'); expect(unrelated.querySelector(BLOCK)).toBeNull();
    detachAdvancedFieldHelpEnhancer(); expect(Array.from(fixture.body.childNodes)).toEqual(fixture.original);
  });

  it('does not let an unchanged earlier native popup consume a newer Help attempt', async () => {
    attach(); help('memo').click(); const earlier = nativePopup(); await vi.advanceTimersByTimeAsync(100);
    const earlierBlock = earlier.body.querySelector(BLOCK);
    expect(nativeId(earlier.body)).toBe('memo');
    help('other').click(); await vi.advanceTimersByTimeAsync(100);
    expect(earlier.body.querySelector(BLOCK) === earlierBlock).toBe(true);
    expect(nativeId(earlier.body)).toBe('memo');
    earlier.popup.remove(); const current = nativePopup(); await vi.advanceTimersByTimeAsync(150);
    expect(nativeId(current.body)).toBe('other'); expect(document.querySelector(CARD)).toBeNull();
  });

  it('does not consume a pending click with contradictory native paragraph field metadata', async () => {
    attach(); alt('memo'); const earlier = nativePopup();
    earlier.body.innerHTML = '<p>Field ID: other</p><p>Native other help.</p>';
    await vi.advanceTimersByTimeAsync(100); expect(earlier.body.querySelector(BLOCK)).toBeNull();
    earlier.popup.remove(); const current = nativePopup(); await vi.advanceTimersByTimeAsync(300);
    expect(nativeId(current.body)).toBe('memo'); expect(document.querySelector(CARD)).toBeNull();
  });

  it('does not consume a pending click with contradictory native iframe field metadata', async () => {
    attach(); alt('memo');
    const popup = document.createElement('div'); popup.className = 'uir-field-help-popup'; popup.setAttribute('role', 'dialog');
    const frame = document.createElement('iframe'); frame.id = 'fieldhelp_frame'; frame.src = 'about:blank?f=other&fl=Other';
    popup.append(frame); document.body.append(popup);
    const body = frame.contentDocument!.body;
    body.innerHTML = '<div id="body_div">Field ID: other. Native other help.</div>';
    await vi.advanceTimersByTimeAsync(100); expect(body.querySelector(BLOCK) !== null).toBe(false);
    popup.remove(); const current = nativePopup(); await vi.advanceTimersByTimeAsync(300);
    expect(nativeId(current.body)).toBe('memo'); expect(document.querySelector(CARD)).toBeNull();
  });

  it.each(['marker-removed', 'marker-replaced', 'marker-association', 'marker-root', 'label-replaced', 'control-replaced', 'route', 'root', 'scope', 'detach'] as const)('rejects the fallback after %s invalidation', async reason => {
    attach(); alt('memo'); await vi.advanceTimersByTimeAsync(200);
    const marker = help('memo');
    if (reason === 'marker-removed') marker.remove();
    if (reason === 'marker-replaced') marker.replaceWith(marker.cloneNode(true));
    if (reason === 'marker-association') marker.dataset.helpField = 'other';
    if (reason === 'marker-root') {
      const host = document.createElement('div'); document.body.append(host); host.attachShadow({ mode: 'open' }).append(marker);
    }
    if (reason === 'label-replaced') document.getElementById('memo_fs_lbl')!.replaceWith(document.getElementById('memo_fs_lbl')!.cloneNode(true));
    if (reason === 'control-replaced') document.getElementById('memo')!.replaceWith(document.getElementById('memo')!.cloneNode(true));
    if (reason === 'route') setUrl(URL.replace('id=42', 'id=43'));
    if (reason === 'root') {
      const next = document.createElement('html'); const body = document.createElement('body'); next.append(body);
      body.append(...document.body.childNodes); document.documentElement.remove(); document.append(next);
    }
    if (reason === 'scope') await scope.dispose();
    if (reason === 'detach') detachAdvancedFieldHelpEnhancer();
    await vi.advanceTimersByTimeAsync(250); expect(document.querySelector(CARD)).toBeNull(); expect(document.querySelector(BLOCK)).toBeNull();
  });

  it.each(['marker-association', 'control-replaced', 'scope'] as const)('rejects native enhancement after %s invalidation immediately before discovery', async reason => {
    attach(); help('memo').click(); await vi.advanceTimersByTimeAsync(20);
    if (reason === 'marker-association') help('memo').dataset.helpField = 'other';
    if (reason === 'control-replaced') document.getElementById('memo')!.replaceWith(document.getElementById('memo')!.cloneNode(true));
    if (reason === 'scope') await scope.dispose();
    const fixture = nativePopup(); await vi.advanceTimersByTimeAsync(150);
    expect(fixture.body.querySelector(BLOCK)).toBeNull(); expect(Array.from(fixture.body.childNodes)).toEqual(fixture.original);
  });

  it('does not reopen or enhance a detached embedded content document', async () => {
    const { frame, doc } = embedded(); attach(); alt('memo', doc); await vi.advanceTimersByTimeAsync(100);
    frame.remove(); const fixture = nativePopup(doc); await vi.advanceTimersByTimeAsync(400);
    expect(doc.querySelector(CARD)).toBeNull(); expect(fixture.body.querySelector(BLOCK)).toBeNull();
  });

  it('does not reopen an embedded attempt after its content route changes', async () => {
    const { doc } = embedded(); attach(); alt('memo', doc); await vi.advanceTimersByTimeAsync(200);
    Object.defineProperty(doc, 'location', { configurable: true, value: new globalThis.URL(URL.replace('id=42', 'id=43')) });
    await vi.advanceTimersByTimeAsync(250); expect(doc.querySelector(CARD)).toBeNull();
  });

  it('preserves legitimate fieldhelp frame autodiscovery without a pending click', async () => {
    attach();
    const popup = document.createElement('div'); popup.className = 'uir-field-help-popup'; popup.setAttribute('role', 'dialog');
    const frame = document.createElement('iframe'); frame.id = 'fieldhelp_frame'; frame.src = 'about:blank?f=memo&fl=Memo';
    popup.append(frame); document.body.append(popup);
    frame.contentDocument!.body.innerHTML = '<div id="body_div">Native independently discovered help.</div>';
    await vi.advanceTimersByTimeAsync(100);
    const block = frame.contentDocument!.querySelector<HTMLElement>(BLOCK);
    expect(block?.shadowRoot?.querySelector('.nsp-afh__script-id')?.textContent).toBe('memo');
    expect(document.querySelector(CARD)).toBeNull();
  });
});

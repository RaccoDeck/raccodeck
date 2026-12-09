// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPageWriteReceivers, pageWriteReceiverModes, representPageWriteInjection } from './helpers/page-write-receiver-modes';
const receivers = await loadPageWriteReceivers();
const mocks = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn(), execute: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'fixture-extension', sendMessage: mocks.send, getBrowserInfo: async () => ({ name: 'Chrome' }) },
  storage: { local: { get: mocks.get } }, userScripts: { execute: mocks.execute } } }));
import entry, { startBundleDropdownEnhancer, writeBundleCache, cleanup } from '../src/modules/bundle-dropdown-enhancer/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { resetObserverBus } from '../src/core/observer/observer-bus';
const PAGE = 'https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl';
let scope: LifecycleScope, native: any, input: HTMLInputElement, hidden: HTMLInputElement, popup: HTMLElement;
let disposeNative: () => void;
function fixture(model = 'capture') {
  document.body.innerHTML = '<form><div class="ns-dropdown" data-name="bundlefilter"></div><input name="inpt_bundlefilter"><input type="hidden" id="hddn_bundlefilter" value=""><button id="outside">Outside</button></form>';
  input = document.querySelector('[name=inpt_bundlefilter]')!; hidden = document.querySelector('#hddn_bundlefilter')!;
  native = { name: 'bundlefilter', inpt: input, hddn: hidden, valueArray: ['', '200', '100'], textArray: ['All', '200', '100'], divArray: [], baselineChildren: [], bOpen: false,
    getValue: vi.fn(() => hidden.value), deleteAllOptions: vi.fn(), addOption: vi.fn(), initializeElements: vi.fn(),
    open: vi.fn(function(this: any) { if (!this.div) { this.div = popup = document.createElement('div'); popup.className = 'dropdownDiv'; document.body.append(popup);
      this.valueArray.forEach((value: string, index: number) => { const row = document.createElement('div'), child = document.createElement('span'); child.textContent = this.textArray[index]; row.append(child); this.baselineChildren.push(child);
        row.addEventListener('click', () => { hidden.value = value; input.value = this.textArray[index]; this.close(); }); popup.append(row); this.divArray.push(row); });
    } this.bOpen = true; this.div.style.display = 'block'; }),
    close: vi.fn(function(this: any) { this.bOpen = false; if (this.div) this.div.style.display = 'none'; }),
    onBlur: vi.fn(function(this: any) { if (model === 'blur-timer') this.timer = setTimeout(() => this.close(), 20); }),
  };
  (window as any).getDropdown = (candidate: any) => candidate === input ? native : null; (window as any).dropdowns = { bundlefilter: native };
  const open = () => native.open(), blur = () => native.onBlur();
  const close = (event: Event) => { if (native.bOpen && event.target !== input && (model === 'capture' || model === 'early-window' || !native.div?.contains(event.target))) native.close(); };
  const surface = model === 'early-window' ? window : document, capture = model === 'capture' || model === 'early-window';
  input.addEventListener('click', open); input.addEventListener('blur', blur); surface.addEventListener('mousedown', close, capture);
  disposeNative = () => { input.removeEventListener('click', open); input.removeEventListener('blur', blur); surface.removeEventListener('mousedown', close, capture); clearTimeout(native.timer); };
}
async function start() { scope = new LifecycleScope(); await startBundleDropdownEnhancer({ url: PAGE, scope }); }
const search = () => document.querySelector<HTMLInputElement>('.nsp-dropdown-search-input');
describe.each(pageWriteReceiverModes)('module with actual broker and serialized public receiver [%s]', mode => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(PAGE); localStorage.clear(); mocks.get.mockReset(); mocks.send.mockReset(); mocks.execute.mockReset();
    mocks.get.mockResolvedValue({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } });
    mocks.execute.mockImplementation(async (injection: any) => [{ frameId: 0, documentId: 'fixture-doc', result: await window.eval(representPageWriteInjection(injection.js[0].code, receivers, mode)) }]);
    mocks.send.mockImplementation((request: any) => runPageWriteOperationInBackground(request, { id: 'fixture-extension', frameId: 0, documentId: 'fixture-doc', tab: { id: 7, url: location.href }, url: location.href }));
    fixture(); writeBundleCache({ '100': 'Alpha — R&D', '200': '<img src=x onerror="window.executed=true"> Équipe' });
  });
  afterEach(async () => { await scope?.dispose(); cleanup(); disposeNative?.(); resetObserverBus(); document.body.replaceChildren(); delete (window as any).getDropdown; delete (window as any).dropdowns; });
  it.each(['bubble', 'capture', 'blur-timer', 'early-window'])('keeps %s native state, row handlers and original child nodes without wrappers', async model => {
    disposeNative(); fixture(model); const methods = [native.open, native.close, native.onBlur]; await start(); input.click();
    await vi.waitFor(() => expect(search()).not.toBeNull()); const rows = native.divArray.slice();
    expect(popup.textContent).toContain('<img'); expect(popup.querySelector('img')).toBeNull(); expect(native.textArray).toEqual(['All', '200', '100']);
    search()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); input.dispatchEvent(new FocusEvent('blur', { relatedTarget: search() }));
    await new Promise(resolve => setTimeout(resolve, 40)); expect(native.bOpen).toBe(true);
    const bar = search()!; bar.value = 'Alpha'; bar.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(rows[1].style.display).toBe('none')); expect(rows[2].style.display).not.toBe('none'); rows[2].click(); expect(hidden.value).toBe('100');
    await scope.dispose(); entry.onDisable?.({ url: PAGE, scope }); expect(search()).toBeNull(); expect([native.open, native.close, native.onBlur]).toEqual(methods);
    rows.forEach((row: HTMLElement, index: number) => expect(row.firstChild).toBe(native.baselineChildren[index]));
    expect(native.deleteAllOptions).not.toHaveBeenCalled(); expect(native.addOption).not.toHaveBeenCalled(); expect(native.initializeElements).not.toHaveBeenCalled();
    expect(mocks.send.mock.calls.every(([request]) => request.operation?.kind === 'bundleDropdown')).toBe(true);
  });
  it('opens for first printable key and preserves modifier/IME/caret native intent', async () => {
    await start(); const modifier = new KeyboardEvent('keydown', { key: 'x', ctrlKey: true, bubbles: true, cancelable: true }); input.dispatchEvent(modifier); expect(modifier.defaultPrevented).toBe(false);
    const ime = new KeyboardEvent('keydown', { key: 'Process', isComposing: true, bubbles: true, cancelable: true }); input.dispatchEvent(ime); expect(ime.defaultPrevented).toBe(false);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'A', bubbles: true, cancelable: true })); await vi.waitFor(() => expect(search()?.value).toBe('A')); expect(native.bOpen).toBe(true);
    const caret = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }); search()!.dispatchEvent(caret); expect(caret.defaultPrevented).toBe(false);
  });
  it('releases a snapshot response held after disable and permits re-enable', async () => {
    let deliver!: () => void; mocks.send.mockImplementationOnce(async (request: any) => { const response = await runPageWriteOperationInBackground(request, { id: 'fixture-extension', frameId: 0, documentId: 'fixture-doc', tab: { id: 7, url: PAGE }, url: PAGE }); await new Promise<void>(resolve => { deliver = resolve; }); return response; });
    scope = new LifecycleScope(); const pending = startBundleDropdownEnhancer({ url: PAGE, scope }); await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
    await scope.dispose(); deliver(); await pending; await vi.waitFor(() => expect(Object.hasOwn(native, '__raccodeckBundleDropdownInstance')).toBe(false)); expect(search()).toBeNull();
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
  });

  it('disables and re-enables the same real controller after its native catalogue becomes unavailable', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const values = native.valueArray, texts = native.textArray, rows = native.divArray.slice();
    const methods = [native.getValue, native.open, native.close, native.onBlur];
    const calls = methods.map(method => method.mock.calls.length);
    const state = { value: hidden.value, inputValue: input.value, open: native.bOpen };
    native.valueArray = null; native.textArray = null;
    await scope.dispose(); entry.onDisable?.({ url: PAGE, scope });
    await vi.waitFor(() => expect(Object.hasOwn(native, '__raccodeckBundleDropdownInstance')).toBe(false));
    expect(search()).toBeNull(); expect(popup.hasAttribute('data-nsp-bundle-controller')).toBe(false);
    rows.forEach((row: HTMLElement, index: number) => {
      expect(row.hasAttribute('data-nsp-bundle-option')).toBe(false);
      expect(row.firstChild).toBe(native.baselineChildren[index]);
    });
    expect(methods.map(method => method.mock.calls.length)).toEqual(calls);
    expect({ value: hidden.value, inputValue: input.value, open: native.bOpen }).toEqual(state);
    expect([native.getValue, native.open, native.close, native.onBlur]).toEqual(methods);
    native.valueArray = values; native.textArray = texts;
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
  });

  it.each([false, true])('restores owned styles/classes/attributes after a partial real receiver view (foreign change: %s)', async foreign => {
    writeBundleCache({ '100': 'Alpha', '200': 'Beta' }); native.open();
    const rows: HTMLElement[] = native.divArray;
    rows[1].style.setProperty('background-color', 'rgb(30, 40, 50)', 'important');
    rows[2].style.setProperty('display', 'inline-block', 'important'); rows[2].classList.add('nsp-active-option');
    rows[1].setAttribute('data-nsp-orig-text', 'original native attribute');
    const baseline = rows.map(row => ({ nodes: Array.from(row.childNodes), styles: row.style.cssText, classes: row.className, original: row.getAttribute('data-nsp-orig-text') }));
    const replies: any[] = [], delegate = mocks.send.getMockImplementation()!;
    mocks.send.mockImplementation(async (request: any) => { const response = await delegate(request); if (request.operation.phase === 'view') replies.push(response); return response; });
    await start(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const bar = search()!; bar.value = 'Beta'; bar.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(popup.querySelector('.nsp-dropdown-count-badge')?.textContent).toBe('1 / 3'));
    const previousReplies = replies.length;
    vi.spyOn(rows[2], 'replaceChildren').mockImplementationOnce(() => {
      if (foreign) {
        rows[1].style.setProperty('background-color', 'rgb(1, 2, 3)', 'important');
        rows[2].style.setProperty('display', 'table-row', 'important');
        rows[1].setAttribute('data-nsp-orig-text', 'later native attribute'); rows[1].classList.add('later-owner');
      }
      throw new Error('Native row replacement failed during the second view.');
    });
    bar.value = 'Alpha'; bar.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(replies.length).toBeGreaterThan(previousReplies));
    expect(replies.at(-1)?.result.ok).toBe(false);
    await vi.waitFor(() => expect(search()).toBeNull());
    rows.forEach((row, index) => {
      expect(Array.from(row.childNodes)).toEqual(baseline[index].nodes);
      baseline[index].nodes.forEach((node, at) => expect(row.childNodes[at]).toBe(node));
      if (!foreign || index === 0) expect(row.style.cssText).toBe(baseline[index].styles);
      if (!foreign || index !== 1) expect(row.className).toBe(baseline[index].classes);
      if (!foreign || index !== 1) expect(row.getAttribute('data-nsp-orig-text')).toBe(baseline[index].original);
    });
    if (foreign) {
      expect(rows[1].style.getPropertyValue('background-color')).toBe('rgb(1, 2, 3)'); expect(rows[1].style.getPropertyPriority('background-color')).toBe('important');
      expect(rows[2].style.getPropertyValue('display')).toBe('table-row'); expect(rows[2].style.getPropertyPriority('display')).toBe('important');
      expect(rows[1].getAttribute('data-nsp-orig-text')).toBe('later native attribute'); expect(rows[1].classList.contains('later-owner')).toBe(true);
    }
    expect(Array.from(popup.children)).toEqual(rows); expect(hidden.value).toBe('');
  });

  it('does not adopt or overwrite an unrelated row style or attribute when preparing the next native view', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const row: HTMLElement = native.divArray[2], bar = search()!;
    row.style.setProperty('background-color', 'rgb(7, 8, 9)', 'important'); row.setAttribute('data-nsp-orig-text', 'another owner');
    const previousViews = mocks.send.mock.calls.filter(([request]) => request.operation.phase === 'view').length;
    bar.value = 'Alpha'; bar.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(search()).toBeNull());
    expect(mocks.send.mock.calls.filter(([request]) => request.operation.phase === 'view')).toHaveLength(previousViews);
    expect(row.style.getPropertyValue('background-color')).toBe('rgb(7, 8, 9)'); expect(row.style.getPropertyPriority('background-color')).toBe('important');
    expect(row.getAttribute('data-nsp-orig-text')).toBe('another owner');
  });

  it('sorts actual BUNDLE_, blank and duplicate rows without changing native data-options or selection', async () => {
    native.valueArray = ['', 'BLANK', 'BUNDLE_200', 'BUNDLE_100', 'BUNDLE_100']; native.textArray = ['All', 'None', '200', '100', '100']; hidden.value = 'BLANK';
    const wrapper = document.querySelector('.ns-dropdown')!; const catalogue = JSON.stringify(native.valueArray.map((value: string, i: number) => ({ value, text: native.textArray[i] })));
    wrapper.setAttribute('data-options', catalogue); await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const rows = native.divArray; expect(Array.from(popup.children).filter(node => rows.includes(node))).toEqual([rows[0], rows[1], rows[3], rows[4], rows[2]]);
    expect(wrapper.getAttribute('data-options')).toBe(catalogue); expect(native.valueArray).toEqual(['', 'BLANK', 'BUNDLE_200', 'BUNDLE_100', 'BUNDLE_100']); expect(hidden.value).toBe('BLANK');
  });

  it('observes actual native additions and restores those same nodes and listeners', async () => {
    writeBundleCache({ '50': 'New native', '100': 'Alpha', '200': 'Beta' }); await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const row = document.createElement('div'), child = document.createElement('span'), clicked = vi.fn(); child.textContent = '50'; row.append(child); row.addEventListener('click', clicked);
    native.valueArray.push('50'); native.textArray.push('50'); native.divArray.push(row); popup.append(row);
    await vi.waitFor(() => expect(row.textContent).toBe('50 – New native')); row.click(); expect(clicked).toHaveBeenCalledOnce();
    await scope.dispose(); expect(row.firstChild).toBe(child); expect(row.parentElement).toBe(popup); row.click(); expect(clicked).toHaveBeenCalledTimes(2);
    expect(native.valueArray).toContain('50');
  });

  it('preserves external CSS, current user choice, native hooks and replacement child nodes at cleanup', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const replacement = document.createElement('span'); replacement.textContent = 'External native edit'; native.divArray[2].replaceChildren(replacement);
    popup.style.minWidth = '999px'; popup.style.setProperty('max-width', '650px', 'important'); hidden.value = '200'; input.value = 'Native changed choice';
    const hook = vi.fn(); native.open = hook; await scope.dispose();
    expect(native.open).toBe(hook); expect(native.divArray[2].firstChild).toBe(replacement); expect(popup.style.minWidth).toBe('999px'); expect(popup.style.getPropertyPriority('max-width')).toBe('important');
    expect(hidden.value).toBe('200'); expect(input.value).toBe('Native changed choice');
  });

  it('refuses a shared portal switched to a foreign native owner without closing or rebuilding it', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    native.bOpen = false; const foreign = { div: popup, bOpen: true, open: vi.fn(), close: vi.fn() }; (window as any).dropdowns.other = foreign;
    const opens = native.open.mock.calls.length; search()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => expect(search()).toBeNull()); expect(foreign.bOpen).toBe(true); expect(foreign.close).not.toHaveBeenCalled(); expect(native.open).toHaveBeenCalledTimes(opens);
  });

  it('keeps outside events native, uses fixed Escape close and leaves Tab default navigation', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); search()!.dispatchEvent(tab); expect(tab.defaultPrevented).toBe(false);
    await vi.waitFor(() => expect(native.bOpen).toBe(false)); input.click(); await vi.waitFor(() => expect(native.bOpen).toBe(true));
    document.getElementById('outside')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); expect(native.bOpen).toBe(false);
    input.click(); search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await vi.waitFor(() => expect(native.bOpen).toBe(false));
  });

  it('filters accents and counts, isolates search keys, then selects via the actual native row handler', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const keydown = vi.fn(); document.addEventListener('keydown', keydown);
    const bar = search()!; bar.value = 'equipe'; bar.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(popup.querySelector('.nsp-dropdown-count-badge')?.textContent).toBe('1 / 3'));
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(keydown).not.toHaveBeenCalled(); await vi.waitFor(() => expect(hidden.value).toBe('200'));
    await vi.waitFor(() => expect(input.value).toBe('200 – <img src=x onerror="window.executed=true"> Équipe')); document.removeEventListener('keydown', keydown);
  });

  it('revokes snapshot installation during pending storage and re-enables without orphan metadata', async () => {
    let finish!: (value: any) => void; mocks.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    scope = new LifecycleScope(); const pending = startBundleDropdownEnhancer({ url: PAGE, scope });
    await vi.waitFor(() => expect(finish).toBeTypeOf('function')); await scope.dispose(); finish({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } }); await pending;
    expect(Object.hasOwn(native, '__raccodeckBundleDropdownInstance')).toBe(false); expect(search()).toBeNull();
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
  });
  it('refuses Enter and view effects after a portal changes owner without DOM mutation', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    await vi.waitFor(() => expect(native.divArray[2].textContent).toContain('Alpha'));
    const clicked = vi.fn(); native.divArray.forEach((row: HTMLElement) => row.addEventListener('click', clicked));
    native.bOpen = false; const foreign = { div: popup, bOpen: true }; (window as any).dropdowns.other = foreign;
    const closes = native.close.mock.calls.length, display = popup.style.display;
    search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => expect(search()).toBeNull());
    expect(clicked).not.toHaveBeenCalled(); expect(hidden.value).toBe(''); expect(native.close).toHaveBeenCalledTimes(closes);
    expect(foreign.bOpen).toBe(true); expect(popup.style.display).toBe(display);
  });
  it('releases the old nonce after popstate then off/on on the same native controller', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const methods = [native.getValue, native.open, native.close], calls = methods.map(method => method.mock.calls.length);
    history.pushState(null, '', PAGE + '?next=1'); window.dispatchEvent(new PopStateEvent('popstate'));
    await scope.dispose(); entry.onDisable?.({ url: location.href, scope });
    await vi.waitFor(() => expect(Object.hasOwn(native, '__raccodeckBundleDropdownInstance')).toBe(false));
    expect(methods.map(method => method.mock.calls.length)).toEqual(calls);
    scope = new LifecycleScope(); await startBundleDropdownEnhancer({ url: location.href, scope }); input.click();
    await vi.waitFor(() => expect(search()).not.toBeNull()); expect(native.divArray[2].textContent).toContain('Alpha');
  });
  it('restores exact original child objects when disable precedes a held view reply', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const bar = search()!; await vi.waitFor(() => expect(native.divArray[2].textContent).toContain('Alpha'));
    const delegate = mocks.send.getMockImplementation()!; let deliver!: () => void;
    mocks.send.mockImplementation(async (request: any) => { const response = await delegate(request); if (request.operation.phase === 'view') await new Promise<void>(resolve => { deliver = resolve; }); return response; });
    bar.value = 'Alpha'; bar.dispatchEvent(new Event('input', { bubbles: true })); await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
    expect(native.divArray[2].querySelector('mark')).not.toBeNull(); await scope.dispose();
    native.divArray.forEach((row: HTMLElement, index: number) => expect(row.firstChild).toBe(native.baselineChildren[index]));
    expect(search()).toBeNull(); deliver(); await new Promise(resolve => setTimeout(resolve, 25));
    native.divArray.forEach((row: HTMLElement, index: number) => expect(row.firstChild).toBe(native.baselineChildren[index]));
  });
  it('discards a query/view sequence superseded while preferences are pending', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    await vi.waitFor(() => expect(native.divArray[2].textContent).toContain('Alpha'));
    let finish!: (value: any) => void; mocks.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const bar = search()!; bar.value = 'Alpha'; bar.dispatchEvent(new Event('input', { bubbles: true })); await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    bar.value = 'equipe'; bar.dispatchEvent(new Event('input', { bubbles: true })); await vi.waitFor(() => expect(native.divArray[2].style.display).toBe('none'));
    finish({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } }); await new Promise(resolve => setTimeout(resolve, 30));
    expect(search()).toBe(bar); expect(bar.value).toBe('equipe'); expect(native.divArray[1].style.display).toBe(''); expect(native.divArray[2].style.display).toBe('none');
    expect(popup.querySelector('.nsp-dropdown-count-badge')?.textContent).toBe('1 / 3');
  });
});

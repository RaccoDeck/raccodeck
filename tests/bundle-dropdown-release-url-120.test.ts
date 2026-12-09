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
  afterEach(async () => { vi.restoreAllMocks(); await scope?.dispose(); cleanup(); disposeNative?.(); resetObserverBus(); document.body.replaceChildren(); delete (window as any).getDropdown; delete (window as any).dropdowns; });

  it('restores with the actual current URL through the real typed chain after popstate', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const methods = [native.getValue, native.open, native.close, native.deleteAllOptions, native.addOption, native.initializeElements];
    const calls = methods.map(method => method.mock.calls.length);
    const values = native.valueArray, texts = native.textArray;
    const chosen = { hidden: hidden.value, input: input.value };
    history.pushState(null, '', PAGE + '?release120=1'); window.dispatchEvent(new PopStateEvent('popstate'));
    await scope.dispose(); await entry.onDisable?.({ url: location.href, scope });
    await vi.waitFor(() => expect(Object.hasOwn(native, '__raccodeckBundleDropdownInstance')).toBe(false));
    const releases = mocks.send.mock.calls.filter(([request]) => request.operation.phase === 'release');
    expect(releases.length).toBeGreaterThan(0);
    expect(releases.every(([request]) => request.operation.url === location.href)).toBe(true);
    expect(methods.map(method => method.mock.calls.length)).toEqual(calls);
    expect(native.valueArray).toBe(values); expect(native.textArray).toBe(texts);
    expect({ hidden: hidden.value, input: input.value }).toEqual(chosen);
    scope = new LifecycleScope(); await startBundleDropdownEnhancer({ url: location.href, scope });
    input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
  });

  it('refuses protected current Location without throwing into independent content cleanup', async () => {
    await start(); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const instance = native.__raccodeckBundleDropdownInstance;
    const methods = [native.getValue, native.open, native.close], calls = methods.map(method => method.mock.calls.length);
    const beforeTransport = mocks.send.mock.calls.length;
    const protectedLocation = vi.spyOn(document, 'location', 'get').mockImplementation(() => {
      throw new DOMException('Current Location inaccessible', 'SecurityError');
    });
    try {
      await scope.dispose(); expect(() => cleanup()).not.toThrow();
      await vi.waitFor(() => expect(search()).toBeNull());
      expect(document.querySelector('[data-nsp-bundle-lifetime]')).toBeNull();
      expect(native.__raccodeckBundleDropdownInstance).toBe(instance);
      expect(mocks.send.mock.calls.length).toBe(beforeTransport);
      expect(methods.map(method => method.mock.calls.length)).toEqual(calls);
    } finally { protectedLocation.mockRestore(); }
  });

  it.each(['original-context', 'same-scope-new-context'])('held old release reply and stale old disable preserve the live successor [%s]', async contextKind => {
    scope = new LifecycleScope(); const oldContext = { url: PAGE, scope };
    await startBundleDropdownEnhancer(oldContext); input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const oldScope = scope;
    const delegate = mocks.send.getMockImplementation()!; let deliver!: () => void;
    mocks.send.mockImplementation(async request => {
      const result = await delegate(request);
      if (request.operation.phase === 'release' && !deliver) await new Promise<void>(resolve => { deliver = resolve; });
      return result;
    });
    history.pushState(null, '', PAGE + '?release120=2');
    await oldScope.dispose(); await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
    scope = new LifecycleScope(); const next = startBundleDropdownEnhancer({ url: location.href, scope });
    deliver(); await next; input.click(); await vi.waitFor(() => expect(search()).not.toBeNull());
    const successor = native.__raccodeckBundleDropdownInstance, bar = search();
    await entry.onDisable?.(contextKind === 'original-context' ? oldContext : { url: PAGE, scope: oldScope }); await oldScope.dispose();
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(native.__raccodeckBundleDropdownInstance).toBe(successor); expect(search()).toBe(bar);
  });
});

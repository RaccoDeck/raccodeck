// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startHelpDocumentRuntime } from '../src/modules/help-center-enhancer/help-document-runtime';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';

declare const happyDOM: { setURL(value: string): void };
const state = vi.hoisted(() => ({
  get: vi.fn(), setting: vi.fn(), mount: vi.fn(),
  listeners: new Set<(changes: Record<string, unknown>, area: string) => void>(),
}));
vi.mock('wxt/browser', () => ({ browser: { storage: {
  local: { get: state.get },
  onChanged: { addListener: (listener: never) => state.listeners.add(listener), removeListener: (listener: never) => state.listeners.delete(listener) },
} } }));
vi.mock('../src/ui/i18n', () => ({ initializeLocale: async () => undefined }));
vi.mock('../src/core/storage/feature-toggles', () => ({ setFeatureSetting: state.setting }));
vi.mock('../src/modules/help-center-enhancer/help-center-search', () => ({ mountHelpCenterEnhancer: state.mount }));
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
let dispose: (() => void) | undefined;
function stored(enabled: unknown, wide = false) {
  return { featureToggles: { 'help-center-enhancer': enabled }, featureSettings: { 'help-center-enhancer': { wide } } };
}
function changed() { for (const listener of state.listeners) listener({ featureToggles: {} }, 'local'); }
beforeEach(() => {
  vi.clearAllMocks();
  state.get.mockResolvedValue(stored(false));
  state.setting.mockResolvedValue(undefined);
  state.mount.mockImplementation(() => ({ destroy: vi.fn(), setWide: vi.fn(), focusSearch: vi.fn() }));
  happyDOM.setURL('https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/example.html');
  document.body.innerHTML = '<article>Example article</article>';
});
afterEach(() => {
  dispose?.(); dispose = undefined;
  expect(state.listeners.size).toBe(0);
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  resetObserverBus(); document.body.replaceChildren();
});

describe('standalone Help lifecycle', () => {
  it.each([false, undefined, 'true', 1])('keeps an absent or invalid opt-in disabled: %s', async value => {
    state.get.mockResolvedValue(stored(value));
    dispose = startHelpDocumentRuntime(document); await settle();
    expect(state.mount).not.toHaveBeenCalled();
  });
  it('mounts only after opt-in, persists wide through the shared mutation service, and removes on disable', async () => {
    dispose = startHelpDocumentRuntime(document); await settle();
    state.get.mockResolvedValue(stored(true)); changed(); await settle();
    expect(state.mount).toHaveBeenCalledTimes(1);
    const options = state.mount.mock.calls[0][1];
    expect(options.wide).toBe(false);
    await options.onWideChange(true);
    expect(state.setting).toHaveBeenCalledWith('help-center-enhancer', 'wide', true);
    const controller = state.mount.mock.results[0].value;
    state.get.mockResolvedValue(stored(false)); changed(); await settle();
    expect(controller.destroy).toHaveBeenCalledOnce();
    document.body.append(document.createElement('p')); await settle();
    expect(state.mount).toHaveBeenCalledTimes(1);
  });
  it('handles article replacement and page-cache suspension without duplicate mounts', async () => {
    state.get.mockResolvedValue(stored(true)); dispose = startHelpDocumentRuntime(document); await settle();
    const first = state.mount.mock.results[0].value;
    document.body.innerHTML = '<article>Replacement</article>'; await settle();
    expect(first.destroy).toHaveBeenCalledOnce(); expect(state.mount).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('pagehide')); document.body.append(document.createElement('p')); await settle();
    expect(state.mount.mock.results[1].value.destroy).toHaveBeenCalledOnce(); expect(state.mount).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('pageshow')); await settle(); expect(state.mount).toHaveBeenCalledTimes(3);
  });
  it('discards late preference reads and fails closed after storage errors', async () => {
    let resolveLate!: (value: unknown) => void;
    state.get.mockImplementationOnce(() => new Promise(resolve => { resolveLate = resolve; }));
    dispose = startHelpDocumentRuntime(document); await settle();
    state.get.mockResolvedValue(stored(false)); changed(); await settle();
    resolveLate(stored(true)); await settle(); expect(state.mount).not.toHaveBeenCalled();
    state.get.mockResolvedValue(stored(true)); changed(); await settle(); expect(state.mount).toHaveBeenCalledOnce();
    state.get.mockRejectedValue(new Error('unavailable')); changed(); await settle();
    expect(state.mount.mock.results[0].value.destroy).toHaveBeenCalledOnce();
    dispose(); dispose();
  });
  it('does not initialize on business or unrelated documentation routes', async () => {
    happyDOM.setURL('https://fixture.netsuite.com/app/common/entity/customer.nl');
    dispose = startHelpDocumentRuntime(document); await settle();
    expect(state.get).not.toHaveBeenCalled(); expect(state.mount).not.toHaveBeenCalled();
  });
  it('revalidates same-document routes and native global-search availability', async () => {
    state.get.mockResolvedValue(stored(true)); dispose = startHelpDocumentRuntime(document); await settle();
    const originalOptions = state.mount.mock.calls[0][1];
    expect(originalOptions.onGlobalSearch).toBeUndefined();
    document.body.insertAdjacentHTML('beforeend', '<form method="get" action="/search/"><input type="search" name="q"></form>');
    await settle();
    expect(state.mount.mock.calls.at(-1)![1].onGlobalSearch).toBeTypeOf('function');
    happyDOM.setURL('https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/second.html');
    window.dispatchEvent(new Event('popstate')); await settle();
    expect(state.mount).toHaveBeenCalledTimes(3);
    await expect(originalOptions.onWideChange(true)).rejects.toThrow('Help article changed');
    happyDOM.setURL('https://docs.oracle.com/en/cloud/saas/other/example.html');
    window.dispatchEvent(new Event('popstate')); await settle();
    expect(state.mount.mock.results.at(-1)!.value.destroy).toHaveBeenCalledOnce();
  });
});

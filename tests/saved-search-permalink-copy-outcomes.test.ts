// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { entry } from '../src/modules/saved-search-filter-permalinks/module.entry';

const URL = 'https://1234567.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=42';
const COPIED_URL = `${URL}&rd_filter=eyJ2IjoxLCJzZWFyY2hJZCI6IjQyIiwiZmlsdGVycyI6e319`;
const scopes: LifecycleScope[] = [];
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); });
async function mount(surface: string) {
  (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(URL);
  document.body.innerHTML = '<div class="uir-button-bar"></div><form id="searchfilters"><div class="uir-filters-body"><select name="status"><option value="@NONE@">All</option></select></div></form>';
  const native = document.querySelector('select')!;
  const scope = new LifecycleScope(); scopes.push(scope);
  const close = vi.fn(); const context = { url: URL, scope };
  let root: ParentNode;
  if (surface === 'manual') {
    const panel = document.createElement('div'); document.body.append(panel); root = panel;
    await act(async () => { await entry.renderPanel!(panel, context, {
      close, openFeature: async () => { throw new Error('Unexpected feature navigation'); }, setBusy: () => {}, setStatus: () => {},
    }); });
  } else {
    await act(async () => { await entry.onEnable!(context); });
    root = document.getElementById('nsp-ssfp-container')!.shadowRoot!;
  }
  const button = root.querySelector<HTMLButtonElement>('[data-testid="share-filter-button"]')!;
  expect(button).not.toBeNull();
  return { button, close, scope, native, context, root };
}
function clipboard(writeText: ReturnType<typeof vi.fn>, fallback: (commandId: string) => boolean) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  document.execCommand = fallback;
}
function expectNoSuccess(button: HTMLButtonElement) {
  expect(button.textContent).not.toContain('Copied!');
  expect(document.querySelector('[data-nsp-shadow-surface="saved-search-filter-permalinks"]')).toBeNull();
}
afterEach(async () => {
  await act(async () => { entry.onDisable?.({ url: URL }); for (const scope of scopes.splice(0)) await scope.dispose(); });
  document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});
describe.each(['manual', 'inline'])('truthful %s permalink copy', (surface) => {
  it.each(['false', 'throw'])('does not announce success after clipboard rejection and fallback %s', async (failure) => {
    const write = vi.fn().mockRejectedValue(new Error('synthetic clipboard refusal'));
    clipboard(write, vi.fn(() => { if (failure === 'throw') throw new Error('synthetic fallback refusal'); return false; }));
    const { button, close, native } = await mount(surface);
    await act(async () => { button.click(); });
    expectNoSuccess(button); expect(close).not.toHaveBeenCalled(); expect(button.disabled).toBe(false);
    const status = button.parentNode?.querySelector('[role="status"]');
    expect(status?.getAttribute('aria-live')).toBe('polite'); expect(status?.textContent).toContain('Copy failed');
    expect(document.querySelectorAll('textarea')).toHaveLength(0);
    expect(document.querySelector('select')).toBe(native); expect(native.value).toBe('@NONE@');
    expect(write).toHaveBeenCalledExactlyOnceWith(COPIED_URL);
  });
  it.each(['native', 'fallback'])('announces a successful %s copy of the exact URL once', async (transport) => {
    const write = transport === 'native' ? vi.fn().mockResolvedValue(undefined) : vi.fn().mockRejectedValue(new Error('refused'));
    const fallback = vi.fn(() => {
      const selected = document.activeElement as HTMLTextAreaElement;
      expect(selected.tagName).toBe('TEXTAREA'); expect(selected.value).toBe(COPIED_URL);
      expect(selected.selectionStart).toBe(0); expect(selected.selectionEnd).toBe(COPIED_URL.length);
      return true;
    }); clipboard(write, fallback);
    const { button, close, native } = await mount(surface);
    await act(async () => { button.click(); });
    expect(write).toHaveBeenCalledExactlyOnceWith(COPIED_URL);
    expect(fallback).toHaveBeenCalledTimes(transport === 'fallback' ? 1 : 0);
    expect(button.textContent).toContain('Copied!'); expect(close).toHaveBeenCalledTimes(surface === 'manual' ? 1 : 0);
    expect(document.querySelector('[data-nsp-shadow-surface="saved-search-filter-permalinks"]')?.shadowRoot?.textContent).toContain('Permalink Copied!');
    expect(document.querySelector('select')).toBe(native); expect(native.value).toBe('@NONE@');
  });
  it('allows a failed copy to succeed only after an explicit retry', async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error('refused')).mockResolvedValueOnce(undefined);
    clipboard(write, vi.fn().mockReturnValue(false)); const { button, close } = await mount(surface);
    await act(async () => { button.click(); }); expectNoSuccess(button); expect(close).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledTimes(1);
    await act(async () => { button.click(); }); expect(write).toHaveBeenCalledTimes(2);
    expect(button.textContent).toContain('Copied!'); expect(close).toHaveBeenCalledTimes(surface === 'manual' ? 1 : 0);
  });
  it('does not issue a second clipboard write while the first gesture is pending', async () => {
    let finish!: () => void; const write = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    clipboard(write, vi.fn().mockReturnValue(false)); const { button } = await mount(surface);
    await act(async () => { button.click(); button.click(); }); expect(write).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true); expectNoSuccess(button);
    await act(async () => { finish(); }); expect(button.textContent).toContain('Copied!');
  });
  it.each(['disable', 'dispose'])('does not resurrect owned UI after %s during a pending copy', async (ending) => {
    let finish!: () => void; const write = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    clipboard(write, vi.fn().mockReturnValue(false)); const { button, close, scope, native, context } = await mount(surface);
    await act(async () => { button.click(); });
    await act(async () => { if (ending === 'disable') entry.onDisable?.(context); else await scope.dispose(); });
    await act(async () => { finish(); }); expectNoSuccess(button); expect(close).not.toHaveBeenCalled();
    expect(document.querySelector('select')).toBe(native); expect(native.value).toBe('@NONE@');
  });
  it('does not start fallback after disabling a pending clipboard request that later rejects', async () => {
    let reject!: (error: Error) => void;
    const write = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    const fallback = vi.fn().mockReturnValue(true); clipboard(write, fallback);
    const { button, close, context } = await mount(surface);
    await act(async () => { button.click(); entry.onDisable?.(context); reject(new Error('late refusal')); });
    expect(fallback).not.toHaveBeenCalled(); expectNoSuccess(button); expect(close).not.toHaveBeenCalled();
  });
  it('does not start fallback after its rendered surface detaches while the clipboard request is pending', async () => {
    let reject!: (error: Error) => void; const write = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    const fallback = vi.fn().mockReturnValue(true); clipboard(write, fallback);
    const { button, close, root } = await mount(surface);
    await act(async () => { button.click(); });
    if (surface === 'inline') document.querySelector('.uir-button-bar')!.remove();
    else (root as HTMLElement).remove();
    await act(async () => { reject(new Error('late refusal')); });
    expect(fallback).not.toHaveBeenCalled(); expect(document.querySelectorAll('textarea')).toHaveLength(0);
    expectNoSuccess(button); expect(close).not.toHaveBeenCalled();
  });
  it('does not copy after a native focus listener retires the owner during fallback focus', async () => {
    const fallback = vi.fn().mockReturnValue(true); clipboard(vi.fn().mockRejectedValue(new Error('refused')), fallback);
    const { button, close, native, context } = await mount(surface);
    const retire = (event: Event) => { if ((event.target as Element).tagName === 'TEXTAREA') entry.onDisable?.(context); };
    document.addEventListener('focusin', retire);
    try { await act(async () => { button.click(); }); }
    finally { document.removeEventListener('focusin', retire); }
    expect(fallback).not.toHaveBeenCalled(); expect(document.querySelectorAll('textarea')).toHaveLength(0);
    expectNoSuccess(button); expect(close).not.toHaveBeenCalled();
    expect(document.querySelector('select')).toBe(native); expect(native.value).toBe('@NONE@');
  });
  it('restores native focus and removes its temporary textarea when fallback throws', async () => {
    clipboard(vi.fn().mockRejectedValue(new Error('refused')), vi.fn(() => { throw new Error('fallback refused'); }));
    const { button, native } = await mount(surface); native.focus();
    await act(async () => { button.click(); });
    expect(document.querySelectorAll('textarea')).toHaveLength(0); expect(document.activeElement).toBe(native);
    expectNoSuccess(button);
  });
  it('restores the current native focus rather than focus from before the asynchronous clipboard wait', async () => {
    let reject!: (error: Error) => void; const write = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    clipboard(write, vi.fn().mockReturnValue(false)); const { button, native } = await mount(surface);
    const other = document.createElement('input'); other.value = 'unchanged'; document.body.append(other); native.focus();
    await act(async () => { button.click(); }); other.focus();
    await act(async () => { reject(new Error('refused')); });
    expect(document.activeElement).toBe(other); expect(other.value).toBe('unchanged'); expect(native.value).toBe('@NONE@');
  });
});

it('disposing the manual panel leaves the inline copy owner usable', async () => {
  const write = vi.fn().mockResolvedValue(undefined); clipboard(write, vi.fn().mockReturnValue(false));
  const { button, native } = await mount('inline');
  const panelScope = new LifecycleScope(); scopes.push(panelScope);
  const panel = document.createElement('div'); document.body.append(panel);
  await act(async () => { await entry.renderPanel!(panel, { url: URL, scope: panelScope }, {
    close: () => {}, openFeature: async () => { throw new Error('Unexpected navigation'); }, setBusy: () => {}, setStatus: () => {},
  }); await panelScope.dispose(); });
  await act(async () => { button.click(); });
  expect(write).toHaveBeenCalledExactlyOnceWith(COPIED_URL); expect(button.textContent).toContain('Copied!');
  expect(document.querySelector('select')).toBe(native); expect(native.value).toBe('@NONE@');
});

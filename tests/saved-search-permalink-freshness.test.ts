// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { Window } from 'happy-dom';
import type { FeatureContext } from '../src/core/feature-contract';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';
import { closeActiveToast, entry, extractSearchFilterState } from '../src/modules/saved-search-filter-permalinks/module.entry';
const url = 'https://1234567.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=42';
const encodedA = 'eyJ2IjoxLCJzZWFyY2hJZCI6IjQyIiwiZmlsdGVycyI6eyJzdGF0dXMiOiJBIn19';
const encodedB = 'eyJ2IjoxLCJzZWFyY2hJZCI6IjQyIiwiZmlsdGVycyI6eyJzdGF0dXMiOiJCIn19';
const scopes: LifecycleScope[] = [];
function setUrl(value: string) { (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(value); }
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); setUrl(url); });
afterEach(async () => { await act(async () => { entry.onDisable?.({ url }); for (const scope of scopes.splice(0)) await scope.dispose(); }); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function mount(surface: string, currentUrl = url, extra: Partial<FeatureContext> = {}, nativeSearchId?: string) {
  document.body.innerHTML = '<div class="uir-button-bar"></div><form id="searchfilters"><div class="uir-filters-body"><input name="status" value="A"><input name="entity" value=""><select name="tags" multiple><option value="one">One</option><option value="two">Two</option></select></div></form>';
  if (nativeSearchId !== undefined) { const identity = document.createElement('input'); identity.type = 'hidden'; identity.name = 'searchid'; identity.value = nativeSearchId; document.body.append(identity); }
  const scope = new LifecycleScope(); scopes.push(scope); const close = vi.fn();
  const context = { url: currentUrl, scope, ...extra }; let root: ParentNode;
  if (surface === 'manual') { const container = document.createElement('div'); document.body.append(container); root = container;
    await act(async () => { await entry.renderPanel!(container, context, { close, openFeature: async () => {}, setBusy: () => {}, setStatus: () => {} }); });
  } else { await act(async () => { await entry.onEnable!(context); }); root = document.getElementById('nsp-ssfp-container')!.shadowRoot!; }
  const button = root.querySelector<HTMLButtonElement>('[data-testid="share-filter-button"]')!;
  const status = document.querySelector<HTMLInputElement>('[name="status"]')!; const entity = document.querySelector<HTMLInputElement>('[name="entity"]')!;
  return { scope, context, root, button, status, entity, close };
}
function clipboard(write = vi.fn().mockResolvedValue(undefined), fallback = vi.fn().mockReturnValue(false)) { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } }); document.execCommand = fallback; return { write, fallback }; }
function count(button: HTMLButtonElement) { return button.getAttribute('aria-label'); }
describe.each(['manual', 'inline'])('fresh %s permalink', (surface) => {
  it('copies the exact click-time B filter rather than opening-time A', async () => {
    const { write } = clipboard(); const { button, status } = await mount(surface); status.value = 'B';
    await act(async () => { button.click(); }); expect(write).toHaveBeenCalledExactlyOnceWith(`${url}&rd_filter=${encodedB}`);
  });
  it('updates native-event counts 1 to 2 to 0 while preserving the button, focus and native nodes', async () => {
    clipboard(); const { button, status, entity, root } = await mount(surface); status.focus();
    expect(count(button)).toContain('1 active filter');
    await act(async () => { entity.value = 'X'; entity.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(count(button)).toContain('2 active filters');
    await act(async () => { status.value = ''; entity.value = ''; status.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(count(button)).toBe('Share Filtered View: Copy search permalink');
    expect(root.querySelector('[data-testid="share-filter-button"]')).toBe(button); expect(document.activeElement).toBe(status);
    expect(document.querySelector('[name="entity"]')).toBe(entity);
  });
  it('refuses a still-connected old owner after the search URL changes', async () => {
    const { write, fallback } = clipboard(); const { button, close } = await mount(surface);
    setUrl(url.replace('42', '43')); await act(async () => { button.click(); });
    expect(write).not.toHaveBeenCalled(); expect(fallback).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
    expect(button.textContent).not.toContain('Copied!');
  });
  it('keeps pending payload and toast count immutable while event-driven count updates', async () => {
    let finish!: () => void; const { write } = clipboard(vi.fn(() => new Promise<void>((resolve) => { finish = resolve; })));
    const { button, status, entity } = await mount(surface);
    await act(async () => { button.click(); });
    await act(async () => { status.value = 'B'; entity.value = 'X'; entity.dispatchEvent(new Event('input', { bubbles: true })); button.click(); });
    expect(button.disabled).toBe(true); expect(count(button)).toContain('2 active filters');
    expect(write).toHaveBeenCalledExactlyOnceWith(`${url}&rd_filter=${encodedA}`);
    await act(async () => { finish(); });
    expect(document.querySelector('[data-nsp-shadow-surface="saved-search-filter-permalinks"]')?.shadowRoot?.textContent).toContain(surface === 'manual' ? '1 filter' : '1 active filter');
  });
  it('counts a multiselect as one filter key and refreshes reset after the native default action', async () => {
    clipboard(); const { button, status, entity } = await mount(surface);
    const tags = document.querySelector<HTMLSelectElement>('[name="tags"]')!;
    // happy-dom caches selectedOptions against its option-node array; replace
    // the native options to exercise selection without depending on that cache.
    await act(async () => { tags.innerHTML = '<option value="one" selected>One</option><option value="two" selected>Two</option>'; tags.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(count(button)).toContain('2 active filters');
    await act(async () => { status.value = ''; entity.value = ''; tags.innerHTML = ''; status.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(count(button)).toBe('Share Filtered View: Copy search permalink');
    await act(async () => { (document.getElementById('searchfilters') as HTMLFormElement).reset(); await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect(status.value).toBe('A'); expect(count(button)).toContain('1 active filter');
  });
  it('tracks the default reset of a generic native form containing the filter body', async () => {
    clipboard(); const { button, status, entity } = await mount(surface);
    const form = document.getElementById('searchfilters') as HTMLFormElement; form.id = 'main_form';
    await act(async () => { status.value = 'B'; entity.value = 'X'; entity.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(count(button)).toContain('2 active filters');
    await act(async () => { form.reset(); await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect(status.value).toBe('A'); expect(entity.value).toBe('');
    expect(count(button)).toContain('1 active filter');
  });
  it.each(['resolve', 'reject'])('does not complete or fall back after navigation during a pending request that will %s', async (outcome) => {
    let finish!: () => void; let fail!: (error: Error) => void;
    const { write, fallback } = clipboard(vi.fn(() => new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; })), vi.fn().mockReturnValue(true));
    const { button, close } = await mount(surface); await act(async () => { button.click(); });
    setUrl(url.replace('42', '43'));
    await act(async () => { if (outcome === 'resolve') finish(); else fail(new Error('late refusal')); });
    expect(write).toHaveBeenCalledTimes(1); expect(fallback).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
    expect(button.textContent).not.toContain('Copied!'); expect(document.querySelector('[data-nsp-shadow-surface="saved-search-filter-permalinks"]')).toBeNull();
  });
  it('allows a new owner on search43 without reactivating the old owner', async () => {
    const { write } = clipboard(); const old = await mount(surface); setUrl(url.replace('42', '43'));
    await act(async () => { old.button.click(); }); expect(write).not.toHaveBeenCalled();
    await act(async () => { await old.scope.dispose(); });
    const fresh = await mount(surface, url.replace('42', '43'));
    await act(async () => { fresh.button.click(); });
    expect(write).toHaveBeenCalledExactlyOnceWith(`${url.replace('42', '43')}&rd_filter=eyJ2IjoxLCJzZWFyY2hJZCI6IjQzIiwiZmlsdGVycyI6eyJzdGF0dXMiOiJBIn19`);
  });
  it('ignores owned UI events without modifying native filters or dispatching extra native events', async () => {
    clipboard(); const { button, status, entity, root } = await mount(surface); let events = 0;
    status.addEventListener('input', () => events++);
    const owned = document.createElement('input'); owned.setAttribute('data-nsp-injected', 'synthetic-other-owner'); owned.name = 'noise'; owned.value = 'X';
    document.querySelector('.uir-filters-body')!.append(owned);
    await act(async () => { entity.value = 'X'; owned.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(count(button)).toContain('1 active filter');
    await act(async () => { status.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(count(button)).toContain('2 active filters'); expect(events).toBe(1);
    expect(root.querySelector('[data-testid="share-filter-button"]')).toBe(button); expect(status.value).toBe('A'); expect(entity.value).toBe('X');
  });
  it('refuses an opening context URL that does not match the actual business host', async () => {
    const { write, fallback } = clipboard(); const { button } = await mount(surface, url.replace('42', '43'));
    await act(async () => { button.click(); }); expect(write).not.toHaveBeenCalled(); expect(fallback).not.toHaveBeenCalled();
  });
  it('refuses a replacement document root even when its old UI is retained and connected', async () => {
    const { write } = clipboard(); const { button } = await mount(surface);
    const old = document.documentElement; const replacement = document.createElement('html');
    replacement.append(document.head, document.body); old.remove(); document.append(replacement);
    expect(button.isConnected).toBe(true); await act(async () => { button.click(); }); expect(write).not.toHaveBeenCalled();
  });
  it('refuses an owner moved to another document even when both URLs are unchanged', async () => {
    const { write } = clipboard(); const { button, root, scope } = await mount(surface); const child = new Window({ url });
    try {
      const owner = surface === 'inline' ? (root as ShadowRoot).host : root as HTMLElement;
      child.document.body.append(owner as unknown as Parameters<typeof child.document.body.append>[0]);
      expect(button.isConnected).toBe(true); expect(owner.ownerDocument).not.toBe(document);
      await act(async () => { button.click(); }); expect(write).not.toHaveBeenCalled();
    } finally { await act(async () => { await scope.dispose(); }); await child.happyDOM.close(); }
  });
  it('refuses to adopt a native identity inserted after opening when the URL declares none', async () => {
    const noQuery = url.split('?')[0]; setUrl(noQuery); const { write } = clipboard();
    const { button } = await mount(surface, noQuery);
    const identity = document.createElement('input'); identity.type = 'hidden'; identity.name = 'searchid'; identity.value = '43'; document.body.append(identity);
    await act(async () => { button.click(); }); expect(write).not.toHaveBeenCalled();
  });
  it('allows a new owner with a matching native fallback identity without inventing a path ID', async () => {
    const noQuery = url.split('?')[0]; setUrl(noQuery); const { write } = clipboard();
    const { button } = await mount(surface, noQuery, {}, '43');
    await act(async () => { button.click(); }); expect(write).toHaveBeenCalledExactlyOnceWith(`${noQuery}?rd_filter=eyJ2IjoxLCJzZWFyY2hJZCI6IjQzIiwiZmlsdGVycyI6eyJzdGF0dXMiOiJBIn19`);
  });
  it('keeps declared URL identity precedence over the unused native fallback', async () => {
    const { write } = clipboard(); const { button } = await mount(surface, url, {}, '43');
    await act(async () => { button.click(); }); expect(write).toHaveBeenCalledExactlyOnceWith(`${url}&rd_filter=${encodedA}`);
  });
  it.each(['searchid=bad!&id=42', 'searchid=42&id=bad!', 'searchid=bad!&searchid=42', 'searchid=&searchid=42'])('refuses an invalid or ineffective first declared identity beside a contradictory native fallback: %s', async (query) => {
    const current = `${url.split('?')[0]}?${query}`; setUrl(current);
    const { write, fallback } = clipboard(); const { button, close } = await mount(surface, current, {}, '43');
    await act(async () => { button.click(); });
    expect(write).not.toHaveBeenCalled(); expect(fallback).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
    expect(button.textContent).not.toContain('Copied!');
  });
  it('preserves a single empty searchid with a valid id parameter', async () => {
    const current = `${url.split('?')[0]}?searchid=&id=42`; setUrl(current);
    const { write } = clipboard(); const { button } = await mount(surface, current, {}, '43');
    await act(async () => { button.click(); }); expect(write).toHaveBeenCalledExactlyOnceWith(`${current}&rd_filter=${encodedA}`);
  });
  it.each(['before-click', 'pending-resolve', 'pending-reject'])('rejects a changed native fallback identity at %s', async (phase) => {
    const noQuery = url.split('?')[0]; setUrl(noQuery);
    let finish!: () => void; let fail!: (error: Error) => void;
    const { write, fallback } = clipboard(vi.fn(() => new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; })), vi.fn().mockReturnValue(true));
    const { button, close } = await mount(surface, noQuery, {}, '43');
    if (phase !== 'before-click') await act(async () => { button.click(); });
    (document.querySelector('input[name="searchid"]') as HTMLInputElement).value = '44';
    await act(async () => { if (phase === 'before-click') button.click(); else if (phase === 'pending-resolve') finish(); else fail(new Error('late refusal')); });
    expect(write).toHaveBeenCalledTimes(phase === 'before-click' ? 0 : 1); expect(fallback).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
    expect(button.textContent).not.toContain('Copied!'); expect(document.querySelector('[data-nsp-shadow-surface="saved-search-filter-permalinks"]')).toBeNull();
  });
});

it('preserves the existing Next manual results path with native filter capture', async () => {
  const next = 'https://1234567.app.netsuite.com/next/search/42?searchid=42'; setUrl(next);
  const { write } = clipboard(); const { button, status } = await mount('manual', next); status.value = 'B';
  await act(async () => { button.click(); }); expect(write).toHaveBeenCalledExactlyOnceWith(`${next}&rd_filter=${encodedB}`);
});

it('extracts native input/select/textarea values from a separate document', async () => {
  const child = new Window({ url });
  try {
    child.document.body.innerHTML = '<form id="searchfilters"><input name="status" value="B"><select name="kind"><option value="x" selected>X</option></select><textarea name="memo">Iframe memo</textarea></form>';
    // happy-dom shares native constructors across Window instances; genuine
    // browser-realm discrimination is qualified by the separate iframe probe.
    expect(extractSearchFilterState(child.document as unknown as Document, url)).toEqual({ v: 1, searchId: '42', filters: { status: 'B', kind: 'x', memo: 'Iframe memo' } });
  } finally { await child.happyDOM.close(); }
});

it('does not ignore an actual pageContext business host when the panel document claims another search', async () => {
  const business = new Window({ url }); setUrl(url.replace('42', '43'));
  try {
    const pageContext = resolveNetSuitePageContext(business.document as unknown as Document);
    expect(pageContext.hostDocument).toBe(business.document);
    const { write, fallback } = clipboard();
    const { button, scope } = await mount('manual', url.replace('42', '43'), { pageContext });
    await act(async () => { button.click(); });
    expect(write).not.toHaveBeenCalled(); expect(fallback).not.toHaveBeenCalled();
    await act(async () => { await scope.dispose(); });
  } finally { await business.happyDOM.close(); }
});

it('keeps a matching pageContext-only host and panel usable without an adapter', async () => {
  const business = new Window({ url });
  try {
    const pageContext = resolveNetSuitePageContext(business.document as unknown as Document);
    const { write } = clipboard(); const { button, scope } = await mount('manual', url, { pageContext });
    await act(async () => { button.click(); }); expect(write).toHaveBeenCalledExactlyOnceWith(`${url}&rd_filter=${encodedA}`);
    await act(async () => { await scope.dispose(); });
  } finally { await act(async () => { closeActiveToast(); }); await business.happyDOM.close(); }
});

it.each(['42', '43'])('aligns a query-less host extractor with declared content42 and native fallback%s', async (nativeId) => {
  const hostUrl = 'https://1234567.app.netsuite.com/next/search/42'; const business = new Window({ url: hostUrl });
  try {
    const pageContext = resolveNetSuitePageContext(business.document as unknown as Document);
    const { write, fallback } = clipboard(); const { button, scope } = await mount('manual', hostUrl, { pageContext }, nativeId);
    await act(async () => { button.click(); });
    if (nativeId === '42') expect(write).toHaveBeenCalledExactlyOnceWith(`${hostUrl}?rd_filter=${encodedA}`);
    else { expect(write).not.toHaveBeenCalled(); expect(fallback).not.toHaveBeenCalled(); }
    await act(async () => { await scope.dispose(); });
  } finally { await act(async () => { closeActiveToast(); }); await business.happyDOM.close(); }
});

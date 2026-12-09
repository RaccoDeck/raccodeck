// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { renderSearchResultColumnInspectorPanel } from '../src/modules/search-result-column-inspector/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';

const url = 'https://fixture.app.netsuite.com/app/common/search/adhocsearchresults.nl';
let scope: LifecycleScope;
const ownedWindows: Window[] = [];
function mount(doc = document) {
  doc.body.innerHTML = '<table id="div__body"><thead><tr><th data-column-id="name">Name</th><th data-column-id="status">Status</th></tr></thead><tbody><tr><td>Example</td><td>Active</td></tr></tbody></table>';
  const panel = doc.createElement('section'); doc.body.append(panel);
  renderSearchResultColumnInspectorPanel(panel, url, doc, { url, scope });
  return { panel, button: panel.querySelector('button')!, status: () => panel.querySelector('[role="status"]')?.textContent ?? '' };
}
function clipboard(doc: Document, writeText?: (value: string) => Promise<void>) {
  Object.defineProperty(doc.defaultView!.navigator, 'clipboard', { configurable: true, value: writeText ? { writeText } : undefined });
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
beforeEach(() => { (window as any).happyDOM.setURL(url); scope = new LifecycleScope(); });
afterEach(async () => {
  await scope.dispose(); document.body.replaceChildren();
  for (const owner of ownedWindows.splice(0)) await owner.happyDOM.close();
  vi.useRealTimers(); vi.restoreAllMocks();
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
});

describe('Inspector clipboard outcome through the rendered button', () => {
  it.each(['absent', 'reject', 'throw'] as const)('reports %s API failure without selection fallback', async mode => {
    clipboard(document, mode === 'absent' ? undefined : () => {
      if (mode === 'throw') throw Error('Synthetic API exception');
      return Promise.reject(Error('Synthetic API rejection'));
    });
    const selection = vi.spyOn(document, 'getSelection');
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    const view = mount(); view.button.click(); await settle();
    expect(view.status()).toBe('Copy failed. Try again.');
    expect(view.button.disabled).toBe(false); expect(view.button.getAttribute('aria-busy')).toBe('false');
    expect(document.querySelector('textarea')).toBeNull(); expect(selection).not.toHaveBeenCalled(); expect(focus).not.toHaveBeenCalled();
  });
  it('writes exact nonempty provenance Markdown to the owner API and reports resolution', async () => {
    let value = ''; clipboard(document, async text => { value = text; });
    const view = mount(); view.button.click();
    expect(view.button.disabled).toBe(true); expect(view.status()).toBe('Copying…');
    await settle();
    expect(value).toBe('Identifiers and sources are page evidence only; they do not verify NetSuite record-schema field IDs.\n\n| Index | Label | Rendered Identifier | Source | Sort | Summary |\n| --- | --- | --- | --- | --- | --- |\n| 1 | Name | name | data-column-id |  |  |\n| 2 | Status | status | data-column-id |  |  |');
    expect(view.status()).toBe('Copied to clipboard.'); expect(view.button.disabled).toBe(false);
  });
  it('keeps the native write reserved after the UI deadline until actual settlement', async () => {
    vi.useFakeTimers(); let calls = 0;
    let finish!: () => void;
    clipboard(document, () => { calls++; return calls === 1 ? new Promise<void>(resolve => { finish = resolve; }) : Promise.resolve(); });
    const view = mount(); view.button.click(); view.button.dispatchEvent(new Event('click'));
    try {
      expect(calls).toBe(1); await vi.advanceTimersByTimeAsync(5000);
      expect(view.status()).toBe('Copy failed. Try again.');
      view.button.dispatchEvent(new Event('click')); await settle();
      expect(calls).toBe(1); expect(view.button.disabled).toBe(true); expect(vi.getTimerCount()).toBe(0);
      finish(); await settle();
      expect(view.status()).toBe('Copy failed. Try again.'); // No late success from timed-out attempt1.
      expect(view.button.disabled).toBe(false);
      view.button.click(); await settle(); expect(calls).toBe(2);
      expect(view.status()).toBe('Copied to clipboard.');
    } finally { finish(); await settle(); }
  });
  it.each(['resolve', 'reject'] as const)('retains the Document reservation across panel disposal/reopen until native %s', async outcome => {
    let finish!: () => void, calls = 0;
    clipboard(document, () => {
      calls++;
      return calls === 1 ? new Promise<void>((resolve, reject) => { finish = () => outcome === 'resolve' ? resolve() : reject(Error('Synthetic late rejection')); }) : Promise.resolve();
    });
    const old = mount(); old.button.click();
    try {
      await scope.dispose(); scope = new LifecycleScope(); const fresh = mount();
      fresh.button.click(); fresh.button.dispatchEvent(new Event('click')); await settle();
      expect(calls).toBe(1); expect(fresh.button.disabled).toBe(true);
      finish(); await settle();
      expect(old.panel.textContent).not.toContain('Copied to clipboard.');
      expect(fresh.status()).not.toBe('Copied to clipboard.'); expect(fresh.button.disabled).toBe(false);
      fresh.button.click(); await settle(); expect(calls).toBe(2);
      expect(fresh.status()).toBe('Copied to clipboard.');
    } finally { finish(); await settle(); }
  });
  it.each(['dispose', 'disconnect', 'replace', 'drift', 'navigation', 'rerender'] as const)('suppresses late resolution after %s', async mode => {
    let finish!: () => void, calls = 0;
    clipboard(document, () => { calls++; return new Promise<void>(resolve => { finish = resolve; }); });
    const view = mount(); view.button.click();
    if (mode === 'dispose') await scope.dispose();
    if (mode === 'disconnect') view.panel.remove();
    if (mode === 'replace') { const table = document.querySelector('table')!; table.replaceWith(table.cloneNode(true)); }
    if (mode === 'drift') document.querySelector('th')!.textContent = 'Changed';
    if (mode === 'navigation') (window as any).happyDOM.setURL(url + '?changed=T');
    if (mode === 'rerender') renderSearchResultColumnInspectorPanel(view.panel, url, document, { url, scope });
    finish(); await settle();
    expect(view.panel.textContent).not.toContain('Copied to clipboard.');
    // Old connected controls cannot initiate another attempt.
    view.button.dispatchEvent(new Event('click')); await settle();
    expect(calls).toBe(1);
    expect(view.panel.textContent).not.toContain('Copied to clipboard.');
  });
  it('uses a separate panel owner Document without redirecting to the host clipboard', async () => {
    const owner = new Window({ url }); ownedWindows.push(owner);
    let other = ''; let hostCalls = 0;
    clipboard(document, async () => { hostCalls++; });
    clipboard(owner.document as unknown as Document, async text => { other = text; });
    const view = mount(owner.document as unknown as Document); view.button.click(); await settle();
    expect(other).toContain('| 1 | Name | name | data-column-id |'); expect(hostCalls).toBe(0);
    expect(view.status()).toBe('Copied to clipboard.');
  });
  it('does not block a different owner Document while the original native write is pending', async () => {
    const owner = new Window({ url }); ownedWindows.push(owner);
    let finish!: () => void, firstCalls = 0, otherCalls = 0;
    clipboard(document, () => { firstCalls++; return new Promise<void>(resolve => { finish = resolve; }); });
    clipboard(owner.document as unknown as Document, async () => { otherCalls++; });
    const first = mount(); first.button.click();
    try {
      const other = mount(owner.document as unknown as Document); other.button.click(); await settle();
      expect(firstCalls).toBe(1); expect(otherCalls).toBe(1);
      expect(other.status()).toBe('Copied to clipboard.'); expect(first.status()).toBe('Copying…');
    } finally { finish(); await settle(); }
  });
});

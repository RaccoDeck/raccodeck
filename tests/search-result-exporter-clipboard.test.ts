// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import exporter, { renderSearchResultExporterPanel } from '../src/modules/search-result-exporter/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';

const url = 'https://fixture.app.netsuite.com/app/common/search/adhocsearchresults.nl';
let scope: LifecycleScope;
const owners: Window[] = [], settleNative: Array<() => void> = [];
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
function deferred() {
  let resolve!: () => void, reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  settleNative.push(resolve); return { promise, resolve, reject };
}
function api(doc: Document, writeText?: (text: string) => Promise<void>) {
  const readText = vi.fn(() => { throw Error('Readback forbidden'); });
  Object.defineProperty(doc.defaultView!.navigator, 'clipboard', { configurable: true, value: writeText ? { writeText, readText } : undefined });
  return readText;
}
function mount(doc = document, throughEntry = false) {
  doc.body.innerHTML = '<table id="div__body"><thead><tr><th data-column-id="memo">Memo</th><th data-column-id="status">Status</th></tr></thead><tbody><tr><td>=1+2</td><td>a,"b"</td></tr></tbody></table>';
  const panel = doc.createElement('section'); doc.body.append(panel);
  if (throughEntry) exporter.renderPanel!(panel, { url, scope }, {
    close() {}, openFeature: async () => {}, setBusy() {}, setStatus() {},
  });
  else renderSearchResultExporterPanel(panel, url, doc, { url, scope });
  const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).filter(button => /^Copy (CSV|JSON|Markdown)$/.test(button.textContent ?? ''));
  return { panel, buttons, table: Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === 'Copy table')!, csv: buttons.find(button => button.textContent === 'Copy CSV')!,
    json: buttons.find(button => button.textContent === 'Copy JSON')!, md: buttons.find(button => button.textContent === 'Copy Markdown')!,
    status: () => panel.querySelector('[data-nsp-export-copy-status]')?.textContent ?? '' };
}
beforeEach(() => { (window as any).happyDOM.setURL(url); scope = new LifecycleScope(); });
afterEach(async () => {
  await scope.dispose(); for (const finish of settleNative.splice(0)) finish(); await settle();
  document.body.replaceChildren(); for (const owner of owners.splice(0)) await owner.happyDOM.close();
  vi.useRealTimers(); vi.restoreAllMocks(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
});

describe('Exporter clipboard through real rendered controls and panel scope', () => {
  function richApi(doc: Document, write: () => Promise<void> = async () => undefined) {
    const payloads: Record<string, Blob>[] = [];
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(doc.defaultView!, 'ClipboardItem', { configurable: true, value: class {
      constructor(data: Record<string, Blob>) { payloads.push(data); }
    } });
    Object.defineProperty(doc.defaultView!.navigator, 'clipboard', { configurable: true, value: { write: vi.fn(write), writeText } });
    return { payloads, writeText };
  }

  it('copies the captured report as one dual-format table item', async () => {
    const { payloads, writeText } = richApi(document);
    const view = mount(); view.table.click(); await settle();
    expect(view.status()).toBe('Copied to clipboard.'); expect(payloads).toHaveLength(1);
    expect(await payloads[0]['text/plain'].text()).toBe("Memo\tStatus\r\n'=1+2\t\"a,\"\"b\"\"\"");
    expect(await payloads[0]['text/html'].text()).toContain('<td>&#39;=1+2</td><td>a,&quot;b&quot;</td>');
    expect(writeText).not.toHaveBeenCalled(); expect(view.table.querySelector('svg')).not.toBeNull();
  });

  it.each(['absent', 'reject', 'throw'] as const)('reports rich clipboard %s honestly without a text fallback', async mode => {
    const { writeText } = richApi(document, () => {
      if (mode === 'throw') throw Error('thrown');
      return Promise.reject(Error('denied'));
    });
    if (mode === 'absent') Object.defineProperty(window, 'ClipboardItem', { configurable: true, value: undefined });
    const view = mount(); view.table.click(); await settle();
    expect(view.status()).toBe('Table copy failed or is unavailable. Use Copy CSV for text only.');
    expect(view.table.disabled).toBe(false); expect(writeText).not.toHaveBeenCalled();
  });

  it.each(['resolve', 'reject'] as const)('keeps rich and text actions reserved after timeout/close until native %s', async outcome => {
    vi.useFakeTimers(); const native = deferred();
    const { payloads, writeText } = richApi(document, () => native.promise);
    const old = mount(); old.table.click(); old.csv.dispatchEvent(new Event('click'));
    await vi.advanceTimersByTimeAsync(5001);
    expect(old.table.disabled).toBe(true); expect(old.status()).toContain('Use Copy CSV');
    await scope.dispose(); scope = new LifecycleScope(); const fresh = mount();
    fresh.table.dispatchEvent(new Event('click')); fresh.csv.dispatchEvent(new Event('click'));
    expect(payloads).toHaveLength(1); expect(writeText).not.toHaveBeenCalled();
    if (outcome === 'resolve') native.resolve(); else native.reject(Error('late'));
    await settle(); expect(fresh.table.disabled).toBe(false); expect(fresh.status()).not.toBe('Copied to clipboard.');
    fresh.csv.click(); await settle(); expect(writeText).toHaveBeenCalledOnce();
  });

  it.each(['table', 'source', 'route', 'off', 'frame'] as const)('refuses stale rich clipboard after %s changes', async change => {
    const native = deferred(); const { payloads } = richApi(document, () => native.promise);
    let view: ReturnType<typeof mount>;
    if (change === 'frame') {
      document.body.innerHTML = '<iframe></iframe>';
      const frame = document.querySelector('iframe')!;
      const owner = frame.contentDocument!;
      richApi(owner, () => native.promise);
      view = mount(owner); view.table.click(); frame.remove();
    } else {
      view = mount(); view.table.click();
      if (change === 'table') { const table = document.querySelector('#div__body')!; table.replaceWith(table.cloneNode(true)); }
      if (change === 'source') document.querySelector('#div__body td')!.textContent = 'changed';
      if (change === 'route') (window as any).happyDOM.setURL(url + '?page=2');
      if (change === 'off') await scope.dispose();
    }
    native.resolve(); await settle(); view.table.dispatchEvent(new Event('click')); await settle();
    expect(view.status()).not.toBe('Copied to clipboard.'); expect(payloads.length).toBeLessThanOrEqual(1);
  });
  it.each(['absent', 'reject', 'throw'] as const)('reports %s without fallback focus, selection or readback', async mode => {
    const readback = api(document, mode === 'absent' ? undefined : () => {
      if (mode === 'throw') throw Error('Synthetic clipboard exception');
      return Promise.reject(Error('Synthetic clipboard rejection'));
    });
    const focus = vi.spyOn(HTMLElement.prototype, 'focus'), select = vi.spyOn(HTMLTextAreaElement.prototype, 'select');
    const view = mount(); view.csv.click(); await settle();
    expect(view.status()).toBe('Copy failed. Try again.'); expect(view.buttons.every(button => !button.disabled)).toBe(true);
    expect(document.querySelector('textarea')).toBeNull(); expect(focus).not.toHaveBeenCalled(); expect(select).not.toHaveBeenCalled(); expect(readback).not.toHaveBeenCalled();
  });
  it('preserves exact formula-safe quoted CSV and existing JSON/Markdown payloads', async () => {
    const values: string[] = []; const readback = api(document, async text => { values.push(text); });
    const view = mount(); view.csv.click();
    expect(view.status()).toBe('Copying…'); expect(view.buttons.every(button => button.disabled)).toBe(true);
    await settle(); expect(values[0]).toBe('memo,status\n\'=1+2,"a,""b"""');
    expect(view.status()).toBe('Copied to clipboard.'); expect(view.buttons.every(button => !button.disabled)).toBe(true);
    view.json.click(); await settle(); expect(JSON.parse(values[1]).rows[0].cells).toEqual(['=1+2', 'a,"b"']);
    view.md.click(); await settle(); expect(values[2]).toContain('| Memo | Status |'); expect(values[2]).toContain('=1+2');
    expect(readback).not.toHaveBeenCalled();
  });
  it('blocks all three formats through UI timeout until actual native settlement', async () => {
    vi.useFakeTimers(); const native = deferred(); let calls = 0;
    api(document, () => ++calls === 1 ? native.promise : Promise.resolve());
    const view = mount(); view.csv.click();
    view.json.dispatchEvent(new Event('click')); view.md.dispatchEvent(new Event('click'));
    expect(calls).toBe(1); await vi.advanceTimersByTimeAsync(5000);
    expect(view.status()).toBe('Copy failed. Try again.');
    view.csv.dispatchEvent(new Event('click')); view.json.dispatchEvent(new Event('click'));
    expect(calls).toBe(1); expect(view.buttons.every(button => button.disabled && button.getAttribute('aria-busy') === 'false')).toBe(true);
    expect(vi.getTimerCount()).toBe(0); native.resolve(); await settle();
    expect(view.status()).toBe('Copy failed. Try again.'); expect(calls).toBe(1);
    view.md.click(); await settle(); expect(calls).toBe(2); expect(view.status()).toBe('Copied to clipboard.');
  });
  it.each(['resolve', 'reject'] as const)('preserves the owner reservation across close/reopen until native %s', async outcome => {
    const native = deferred(); let calls = 0;
    api(document, () => ++calls === 1 ? native.promise : Promise.resolve());
    const old = mount(); old.csv.click(); await scope.dispose(); scope = new LifecycleScope(); const fresh = mount();
    fresh.json.click(); fresh.md.dispatchEvent(new Event('click')); expect(calls).toBe(1);
    if (outcome === 'resolve') native.resolve(); else native.reject(Error('Synthetic late rejection'));
    await settle(); expect(old.panel.textContent).not.toContain('Copied to clipboard.'); expect(fresh.status()).not.toBe('Copied to clipboard.'); expect(calls).toBe(1);
    expect(fresh.buttons.every(button => !button.disabled)).toBe(true); fresh.json.click(); await settle();
    expect(calls).toBe(2); expect(fresh.status()).toBe('Copied to clipboard.');
  });
  it.each(['off', 'disconnect', 'rerender', 'table', 'source', 'route', 'body'] as const)('refuses stale attempts/results after %s', async change => {
    const native = deferred(); let calls = 0;
    api(document, () => { calls++; return native.promise; }); const view = mount(); view.csv.click();
    if (change === 'off') await scope.dispose();
    if (change === 'disconnect') view.panel.remove();
    if (change === 'rerender') renderSearchResultExporterPanel(view.panel, url, document, { url, scope });
    if (change === 'table') { const table = document.getElementById('div__body')!; table.replaceWith(table.cloneNode(true)); }
    if (change === 'source') document.querySelector('#div__body td')!.textContent = 'Changed';
    if (change === 'route') (window as any).happyDOM.setURL(url + '?changed=T');
    if (change === 'body') document.body.replaceWith(document.body.cloneNode(true));
    native.resolve(); await settle(); view.json.dispatchEvent(new Event('click')); await settle();
    expect(calls).toBe(1); expect(view.panel.textContent).not.toContain('Copied to clipboard.');
  });
  it('uses and serializes the panel owner Document independently of another pending Document', async () => {
    const native = deferred(); let hostCalls = 0, otherCalls = 0;
    api(document, () => { hostCalls++; return native.promise; }); const host = mount(); host.csv.click();
    const owner = new Window({ url }); owners.push(owner);
    api(owner.document as unknown as Document, async () => { otherCalls++; });
    const other = mount(owner.document as unknown as Document); other.csv.click(); await settle();
    expect(otherCalls).toBe(1); expect(hostCalls).toBe(1); expect(other.status()).toBe('Copied to clipboard.');
    expect(host.status()).toBe('Copying…');
  });
  it('passes the real entry panel scope through to cancellation and cleanup', async () => {
    const native = deferred(); let calls = 0;
    api(document, () => { calls++; return native.promise; }); const view = mount(document, true);
    view.csv.click(); expect(calls).toBe(1); await scope.dispose(); native.resolve(); await settle();
    view.json.dispatchEvent(new Event('click')); await settle();
    expect(calls).toBe(1); expect(view.panel.textContent).not.toContain('Copied to clipboard.');
    expect(view.buttons.every(button => button.disabled)).toBe(true);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it.each(['table', 'source', 'route'] as const)('refuses an initial attempt after %s changed', async change => {
    let calls = 0; api(document, async () => { calls++; }); const view = mount();
    if (change === 'table') { const table = document.getElementById('div__body')!; table.replaceWith(table.cloneNode(true)); }
    if (change === 'source') document.querySelector('#div__body td')!.textContent = 'Changed';
    if (change === 'route') (window as any).happyDOM.setURL(url + '?changed=T');
    view.csv.click(); await settle(); expect(calls).toBe(0);
    expect(view.status()).toBe('Page changed. Reopen this tool before exporting.');
    expect(view.buttons.every(button => button.disabled)).toBe(true);
  });
  it.each(['button', 'controls', 'panel-owner'] as const)('refuses an old callback after its %s is removed or adopted', async change => {
    let calls = 0; api(document, async () => { calls++; }); const view = mount();
    if (change === 'button') view.csv.remove();
    if (change === 'controls') view.csv.parentElement!.remove();
    if (change === 'panel-owner') {
      const owner = new Window({ url }); owners.push(owner); owner.document.body.append(view.panel as any);
    }
    view.csv.dispatchEvent(new Event('click')); await settle(); expect(calls).toBe(0);
    expect(view.panel.textContent).not.toContain('Copied to clipboard.');
  });
  it('keeps copying when another owned RaccoDeck table appears outside the panel', async () => {
    const values: string[] = []; api(document, async text => { values.push(text); }); const view = mount();
    const native = document.getElementById('div__body')!, before = native.outerHTML;
    const overlay = document.createElement('div'); overlay.setAttribute('data-nsp-overlay-portal', 'other-feature');
    overlay.innerHTML = '<table><thead><tr><th>Other feature</th></tr></thead><tbody><tr><td>Owned UI</td></tr></tbody></table>';
    document.body.append(overlay); view.csv.click(); await settle();
    expect(native.outerHTML).toBe(before); expect(values).toEqual(['memo,status\n\'=1+2,"a,""b"""']);
    expect(view.status()).toBe('Copied to clipboard.');
    overlay.remove(); view.md.click(); await settle(); expect(values).toHaveLength(2);
    expect(native.outerHTML).toBe(before);
  });
  it('does not mistake an unowned table with a cosmetic class for an owned surface', async () => {
    let calls = 0; api(document, async () => { calls++; }); const view = mount();
    const table = document.createElement('table'); table.className = 'nsp-other-feature'; table.innerHTML = '<tr><td>Unknown</td></tr>';
    document.body.append(table); view.csv.click(); await settle();
    expect(calls).toBe(0); expect(view.status()).toBe('Page changed. Reopen this tool before exporting.');
  });
});

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { downloadBinaryFile, downloadTextFile } from '../src/core/export/download';
import { GOOGLE_SHEETS_NEW_URL } from '../src/core/export/google-sheets-stream';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';
import { renderVisibleTableExporterPanel } from '../src/modules/visible-table-exporter/panel';
import { VISIBLE_TABLE_VALUE_LENGTH_LIMIT } from '../src/modules/visible-table-exporter/visible-table-export';

vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: vi.fn(async () => ({ preference: 'en' })),
  setUiLanguagePreference: vi.fn(async () => undefined),
  subscribeToUiLanguagePreference: vi.fn(() => () => undefined),
}));
vi.mock('../src/core/export/download', () => ({
  downloadBinaryFile: vi.fn(),
  downloadTextFile: vi.fn(),
}));

const PAGE_URL = 'https://123456.app.netsuite.com/app/common/list.nl';
const NEXT_URL = 'https://123456.app.netsuite.com/next/app/common/list.nl';
const scopes: LifecycleScope[] = [];
const restorers: Array<() => void> = [];

function replaceProperty(object: object, key: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  Object.defineProperty(object, key, { configurable: true, value });
  restorers.push(() => {
    if (descriptor) Object.defineProperty(object, key, descriptor);
    else Reflect.deleteProperty(object, key);
  });
}

function setClipboard(writeText?: (text: string) => Promise<void>, ownerDocument = document) {
  replaceProperty(ownerDocument.defaultView!.navigator, 'clipboard', writeText ? { writeText } : undefined);
}

function delayedClipboard(ownerDocument = document) {
  let finish!: () => void;
  const writeText = vi.fn((_text: string) => new Promise<void>((resolve) => { finish = resolve; }));
  setClipboard(writeText, ownerDocument);
  return { writeText, finish: () => finish() };
}

function fixture(ownerDocument = document, rows = 12) {
  const native = ownerDocument.createElement('main');
  native.id = 'native-results';
  native.innerHTML = `<form><input name="native-memo" value="Unchanged draft"></form>
    <table id="results_splits"><caption>Results</caption>
      <thead><tr><th>Name</th><th>Status</th></tr></thead>
      <tbody>${Array.from({ length: rows }, (_, index) => `<tr><td>Acme ${index + 1}</td><td>Open</td></tr>`).join('')}</tbody>
    </table>
    <table id="layout_splits"><caption>Other records</caption>
      <thead><tr><th>Name</th><th>Status</th></tr></thead>
      <tbody><tr><td>Second table</td><td>Closed</td></tr></tbody>
    </table>`;
  ownerDocument.body.append(native);
  return native;
}

function mountedPanel(ownerDocument = document, hostDocument = document) {
  const container = ownerDocument.createElement('section');
  container.dataset.nspWorkbenchHost = '1';
  ownerDocument.body.append(container);
  const scope = new LifecycleScope(); scopes.push(scope);
  const context: FeatureContext = {
    url: hostDocument.location.href,
    uiAdapter: resolveNetSuiteUiAdapter(hostDocument),
    scope,
  };
  const helpers = { close: vi.fn(), openFeature: vi.fn(async () => undefined), setBusy: vi.fn(), setStatus: vi.fn() };
  renderVisibleTableExporterPanel(container, context, helpers);
  const get = <T extends HTMLElement = HTMLElement>(id: string, index?: number): T => {
    const selector = `[data-testid="visible-table-${id}"]${index === undefined ? '' : `[data-table-index="${index}"]`}`;
    const node = container.querySelector<T>(selector);
    expect(node, selector).not.toBeNull();
    return node!;
  };
  const button = (id: string, index?: number) => get<HTMLButtonElement>(id, index);
  const root = get('panel');
  return { container, scope, context, helpers, get, button, root,
    checkboxes: () => Array.from(container.querySelectorAll<HTMLInputElement>('[data-testid="visible-table-checkbox"]')),
  };
}

function setChecked(checkbox: HTMLInputElement, checked: boolean) {
  checkbox.checked = checked;
  checkbox.dispatchEvent(new Event('change', { bubbles: true }));
}

async function copied(panel: ReturnType<typeof mountedPanel>, action: string, index?: number) {
  const button = panel.button(action, index);
  button.click();
  await vi.waitFor(() => expect(button.disabled).toBe(false));
}

beforeEach(async () => {
  window.location.href = PAGE_URL;
  document.documentElement.innerHTML = '<head><title>Record list</title></head><body></body>';
  disposeLocaleRuntime();
  await initializeLocale();
  vi.mocked(downloadBinaryFile).mockClear();
  vi.mocked(downloadTextFile).mockClear();
});

afterEach(async () => {
  await Promise.all(scopes.splice(0).map((scope) => scope.dispose()));
  disposeLocaleRuntime();
  restorers.splice(0).reverse().forEach((restore) => restore());
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('visible table exporter consolidated panel on DOM fixtures', () => {
  function richClipboard(write: () => Promise<void>) {
    const payloads: Record<string, Blob>[] = [];
    replaceProperty(window, 'ClipboardItem', class { constructor(data: Record<string, Blob>) { payloads.push(data); } });
    const writeText = vi.fn(async () => undefined);
    replaceProperty(navigator, 'clipboard', { write: vi.fn(write), writeText });
    return { payloads, writeText };
  }

  it('copies one visible table as TSV and escaped HTML with an SVG action', async () => {
    const native = fixture(document, 1);
    native.querySelector('tbody td')!.textContent = '=1+2';
    const { payloads, writeText } = richClipboard(async () => undefined);
    const panel = mountedPanel();
    expect(panel.button('copy-table', 0).querySelector('svg')).not.toBeNull();
    await copied(panel, 'copy-table', 0);
    expect(panel.root.dataset.state).toBe('copied'); expect(payloads).toHaveLength(1);
    expect(await payloads[0]['text/plain'].text()).toBe("Name\tStatus\r\n'=1+2\tOpen");
    expect(await payloads[0]['text/html'].text()).toContain('<td>&#39;=1+2</td>');
    expect(writeText).not.toHaveBeenCalled();
  });

  it.each(['resolve', 'reject'] as const)('reserves rich clipboard across timeout, refresh and reopen until native %s', async outcome => {
    vi.useFakeTimers(); fixture();
    let finish!: () => void, reject!: (error: Error) => void;
    const native = new Promise<void>((yes, no) => { finish = yes; reject = no; });
    const { payloads, writeText } = richClipboard(() => native);
    const panel = mountedPanel(); panel.button('copy-table', 0).click();
    await vi.advanceTimersByTimeAsync(5001);
    expect(panel.root.dataset.state).toBe('table-copy-error');
    expect(panel.get('status').textContent).toContain('Use Copy CSV');
    panel.button('refresh').click();
    expect(panel.button('copy-table', 0).disabled).toBe(true);
    await panel.scope.dispose(); panel.container.remove();
    const fresh = mountedPanel();
    fresh.button('copy-json', 0).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fresh.button('copy-table', 0).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).not.toHaveBeenCalled(); expect(payloads).toHaveLength(1);
    if (outcome === 'resolve') finish(); else reject(Error('late failure'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fresh.root.dataset.state).toBe('ready'); expect(fresh.button('copy-table', 0).disabled).toBe(false);
    fresh.button('copy-json', 0).click(); await vi.advanceTimersByTimeAsync(0);
    expect(writeText).toHaveBeenCalledOnce();
  });

  it.each(['absent', 'rejected', 'stale'] as const)('refuses %s rich copying without a text fallback or success message', async mode => {
    const native = fixture();
    const { payloads, writeText } = richClipboard(() => Promise.reject(Error('denied')));
    if (mode === 'absent') replaceProperty(window, 'ClipboardItem', undefined);
    const panel = mountedPanel();
    if (mode === 'stale') native.querySelector('tbody td')!.textContent = 'changed';
    panel.button('copy-table', 0).click();
    await vi.waitFor(() => expect(panel.root.dataset.state).toBe(mode === 'stale' ? 'stale-source' : 'table-copy-error'));
    expect(payloads).toHaveLength(mode === 'rejected' ? 1 : 0); expect(writeText).not.toHaveBeenCalled();
    expect(panel.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
  });
  it('preserves all export controls, bounds semantic previews to ten rows, and leaves native fields, events and scrolling untouched', async () => {
    const native = fixture();
    const before = native.outerHTML;
    const input = vi.fn(); const change = vi.fn();
    native.addEventListener('input', input); native.addEventListener('change', change);
    const nativeField = native.querySelector('input')!;
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    const write = vi.fn((value: string) => descriptor.set!.call(nativeField, value));
    Object.defineProperty(nativeField, 'value', { configurable: true, get: () => descriptor.get!.call(nativeField), set: write });
    const scrollTo = vi.spyOn(window, 'scrollTo');
    const scrollIntoView = vi.spyOn(native, 'scrollIntoView');
    setClipboard(vi.fn().mockResolvedValue(undefined));
    const panel = mountedPanel();

    expect(panel.root.dataset.state).toBe('ready');
    expect(panel.checkboxes().map((checkbox) => checkbox.checked)).toEqual([true, true]);
    for (const id of ['copy-all-json', 'copy-all-markdown', 'download-all-xlsx', 'download-all-xls',
      'select-all', 'clear-selection', 'copy-selected-json', 'copy-selected-markdown',
      'download-selected-xlsx', 'download-selected-xls', 'refresh']) {
      expect(panel.button(id).disabled).toBe(false);
      expect(panel.button(id).textContent?.trim() || panel.button(id).getAttribute('aria-label')).toBeTruthy();
    }
    for (const id of ['copy-csv', 'copy-markdown', 'copy-json', 'download-xlsx', 'download-xls', 'sheets']) {
      expect(panel.container.querySelectorAll(`[data-testid="visible-table-${id}"]`)).toHaveLength(2);
    }
    const preview = panel.get<HTMLTableElement>('preview', 0);
    expect(preview.caption?.textContent).toContain('Results');
    expect(preview.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(preview.querySelectorAll('thead th[scope="col"]')).toHaveLength(2);
    expect(panel.get('preview', 1).querySelectorAll('tbody tr')).toHaveLength(1);
    expect(panel.button('copy-all-json').querySelector('svg')).not.toBeNull();
    setChecked(panel.checkboxes()[1], false);
    panel.button('select-all').click();
    await copied(panel, 'copy-all-json');
    panel.button('refresh').click();
    await panel.scope.dispose();
    expect(native.outerHTML).toBe(before);
    expect(write).not.toHaveBeenCalled();
    expect(input).not.toHaveBeenCalled(); expect(change).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled(); expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('copies all, selected and individual formats using the complete captured rows, not the ten-row preview', async () => {
    fixture();
    const writeText = vi.fn().mockResolvedValue(undefined); setClipboard(writeText);
    const panel = mountedPanel();
    await copied(panel, 'copy-all-json');
    const all = JSON.parse(writeText.mock.calls.at(-1)![0] as string);
    expect(all.tables).toHaveLength(2);
    expect(all.tables[0].rows).toHaveLength(12);
    await copied(panel, 'copy-all-markdown');
    expect(writeText.mock.calls.at(-1)![0]).toContain('Acme 12');
    expect(writeText.mock.calls.at(-1)![0]).toContain('Second table');
    setChecked(panel.checkboxes()[1], false);
    await copied(panel, 'copy-selected-json');
    const selected = JSON.parse(writeText.mock.calls.at(-1)![0] as string);
    expect(selected.tables).toHaveLength(1);
    expect(selected.scope).toBe('selected');
    expect(selected.tables[0].rows).toHaveLength(12);
    await copied(panel, 'copy-selected-markdown');
    expect(writeText.mock.calls.at(-1)![0]).toContain('Acme 12');
    expect(writeText.mock.calls.at(-1)![0]).not.toContain('Second table');
    for (const format of ['csv', 'markdown', 'json']) {
      await copied(panel, `copy-${format}`, 0);
      expect(writeText.mock.calls.at(-1)![0]).toContain('Acme 12');
      expect(writeText.mock.calls.at(-1)![0]).not.toContain('Second table');
    }
    expect(writeText).toHaveBeenCalledTimes(7);
    panel.button('clear-selection').click();
    expect(panel.checkboxes().every((checkbox) => !checkbox.checked)).toBe(true);
    expect(panel.button('copy-selected-json').disabled).toBe(true);
    expect(panel.button('copy-selected-markdown').disabled).toBe(true);
    expect(panel.button('download-selected-xlsx').disabled).toBe(true);
    expect(panel.button('download-selected-xls').disabled).toBe(true);
    expect(panel.button('copy-all-json').disabled).toBe(false);
  });

  it('preserves XLSX and XLS downloads for all, selected and individual tables with actual serialized content', () => {
    fixture();
    const panel = mountedPanel();
    for (const extension of ['xlsx', 'xls']) panel.button(`download-all-${extension}`).click();
    setChecked(panel.checkboxes()[1], false);
    for (const extension of ['xlsx', 'xls']) {
      panel.button(`download-selected-${extension}`).click();
      panel.button(`download-${extension}`, 0).click();
    }
    expect(downloadBinaryFile).toHaveBeenCalledTimes(3);
    expect(downloadTextFile).toHaveBeenCalledTimes(3);
    vi.mocked(downloadBinaryFile).mock.calls.forEach(([filename, bytes, , ownerDocument], index) => {
      expect(filename).toMatch(/\.xlsx$/);
      expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
      const content = new TextDecoder().decode(bytes);
      expect(content).toContain('Acme 12');
      expect(content.includes('Second table')).toBe(index === 0);
      expect(ownerDocument).toBe(document);
    });
    vi.mocked(downloadTextFile).mock.calls.forEach(([filename, content, , ownerDocument], index) => {
      expect(filename).toMatch(/\.xls$/);
      expect(content).toContain('<td>Acme 12</td>');
      expect(content.includes('Second table')).toBe(index === 0);
      expect(ownerDocument).toBe(document);
    });
  });

  it('retains the partial-capture warning after a successful JSON copy and exports the bounded value', async () => {
    const native = fixture(document, 1);
    native.querySelector('tbody td')!.textContent = 'x'.repeat(VISIBLE_TABLE_VALUE_LENGTH_LIMIT + 50);
    const writeText = vi.fn().mockResolvedValue(undefined); setClipboard(writeText);
    const panel = mountedPanel();
    expect(panel.root.dataset.state).toBe('truncated');
    expect(panel.get('status').dataset.tone).toBe('warning');
    expect(panel.get('status').textContent).toContain('Partial capture');

    await copied(panel, 'copy-all-json');

    expect(panel.root.dataset.state).toBe('copied');
    expect(panel.get('status').textContent).toContain('Copied');
    expect(panel.get('status').textContent).toContain('Partial capture');
    expect(panel.get('status').dataset.tone).toBe('warning');
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith({
      text: panel.get('status').textContent,
      tone: 'warning',
    });
    expect(writeText).toHaveBeenCalledOnce();
    const report = JSON.parse(writeText.mock.calls[0][0] as string);
    expect(report.truncated).toBe(true);
    expect(report.tables[0].rows[0][0]).toHaveLength(VISIBLE_TABLE_VALUE_LENGTH_LIMIT);
    expect(report.tables[0].rows[0][0]).toBe('x'.repeat(VISIBLE_TABLE_VALUE_LENGTH_LIMIT));
  });

  it.each([true, false])('warns about omitted ambiguous tables with a supported subset present=%s', async (hasSupportedTable) => {
    document.body.innerHTML = `${hasSupportedTable
      ? '<table><caption>Known data</caption><tr><th>Name</th><th>Status</th></tr><tr><td>Alice</td><td>Active</td></tr></table>'
      : ''}<table><caption>Merged data</caption><tr><th colspan="2">Unknown mapping</th></tr>
        <tr><td>Do not guess</td><td>the correspondence</td></tr></table>`;
    const writeText = vi.fn().mockResolvedValue(undefined); setClipboard(writeText);
    const panel = mountedPanel();
    expect(panel.root.dataset.state).toBe('partial');
    expect(panel.get('status').dataset.tone).toBe('warning');
    expect(panel.get('status').textContent).toContain('Tables omitted: 1');
    expect(panel.button('copy-all-json').disabled).toBe(!hasSupportedTable);
    expect(panel.button('download-all-xlsx').disabled).toBe(!hasSupportedTable);
    expect(panel.container.querySelectorAll('[data-testid="visible-table-preview"]')).toHaveLength(hasSupportedTable ? 1 : 0);
    if (!hasSupportedTable) {
      panel.button('copy-all-json').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(writeText).not.toHaveBeenCalled();
      expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'warning' }));
      return;
    }

    await copied(panel, 'copy-all-json');

    expect(panel.root.dataset.state).toBe('copied');
    expect(panel.get('status').textContent).toContain('Copied');
    expect(panel.get('status').textContent).toContain('Tables omitted: 1');
    expect(panel.get('status').dataset.tone).toBe('warning');
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'warning' }));
    const report = JSON.parse(writeText.mock.calls[0][0] as string);
    expect(report.unsupportedTableCount).toBe(1);
    expect(report.truncated).toBe(false);
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].rows).toEqual([['Alice', 'Active']]);
    expect(writeText.mock.calls[0][0]).not.toContain('Do not guess');
  });

  it.each(['copy-all-json', 'sheets'])('allows only one active copy across all actions when starting with %s', async (action) => {
    fixture(); const { writeText, finish } = delayedClipboard();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const panel = mountedPanel();
    const start = panel.button(action, action === 'sheets' ? 0 : undefined);
    start.click();
    for (const button of [panel.button('copy-selected-markdown'), panel.button('copy-csv', 1), panel.button('sheets', 1)]) {
      expect(button.disabled).toBe(true);
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
    expect(writeText).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(panel.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    expect(panel.container.textContent).not.toMatch(/Copied\./);
    finish();
    await vi.waitFor(() => expect(start.disabled).toBe(false));
    if (action === 'sheets') {
      expect(open).toHaveBeenCalledExactlyOnceWith(GOOGLE_SHEETS_NEW_URL, '_blank', 'noopener,noreferrer');
      expect(writeText.mock.calls[0][0]).toContain('Acme 12');
      expect(panel.container.textContent).toMatch(/paste/i);
    } else {
      expect(panel.root.dataset.state).toBe('copied');
      expect(open).not.toHaveBeenCalled();
      expect(panel.helpers.setStatus).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    }
  });

  it.each(['missing', 'rejected'])('reports %s clipboard failure, retains focus and permits a real retry without execCommand fallback', async (failure) => {
    fixture();
    setClipboard(failure === 'missing' ? undefined : vi.fn().mockRejectedValue(new Error('denied')));
    const execCommand = vi.fn(() => true); replaceProperty(document, 'execCommand', execCommand);
    const panel = mountedPanel();
    const checkbox = panel.checkboxes()[0]; checkbox.focus();
    panel.button('copy-all-json').click();
    await vi.waitFor(() => expect(panel.root.dataset.state).toBe('copy-error'));
    expect(panel.get('status').textContent).toMatch(/failed|unavailable/i);
    expect(panel.button('copy-all-json').disabled).toBe(false);
    expect(document.activeElement).toBe(checkbox);
    expect(execCommand).not.toHaveBeenCalled();
    const retry = vi.fn().mockResolvedValue(undefined); setClipboard(retry);
    await copied(panel, 'copy-all-json');
    expect(retry).toHaveBeenCalledOnce();
    expect(panel.root.dataset.state).toBe('copied');
    expect(document.activeElement).toBe(checkbox);
  });

  it('times out a pending copy after five seconds and ignores a late success', async () => {
    vi.useFakeTimers(); fixture();
    const { writeText, finish } = delayedClipboard();
    const panel = mountedPanel();
    panel.button('copy-all-json').click();
    await vi.advanceTimersByTimeAsync(4999);
    expect(panel.button('copy-all-json').disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(2);
    expect(panel.root.dataset.state).toBe('copy-error');
    expect(panel.button('copy-all-json').disabled).toBe(true);
    panel.button('copy-table', 0).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).toHaveBeenCalledOnce();
    finish(); await vi.advanceTimersByTimeAsync(0);
    expect(panel.button('copy-all-json').disabled).toBe(false);
    expect(panel.root.dataset.state).toBe('copy-error');
    expect(writeText).toHaveBeenCalledOnce();
    await panel.scope.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['missing', 'rejected'])('keeps a %s Sheets copy honest and retryable without opening a sheet before clipboard success', async (failure) => {
    fixture();
    setClipboard(failure === 'missing' ? undefined : vi.fn().mockRejectedValue(new Error('denied')));
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const execCommand = vi.fn(() => true); replaceProperty(document, 'execCommand', execCommand);
    const panel = mountedPanel(); const sheets = panel.button('sheets', 0);
    sheets.click();
    await vi.waitFor(() => expect(sheets.disabled).toBe(false));
    expect(sheets.parentElement?.querySelector('.nsp-google-sheets-status')?.textContent).toMatch(/failed/i);
    expect(open).not.toHaveBeenCalled(); expect(execCommand).not.toHaveBeenCalled();
    const pending = delayedClipboard();
    sheets.click();
    expect(sheets.disabled).toBe(true);
    expect(panel.button('copy-all-json').disabled).toBe(true);
    await setLocalePreference('fr');
    expect(sheets.disabled).toBe(true);
    expect(panel.button('copy-all-json').disabled).toBe(true);
    expect(open).not.toHaveBeenCalled();
    pending.finish();
    await vi.waitFor(() => expect(sheets.disabled).toBe(false));
    expect(open).toHaveBeenCalledExactlyOnceWith(GOOGLE_SHEETS_NEW_URL, '_blank', 'noopener,noreferrer');
    expect(pending.writeText).toHaveBeenCalledOnce();
  });

  it.each(['scope disposal', 'detached panel', 'navigation'])('suppresses pending Sheets success, opening and old actions after %s', async (end) => {
    fixture(); const { writeText, finish } = delayedClipboard();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const panel = mountedPanel(); const sheets = panel.button('sheets', 0);
    const otherCopy = panel.button('copy-all-json');
    sheets.click();
    expect(writeText).toHaveBeenCalledOnce();
    if (end === 'scope disposal') await panel.scope.dispose();
    else if (end === 'detached panel') panel.container.remove();
    else {
      window.location.href = `${PAGE_URL}?page=2`;
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    await Promise.resolve();
    panel.helpers.setStatus.mockClear();
    finish();
    await vi.waitFor(() => expect(sheets.isConnected && !sheets.disabled).toBe(false));
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(open).not.toHaveBeenCalled();
    expect(panel.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
    sheets.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    otherCopy.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).toHaveBeenCalledOnce();
  });

  it('invalidates native snapshot changes until Refresh and makes the previous section actions inert', async () => {
    const native = fixture(); const writeText = vi.fn().mockResolvedValue(undefined); setClipboard(writeText);
    const panel = mountedPanel(); const oldCopy = panel.button('copy-json', 0);
    native.querySelector('tbody td')!.textContent = 'Changed record';
    await vi.waitFor(() => expect(panel.root.dataset.state).toBe('stale-source'));
    expect(oldCopy.disabled).toBe(true);
    expect(panel.button('copy-all-json').disabled).toBe(true);
    expect(panel.button('download-all-xlsx').disabled).toBe(true);
    oldCopy.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).not.toHaveBeenCalled();
    await setLocalePreference('fr');
    expect(panel.root.dataset.state).toBe('stale-source');
    expect(panel.button('copy-all-json').disabled).toBe(true);
    panel.button('refresh').click();
    expect(panel.root.dataset.state).toBe('ready');
    expect(panel.get('preview', 0).textContent).toContain('Changed record');
    oldCopy.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(writeText).not.toHaveBeenCalled();
    await copied(panel, 'copy-all-json');
    expect(writeText.mock.calls[0][0]).toContain('Changed record');
  });

  it('cancels copying on Refresh while retaining a usable newly captured snapshot', async () => {
    fixture(); const pending = delayedClipboard();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const panel = mountedPanel(); const oldSheets = panel.button('sheets', 0);
    oldSheets.click();
    expect(panel.button('refresh').disabled).toBe(false);
    panel.button('refresh').click();
    const freshCopy = panel.button('copy-json', 0);
    expect(freshCopy.disabled).toBe(true);
    pending.finish();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(open).not.toHaveBeenCalled();
    expect(panel.root.dataset.state).toBe('ready');
    expect(freshCopy.disabled).toBe(false);
    oldSheets.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(pending.writeText).toHaveBeenCalledOnce();
    const retry = vi.fn().mockResolvedValue(undefined); setClipboard(retry);
    await copied(panel, 'copy-json', 0);
    expect(retry).toHaveBeenCalledOnce();
  });

  it('does not invalidate the snapshot when other RaccoDeck surfaces mutate or when translating and selecting tables', async () => {
    const native = fixture(); const panel = mountedPanel();
    const checkbox = panel.checkboxes()[1];
    const preview = panel.get('preview', 0); const copy = panel.button('copy-all-json');
    setChecked(checkbox, false); checkbox.focus();
    const english = copy.textContent;
    const own = document.createElement('aside'); own.dataset.nspInjected = '1';
    own.innerHTML = '<table><tr><th>Extension</th></tr><tr><td>Not NetSuite</td></tr></table>';
    document.body.append(own);
    own.querySelector('td')!.textContent = 'Still not NetSuite';
    const nativeCell = native.querySelector('td')!;
    nativeCell.className = 'native-hover-highlight';
    await setLocalePreference('fr');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(panel.root.dataset.state).toBe('ready');
    expect(panel.button('copy-all-json')).toBe(copy);
    expect(copy.textContent).not.toBe(english);
    expect(panel.checkboxes()[1]).toBe(checkbox);
    expect(checkbox.checked).toBe(false);
    expect(panel.get('preview', 0)).toBe(preview);
    expect(document.activeElement).toBe(checkbox);
    nativeCell.className = '';
    await setLocalePreference('en');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(panel.root.dataset.state).toBe('ready');
    expect(copy.textContent).toBe(english);
    expect(checkbox.checked).toBe(false);
    expect(document.activeElement).toBe(checkbox);
  });

  it('distinguishes an empty supported document from a Notice page without exposing export actions', () => {
    const empty = mountedPanel();
    expect(empty.root.dataset.state).toBe('empty');
    expect(empty.container.querySelector('[data-testid="visible-table-preview"]')).toBeNull();
    expect(empty.container.querySelector('[data-testid="visible-table-copy-all-json"]')?.hasAttribute('disabled') ?? true).toBe(true);
    document.title = 'Notice';
    const notice = mountedPanel();
    expect(notice.root.dataset.state).toBe('unsupported');
    expect(notice.get('status').textContent).toMatch(/unavailable|unsupported/i);
    expect(notice.container.querySelector('[data-testid="visible-table-preview"]')).toBeNull();
    expect(notice.container.querySelector('[data-testid="visible-table-copy-all-json"]')?.hasAttribute('disabled') ?? true).toBe(true);
  });

  it('reads embedded Classic data, owns preview/clipboard in the panel document, and cancels after the content iframe is replaced', async () => {
    window.location.href = NEXT_URL;
    document.body.dataset.pageTheme = 'next';
    document.body.innerHTML = '<iframe id="classicIframe"></iframe><iframe id="panelFrame" data-nsp-workbench-host></iframe>';
    const contentFrame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const contentDocument = contentFrame.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const native = fixture(contentDocument);
    const original = native.outerHTML;
    const hostCopy = vi.fn().mockResolvedValue(undefined); setClipboard(hostCopy);
    const contentCopy = vi.fn().mockResolvedValue(undefined); setClipboard(contentCopy, contentDocument);
    const pending = delayedClipboard(panelDocument);
    const panel = mountedPanel(panelDocument);
    expect(panel.context.uiAdapter!.contentDocument).toBe(contentDocument);
    expect(panel.root.dataset.state).toBe('ready');
    expect(panel.get('preview', 0).ownerDocument).toBe(panelDocument);
    expect(contentDocument.querySelector('[data-testid="visible-table-panel"]')).toBeNull();
    expect(document.querySelector('[data-testid="visible-table-panel"]')).toBeNull();
    const copy = panel.button('copy-all-json'); copy.click();
    expect(pending.writeText).toHaveBeenCalledOnce();
    expect(hostCopy).not.toHaveBeenCalled(); expect(contentCopy).not.toHaveBeenCalled();
    expect(native.outerHTML).toBe(original);
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe';
    contentFrame.replaceWith(replacement); const nextNative = fixture(replacement.contentDocument!);
    const nextOriginal = nextNative.outerHTML;
    replacement.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(panel.root.dataset.state).toBe('stale-target'));
    pending.finish();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(panel.button('refresh').disabled).toBe(true);
    expect(panel.root.dataset.state).toBe('stale-target');
    copy.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(pending.writeText).toHaveBeenCalledOnce();
    expect(nextNative.outerHTML).toBe(nextOriginal);
    expect(panel.helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
  });
});

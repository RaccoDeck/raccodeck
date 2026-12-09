// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyDOMWindow } from 'happy-dom';
import { renderFileGridList } from '../src/modules/file-cabinet-explorer/components/file-grid-list';
import type { ExplorerFile, ExplorerFolder } from '../src/modules/file-cabinet-explorer/types';
import { cleanupStockLensHover, renderStockLensPopover, type ItemStockSummary } from '../src/modules/stock-lens-hover/module.entry';
import { renderGlContent } from '../src/modules/gl-impact-quick-view/module.entry';
import { entry as liveEntry } from '../src/modules/gl-impact-live-simulator/module.entry';
import { tryDirectBatchUpload } from '../src/modules/filing-cabinet-upload/direct-batch-upload';
import { serializeSpreadsheetRow } from '../src/core/utils/spreadsheet-text';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

afterEach(() => {
  cleanupStockLensHover(document);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('literal native names and export cells', () => {
  it.each(['list', 'grid'] as const)('preserves names and callbacks in an owning iframe (%s)', mode => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const doc = frame.contentDocument!;
    const container = doc.createElement('div');
    doc.body.append(container);
    const folder: ExplorerFolder = { id: '42', name: '<img src=x onerror="alert(1)"> R&D 日本' };
    const file: ExplorerFile = { id: '50', name: '<svg onload="alert(2)"> Équipe & R&D.js', extension: 'js', folderId: '42', size: 12, type: 'JAVASCRIPT', url: '/core/media/media.nl?id=50', lastModified: '' };
    const onSelectFolder = vi.fn(), onOpenFile = vi.fn(), onSelectFile = vi.fn();
    renderFileGridList(container, { files: [file], subfolders: [folder], viewMode: mode, sortField: 'name', sortDirection: 'asc', onSelectFolder, onSelectFile, onOpenFile, onSortChange: vi.fn() });
    expect(container.textContent).toContain(folder.name);
    expect(container.textContent).toContain(file.name);
    expect(container.querySelector('img, [onerror], [onload]')).toBeNull();
    expect([...container.querySelectorAll('svg')].every(svg => svg.hasAttribute('data-nsp-icon'))).toBe(true);
    expect([...container.querySelectorAll('*')].every(node => node.ownerDocument === doc)).toBe(true);
    const targets = container.querySelectorAll(mode === 'list' ? 'tbody tr' : '.nsp-fc-grid-card');
    targets[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    targets[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    targets[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onSelectFolder).toHaveBeenCalledWith(folder);
    expect(onSelectFile).toHaveBeenCalledWith(file);
    expect(onOpenFile).toHaveBeenCalledWith(file);
  });

  it('renders item and location markup literally in the actual stock surface', () => {
    const stock: ItemStockSummary = { itemId: '1', itemNumber: '<img src=x onerror="alert(1)"> R&D', totalAvailable: 12, totalOnHand: 14, totalCommitted: 2, totalOnOrder: 0, locations: [{ locationName: '</td><svg onload="alert(2)"> Île', available: 12, onHand: 14, committed: 2, onOrder: 0 }] };
    const root = renderStockLensPopover(document, stock).shadowRoot!;
    expect(root.querySelector('.nsp-stock-title')?.textContent).toContain(stock.itemNumber);
    expect(root.querySelector('tbody th[scope="row"]')?.textContent).toBe(stock.locations[0].locationName);
    expect(root.querySelector('img, [onerror], [onload]')).toBeNull();
    expect(root.querySelector('.nsp-avail-val')?.textContent).toBe('12');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it.each(['=SUM(1,2)', ' +cmd', '\t@SUM(A1)', '\r\n-formula'])('neutralizes text prefix %j while preserving numeric cells', text => {
    const tsv = serializeSpreadsheetRow([text, -1250.5, 'R&D 日本\tline\nnext'], '\t');
    expect(tsv.split('\t')).toHaveLength(3);
    expect(tsv.split('\t')[0]).toMatch(/^'/);
    expect(tsv.split('\t')[1]).toBe('-1250.5');
    expect(tsv.split('\n')).toHaveLength(1);
    expect(serializeSpreadsheetRow([text, -12.5, 'Équipe "A"'], ',', 2)).toBe(`"'${text.replace(/"/g, '""')}","-12.50","Équipe ""A"""`);
  });

  it('preserves literal TSV quotes and neutralizes Unicode whitespace prefixes', () => {
    expect(serializeSpreadsheetRow(['"=1+1"', '"quoted" R&D', '\ufeff=1+1', '\u00a0@formula'], '\t'))
      .toBe('"""=1+1"""\t"""quoted"" R&D"\t\'\ufeff=1+1\t\'\u00a0@formula');
  });

  it('uses the shared boundary in real Quick View clipboard and file actions', async () => {
    const drawer = document.createElement('div');
    drawer.innerHTML = '<div class="nsp-gl-content"></div><button class="nsp-gl-copy-tsv"></button><button class="nsp-gl-export-csv"></button><div class="nsp-gl-balance-status"></div>';
    document.body.append(drawer);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const blobs: Blob[] = [];
    vi.spyOn(window.URL, 'createObjectURL').mockImplementation(blob => { blobs.push(blob as Blob); return 'blob:fixture'; });
    vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderGlContent(drawer, { isBalanced: false, totalDebit: -12.5, totalCredit: 0, rows: [{ account: '=1+1', debit: -12.5, credit: 0, entity: '\t@entity', memo: '+memo\tsecond\nline', posting: 'Yes' }] }, '1');
    drawer.querySelector<HTMLButtonElement>('.nsp-gl-copy-tsv')!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const row = writeText.mock.calls[0][0].split('\n')[1].split('\t');
    expect(row).toEqual(["'=1+1", '-12.5', '0', "' @entity", "'+memo second line"]);
    drawer.querySelector<HTMLButtonElement>('.nsp-gl-export-csv')!.click();
    expect(await blobs[0].text()).toContain('"\'=1+1","-12.5","0","\'\t@entity","\'+memo\tsecond\nline"');
  });

  it('uses the shared boundary in real simulator actions for every text column', async () => {
    const previousUrl = location.href;
    const pageUrl = 'https://123.app.netsuite.com/app/accounting/transactions/custinvc.nl';
    (window as unknown as HappyDOMWindow).happyDOM.setURL(pageUrl);
    document.body.innerHTML = '<input id="total_formattedValue" value="10.00"><input id="memo"><span id="entity_display"></span><table id="item_splits"><tr class="uir-machine-row"><td><span class="item_display"></span><span class="account_display"></span></td><td><input name="amount" value="10.00"></td><td><span class="department_display"></span><span class="class_display"></span><span class="location_display"></span></td></tr></table>';
    const fields = ['entity_display', '.account_display', '.item_display', '.department_display', '.class_display', '.location_display'];
    for (const [i, selector] of fields.entries()) document.querySelector(selector.startsWith('.') ? selector : '#' + selector)!.textContent = '=field' + i;
    document.querySelector<HTMLInputElement>('#memo')!.value = '@memo';
    const container = document.createElement('div'); document.body.append(container);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const blobs: Blob[] = [];
    vi.spyOn(window.URL, 'createObjectURL').mockImplementation(blob => { blobs.push(blob as Blob); return 'blob:fixture'; });
    vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const scope = new LifecycleScope();
    try {
      await liveEntry.renderPanel!(container, { url: pageUrl, scope, uiAdapter: resolveNetSuiteUiAdapter(document) }, { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() });
      const buttons = container.querySelectorAll<HTMLButtonElement>('.nsp-gl-sim-action-btn');
      buttons[1].click();
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
      const rows = writeText.mock.calls[0][0].split('\n').map(row => row.split('\t'));
      expect(rows.every(row => row.length === 8)).toBe(true);
      expect(rows.slice(1).flat().filter(cell => /^[=+@]/.test(cell))).toEqual([]);
      expect(writeText.mock.calls[0][0]).toContain("'=field0");
      buttons[2].click();
      expect(await blobs[0].text()).toContain('"\'=field0"');
    } finally {
      await scope.dispose();
      (window as unknown as HappyDOMWindow).happyDOM.setURL(previousUrl);
    }
  });
});

describe('explicit native upload target', () => {
  it.each(['42', '0', '-15'])('uses target %s over stale and duplicate native values without changing the form', async target => {
    document.body.innerHTML = '<form name="footer_actions_form"><input name="folder" value="7"><input name="folder" value="8"><input name="folderid" value="9"><input name="folderid" value="10"><input name="fixture" value="kept"></form>';
    const form = document.querySelector('form')!;
    const original = form.outerHTML;
    const file = new File(['synthetic'], 'fixture.txt');
    const signal = new AbortController().signal;
    const fetchMock = vi.fn(async () => ({ ok: true })); vi.stubGlobal('fetch', fetchMock);
    expect(await tryDirectBatchUpload(file, target, document, signal)).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const data = init.body as FormData;
    expect(data.getAll('folder')).toEqual([target]);
    expect(data.getAll('folderid')).toEqual([target]);
    expect(data.get('fixture')).toBe('kept');
    expect(data.get('mediafile')).toMatchObject({ name: 'fixture.txt' });
    expect(init).toMatchObject({ signal, credentials: 'include', method: 'POST' });
    expect(url).toBe('/app/common/media/importmediabatch.nl');
    expect(form.outerHTML).toBe(original);
  });

  it.each(['', ' 42', '42&folder=7', 'NaN'])('rejects invalid explicit target %j before dispatch', async target => {
    document.body.innerHTML = '<form name="footer_actions_form"><input name="folder" value="7"></form>';
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    await expect(tryDirectBatchUpload(new File(['fixture'], 'a.txt'), target, document, new AbortController().signal)).rejects.toThrow('Invalid');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['<input name="Folder" value="7">', '<input name="FOLDERID" value="7">', '<input name="note" value="text" dirname="folder">'])('rejects ambiguous native target representation %j', async html => {
    document.body.innerHTML = '<form name="footer_actions_form">' + html + '</form>';
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    await expect(tryDirectBatchUpload(new File(['fixture'], 'a.txt'), '42', document, new AbortController().signal)).rejects.toThrow('Ambiguous');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps no-form fallback and creates an absent folder field', async () => {
    const file = new File(['fixture'], 'a.txt'), signal = new AbortController().signal;
    const fetchMock = vi.fn(async () => ({ ok: true })); vi.stubGlobal('fetch', fetchMock);
    expect(await tryDirectBatchUpload(file, '42', document, signal)).toBe(false);
    document.body.innerHTML = '<form name="footer_actions_form"></form>';
    expect(await tryDirectBatchUpload(file, '42', document, signal)).toBe(true);
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body instanceof FormData).toBe(true);
  });
});

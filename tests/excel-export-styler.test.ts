// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
import JSZip from 'jszip';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';
import excelStyler from '../src/modules/excel-export-styler/module.entry';
import { excelExportStylerManifest } from '../src/modules/excel-export-styler/module.manifest';
import {
  buildStyledSpreadsheetXml,
  cleanExtractedTableData,
  cleanupExcelExportStyler,
  escapeXml,
  exportActiveTableToStyledExcel,
  extractAllPagesTableData,
  extractTableData,
  findExportableTable,
  injectStyledExcelExportButtons,
  isNetSuitePage,
  showExportToast,
} from '../src/modules/excel-export-styler/module.entry';

describe('excel-export-styler', () => {
  it.each([
    { applyHeaderStyle: true, enableFreezeHeader: true, autoFitColumns: true },
    { applyHeaderStyle: false, enableFreezeHeader: false, autoFitColumns: false },
    { applyHeaderStyle: false, enableFreezeHeader: true, autoFitColumns: false },
    { applyHeaderStyle: true, enableFreezeHeader: false, autoFitColumns: true },
  ])('honors independent preferences %j in the actual XLSX download', async settings => {
    document.body.innerHTML = '<table id="results" class="uir-list-table"><tr class="uir-list-headerrow"><td>Memo</td></tr><tr><td>=1+2</td></tr></table>';
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const download = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fixture');
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    try {
      expect(await exportActiveTableToStyledExcel(document, settings, { visibleOnly: true })).toBe(true);
      const blob = download.mock.calls[0][0] as Blob;
      const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
      const sheet = new DOMParser().parseFromString(await zip.file('xl/worksheets/sheet1.xml')!.async('string'), 'application/xml');
      expect(sheet.querySelector('pane') !== null).toBe(settings.enableFreezeHeader);
      expect(sheet.querySelector('cols') !== null).toBe(settings.autoFitColumns);
      expect(sheet.querySelector('c')!.getAttribute('s')).toBe(settings.applyHeaderStyle ? '1' : null);
      expect(zip.file('xl/styles.xml') !== null).toBe(settings.applyHeaderStyle);
      expect(sheet.querySelector('autoFilter')!.getAttribute('ref')).toBe('A1:A2');
      expect(sheet.querySelector('f')).toBeNull(); expect(sheet.querySelector('c[r="A2"] t')!.textContent).toBe('=1+2');
      expect(fetch).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
  it('cleanup of document A preserves document B persistent choice', async () => {
    document.body.innerHTML = '<iframe id="b"></iframe>';
    const docB = document.querySelector<HTMLIFrameElement>('iframe')!.contentDocument!;
    showExportToast(document, 'A'); showExportToast(docB, 'B choice', true, true);
    cleanupExcelExportStyler(document); expect(docB.getElementById('nsp-excel-export-toast')?.textContent).toBe('B choice');
    expect(docB.querySelector('[data-nsp-overlay-owner="excel-export-styler"]')).not.toBeNull();
    cleanupExcelExportStyler(docB);
  });
  it('the old fade/removal callback and aborted scope preserve a newer persistent toast', async () => {
    vi.useFakeTimers();
    try {
      const old = new AbortController();
      showExportToast(document, 'old', false, false, old.signal);
      await vi.advanceTimersByTimeAsync(3500);
      const newer = new AbortController();
      showExportToast(document, 'persistent new choice', true, true, newer.signal);
      old.abort(); await vi.advanceTimersByTimeAsync(10_000);
      expect(document.getElementById('nsp-excel-export-toast')?.textContent).toBe('persistent new choice');
      newer.abort(); expect(document.getElementById('nsp-excel-export-toast')).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  beforeEach(() => {
    (window as unknown as HappyWindow).happyDOM.setURL('https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=42');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    cleanupExcelExportStyler(document);
    document.documentElement.innerHTML = '';
    disposeLocaleRuntime();
  });

  it('declares expected manifest configuration', () => {
    expect(excelExportStylerManifest).toMatchObject({
      categoryKey: 'categoryDeveloper',
      defaultEnabled: false,
      id: 'excel-export-styler',
      pack: 'export-tools',
      riskLevel: 'export',
      runtime: 'content',
      surface: 'inline',
      type: 'manual',
      version: '0.1.0',
    });
    expect(excelExportStylerManifest.settings?.length).toBe(3);
    expect(excelExportStylerManifest.requiredFeatureIds).toEqual([
      'command-palette',
      'contextual-actions-toolbar',
    ]);
  });

  function pagedTable(queryurl = '/app/common/scripting/scriptrecord.nl?'): HTMLElement {
    document.body.innerHTML = '<span data-role-name="Fixture Role"></span><form id="scriptnote_main_form"><input name="scriptnoterange" value="0"></form>'
      + '<table id="scriptnote__tab" class="uir-list-table"><tr class="uir-list-headerrow"><td>Title</td></tr><tr><td>A</td></tr></table>'
      + '<script>function Syncscriptnoterange(){var slavingMetaData=' + JSON.stringify({ queryurl, auxfields: [] }) + ';}</script>';
    return document.querySelector<HTMLElement>('#scriptnote__tab')!;
  }
  function responsePage(id: number, headers = 'Title', enumerated = true): Response {
    return new Response((id === 0 && enumerated ? "addSelectOption(window.document, sel, '1 to 1 of 2', '0', true);addSelectOption(window.document, sel, '2 to 2 of 2', '1', false);" : '')
      + '<machine name="scriptnote"><table id="scriptnote__tab"><tr class="uir-list-headerrow"><td>' + headers + '</td></tr><tr><td>' + (id === 0 ? 'A' : 'B') + '</td></tr></table></machine>', { headers: { 'content-type': 'text/xml' } });
  }

  function threePageResponse(id: string, locale: 'en' | 'fr'): Response {
    if (id === '1') return new Response('Fixture page refused', { status: 500, headers: { 'content-type': 'text/xml' } });
    const enumeration = id === '0' ? ['0', '1', '2'].map((page, index) =>
      `addSelectOption(window.document, sel, '${index + 1} ${locale === 'fr' ? 'à' : 'to'} ${index + 1} ${locale === 'fr' ? 'sur' : 'of'} 3', '${page}', ${page === '0'});`).join('') : '';
    return new Response(enumeration + '<machine name="scriptnote"><table id="scriptnote__tab"><tr class="uir-list-headerrow"><td>Title</td></tr><tr><td>Accepted page ' + id + '</td></tr></table></machine>', { headers: { 'content-type': 'text/xml' } });
  }

  it.each(['en', 'fr'] as const)('three-page contract retains later accepted page and names missing page 1 persistently in %s', async locale => {
    vi.useFakeTimers();
    try {
      setTestLocale(locale);
      const table = pagedTable();
      const requested: string[] = [];
      const fetchMock = vi.fn(async (url: string) => {
        const id = new URL(url).searchParams.get('si')!;
        requested.push(id);
        return threePageResponse(id, locale);
      });
      vi.stubGlobal('fetch', fetchMock);
      const progress = vi.fn();
      const capture = await extractAllPagesTableData(table, progress);
      expect(requested).toEqual(['0', '1', '2']);
      expect(capture.coverage).toMatchObject({ status: 'incomplete', requestedPages: ['0', '1', '2'], acceptedPages: ['0', '2'], acceptedRows: 2, expectedRows: 3 });
      expect(capture.coverage.errors).toEqual([{ page: '1', reason: 'response-contract' }]);
      expect(capture.rows).toEqual([['Accepted page 0'], ['Accepted page 2']]);
      expect(progress.mock.calls).toEqual([[1, 3], [2, 3]]);
      requested.length = 0;
      const download = vi.spyOn(URL, 'createObjectURL');
      expect(await exportActiveTableToStyledExcel(document)).toBe(false);
      expect(requested).toEqual(['0', '1', '2']);
      expect(download).not.toHaveBeenCalled();
      const toast = document.getElementById('nsp-excel-export-toast')!;
      const missingLabel = locale === 'fr' ? 'Pages manquantes :' : 'Missing pages:';
      expect(toast.textContent).toContain(missingLabel + ' 1');
      expect(toast.textContent).not.toContain(missingLabel + ' 0');
      expect(toast.textContent).not.toContain(missingLabel + ' 2');
      expect(toast.querySelector('button')?.textContent).toBe(locale === 'fr' ? 'Exporter uniquement les lignes actuellement affichées' : 'Export currently displayed rows only');
      await vi.advanceTimersByTimeAsync(5000);
      expect(toast.isConnected).toBe(true);
      expect(toast.querySelector('button')).not.toBeNull();
      expect(download).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('does not invent page IDs when the pagination endpoint cannot be verified', async () => {
    pagedTable('/app/site/hosting/scriptlet.nl?script=1');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await exportActiveTableToStyledExcel(document)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.getElementById('nsp-excel-export-toast')?.textContent).not.toContain('Missing pages:');
    expect(document.getElementById('nsp-excel-export-toast')?.textContent).not.toContain('metadata');
  });

  it('identifies only requested failed page 0 when enumeration is unknown, without inventing later pages', async () => {
    pagedTable();
    const fetchMock = vi.fn(async () => responsePage(0, 'Title', false));
    vi.stubGlobal('fetch', fetchMock);
    expect(await exportActiveTableToStyledExcel(document)).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
    const text = document.getElementById('nsp-excel-export-toast')?.textContent ?? '';
    expect(text).toContain('Missing pages: 0');
    expect(text).not.toContain('Missing pages: 1');
    expect(text).not.toContain('Missing pages: 2');
  });

  it.each(['https://external.example/scriptrecord.nl?', '/app/site/hosting/scriptlet.nl?script=1', '/app/common/scripting/scriptrecord.nl?action=delete', '/app/common/scripting/scriptrecord.nl?id=43'])('does not credential-fetch an unverified endpoint %s', async (endpoint) => {
    const table = pagedTable(endpoint);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const result = await extractAllPagesTableData(table);
    expect(result.coverage.status).toBe('unverifiable');
    expect(result.coverage.acceptedRows).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['http', 'header', 'missing-machine', 'mime', 'row-count'] as const)('reports accepted pages and blocks an automatic download for %s failure', async (failure) => {
    pagedTable();
    const fetchMock = vi.fn(async (url: string) => {
      if (new URL(url).searchParams.get('si') === '0') return responsePage(0);
      if (failure === 'http') return new Response('refused', { status: 500, headers: { 'content-type': 'text/xml' } });
      if (failure === 'header') return responsePage(1, 'Different');
      if (failure === 'missing-machine') return new Response('<html>Login</html>', { headers: { 'content-type': 'text/html' } });
      if (failure === 'mime') return new Response('{}', { headers: { 'content-type': 'application/json' } });
      return new Response('<machine name="scriptnote"><table id="scriptnote__tab"><tr class="uir-list-headerrow"><td>Title</td></tr></table></machine>', { headers: { 'content-type': 'text/xml' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const progress = vi.fn();
    const result = await extractAllPagesTableData(document.querySelector<HTMLElement>('table')!, progress);
    expect(result.coverage).toMatchObject({ status: 'incomplete', requestedPages: ['0', '1'], acceptedPages: ['0'], acceptedRows: 1, expectedRows: 2 });
    expect(result.coverage.errors).toHaveLength(1);
    expect(progress).toHaveBeenCalledExactlyOnceWith(1, 2);
    const download = vi.spyOn(URL, 'createObjectURL');
    expect(await exportActiveTableToStyledExcel(document)).toBe(false);
    expect(download).not.toHaveBeenCalled();
    expect(document.querySelector('#nsp-excel-export-toast button')?.textContent).toContain('currently displayed rows only');
  });

  it('downloads only visible rows after an explicit fallback action, with no paging fetch', async () => {
    pagedTable('/app/site/hosting/scriptlet.nl?script=1');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const download = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fixture');
    expect(await exportActiveTableToStyledExcel(document)).toBe(false);
    document.querySelector<HTMLButtonElement>('#nsp-excel-export-toast button')!.click();
    await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.getElementById('nsp-excel-export-toast')?.textContent).toContain('currently displayed rows only');
  });

  it.each(['role', 'route', 'table', 'filter', 'disable'] as const)('blocks a late download and later requests after %s changes', async (change) => {
    pagedTable();
    let release: (response: Response) => void = () => undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    const download = vi.spyOn(URL, 'createObjectURL');
    const operation = exportActiveTableToStyledExcel(document);
    expect(fetchMock).toHaveBeenCalledOnce();
    if (change === 'role') document.querySelector('[data-role-name]')!.setAttribute('data-role-name', 'Other Role');
    else if (change === 'route') window.history.replaceState(null, '', '/app/common/scripting/scriptrecord.nl?id=43');
    else if (change === 'table') document.querySelector('table')!.remove();
    else if (change === 'filter') document.querySelector<HTMLInputElement>('[name="scriptnoterange"]')!.value = '1';
    else cleanupExcelExportStyler(document);
    release(responsePage(0));
    expect(await operation).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(download).not.toHaveBeenCalled();
    expect(document.getElementById('nsp-excel-export-toast')?.textContent ?? '').not.toContain('Download prepared');
  });

  it('uses the real adapter content document and invalidates a replaced iframe before download', async () => {
    document.body.innerHTML = '<div data-page-theme="next"><iframe id="classicIframe"></iframe></div>';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const content = frame.contentDocument!;
    Object.defineProperty(content, 'location', { configurable: true, value: new URL(location.href) });
    content.body.innerHTML = '<span data-role-name="Fixture Role"></span><form><input name="scriptnoterange" value="0"></form>'
      + '<table id="scriptnote__tab" class="uir-list-table"><tr class="uir-list-headerrow"><td>Title</td></tr><tr><td>A</td></tr></table>'
      + '<script>function Syncscriptnoterange(){var slavingMetaData={"queryurl":"/app/common/scripting/scriptrecord.nl?","auxfields":[]};}</script>';
    const adapter = resolveNetSuiteUiAdapter(document);
    expect(adapter.contentDocument).toBe(content);
    const scope = new LifecycleScope();
    let release: (response: Response) => void = () => undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(content.defaultView!, 'fetch').mockImplementation(fetchMock);
    const download = vi.spyOn(URL, 'createObjectURL');
    const pending = excelStyler.onAction?.({ url: location.href, scope, uiAdapter: adapter });
    expect(fetchMock).toHaveBeenCalledOnce();
    frame.replaceWith(frame.cloneNode());
    release(responsePage(0));
    await pending;
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(download).not.toHaveBeenCalled();
    cleanupExcelExportStyler(content);
    await scope.dispose();
  });

  it('keeps an explicit visible-only error choice available after the normal toast duration and removes owned timers', async () => {
    vi.useFakeTimers();
    try {
      pagedTable('/app/site/hosting/scriptlet.nl?script=1');
      expect(await exportActiveTableToStyledExcel(document)).toBe(false);
      await vi.advanceTimersByTimeAsync(5000);
      expect(document.querySelector('#nsp-excel-export-toast button')).not.toBeNull();
      cleanupExcelExportStyler(document);
      expect(document.getElementById('nsp-excel-export-toast')).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('detects NetSuite application pages', () => {
    expect(isNetSuitePage('https://td3050000.app.netsuite.com/app/common/search/searchresults.nl')).toBe(true);
    expect(isNetSuitePage('https://system.netsuite.com/app/accounting/transactions/transactionlist.nl')).toBe(true);
    expect(isNetSuitePage('https://google.com')).toBe(false);
  });

  it('escapes XML special characters', () => {
    expect(escapeXml('AT&T & "Co" <test>')).toBe('AT&amp;T &amp; &quot;Co&quot; &lt;test&gt;');
  });

  it('extracts table data and builds styled spreadsheet XML with headers and freeze panes', () => {
    document.body.innerHTML = `
      <table class="uir-list-table">
        <thead>
          <tr class="uir-list-headerrow">
            <th>Document #</th>
            <th>Amount</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>SO-10023</td>
            <td>1,250.00</td>
            <td>Pending Fulfillment</td>
          </tr>
        </tbody>
      </table>
    `;

    const table = document.querySelector('table') as HTMLElement;
    const { headers, rows } = extractTableData(table);
    expect(headers).toEqual(['Document #', 'Amount', 'Status']);
    expect(rows).toEqual([['SO-10023', '1,250.00', 'Pending Fulfillment']]);

    const xml = buildStyledSpreadsheetXml(headers, rows, {
      applyHeaderStyle: true,
      enableFreezeHeader: true,
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<Style ss:ID="HeaderStyle">');
    expect(xml).toContain('<Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Document #</Data></Cell>');
    expect(xml).toContain('<Data ss:Type="Number">1250</Data>');
    expect(xml).toContain('<FreezePanes/>');
  });

  it('cleans up legacy inline buttons and avoids injecting new buttons directly into DOM', () => {
    document.body.innerHTML = `
      <div class="uir-list-control-bar">
        <a href="/app/common/search/searchresults.nl?excel=T">Export to Excel</a>
        <button class="nsp-styled-excel-btn">Old Styled Excel</button>
      </div>
      <table class="uir-list-table">
        <thead>
          <tr class="uir-list-headerrow"><th>Col 1</th></tr>
        </thead>
        <tbody>
          <tr><td>Val 1</td></tr>
        </tbody>
      </table>
    `;

    expect(document.querySelector('.nsp-styled-excel-btn')).not.toBeNull();
    const count = injectStyledExcelExportButtons(document);
    expect(count).toBe(0);
    expect(document.querySelector('.nsp-styled-excel-btn')).toBeNull();

    cleanupExcelExportStyler(document);
    expect(document.querySelector('.nsp-styled-excel-btn')).toBeNull();
  });

  it('locates exportable table and triggers styled export via exportActiveTableToStyledExcel', async () => {
    document.body.innerHTML = `
      <table class="uir-list-table">
        <thead>
          <tr><th>Col 1</th></tr>
        </thead>
        <tbody>
          <tr><td>Val 1</td></tr>
        </tbody>
      </table>
    `;

    const table = findExportableTable(document);
    expect(table).not.toBeNull();

    const clickSpy = vi.fn();
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = originalCreateElement(tag);
      if (tag.toLowerCase() === 'a') {
        el.click = clickSpy;
      }
      return el;
    });

    if (typeof URL.createObjectURL !== 'function') {
      URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    }

    const exported = await exportActiveTableToStyledExcel(document);
    expect(exported).toBe(true);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    const toast = document.getElementById('nsp-excel-export-toast');
    expect(toast).toBeTruthy();
    expect(toast?.textContent).toContain('currently displayed rows only');
  });

  it('correctly targets visible script notes execution log table over hidden previous tabs', () => {
    document.body.innerHTML = `
      <div id="scriptstxt" class="uir-tab-content" style="display: none;">
        <table class="uir-list-table" id="scripts_splits">
          <thead><tr><th>File Name</th></tr></thead>
          <tbody><tr><td>custom_script.js</td></tr></tbody>
        </table>
      </div>
      <div id="scriptnotetxt" class="uir-tab-content">
        <form id="scriptnote_main_form">
          <div class="uir-list-control-bar">
            <input id="refreshscriptnote" type="button" value="Refresh">
          </div>
          <table class="uir-list-table" id="scriptnote_splits">
            <tbody>
              <tr class="uir-list-headerrow">
                <td class="listheadertd">#</td>
                <td class="listheadertd">View</td>
                <td class="listheadertd">Title</td>
                <td class="listheadertd">Date &darr;</td>
                <td class="listheadertd">Time</td>
                <td class="listheadertd">User</td>
                <td class="listheadertd">Details</td>
              </tr>
              <tr class="uir-list-row-tr">
                <td class="uir-list-row-cell">1</td>
                <td class="uir-list-row-cell"><a href="#">View</a></td>
                <td class="uir-list-row-cell">ACS7003907_INPUT</td>
                <td class="uir-list-row-cell">09/06/2026</td>
                <td class="uir-list-row-cell">12:20 am</td>
                <td class="uir-list-row-cell">Example Tester</td>
                <td class="uir-list-row-cell">
                  {"runToken":"RMTP97655U158873"}
                  <div data-nsp-script-notes-json="1">Pretty Json Tree</div>
                </td>
              </tr>
            </tbody>
          </table>
        </form>
      </div>
    `;

    const table = findExportableTable(document);
    expect(table).not.toBeNull();
    expect(table?.id).toBe('scriptnote_splits');

    const { headers, rows } = extractTableData(table!);
    expect(headers).toEqual(['#', 'View', 'Title', 'Date', 'Time', 'User', 'Details']);
    expect(rows).toHaveLength(1);
    expect(rows[0][2]).toBe('ACS7003907_INPUT');
    expect(rows[0][3]).toBe('09/06/2026');
    expect(rows[0][4]).toBe('12:20 am');
    expect(rows[0][5]).toBe('Example Tester');
    expect(rows[0][6]).toBe('{"runToken":"RMTP97655U158873"}');
  });

  it('ignores outer div__body layout table and exports execution log subtab table', () => {
    document.body.innerHTML = `
      <table id="div__body">
        <tbody>
          <tr><td class="pagetitle">Script</td></tr>
          <tr>
            <td>
              <div id="scriptnotetxt" class="uir-tab-content">
                <div class="uir-list-control-bar">
                  <table><tbody><tr><td><input id="refreshscriptnote" type="button" value="Refresh"></td></tr></tbody></table>
                </div>
                <table class="uir-list-table" id="scriptnote_splits">
                  <tbody>
                    <tr class="uir-list-headerrow">
                      <td class="listheadertd">Title</td>
                      <td class="listheadertd">Details</td>
                    </tr>
                    <tr class="uir-list-row-tr">
                      <td>Log 1</td>
                      <td>Detail 1</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    `;

    const table = findExportableTable(document);
    expect(table).not.toBeNull();
    expect(table?.id).toBe('scriptnote_splits');
    const { headers, rows } = extractTableData(table!);
    expect(headers).toEqual(['Title', 'Details']);
    expect(rows).toEqual([['Log 1', 'Detail 1']]);
  });

  it('correctly targets scriptnote__tab when control bar is wrapped in scriptnote_main_form', () => {
    document.body.innerHTML = `
      <div id="div__body">
        <div id="scriptnote_layer">
          <div class="subtabblock uir-machine-block">
            <form id="scriptnote_main_form" class="uir-machine-form">
              <div class="uir-list-control-bar">
                <table><tbody><tr><td><button id="refreshscriptnote">Refresh</button></td></tr></tbody></table>
              </div>
            </form>
            <div id="scriptnote__div" class="uir-machine-table-container">
              <table id="scriptnote__tab" class="listtable listborder openList uir-list-table">
                <tbody>
                  <tr class="uir-list-headerrow">
                    <td class="listheadertd">Time</td>
                    <td class="listheadertd">Title</td>
                    <td class="listheadertd">Details</td>
                  </tr>
                  <tr class="uir-list-row-tr">
                    <td>8:01 PM</td>
                    <td>summarize</td>
                    <td>Retry after 0 minutes</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    const table = findExportableTable(document);
    expect(table).not.toBeNull();
    expect(table?.id).toBe('scriptnote__tab');
    const { headers, rows } = extractTableData(table!);
    expect(headers).toEqual(['Time', 'Title', 'Details']);
    expect(rows).toEqual([['8:01 PM', 'summarize', 'Retry after 0 minutes']]);
  });

  it('filters out legend and footer rows from table data', () => {
    document.body.innerHTML = `
      <table class="uir-list-table">
        <thead>
          <tr class="uir-list-headerrow"><th>Date</th><th>Message</th></tr>
        </thead>
        <tbody>
          <tr class="uir-list-row-tr"><td>09/06/2026</td><td>Success</td></tr>
          <tr class="uir-list-legend-row"><td>Invalid Data • Permission</td></tr>
          <tr class="uir-list-footer"><td>Total records: 1</td></tr>
        </tbody>
      </table>
    `;

    const table = document.querySelector('table')!;
    const { headers, rows } = extractTableData(table);
    expect(headers).toEqual(['Date', 'Message']);
    expect(rows).toEqual([['09/06/2026', 'Success']]);
  });

  it('harvests all pages when slaving pagination is present via extractAllPagesTableData', async () => {
    document.body.innerHTML = `
      <form id="scriptnote_main_form">
        <input name="inpt_scriptnoterange" value="1 to 1 of 2" />
        <input name="scriptnoterange" value="0" />
        <input name="searchid" value="1036" />
      </form>
      <table id="scriptnote__tab" class="uir-list-table">
        <tbody>
          <tr class="uir-list-headerrow"><td>Col 1</td><td>Col 2</td></tr>
          <tr class="uir-list-row-tr"><td>Page 0 Row 1</td><td>Val A</td></tr>
        </tbody>
      </table>
      <script>
        function Syncscriptnoterange() {
          var slavingMetaData = {"edit":"T","displayonly":"T","queryurl":"/app/common/scripting/scriptrecord.nl?","auxfields":[{"name":"searchid"}]};
        }
      </script>
    `;

    const table = document.querySelector<HTMLElement>('#scriptnote__tab')!;

    // Mock global fetch for slaving
    const mockFetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('si=0')) {
        return Promise.resolve(new Response(`
              addSelectOption(window.document, sel, '1 to 1 of 2', '0', true);
              addSelectOption(window.document, sel, '2 to 2 of 2', '1', false);
              <machine name='scriptnote'>
                <table id="scriptnote__tab">
                  <tr class="uir-list-headerrow"><td>Col 1</td><td>Col 2</td></tr>
                  <tr class="uir-list-row-tr"><td>Page 0 Row 1</td><td>Val A</td></tr>
                </table>
              </machine>
            `, { headers: { 'content-type': 'text/xml' } }));
      }
      return Promise.resolve(new Response(`
            <machine name='scriptnote'>
              <table id="scriptnote__tab">
                <tr class="uir-list-headerrow"><td>Col 1</td><td>Col 2</td></tr>
                <tr class="uir-list-row-tr"><td>Page 1 Row 1</td><td>Val B</td></tr>
                <tr class="uir-list-legend-row"><td>Legend</td></tr>
              </table>
            </machine>
          `, { headers: { 'content-type': 'text/xml' } }));
    });

    vi.stubGlobal('fetch', mockFetch);

    const progressCalls: number[] = [];
    const result = await extractAllPagesTableData(table, (current) => {
      progressCalls.push(current);
    });

    expect(result.headers).toEqual(['Col 1', 'Col 2']);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual(['Page 0 Row 1', 'Val A']);
    expect(result.rows[1]).toEqual(['Page 1 Row 1', 'Val B']);
    expect(progressCalls.length).toBeGreaterThan(0);
  });

  it('cleanExtractedTableData strips action columns and makes row numbers sequential', () => {
    const rawData = {
      headers: ['#', 'Date', 'Time', 'Details', 'Remove'],
      rows: [
        ['1', '09/06/2026', '12:00', 'Log entry 1', 'Remove'],
        ['2', '09/06/2026', '12:01', 'Log entry 2', 'Remove'],
        ['1', '09/06/2026', '12:02', 'Log entry 3 (page 2 batch)', 'Remove'],
        ['2', '09/06/2026', '12:03', 'Log entry 4 (page 2 batch)', 'Remove'],
      ],
    };

    const cleaned = cleanExtractedTableData(rawData);

    expect(cleaned.headers).toEqual(['#', 'Date', 'Time', 'Details']);
    expect(cleaned.rows).toHaveLength(4);
    expect(cleaned.rows[0]).toEqual(['1', '09/06/2026', '12:00', 'Log entry 1']);
    expect(cleaned.rows[1]).toEqual(['2', '09/06/2026', '12:01', 'Log entry 2']);
    expect(cleaned.rows[2]).toEqual(['3', '09/06/2026', '12:02', 'Log entry 3 (page 2 batch)']);
    expect(cleaned.rows[3]).toEqual(['4', '09/06/2026', '12:03', 'Log entry 4 (page 2 batch)']);
  });

  it('harvests all pages and produces sequential numbering while omitting Remove column', async () => {
    document.body.innerHTML = `
      <form id="scriptnote_main_form">
        <input name="inpt_scriptnoterange" value="1 to 2 of 4" />
        <input name="scriptnoterange" value="0" />
      </form>
      <table id="scriptnote__tab" class="uir-list-table">
        <tbody>
          <tr class="uir-list-headerrow"><td>#</td><td>Title</td><td>Remove</td></tr>
          <tr class="uir-list-row-tr"><td>1</td><td>Log 1</td><td>Remove</td></tr>
          <tr class="uir-list-row-tr"><td>2</td><td>Log 2</td><td>Remove</td></tr>
        </tbody>
      </table>
      <script>
        function Syncscriptnoterange() {
          var slavingMetaData = {"queryurl":"/app/common/scripting/scriptrecord.nl?","auxfields":[]};
        }
      </script>
    `;

    const table = document.querySelector<HTMLElement>('#scriptnote__tab')!;

    const mockFetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('si=0')) {
        return Promise.resolve(new Response(`
              addSelectOption(window.document, sel, '1 to 2 of 4', '0', true);
              addSelectOption(window.document, sel, '3 to 4 of 4', '1', false);
              <machine name='scriptnote'>
                <table id="scriptnote__tab">
                  <tr class="uir-list-headerrow"><td>#</td><td>Title</td><td>Remove</td></tr>
                  <tr class="uir-list-row-tr"><td>1</td><td>Log 1</td><td>Remove</td></tr>
                  <tr class="uir-list-row-tr"><td>2</td><td>Log 2</td><td>Remove</td></tr>
                </table>
              </machine>
            `, { headers: { 'content-type': 'text/xml' } }));
      }
      return Promise.resolve(new Response(`
            <machine name='scriptnote'>
              <table id="scriptnote__tab">
                <tr class="uir-list-headerrow"><td>#</td><td>Title</td><td>Remove</td></tr>
                <tr class="uir-list-row-tr"><td>1</td><td>Log 3</td><td>Remove</td></tr>
                <tr class="uir-list-row-tr"><td>2</td><td>Log 4</td><td>Remove</td></tr>
              </table>
            </machine>
          `, { headers: { 'content-type': 'text/xml' } }));
    });

    vi.stubGlobal('fetch', mockFetch);

    const result = await extractAllPagesTableData(table);

    expect(result.headers).toEqual(['#', 'Title']);
    expect(result.rows).toHaveLength(4);
    expect(result.rows[0]).toEqual(['1', 'Log 1']);
    expect(result.rows[1]).toEqual(['2', 'Log 2']);
    expect(result.rows[2]).toEqual(['3', 'Log 3']);
    expect(result.rows[3]).toEqual(['4', 'Log 4']);
  });
});

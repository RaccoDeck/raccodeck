// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { collectDomTables, serializeTableToCsv } from '../src/core/netsuite/dom-tables';
import {
  VISIBLE_TABLE_CANDIDATE_LIMIT,
  VISIBLE_TABLE_COLUMN_LIMIT,
  VISIBLE_TABLE_ROW_LIMIT,
  VISIBLE_TABLE_TABLE_LIMIT,
  VISIBLE_TABLE_VALUE_LENGTH_LIMIT,
  buildSelectedVisibleTableExport,
  buildVisibleTableExport,
  buildVisibleTableFilename,
  buildVisibleTablesFilename,
  detectVisibleTablePageKind,
  serializeVisibleTablesToExcelHtml,
  serializeVisibleTablesToMarkdown,
  serializeVisibleTablesToXlsx,
} from '../src/modules/visible-table-exporter/module.entry';
import { visibleTableExporterManifest } from '../src/modules/visible-table-exporter/module.manifest';

describe('visible table exporter', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('exports explicit-header and plain td-only tables without dropping the first row', () => {
    document.body.innerHTML = `
      <h2>Items</h2>
      <table id="item_splits">
        <thead><tr><th>Item</th><th>Qty</th></tr></thead>
        <tbody><tr><td>Widget</td><td>2</td></tr></tbody>
      </table>
      <table id="plain_table">
        <tr><td>Alpha</td><td>Beta</td></tr>
        <tr><td>Gamma</td><td>Delta</td></tr>
      </table>
    `;

    const tables = collectDomTables(document);
    const exportData = buildVisibleTableExport(document, 'https://td3050000.app.netsuite.com/app/common/list.nl');

    expect(tables).toHaveLength(2);
    expect(exportData.tables[0].headers).toEqual(['Item', 'Qty']);
    expect(exportData.tables[0].rows).toEqual([['Widget', '2']]);
    expect(exportData.tables[1].headers).toEqual(['Column 1', 'Column 2']);
    expect(exportData.tables[1].rows).toEqual([
      ['Alpha', 'Beta'],
      ['Gamma', 'Delta'],
    ]);
  });

  it('removes executable NetSuite script/style text from exported cells', () => {
    document.body.innerHTML = `
      <table aria-label="Toolbar">
        <tr><th>Action</th><th>Status</th></tr>
        <tr>
          <td>
            <script>document.currentScript.parentNode.appendChild(new NLMultiButton('submitter').render())</script>
            Save
          </td>
          <td><style>.hidden{display:none}</style>Ready</td>
        </tr>
      </table>
    `;

    const tables = collectDomTables(document);

    expect(tables[0].rows[0]).toEqual(['Save', 'Ready']);
    expect(JSON.stringify(tables)).not.toContain('NLMultiButton');
  });

  it('serializes all visible tables as Markdown with source context', async () => {
    document.body.innerHTML = `
      <table aria-label="Results">
        <tr><th>Name</th><th>Status</th></tr>
        <tr><td>Acme</td><td>Open</td></tr>
      </table>
    `;

    const markdown = serializeVisibleTablesToMarkdown(buildVisibleTableExport(document, 'https://example.app.netsuite.com/app/search'));

    expect(markdown).toContain('# Visible NetSuite tables');
    expect(markdown).toContain('Source: https://example.app.netsuite.com/app/search');
    expect(markdown).toContain('### Results');
    expect(markdown).toContain('| Acme | Open |');

    const excel = serializeVisibleTablesToExcelHtml(buildVisibleTableExport(document, 'https://example.app.netsuite.com/app/search'));
    expect(excel).toContain('<table>');
    expect(excel).toContain('<td>Acme</td>');
    expect(excel).toContain('<caption>Export Metadata</caption>');
    expect(excel).toContain('<td>Source URL</td>');
    expect(excel).toContain('<td>https://example.app.netsuite.com/app/search</td>');
    expect(excel).toContain('<td>All visible tables</td>');
    expect(excel).toContain('<td>Captured rows</td>');
    expect(excel).toContain('<td>Detected relevant rows</td>');
    expect(excel).toContain('<td>Scanned DOM candidates</td>');
    expect(excel).toContain('mso-number-format');

    const xlsx = serializeVisibleTablesToXlsx(buildVisibleTableExport(document, 'https://example.app.netsuite.com/app/search'));
    const payload = new TextDecoder().decode(xlsx);
    expect(Array.from(xlsx.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(payload).toContain('xl/workbook.xml');
    expect(payload).toContain('xl/worksheets/sheet1.xml');
    expect(payload).toContain('xl/worksheets/sheet2.xml');
    expect(payload).toContain('Export Metadata');
    expect(payload).toContain('All visible tables');
    expect(payload).toContain('Captured columns');
    expect(payload).toContain('Detected relevant columns');
    expect(payload).toContain('Acme');
    expect(payload).toContain('Open');
    const zip = await JSZip.loadAsync(xlsx, { checkCRC32: true });
    const data = new DOMParser().parseFromString(await zip.file('xl/worksheets/sheet1.xml')!.async('string'), 'application/xml');
    expect(data.querySelector('autoFilter')!.getAttribute('ref')).toBe('A1:B2');
    expect(data.querySelector('pane')!.getAttribute('topLeftCell')).toBe('A2');
    expect(data.querySelectorAll('col')).toHaveLength(2);
    const metadata = new DOMParser().parseFromString(await zip.file('xl/worksheets/sheet2.xml')!.async('string'), 'application/xml');
    expect(metadata.querySelectorAll('pane, autoFilter, cols')).toHaveLength(0);
  });

  it('builds sanitized download filenames for all-table and single-table exports', () => {
    const exportData = {
      tables: [
        {
          caption: 'Role permissions',
          headers: ['Permission'],
          rows: [['Transactions']],
        },
        {
          caption: 'Search: Transactions / Open?',
          headers: ['Name'],
          rows: [['Acme']],
        },
      ],
      url: 'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823',
    };
    const selected = buildSelectedVisibleTableExport(exportData, new Set([1]));

    expect(buildVisibleTablesFilename(exportData, 'xlsx', 'Search Results - NetSuite (Example Company)')).toBe(
      'netsuite-search-results-2-tables.xlsx',
    );
    expect(buildVisibleTablesFilename(selected, 'xlsx', 'Search Results - NetSuite (Example Company)', 'selected-tables')).toBe(
      'netsuite-search-results-1-selected-tables.xlsx',
    );
    expect(selected.tables.map((table) => table.caption)).toEqual(['Search: Transactions / Open?']);
    expect(selected.scope).toBe('selected');
    expect(serializeVisibleTablesToExcelHtml(selected, 'Selected visible tables')).toContain(
      '<td>Selected visible tables</td>',
    );
    expect(buildVisibleTableFilename(exportData.tables[1], '.xls')).toBe(
      'netsuite-table-search-transactions-open-1-rows.xls',
    );
  });

  it('stays default-off and export-scoped', () => {
    expect(visibleTableExporterManifest.defaultEnabled).toBe(false);
    expect(visibleTableExporterManifest.riskLevel).toBe('export');
    expect(visibleTableExporterManifest.netSuiteApis).toEqual(['dom']);
    expect(visibleTableExporterManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(visibleTableExporterManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('strictly accepts HTTPS NetSuite pages and fail-closes unrelated origins and Notice pages', () => {
    document.body.innerHTML = '<table><tr><th>Name</th></tr><tr><td>Acme</td></tr></table>';
    const validUrl = 'https://td3050000.app.netsuite.com/app/common/list.nl?token=secret';

    expect(detectVisibleTablePageKind(document, validUrl)).toBe('netsuite-page');
    expect(detectVisibleTablePageKind(document, validUrl.replace('https:', 'http:'))).toBe('unsupported');
    expect(detectVisibleTablePageKind(document, 'https://outside.example/app/common/list.nl')).toBe('unsupported');
    expect(detectVisibleTablePageKind(
      document,
      'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl',
    )).toBe('unsupported');

    document.title = 'Notice';
    document.body.innerHTML = '<p>Page not found</p>';
    const report = buildVisibleTableExport(document, validUrl);
    expect(report.pageKind).toBe('unsupported');
    expect(report.exportable).toBe(false);
    expect(report.tables).toEqual([]);
  });

  it('excludes hidden, nested, sensitive-column, and RaccoDeck-owned table evidence', () => {
    document.body.innerHTML = `
      <table id="result_table">
        <tr><th>Name</th><th>Access Token</th><th hidden>Hidden memo</th><th>URL</th></tr>
        <tr><td>Acme</td><td>do-not-export</td><td>hidden-value</td><td>https://td3050000.app.netsuite.com/app/common/list.nl?signature=secret</td></tr>
      </table>
      <table hidden><tr><th>Hidden</th></tr><tr><td>hidden-table</td></tr></table>
      <div data-nsp-workbench-host><table><tr><th>RaccoDeck</th></tr><tr><td>owned-row</td></tr></table></div>
      <table id="layout"><tr><td><table id="nested"><tr><th>Nested data</th></tr><tr><td>kept-once</td></tr></table></td></tr></table>
    `;

    const report = buildVisibleTableExport(
      document,
      'https://td3050000.app.netsuite.com/app/common/list.nl?token=source-secret&whence=1',
    );
    const output = JSON.stringify(report);

    expect(report.tables.map((table) => table.caption)).toEqual(['result', 'nested']);
    expect(report.tables[0].headers).toEqual(['Name', 'URL']);
    expect(report.tables[0].rows[0][1]).toBe('https://td3050000.app.netsuite.com/app/common/list.nl');
    expect(report.url).toBe('https://td3050000.app.netsuite.com/app/common/list.nl');
    expect(output).not.toMatch(/do-not-export|hidden-value|hidden-table|owned-row|signature|source-secret|whence/);
  });

  it('preserves row-header positions so a sensitive cell cannot shift into an exportable column', () => {
    document.body.innerHTML = `<table><caption>Users</caption>
      <thead><tr><th scope="col">Name</th><th scope="col">Password</th><th scope="col">Status</th></tr></thead>
      <tbody>
        <tr><th scope="row">Alice</th><td>do-not-export-secret-one</td><td>Active</td></tr>
        <tr><th scope="row">Bob</th><td>do-not-export-secret-two</td><td>Inactive</td></tr>
      </tbody></table>`;
    const before = document.documentElement.outerHTML;

    const report = buildVisibleTableExport(document, 'https://123456.app.netsuite.com/app/common/list.nl');

    expect(report.exportable).toBe(true);
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].headers).toEqual(['Name', 'Status']);
    expect(report.tables[0].rows).toEqual([['Alice', 'Active'], ['Bob', 'Inactive']]);
    expect(JSON.stringify(report)).not.toContain('do-not-export-secret');
    expect(serializeTableToCsv(report.tables[0])).not.toContain('do-not-export-secret');
    expect(serializeVisibleTablesToMarkdown(report)).not.toContain('do-not-export-secret');
    expect(serializeVisibleTablesToExcelHtml(report)).not.toContain('do-not-export-secret');
    expect(new TextDecoder().decode(serializeVisibleTablesToXlsx(report))).not.toContain('do-not-export-secret');
    expect(document.documentElement.outerHTML).toBe(before);
  });

  it.each([
    {
      structure: 'a merged column header',
      markup: '<thead><tr><th colspan="2">Identity</th><th>Status</th></tr></thead><tbody><tr><td>Alice</td><td>Private</td><td>Active</td></tr></tbody>',
    },
    {
      structure: 'a merged data cell',
      markup: '<thead><tr><th>Name</th><th>Password</th><th>Status</th></tr></thead><tbody><tr><td colspan="2">Private merged value</td><td>Active</td></tr></tbody>',
    },
    {
      structure: 'a cell spanning two rows',
      markup: '<thead><tr><th>Name</th><th>Status</th></tr></thead><tbody><tr><td rowspan="2">Alice</td><td>Active</td></tr><tr><td>Inactive</td></tr></tbody>',
    },
    {
      structure: 'a cell spanning its entire row group',
      markup: '<thead><tr><th>Name</th><th>Status</th></tr></thead><tbody><tr><td rowspan="0">Alice</td><td>Active</td></tr><tr><td>Inactive</td></tr></tbody>',
    },
    {
      structure: 'multiple header rows without merged cells',
      markup: '<thead><tr><th>Identity</th><th>Activity</th></tr><tr><th>Name</th><th>Status</th></tr></thead><tbody><tr><td>Alice</td><td>Active</td></tr></tbody>',
    },
    {
      structure: 'a hidden merged header that still affects physical column positions',
      markup: '<thead><tr><th>Name</th><th hidden colspan="2">Password</th><th>Status</th></tr></thead><tbody><tr><td>Alice</td><td hidden>Private</td><td hidden>Also private</td><td>Active</td></tr></tbody>',
    },
    {
      structure: 'a hidden merged data cell that still affects physical column positions',
      markup: '<thead><tr><th>Name</th><th>Password</th><th>Status</th></tr></thead><tbody><tr><td>Alice</td><td hidden colspan="2">Private merged value</td></tr></tbody>',
    },
    {
      structure: 'a data row with a missing physical cell',
      markup: '<thead><tr><th>Name</th><th>Password</th><th>Status</th></tr></thead><tbody><tr><td>Alice</td><td>Private</td><td>Active</td></tr><tr><td>Private without a name</td><td>Inactive</td></tr></tbody>',
    },
    {
      structure: 'a data row with an extra physical cell',
      markup: '<thead><tr><th>Name</th><th>Status</th></tr></thead><tbody><tr><td>Alice</td><td>Unexpected extra value</td><td>Active</td></tr></tbody>',
    },
  ])('reports $structure as unsupported rather than exporting misaligned data', ({ markup }) => {
    document.body.innerHTML = `<table>${markup}</table>`;
    const before = document.documentElement.outerHTML;

    const report = buildVisibleTableExport(document, 'https://123456.app.netsuite.com/app/common/list.nl');

    expect(report.pageKind).toBe('netsuite-page');
    expect(report.unsupportedTableCount).toBe(1);
    expect(report.exportable).toBe(false);
    expect(report.tables).toEqual([]);
    expect(report.capturedTableCount).toBe(0);
    expect(report.truncated).toBe(false);
    expect(serializeVisibleTablesToMarkdown(report)).toContain('Unsupported tables: 1');
    expect(document.documentElement.outerHTML).toBe(before);
  });

  it('ignores an entirely hidden irregular row without rejecting a coherent visible table', () => {
    document.body.innerHTML = `<table><thead><tr><th>Name</th><th>Status</th></tr></thead><tbody>
      <tr hidden><td colspan="4">Hidden placeholder</td></tr>
      <tr><th scope="row">Alice</th><td>Active</td></tr>
    </tbody></table>`;

    const report = buildVisibleTableExport(document, 'https://123456.app.netsuite.com/app/common/list.nl');

    expect(report.exportable).toBe(true);
    expect(report.unsupportedTableCount).toBe(0);
    expect(report.truncated).toBe(false);
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].headers).toEqual(['Name', 'Status']);
    expect(report.tables[0].rows).toEqual([['Alice', 'Active']]);
    expect(report.capturedRowCount).toBe(1);
    expect(JSON.stringify(report)).not.toContain('Hidden placeholder');
  });

  it('keeps the supported subset explicitly partial when another native table has an unknown structure', () => {
    document.body.innerHTML = `<table><caption>Supported</caption>
      <tr><th>Name</th><th>Status</th></tr><tr><td>Alice</td><td>Active</td></tr></table>
      <table><caption>Unsupported</caption><tr><th colspan="2">Merged heading</th></tr>
        <tr><td>Do not guess</td><td>the correspondence</td></tr></table>`;

    const report = buildVisibleTableExport(document, 'https://123456.app.netsuite.com/app/common/list.nl');
    const selected = buildSelectedVisibleTableExport(report, new Set([0]));

    for (const data of [report, selected]) {
      expect(data.exportable).toBe(true);
      expect(data.tables).toHaveLength(1);
      expect(data.tables[0].caption).toBe('Supported');
      expect(data.unsupportedTableCount).toBe(1);
      expect(data.truncated).toBe(false);
      expect(JSON.stringify(data)).not.toContain('Do not guess');
      expect(serializeVisibleTablesToMarkdown(data)).toContain('Unsupported tables: 1');
      expect(serializeVisibleTablesToExcelHtml(data)).toContain('<td>Unsupported tables</td>');
      expect(new TextDecoder().decode(serializeVisibleTablesToXlsx(data))).toContain('Unsupported tables');
    }
  });

  it('bounds table, column, row, candidate, and value collection with completeness metadata', () => {
    const headers = Array.from(
      { length: VISIBLE_TABLE_COLUMN_LIMIT + 1 },
      (_, index) => `<th>Column ${index}</th>`,
    ).join('');
    const cells = Array.from(
      { length: VISIBLE_TABLE_COLUMN_LIMIT + 1 },
      (_, index) => `<td>${index === 0 ? 'x'.repeat(VISIBLE_TABLE_VALUE_LENGTH_LIMIT + 50) : index}</td>`,
    ).join('');
    document.body.innerHTML = `<table aria-label="Wide"><tr>${headers}</tr><tr>${cells}</tr></table>`;
    const wide = buildVisibleTableExport(document, 'https://td3050000.app.netsuite.com/app/common/list.nl');
    expect(wide.tables[0].headers).toHaveLength(VISIBLE_TABLE_COLUMN_LIMIT);
    expect(wide.tables[0].rows[0][0]).toHaveLength(VISIBLE_TABLE_VALUE_LENGTH_LIMIT);
    expect(wide.totalRelevantColumnCount).toBe(VISIBLE_TABLE_COLUMN_LIMIT + 1);
    expect(wide.truncated).toBe(true);

    const rows = Array.from(
      { length: VISIBLE_TABLE_ROW_LIMIT + 1 },
      (_, index) => `<tr><td>Row ${index}</td></tr>`,
    ).join('');
    document.body.innerHTML = `<table aria-label="Tall"><tr><th>Name</th></tr>${rows}</table>`;
    const tall = buildVisibleTableExport(document, 'https://td3050000.app.netsuite.com/app/common/list.nl');
    expect(tall.capturedRowCount).toBe(VISIBLE_TABLE_ROW_LIMIT);
    expect(tall.totalRelevantRowCount).toBe(VISIBLE_TABLE_ROW_LIMIT + 1);
    expect(tall.truncated).toBe(true);

    document.body.innerHTML = Array.from(
      { length: VISIBLE_TABLE_TABLE_LIMIT + 1 },
      (_, index) => `<table aria-label="Extra ${index}"><tr><th>Name</th></tr><tr><td>Value ${index}</td></tr></table>`,
    ).join('');
    const tableBound = buildVisibleTableExport(document, 'https://td3050000.app.netsuite.com/app/common/list.nl');
    expect(tableBound.tables).toHaveLength(VISIBLE_TABLE_TABLE_LIMIT);
    expect(tableBound.totalRelevantTableCount).toBe(VISIBLE_TABLE_TABLE_LIMIT + 1);
    expect(tableBound.truncated).toBe(true);

    const layoutTables = Array.from(
      { length: VISIBLE_TABLE_CANDIDATE_LIMIT },
      () => '<table><tr><td>layout</td></tr></table>',
    ).join('');
    document.body.innerHTML = `${layoutTables}<table><tr><th>After limit</th></tr><tr><td>missed</td></tr></table>`;
    const candidateBound = buildVisibleTableExport(document, 'https://td3050000.app.netsuite.com/app/common/list.nl');
    expect(candidateBound.scannedCandidateCount).toBe(VISIBLE_TABLE_CANDIDATE_LIMIT);
    expect(candidateBound.tables).toEqual([]);
    expect(candidateBound.truncated).toBe(true);
  });

  it('neutralizes spreadsheet formulas in CSV exports', () => {
    document.body.innerHTML = '<table><tr><th>Memo</th></tr><tr><td>=HYPERLINK("https://evil.example")</td></tr></table>';
    const report = buildVisibleTableExport(document, 'https://td3050000.app.netsuite.com/app/common/list.nl');

    expect(serializeTableToCsv(report.tables[0])).toContain('"\'=HYPERLINK(""https://evil.example/"")"');
  });

  it('excludes hidden descendants using their native computed styles without changing the source', () => {
    document.body.innerHTML = `
      <style>.private-note { display: none; } .concealed { visibility: hidden; }</style>
      <table><caption>Public <span class="private-note">private caption</span></caption>
        <tr><th>Name <span hidden>private header</span></th><th>Status</th></tr>
        <tr><td>Visible <span class="private-note">css secret</span><span style="display:none">inline secret</span>
          <span aria-hidden="true">aria secret</span><span class="concealed">invisible secret</span></td><td>Open</td></tr>
      </table>`;
    const before = document.documentElement.outerHTML;

    const report = buildVisibleTableExport(document, 'https://123456.app.netsuite.com/app/common/list.nl');

    expect(report.tables).toHaveLength(1);
    expect(report.tables[0]).toMatchObject({ caption: 'Public', headers: ['Name', 'Status'], rows: [['Visible', 'Open']] });
    expect(JSON.stringify(report)).not.toMatch(/secret|private header|private caption/);
    expect(document.documentElement.outerHTML).toBe(before);
  });

  it('does not spend candidate budgets or change fallback names on RaccoDeck-owned tables', () => {
    document.body.innerHTML = `<table><tr><th>Name</th></tr><tr><td>Native</td></tr></table>`;
    const url = 'https://123456.app.netsuite.com/app/common/list.nl';
    const before = buildVisibleTableExport(document, url);
    const own = document.createElement('aside');
    own.dataset.nspInjected = '1';
    own.innerHTML = Array.from({ length: VISIBLE_TABLE_CANDIDATE_LIMIT + 5 }, () =>
      '<table><tr><th>Extension heading</th></tr><tr><td>RaccoDeck content</td></tr></table>').join('');
    document.body.prepend(own);
    const shadowHost = document.createElement('aside');
    shadowHost.dataset.nspShadowSurface = '1';
    shadowHost.attachShadow({ mode: 'open' }).innerHTML = '<table><tr><th>Shadow heading</th></tr><tr><td>Shadow content</td></tr></table>';
    document.body.prepend(shadowHost);

    const after = buildVisibleTableExport(document, url);

    expect(after).toEqual(before);
    expect(after.scannedCandidateCount).toBe(1);
    expect(after.tables[0].caption).toBe('table-1');
    expect(after.truncated).toBe(false);
  });

  it('ignores nested RaccoDeck tables and text without rejecting their native parent or shifting columns', () => {
    document.body.innerHTML = `<table>
      <caption>Native <span data-nsp-injected>Injected caption</span></caption>
      <tr><th>Name <span data-nsp-injected>Injected header</span></th><th>Status</th></tr>
      <tr><td>Acme <span data-nsp-injected><table><tr><td>Injected cell</td><td>Wrong index</td></tr></table></span></td><td>Open</td></tr>
    </table>`;
    const source = document.documentElement.outerHTML;

    const report = buildVisibleTableExport(document, 'https://123456.app.netsuite.com/app/common/list.nl');

    expect(report.scannedCandidateCount).toBe(1);
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0]).toMatchObject({ caption: 'Native', headers: ['Name', 'Status'], rows: [['Acme', 'Open']] });
    expect(JSON.stringify(report)).not.toMatch(/Injected|Wrong index/);
    expect(document.documentElement.outerHTML).toBe(source);
  });

  it('does not mistake a neighbouring RaccoDeck error for a native NetSuite Notice', () => {
    document.body.innerHTML = `<aside data-nsp-injected>Unexpected error: diagnostic only</aside>
      <aside data-nsp-shadow-surface>Permission violation: diagnostic only</aside>
      <table><tr><th>Name</th></tr><tr><td>Native result</td></tr></table>`;

    const report = buildVisibleTableExport(document, 'https://123456.app.netsuite.com/app/common/list.nl');

    expect(report.pageKind).toBe('netsuite-page');
    expect(report.exportable).toBe(true);
    expect(report.tables[0].rows).toEqual([['Native result']]);
  });

  it('exports error phrases when they are ordinary data inside a recognized native table', () => {
    document.body.innerHTML = `<h1>Execution logs</h1><table><caption>Log messages</caption>
      <thead><tr><th>Status</th><th>Message</th></tr></thead>
      <tbody><tr><td>Error</td><td>Unexpected error while importing records</td></tr>
        <tr><td>Error</td><td>Permission violation for one operation</td></tr>
        <tr><td>Info</td><td>Go back to the previous step</td></tr></tbody></table>`;

    const report = buildVisibleTableExport(document, 'https://123456.app.netsuite.com/app/common/list.nl');

    expect(report.pageKind).toBe('netsuite-page');
    expect(report.exportable).toBe(true);
    expect(report.tables[0].rows).toEqual([
      ['Error', 'Unexpected error while importing records'],
      ['Error', 'Permission violation for one operation'],
      ['Info', 'Go back to the previous step'],
    ]);
  });

  it('honors bare CSS selectors for hidden error phrases and cell descendants', () => {
    document.body.innerHTML = `<style>span { display: none; }</style>
      <p><span>Unexpected error</span></p>
      <table><caption>Results <span>hidden caption</span></caption>
        <tr><th>Name <span>hidden label</span></th><th>Status</th></tr>
        <tr><td>Alice <span>hidden value</span></td><td>Active</td></tr></table>`;
    const before = document.documentElement.outerHTML;

    const report = buildVisibleTableExport(document, 'https://123456.app.netsuite.com/app/common/list.nl');

    expect(report.pageKind).toBe('netsuite-page');
    expect(report.exportable).toBe(true);
    expect(report.tables[0]).toMatchObject({ caption: 'Results', headers: ['Name', 'Status'], rows: [['Alice', 'Active']] });
    expect(document.documentElement.outerHTML).toBe(before);
  });

  it('publishes explicit limits and versioned manifest metadata', () => {
    expect(VISIBLE_TABLE_CANDIDATE_LIMIT).toBeGreaterThan(VISIBLE_TABLE_TABLE_LIMIT);
    expect(VISIBLE_TABLE_VALUE_LENGTH_LIMIT).toBeGreaterThan(0);
    expect(visibleTableExporterManifest.version).toBe('0.3.0');
  });
});

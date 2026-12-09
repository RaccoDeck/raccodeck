// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import {
  SAVED_SEARCH_COLUMN_LIMIT,
  SAVED_SEARCH_ROW_LIMIT,
  SAVED_SEARCH_TABLE_SCAN_LIMIT,
  SAVED_SEARCH_VALUE_LENGTH_LIMIT,
  serializeSavedSearchRowsToCsv,
} from '../src/core/netsuite/search-results';
import {
  buildSearchResultExport,
  detectSearchResultExportPageKind,
  mountSearchResultExportLauncher,
  renderSearchResultExporterPanel,
} from '../src/modules/search-result-exporter/module.entry';
import searchResultExporterEntry from '../src/modules/search-result-exporter/module.entry';
import { searchResultExporterManifest } from '../src/modules/search-result-exporter/module.manifest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

const RESULTS_URL =
  'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=1823&token=secret&whence=1&e=T';
const NEXT_RESULTS_URL =
  'https://td3050000.app.netsuite.com/next/app/common/search/search.nl?id=1823&cu=T&e=T';
const ADHOC_RESULTS_URL =
  'https://td3050000.app.netsuite.com/app/common/search/adhocsearchresults.nl?noNextRedirect=T&classicIframe=T&traceId=trace&spanId=span';

function writeResultTable(headers = '<th>Customer</th>', rows = '<tr><td>Acme</td></tr>'): void {
  document.title = 'Transaction Search - NetSuite';
  document.body.innerHTML = `<table id="div__body"><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table>`;
}

describe('search result exporter hardening', () => {
  afterEach(async () => {
    await searchResultExporterEntry.onDisable?.({ url: RESULTS_URL });
    document.title = '';
    document.body.textContent = '';
  });

  it('strictly recognizes result and native editor-preview contexts', () => {
    writeResultTable();

    expect(detectSearchResultExportPageKind(document, RESULTS_URL)).toBe('results');
    expect(detectSearchResultExportPageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1',
    )).toBe('results');
    expect(detectSearchResultExportPageKind(document, ADHOC_RESULTS_URL)).toBe('results');
    expect(detectSearchResultExportPageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=1',
    )).toBe('editor-preview');
    expect(detectSearchResultExportPageKind(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&searchresults=T',
    )).toBe('unsupported');
    expect(detectSearchResultExportPageKind(document, RESULTS_URL.replace('https:', 'http:'))).toBe('unsupported');
    expect(detectSearchResultExportPageKind(document, RESULTS_URL.replace('td3050000.app.netsuite.com', 'outside.example'))).toBe('unsupported');

    document.body.insertAdjacentHTML('beforeend', '<script>const fallback = "Unexpected error";</script><p hidden>Page not found</p>');
    expect(detectSearchResultExportPageKind(document, RESULTS_URL)).toBe('results');
  });

  it('exports native Preview rows from adhocsearchresults without retaining Next bridge identifiers', () => {
    writeResultTable(
      '<th>Edit | View</th><th>Date</th><th>Document Number</th><th>Amount Remaining</th>',
      '<tr><td>View</td><td>21/08/2026</td><td>INV-DEMO</td><td>125.00</td></tr>',
    );

    const report = buildSearchResultExport(ADHOC_RESULTS_URL, document);

    expect(report.pageKind).toBe('results');
    expect(report.exportable).toBe(true);
    expect(report.capturedColumnCount).toBe(4);
    expect(report.capturedRowCount).toBe(1);
    expect(report.rows[0].cells).toEqual(['View', '21/08/2026', 'INV-DEMO', '125.00']);
    expect(report.url).toBe('https://td3050000.app.netsuite.com/app/common/search/adhocsearchresults.nl');
  });

  it('fail-closes unrelated and Notice pages without copy or download actions', () => {
    writeResultTable();
    const url = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
    const report = buildSearchResultExport(url, document);
    const container = document.createElement('section');
    renderSearchResultExporterPanel(container, url, document);

    expect(report.pageKind).toBe('unsupported');
    expect(report.exportable).toBe(false);
    expect(report.rows).toEqual([]);
    expect(container.textContent).toContain('not a supported NetSuite Saved Search results page');
    expect(container.querySelectorAll('button')).toHaveLength(0);

    document.title = 'Notice';
    document.body.innerHTML = '<h1>Search Results</h1><p>Page not found</p>';
    expect(buildSearchResultExport(RESULTS_URL, document).pageKind).toBe('unsupported');
  });

  it('sanitizes source URLs and excludes hidden, sensitive, and RaccoDeck-owned evidence', () => {
    writeResultTable(
      '<th>Customer</th><th>Access Token</th><th hidden>Hidden Memo</th><th>Amount</th>',
      `
        <tr><td>Acme</td><td>do-not-export</td><td>hidden-value</td><td>42.00</td></tr>
        <tr data-nsp-overlay-portal><td>RaccoDeck row</td><td>secret</td><td>hidden</td><td>1</td></tr>
      `,
    );

    const report = buildSearchResultExport(RESULTS_URL, document);
    const output = JSON.stringify(report);

    expect(report.columns.map((column) => column.label)).toEqual(['Customer', 'Amount']);
    expect(report.rows[0].cells).toEqual(['Acme', '42.00']);
    expect(report.url).toBe('https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=1823');
    expect(output).not.toMatch(/do-not-export|hidden-value|RaccoDeck row|token=|secret|whence|e=T/);
  });

  it('bounds columns, rows, tables, and visible values with completeness metadata', () => {
    const headers = Array.from(
      { length: SAVED_SEARCH_COLUMN_LIMIT + 1 },
      (_, index) => `<th data-column-id="column_${index}">Column ${index}</th>`,
    ).join('');
    const oversized = 'x'.repeat(SAVED_SEARCH_VALUE_LENGTH_LIMIT + 50);
    const rows = Array.from(
      { length: SAVED_SEARCH_ROW_LIMIT + 1 },
      (_, index) => `<tr><td>${index === 0 ? oversized : `Customer ${index}`}</td></tr>`,
    ).join('');
    const fillerTables = Array.from(
      { length: SAVED_SEARCH_TABLE_SCAN_LIMIT },
      () => '<table><tr><td>filler</td></tr></table>',
    ).join('');
    document.body.innerHTML = `<table id="div__body"><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table>${fillerTables}`;

    const report = buildSearchResultExport(RESULTS_URL, document);

    expect(report.columns).toHaveLength(SAVED_SEARCH_COLUMN_LIMIT);
    expect(report.totalRelevantColumnCount).toBe(SAVED_SEARCH_COLUMN_LIMIT + 1);
    expect(report.rows).toHaveLength(SAVED_SEARCH_ROW_LIMIT);
    expect(report.totalRelevantRowCount).toBe(SAVED_SEARCH_ROW_LIMIT + 1);
    expect(report.rows[0].cells[0]).toHaveLength(SAVED_SEARCH_VALUE_LENGTH_LIMIT);
    expect(report.truncated).toBe(true);
  }, 15000);

  it('neutralizes spreadsheet formulas in CSV while preserving plain export values', () => {
    writeResultTable('<th>Memo</th>', '<tr><td>=HYPERLINK("https://evil.example")</td></tr><tr><td>Plain text</td></tr>');
    const report = buildSearchResultExport(RESULTS_URL, document);
    const csv = serializeSavedSearchRowsToCsv(report);

    expect(report.rows[0].cells[0]).toBe('=HYPERLINK("https://evil.example/")');
    expect(csv).toContain('"\'=HYPERLINK(""https://evil.example/"")"');
    expect(csv).toContain('Plain text');
  });

  it('retires inline DOM injection and cleans up any legacy launcher element', () => {
    writeResultTable();
    const legacy = document.createElement('details');
    legacy.id = 'nsp-search-result-export-launcher';
    document.body.appendChild(legacy);

    const launcher = mountSearchResultExportLauncher(document, RESULTS_URL);

    expect(launcher).toBeUndefined();
    expect(document.getElementById('nsp-search-result-export-launcher')).toBeNull();
    expect(document.querySelectorAll('[data-nsp-search-result-export="1"]')).toHaveLength(0);
  });

  it('publishes explicit limits and versioned manifest metadata', () => {
    expect(SAVED_SEARCH_TABLE_SCAN_LIMIT).toBeGreaterThan(0);
    expect(SAVED_SEARCH_VALUE_LENGTH_LIMIT).toBeGreaterThan(0);
    expect(searchResultExporterManifest.version).toBe('0.2.0');
    expect(searchResultExporterManifest.type).toBe('manual');
    expect(searchResultExporterManifest.defaultEnabled).toBe(false);
    expect(searchResultExporterManifest.requiredFeatureIds).toEqual([
      'command-palette',
      'contextual-actions-toolbar',
    ]);
    expect(searchResultExporterManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(searchResultExporterManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('collects embedded Classic results while keeping the Next host and panel documents isolated without inline DOM clutter', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const classicFrame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    Object.defineProperty(classicFrame, 'src', { configurable: true, value: RESULTS_URL });
    const contentDocument = classicFrame.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    contentDocument.title = 'Embedded Transaction Search';
    contentDocument.body.innerHTML = '<table id="div__body"><thead><tr><th>Customer</th></tr></thead><tbody><tr><td>Acme</td></tr></tbody></table>';
    const adapter = resolveNetSuiteUiAdapter(document);
    const context = { uiAdapter: adapter, url: NEXT_RESULTS_URL };

    await searchResultExporterEntry.onPageLoad?.(context);
    expect(contentDocument.querySelector('[data-nsp-search-result-export="1"]')).toBeNull();
    expect(document.querySelector('[data-nsp-search-result-export="1"]')).toBeNull();

    const panel = panelDocument.createElement('section');
    panelDocument.body.append(panel);
    await searchResultExporterEntry.renderPanel?.(panel, context, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });
    expect(panel.textContent).toContain('1/1 visible rows');
    expect(contentDocument.querySelector('section')).toBeNull();

    await searchResultExporterEntry.onDisable?.(context);
    expect(contentDocument.querySelector('[data-nsp-search-result-export="1"]')).toBeNull();
  });
});

// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  ClassicUiAdapter,
  NextUiAdapter,
  RedwoodUiAdapter,
  resolveNetSuiteUiAdapter,
} from '../src/core/netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from '../src/core/netsuite/ui-support';
import csvImportStatusExporter, {
  CSV_IMPORT_LINK_SCAN_LIMIT,
  CSV_IMPORT_MAPPING_LIMIT,
  CSV_IMPORT_NAVIGATION_LINK_LIMIT,
  CSV_IMPORT_RESPONSE_LINK_LIMIT,
  CSV_IMPORT_ROW_LIMIT,
  CSV_IMPORT_TABLE_LIMIT,
  CSV_IMPORT_TABLE_SCAN_LIMIT,
  CSV_IMPORT_VALUE_LENGTH_LIMIT,
  buildCsvImportStatusExport,
  collectCsvImportMappings,
  collectCsvImportNavigationLinks,
  collectCsvImportResponseLinks,
  detectCsvImportPageKind,
  isCsvLegacyResponseUrl,
  isCsvUploadLogResponseUrl,
  readCsvResponsePreview,
  renderCsvImportStatusExporterPanel,
  serializeCsvImportStatusToMarkdown,
} from '../src/modules/csv-import-status-exporter/module.entry';
import { csvImportStatusExporterManifest } from '../src/modules/csv-import-status-exporter/module.manifest';
import csvResponseViewer from '../src/modules/csv-response-viewer/module.entry';
import { csvResponseViewerManifest } from '../src/modules/csv-response-viewer/module.manifest';

describe('csv import status exporter', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('retires CSV Response Viewer behind the canonical exporter', () => {
    expect(csvResponseViewer).toBe(csvImportStatusExporter);
    expect(csvResponseViewerManifest.riskLevel).toBe('export');
    expect(csvResponseViewerManifest.netSuiteApis).toEqual([]);
    expect(csvResponseViewerManifest.requiredUiCapabilities).toEqual([]);
    expect(csvResponseViewerManifest.uiSupport).toEqual({
      classic: 'not-applicable',
      redwood: 'not-applicable',
      next: 'not-applicable',
    });
    expect(evaluateNetSuiteUiCompatibility(
      csvResponseViewerManifest,
      new ClassicUiAdapter(document),
    )).toMatchObject({ allowed: false, status: 'not-applicable' });
  });

  it('declares one content-document exporter contract across UI shells', () => {
    expect(csvImportStatusExporterManifest.requiredUiCapabilities).toEqual(['content-document']);
    expect(csvImportStatusExporterManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(evaluateNetSuiteUiCompatibility(
      csvImportStatusExporterManifest,
      new ClassicUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'supported' });
    expect(evaluateNetSuiteUiCompatibility(
      csvImportStatusExporterManifest,
      new RedwoodUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'supported' });
    expect(evaluateNetSuiteUiCompatibility(
      csvImportStatusExporterManifest,
      new NextUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'needs-uat' });
  });

  it('renders panel UI from embedded CSV content without mutating the page link', () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/setup/upload/csv/csvstatus.nl';
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe><section id="panel"></section></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <table><caption>CSV Import Status</caption><thead><tr><th>Job ID</th><th>Status</th></tr></thead><tbody><tr><td>101</td><td>Complete</td></tr></tbody></table>
      <a id="response" href="/app/setup/upload/csv/uploadlogcsv.nl?wqid=101">Download</a>
    `;
    const nativeLink = contentDocument.querySelector<HTMLAnchorElement>('#response')!;
    const nativeContentBeforeRender = contentDocument.body.innerHTML;
    const container = document.querySelector<HTMLElement>('#panel')!;

    renderCsvImportStatusExporterPanel(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: pageUrl,
    });

    expect(container.textContent).toContain('101');
    expect(container.textContent).toContain('Download');
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === document)).toBe(true);
    expect(nativeLink.textContent).toBe('Download');
    expect(contentDocument.body.innerHTML).toBe(nativeContentBeforeRender);
  });

  it('bounds CSV preview reads and cancels the stream at the limit', async () => {
    const encoder = new TextEncoder();
    const chunks = [encoder.encode('abcd'), encoder.encode('efgh')];
    const cancel = vi.fn(async () => undefined);
    const releaseLock = vi.fn();
    const reader = {
      cancel,
      read: vi.fn(async () => ({ done: chunks.length === 0, value: chunks.shift() })),
      releaseLock,
    };

    const result = await readCsvResponsePreview({ body: { getReader: () => reader } } as unknown as Response, 5);

    expect(result).toEqual({ content: 'abcde', truncated: true });
    expect(reader.read).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledOnce();
    expect(releaseLock).toHaveBeenCalledOnce();
  });
  it('detects CSV import status/result tables', () => {
    document.body.innerHTML = `
      <table>
        <caption>CSV Import Status</caption>
        <thead>
          <tr><th>Job ID</th><th>Import Name</th><th>Status</th><th>Records Imported</th><th>Errors</th></tr>
        </thead>
        <tbody>
          <tr><td>101</td><td>Customer import</td><td>Complete</td><td>42</td><td>0</td></tr>
        </tbody>
      </table>
    `;

    const exportData = buildCsvImportStatusExport(document, 'https://td3050000.app.netsuite.com/app/setup/csv/csvstatus.nl');

    expect(exportData.tables).toHaveLength(1);
    expect(exportData.responseLinks).toEqual([]);
    expect(exportData.tables[0]).toMatchObject({
      caption: 'CSV Import Status',
      headers: ['Job ID', 'Import Name', 'Status', 'Records Imported', 'Errors'],
      rows: [{ 'Job ID': '101', 'Import Name': 'Customer import', Status: 'Complete', 'Records Imported': '42', Errors: '0' }],
    });
  });

  it('detects same-origin CSV Response links without executing NetSuite scripts', () => {
    document.body.innerHTML = `
      <table>
        <caption>CSV Import Status</caption>
        <tbody>
          <tr>
            <td>Complete</td>
            <td><a href="/app/setup/upload/csvresponse.nl?id=101">CSV Response</a></td>
          </tr>
          <tr>
            <td>Complete</td>
            <td><a onclick="nlOpenWindow('/app/setup/upload/csvresponse.nl?id=102')">Download response file</a></td>
          </tr>
          <tr>
            <td>External</td>
            <td><a href="https://example.com/csv-response.csv">CSV Response</a></td>
          </tr>
        </tbody>
      </table>
    `;

    const responseLinks = collectCsvImportResponseLinks(
      document,
      'https://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl',
    );

    expect(responseLinks).toEqual([
      {
        label: 'CSV Response',
        url: 'https://td3050000.app.netsuite.com/app/setup/upload/csvresponse.nl?id=101',
      },
      {
        label: 'Download response file',
        url: 'https://td3050000.app.netsuite.com/app/setup/upload/csvresponse.nl?id=102',
      },
    ]);
  });

  it('recognizes the exact upload-log response endpoint with generic link labels', () => {
    document.body.innerHTML = `
      <a href="/app/setup/upload/csv/uploadlogcsv.nl?wqid=101">Download</a>
      <a onclick="nlOpenWindow('/app/setup/upload/csv/uploadlogcsv.nl?wqid=102')">Open</a>
      <a href="/app/setup/upload/csv/uploadlogcsv.nl?wqid=not-a-number">Download</a>
      <a href="/app/setup/upload/csv/other.nl?wqid=103">Download</a>
    `;
    const pageUrl = 'https://td3050000.app.netsuite.com/app/setup/upload/csv/csvstatus.nl';

    expect(collectCsvImportResponseLinks(document, pageUrl)).toEqual([
      {
        label: 'Download',
        url: 'https://td3050000.app.netsuite.com/app/setup/upload/csv/uploadlogcsv.nl?wqid=101',
      },
      {
        label: 'Open',
        url: 'https://td3050000.app.netsuite.com/app/setup/upload/csv/uploadlogcsv.nl?wqid=102',
      },
    ]);
    expect(isCsvUploadLogResponseUrl(
      'https://td3050000.app.netsuite.com/app/setup/upload/csv/uploadlogcsv.nl?wqid=101',
    )).toBe(true);
    expect(isCsvUploadLogResponseUrl(
      'https://td3050000.app.netsuite.com/app/setup/upload/csv/uploadlogcsv.nl?wqid=101&redirect=https://outside.example',
    )).toBe(false);
    for (const unsafeUrl of [
      'https://user@td3050000.app.netsuite.com/app/setup/upload/csv/uploadlogcsv.nl?wqid=101',
      'https://user:password@td3050000.app.netsuite.com/app/setup/upload/csv/uploadlogcsv.nl?wqid=101',
      'https://td3050000.app.netsuite.com:8443/app/setup/upload/csv/uploadlogcsv.nl?wqid=101',
      'https://td3050000.app.netsuite.com/app/setup/upload/csv/uploadlogcsv.nl?wqid=101#fragment',
      'http://td3050000.app.netsuite.com/app/setup/upload/csv/uploadlogcsv.nl?wqid=101',
      'https://outside.example/app/setup/upload/csv/uploadlogcsv.nl?wqid=101',
    ]) {
      expect(isCsvUploadLogResponseUrl(unsafeUrl), unsafeUrl).toBe(false);
    }
  });

  it('rejects non-HTTPS, cross-origin, and non-NetSuite response URLs', () => {
    document.body.innerHTML = `
      <a href="https://outside.example/app/setup/upload/csv/uploadlogcsv.nl?wqid=101">Download</a>
      <a href="javascript:alert(1)">CSV Response</a>
      <a href="/app/setup/upload/csv/uploadlogcsv.nl?wqid=102">Download</a>
    `;

    expect(collectCsvImportResponseLinks(
      document,
      'http://td3050000.app.netsuite.com/app/setup/upload/csv/csvstatus.nl',
    )).toEqual([]);
    expect(collectCsvImportResponseLinks(
      document,
      'https://outside.example/app/setup/upload/csv/csvstatus.nl',
    )).toEqual([]);
  });

  it('does not trust a CSV-looking label for an arbitrary same-origin GET target', () => {
    document.body.innerHTML = `
      <a href="/app/common/scripting/scriptnote.nl?delete=T">CSV Response</a>
      <a href="/app/setup/upload/csvresponse.nl?id=101&delete=T">CSV Response</a>
    `;
    const pageUrl = 'https://td3050000.app.netsuite.com/app/setup/upload/csv/csvstatus.nl';

    expect(collectCsvImportResponseLinks(document, pageUrl)).toEqual([]);
    expect(isCsvLegacyResponseUrl(
      'https://td3050000.app.netsuite.com/app/setup/upload/csvresponse.nl?id=101',
    )).toBe(true);
    expect(isCsvLegacyResponseUrl(
      'https://td3050000.app.netsuite.com/app/setup/upload/csvresponse.nl?id=101&delete=T',
    )).toBe(false);
  });

  it('detects import response tables and ignores unrelated tables', () => {
    document.body.innerHTML = `
      <table>
        <caption>Item List</caption>
        <thead><tr><th>Item</th><th>Quantity</th></tr></thead>
        <tbody><tr><td>Widget</td><td>1</td></tr></tbody>
      </table>
      <table>
        <caption>CSV Import Response</caption>
        <thead><tr><th>Row</th><th>Status</th><th>Error Message</th></tr></thead>
        <tbody><tr><td>2</td><td>Failed</td><td>Missing subsidiary</td></tr></tbody>
      </table>
    `;

    const exportData = buildCsvImportStatusExport(
      document,
      'https://td3050000.app.netsuite.com/app/setup/upload/csvresponse.nl?id=101',
    );

    expect(exportData.tables).toHaveLength(1);
    expect(exportData.tables[0].caption).toBe('CSV Import Response');
    expect(exportData.tables[0].rows[0]).toEqual({
      'Error Message': 'Missing subsidiary',
      Row: '2',
      Status: 'Failed',
    });
  });

  it('builds read-only field mappings and safe navigation links', () => {
    vi.stubGlobal('location', {
      href: 'https://td3050000.app.netsuite.com/app/setup/upload/csv/csvmapping.nl',
      origin: 'https://td3050000.app.netsuite.com',
    });
    document.body.innerHTML = `
      <a href="/app/setup/upload/csvstatus.nl">CSV Import Status</a>
      <a onclick="nlOpenWindow('/app/setup/upload/csvimport.nl')">CSV Import Assistant</a>
      <a href="/app/setup/upload/csvimport.nl?retry=T">Retry Import</a>
      <table aria-label="CSV Field Mapping">
        <thead><tr><th>CSV Column</th><th>NetSuite Field</th><th>Field ID</th><th>Required</th><th>Sample Value</th><th>Status</th></tr></thead>
        <tbody><tr><td>Customer Name</td><td>Company Name</td><td>companyname</td><td>Yes</td><td>Acme</td><td>Mapped</td></tr></tbody>
      </table>
    `;

    const exportData = buildCsvImportStatusExport(document, 'https://td3050000.app.netsuite.com/app/setup/upload/csvmapping.nl?_csrf=secret');
    const markdown = serializeCsvImportStatusToMarkdown(exportData);
    const container = document.createElement('section');

    renderCsvImportStatusExporterPanel(container);

    expect(collectCsvImportMappings(exportData.tables.map((table) => table.sourceTable))).toHaveLength(1);
    expect(exportData.workbench.mappings).toEqual([
      {
        required: true,
        sampleValue: 'Acme',
        sourceColumn: 'Customer Name',
        status: 'Mapped',
        targetFieldId: 'companyname',
        targetLabel: 'Company Name',
      },
    ]);
    expect(collectCsvImportNavigationLinks(document, 'https://td3050000.app.netsuite.com/app/setup/upload/csvmapping.nl').map((link) => link.url)).toEqual([
      'https://td3050000.app.netsuite.com/app/setup/upload/csvimport.nl',
      'https://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl',
    ]);
    expect(JSON.stringify(exportData)).not.toMatch(/csrf|secret/i);
    expect(markdown).toContain('## Mapping workbench');
    expect(markdown).toContain('| Customer Name | Company Name | `companyname` | Yes | Acme | Mapped |');
    expect(container.textContent).toContain('CSV import workbench');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toContain('Open link');
    expect(container.textContent).not.toContain('Retry Import');
  });

  it('ignores NetSuite notice pages that have no CSV import data tables', () => {
    document.title = 'Notice';
    document.body.innerHTML = `
      <div class="uir-page-title">Notice</div>
      <div class="uir-message-box">Page not found</div>
      <a href="javascript:history.back()">Go Back</a>
    `;

    const exportData = buildCsvImportStatusExport(document, 'https://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl');

    expect(exportData.tables).toHaveLength(0);
  });

  it('strictly recognizes supported HTTPS NetSuite CSV import page kinds', () => {
    document.title = 'NetSuite';
    document.body.innerHTML = '<h1>CSV Import</h1>';

    expect(detectCsvImportPageKind(document, 'https://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl')).toBe('status');
    expect(detectCsvImportPageKind(document, 'https://td3050000.app.netsuite.com/app/setup/upload/csvmapping.nl')).toBe('mapping');
    expect(detectCsvImportPageKind(document, 'https://td3050000.app.netsuite.com/app/setup/upload/csvimport.nl')).toBe('assistant');
    expect(detectCsvImportPageKind(document, 'https://td3050000.app.netsuite.com/app/setup/upload/csvresponse.nl?id=1')).toBe('response');
    expect(detectCsvImportPageKind(document, 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?csvstatus=1')).toBe('unsupported');
    expect(detectCsvImportPageKind(document, 'http://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl')).toBe('unsupported');
    expect(detectCsvImportPageKind(document, 'https://outside.example/app/setup/upload/csvstatus.nl')).toBe('unsupported');
  });

  it('fail-closes unrelated pages even when they contain CSV-like tables and links', () => {
    document.body.innerHTML = `
      <a href="/app/setup/upload/csvresponse.nl?id=101">CSV Response</a>
      <table aria-label="CSV Import Results"><tr><th>Status</th></tr><tr><td>Complete</td></tr></table>
    `;
    const pageUrl = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&csvstatus=1';
    const exportData = buildCsvImportStatusExport(document, pageUrl);
    const container = document.createElement('section');
    renderCsvImportStatusExporterPanel(container, { url: pageUrl });

    expect(exportData.exportable).toBe(false);
    expect(exportData.pageKind).toBe('unsupported');
    expect(exportData.tables).toEqual([]);
    expect(exportData.responseLinks).toEqual([]);
    expect(container.textContent).toContain('not a supported NetSuite CSV import');
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('exports only visible sanitized evidence and excludes sensitive columns and RaccoDeck DOM', () => {
    document.body.innerHTML = `
      <a href="/app/setup/upload/csvresponse.nl?id=101">CSV Response</a>
      <a hidden href="/app/setup/upload/csvresponse.nl?id=102">CSV Response hidden</a>
      <div data-nsp-workbench-host><a href="/app/setup/upload/csvresponse.nl?id=103">CSV Response RaccoDeck</a></div>
      <table aria-label="CSV Import Results">
        <tr><th>Status</th><th>Access Token</th><th>Response URL</th></tr>
        <tr><td>Complete</td><td>do-not-export</td><td>https://td3050000.app.netsuite.com/app/setup/upload/csvresponse.nl?id=101&signature=secret</td></tr>
      </table>
      <div data-nsp-overlay-portal><table aria-label="CSV Import Results"><tr><td>RaccoDeck row</td></tr></table></div>
    `;
    const exportData = buildCsvImportStatusExport(
      document,
      'https://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl?_csrf=source-secret',
    );
    const output = JSON.stringify(exportData);

    expect(exportData.responseLinks).toHaveLength(1);
    expect(exportData.tables).toHaveLength(1);
    expect(exportData.tables[0].headers).toEqual(['Status', 'Response URL']);
    expect(exportData.url).not.toMatch(/csrf|source-secret/);
    expect(output).not.toMatch(/do-not-export|signature=secret|RaccoDeck|hidden/i);
  });

  it('bounds tables, mappings, and links with explicit completeness metadata', () => {
    const responseLinks = Array.from(
      { length: CSV_IMPORT_RESPONSE_LINK_LIMIT + 1 },
      (_, index) => `<a href="/app/setup/upload/csv/uploadlogcsv.nl?wqid=${index + 1}">Download ${index}</a>`,
    ).join('');
    const navigationLinks = Array.from(
      { length: CSV_IMPORT_NAVIGATION_LINK_LIMIT + 1 },
      (_, index) => `<a href="/app/setup/upload/csvstatus.nl?id=${index + 1}">View status ${index}</a>`,
    ).join('');
    const mappingRows = Array.from(
      { length: CSV_IMPORT_MAPPING_LIMIT + 1 },
      (_, index) => `<tr><td>Column ${index}</td><td>Field ${index}</td><td>custbody_${index}</td></tr>`,
    ).join('');
    const tables = Array.from(
      { length: CSV_IMPORT_TABLE_LIMIT + 1 },
      (_, index) => `<table aria-label="CSV Import Results ${index}"><tr><th>Status</th></tr><tr><td>Complete</td></tr></table>`,
    ).join('');
    document.body.innerHTML = `${responseLinks}${navigationLinks}
      <table aria-label="CSV Field Mapping"><tr><th>CSV Column</th><th>NetSuite Field</th><th>Field ID</th></tr>${mappingRows}</table>
      ${tables}`;

    const exportData = buildCsvImportStatusExport(
      document,
      'https://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl',
    );
    const markdown = serializeCsvImportStatusToMarkdown(exportData);

    expect(exportData.responseLinks).toHaveLength(CSV_IMPORT_RESPONSE_LINK_LIMIT);
    expect(exportData.workbench.navigationLinks).toHaveLength(CSV_IMPORT_NAVIGATION_LINK_LIMIT);
    expect(exportData.workbench.mappings).toHaveLength(CSV_IMPORT_MAPPING_LIMIT);
    expect(exportData.capturedTableCount).toBe(CSV_IMPORT_TABLE_LIMIT);
    expect(exportData.totalRelevantTableCount).toBe(CSV_IMPORT_TABLE_LIMIT + 2);
    expect(exportData.totalRelevantMappingCount).toBe(CSV_IMPORT_MAPPING_LIMIT + 1);
    expect(exportData.truncated).toBe(true);
    expect(markdown).toContain('Truncated: yes');
  });

  it('caps the global visible row budget across CSV evidence tables', () => {
    const rows = Array.from(
      { length: CSV_IMPORT_ROW_LIMIT + 1 },
      (_, index) => `<tr><td>${index % 2 ? 'Failed' : 'Complete'}</td></tr>`,
    ).join('');
    document.body.innerHTML = `<table aria-label="CSV Import Results"><tr><th>Status</th></tr>${rows}</table>`;

    const exportData = buildCsvImportStatusExport(
      document,
      'https://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl',
    );

    expect(exportData.capturedRowCount).toBe(CSV_IMPORT_ROW_LIMIT);
    expect(exportData.totalRelevantRowCount).toBe(CSV_IMPORT_ROW_LIMIT + 1);
    expect(exportData.truncated).toBe(true);
  });

  it('caps individual visible values and reports value truncation', () => {
    const oversized = 'x'.repeat(CSV_IMPORT_VALUE_LENGTH_LIMIT + 50);
    document.body.innerHTML = `
      <table aria-label="CSV Import Results">
        <tr><th>Status</th></tr>
        <tr><td>${oversized}</td></tr>
      </table>
    `;

    const exportData = buildCsvImportStatusExport(
      document,
      'https://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl',
    );

    expect(exportData.tables[0].sourceTable.rows[0][0]).toHaveLength(CSV_IMPORT_VALUE_LENGTH_LIMIT);
    expect(exportData.truncated).toBe(true);
  });

  it('publishes explicit scan/value limits and versioned manifest metadata', () => {
    expect(CSV_IMPORT_LINK_SCAN_LIMIT).toBeGreaterThan(CSV_IMPORT_RESPONSE_LINK_LIMIT);
    expect(CSV_IMPORT_LINK_SCAN_LIMIT).toBeGreaterThan(CSV_IMPORT_NAVIGATION_LINK_LIMIT);
    expect(CSV_IMPORT_TABLE_SCAN_LIMIT).toBeGreaterThan(CSV_IMPORT_TABLE_LIMIT);
    expect(CSV_IMPORT_VALUE_LENGTH_LIMIT).toBeGreaterThan(0);
    expect(csvImportStatusExporterManifest.version).toBe('0.2.0');
  });

  it('renders copy buttons and Markdown output', () => {
    document.body.innerHTML = `
      <table aria-label="CSV Import Results">
        <thead><tr><th>Status</th><th>Processed</th><th>Failed</th></tr></thead>
        <tbody><tr><td>Complete</td><td>10</td><td>1</td></tr></tbody>
      </table>
    `;
    const container = document.createElement('section');

    const pageUrl = 'https://td3050000.app.netsuite.com/app/setup/upload/csvstatus.nl';
    renderCsvImportStatusExporterPanel(container, { url: pageUrl });
    const markdown = serializeCsvImportStatusToMarkdown(buildCsvImportStatusExport(document, pageUrl));

    expect(container.textContent).toContain('1 visible CSV import status/result table(s), 0 mapping(s), and 0 CSV response link(s) detected');
    expect(container.textContent).toContain('CSV Import Results');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy all JSON',
      'Copy all Markdown',
      'Copy CSV',
      'Copy Markdown',
      'Copy JSON',
    ]);
    expect(markdown).toContain('# CSV import visible status export');
    expect(markdown).toContain('| Status | Processed | Failed |');
  });

  it('renders response labels and preview content as text and aborts on panel cleanup', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/setup/upload/csv/csvstatus.nl';
    vi.stubGlobal('location', {
      href: pageUrl,
      origin: 'https://td3050000.app.netsuite.com',
    });
    const responseLink = document.createElement('a');
    responseLink.href = '/app/setup/upload/csv/uploadlogcsv.nl?wqid=104';
    responseLink.textContent = '<img src=x onerror=alert(1)>';
    document.body.append(responseLink);
    let requestSignal: AbortSignal | undefined;
    const fetcher = vi.fn((_url: string, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    });
    vi.stubGlobal('fetch', fetcher);
    const scope = new LifecycleScope();
    const container = document.createElement('section');
    document.body.append(container);

    renderCsvImportStatusExporterPanel(container, { scope, url: pageUrl });
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Preview response')!
      .click();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());

    container.remove();
    await vi.waitFor(() => expect(requestSignal?.aborted).toBe(true));
    await scope.dispose();
  });

  it('renders a bounded inline preview through textContent only', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/setup/upload/csv/csvstatus.nl';
    vi.stubGlobal('location', {
      href: pageUrl,
      origin: 'https://td3050000.app.netsuite.com',
    });
    document.body.innerHTML = `
      <a href="/app/setup/upload/csv/uploadlogcsv.nl?wqid=105">Download</a>
    `;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      '<svg onload=alert(1)>unsafe-looking CSV text</svg>',
      { headers: { 'content-type': 'text/csv' }, status: 200 },
    )));
    const container = document.createElement('section');
    document.body.append(container);

    renderCsvImportStatusExporterPanel(container, {
      scope: new LifecycleScope(),
      url: pageUrl,
    });
    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Preview response')!
      .click();
    await vi.waitFor(() => expect(container.textContent).toContain('unsafe-looking CSV text'));

    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('pre')?.textContent).toBe(
      '<svg onload=alert(1)>unsafe-looking CSV text</svg>',
    );
  });

  it('keeps one panel across ten reconciliations and aborts every superseded preview', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/setup/upload/csv/csvstatus.nl';
    vi.stubGlobal('location', {
      href: pageUrl,
      origin: 'https://td3050000.app.netsuite.com',
    });
    document.body.innerHTML = `
      <a href="/app/setup/upload/csv/uploadlogcsv.nl?wqid=106">Download</a>
    `;
    const requestSignals: AbortSignal[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      const signal = init?.signal;
      if (signal) requestSignals.push(signal);
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    }));
    const scope = new LifecycleScope();
    const container = document.createElement('section');
    document.body.append(container);

    for (let cycle = 0; cycle < 10; cycle += 1) {
      renderCsvImportStatusExporterPanel(container, { scope, url: pageUrl });
      Array.from(container.querySelectorAll('button'))
        .find((button) => button.textContent === 'Preview response')!
        .click();
      await vi.waitFor(() => expect(requestSignals).toHaveLength(cycle + 1));
    }

    await vi.waitFor(() => {
      expect(requestSignals.slice(0, 9).every((signal) => signal.aborted)).toBe(true);
    });
    expect(requestSignals[9].aborted).toBe(false);
    expect(Array.from(container.querySelectorAll('button'))
      .filter((button) => button.textContent === 'Preview response')).toHaveLength(1);

    await scope.dispose();
    expect(requestSignals.every((signal) => signal.aborted)).toBe(true);
  });

  it('renders CSV Response recovery actions when NetSuite exposes a response URL', () => {
    vi.stubGlobal('location', {
      href: 'https://td3050000.app.netsuite.com/app/setup/upload/csv/csvstatus.nl',
      origin: 'https://td3050000.app.netsuite.com',
    });
    document.body.innerHTML = `
      <a href="/app/setup/upload/csvresponse.nl?id=101">CSV Response</a>
      <table aria-label="CSV Import Results">
        <thead><tr><th>Status</th><th>Processed</th><th>Failed</th></tr></thead>
        <tbody><tr><td>Complete</td><td>10</td><td>1</td></tr></tbody>
      </table>
    `;
    const container = document.createElement('section');

    renderCsvImportStatusExporterPanel(container);

    const responseUrl = new URL('/app/setup/upload/csvresponse.nl?id=101', location.href).toString();
    expect(container.textContent).toContain('1 CSV response link(s) detected');
    expect(container.textContent).toContain(responseUrl);
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy all JSON',
      'Copy all Markdown',
      'Preview response',
      'View response',
      'Download response',
      'Copy response URL',
      'Copy CSV',
      'Copy Markdown',
      'Copy JSON',
    ]);
  });

  it('stays default-disabled and export-scoped', () => {
    expect(csvImportStatusExporterManifest.defaultEnabled).toBe(false);
    expect(csvImportStatusExporterManifest.riskLevel).toBe('export');
    expect(csvImportStatusExporterManifest.netSuiteApis).toEqual(['dom', 'url']);
  });
});

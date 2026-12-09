// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { isReadOnlySuiteQl } from '../src/core/page-bridge/page-bridge';
import {
  buildSavedSearchResultInspection,
  buildSavedSearchResultFilename,
  serializeSavedSearchRowsToExcelHtml,
  serializeSavedSearchRowsToXlsx,
  serializeSavedSearchColumnsToMarkdown,
} from '../src/core/netsuite/search-results';
import {
  buildFieldSublistMetadataReport,
  FIELD_SUBLIST_METADATA_FIELD_LIMIT,
  renderFieldSublistMetadataPanel,
} from '../src/modules/field-sublist-metadata/module.entry';
import { fieldSublistMetadataManifest } from '../src/modules/field-sublist-metadata/module.manifest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  buildRecordExportSnapshot,
  serializeRecordFieldsToCsv,
  serializeRecordSublistsToCsv,
} from '../src/modules/record-exporter/module.entry';
import { analyzeSuiteScript } from '../src/modules/script-analyzer-lite/module.entry';
import { convertJavaScriptSnippetToSuiteScript } from '../src/modules/suitescript-converter/module.entry';
import { buildSearchResultExport, renderSearchResultExporterPanel } from '../src/modules/search-result-exporter/module.entry';
import {
  serializeSavedSearchRowsToCsv,
  serializeSavedSearchRowsToMarkdown,
} from '../src/core/netsuite/search-results';
import {
  buildSavedSearchExportModel,
  buildSavedSearchWorkbenchReport,
  generateSavedSearchSnippet,
  renderSavedSearchExporterPanel,
  serializeSavedSearchWorkbenchMarkdown,
} from '../src/modules/saved-search-exporter/module.entry';
import {
  buildSuiteQlResultExplanation,
  buildSuiteQlResultFormatHelpers,
  buildSuiteQlResultFilename,
  buildSuiteQlResultSummary,
  BUILT_IN_SUITEQL_PATTERNS,
  createSuiteQlHistoryEntry,
  createSuiteQlSnippetEntry,
  createSuiteQlVariableEntry,
  materializeSuiteQlPattern,
  normalizeSuiteQlHistory,
  normalizeSuiteQlSnippets,
  normalizeSuiteQlVariables,
  renderSuiteQlResults,
  serializeSuiteQlRowsToCsv,
  serializeSuiteQlRowsToXlsx,
} from '../src/modules/suiteql-scratchpad-readonly/module.entry';

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', name), 'utf8');
}

describe('read-only dev tools', () => {
  it('declares the live-qualified Next metadata surface', () => {
    expect(fieldSublistMetadataManifest.uiSupport).toEqual({
      classic: 'needs-uat', redwood: 'needs-uat', next: 'supported',
    });
  });

  it('accepts one SELECT/WITH SuiteQL statement only', () => {
    expect(isReadOnlySuiteQl('select id from customer')).toBe(true);
    expect(isReadOnlySuiteQl('WITH customers AS (select id from customer) select * from customers')).toBe(true);
    expect(isReadOnlySuiteQl('delete from customer')).toBe(false);
    expect(isReadOnlySuiteQl('select id from customer; delete from customer')).toBe(false);
    expect(isReadOnlySuiteQl("select 'delete from customer' as sample from transaction")).toBe(true);
    expect(isReadOnlySuiteQl("select name from customer where name = 'O;Brien'")).toBe(true);
    expect(isReadOnlySuiteQl('select id from customer -- delete from customer')).toBe(true);
    expect(isReadOnlySuiteQl('with data as (select id from customer) update customer set email = null')).toBe(false);
  });

  it('renders SuiteQL result headers as text nodes', () => {
    const container = document.createElement('div');
    renderSuiteQlResults(container, [{ '<img src=x onerror=alert(1)>': 'safe' }]);

    expect(container.querySelector('table.suiteql-preview th')?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
  });

  it('summarizes SuiteQL results, shows truncation, and downloads all returned rows', async () => {
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const blobs: Blob[] = [];
    const downloads: string[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        blobs.push(blob);
        return `blob:nsp-suiteql-${blobs.length}`;
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    const rows = Array.from({ length: 105 }, (_value, index) => ({
      id: index + 1,
      entityid: `Customer ${index + 1}`,
      ...(index === 104 ? { email: 'last@example.com' } : {}),
    }));
    const query = 'SELECT id, entityid FROM customer';
    const sourceUrl = 'https://td3050000.app.netsuite.com/app/center/card.nl?_csrf=secret&h=secret';
    const container = document.createElement('div');

    try {
      renderSuiteQlResults(container, rows, { query, sourceUrl });

      expect(buildSuiteQlResultSummary(rows)).toMatchObject({
        columnCount: 3,
        previewedRowCount: 100,
        rowCount: 105,
        truncated: true,
      });
      expect(container.textContent).toContain('105 row(s) | 3 column(s) | showing 100');
      expect(container.textContent).toContain('Preview truncated to first 100 rows. Copy or download JSON/CSV/XLSX for all 105 returned rows.');
      expect(container.textContent).toContain('Result format helpers');
      expect(container.textContent).toContain('Result profile: 3 column(s), up to 4 sample value(s) per column.');
      expect(buildSuiteQlResultFormatHelpers(buildSuiteQlResultSummary(rows))[0]).toMatchObject({
        format: 'JSON',
        rows: 'all 105 returned rows; preview shows 100',
      });
      expect(container.querySelectorAll('table.suiteql-preview tbody tr')).toHaveLength(100);
      expect(container.textContent).not.toContain('Customer 105');

      for (const label of ['Download .csv', 'Download .json', 'Download .xlsx']) {
        Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
          .find((button) => button.textContent === label)!
          .click();
      }

      expect(downloads).toEqual([
        buildSuiteQlResultFilename(query, rows, 'csv', sourceUrl),
        buildSuiteQlResultFilename(query, rows, 'json', sourceUrl),
        buildSuiteQlResultFilename(query, rows, 'xlsx', sourceUrl),
      ]);
      expect(downloads.join('\n')).not.toMatch(/csrf|secret|h=/i);
      expect(blobs.map((blob) => blob.type)).toEqual([
        'text/csv;charset=utf-8',
        'application/json;charset=utf-8',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ]);
      expect(await blobs[0].text()).toContain('105,Customer 105,last@example.com');
      expect(await blobs[1].text()).toContain('"email": "last@example.com"');
      const xlsx = new Uint8Array(await blobs[2].arrayBuffer());
      expect(Array.from(xlsx.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
      expect(new TextDecoder().decode(xlsx)).toContain('Customer 105');
    } finally {
      clickSpy.mockRestore();
      if (originalCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreateObjectUrl });
      } else {
        delete (URL as unknown as { createObjectURL?: typeof URL.createObjectURL }).createObjectURL;
      }
      if (originalRevokeObjectUrl) {
        Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevokeObjectUrl });
      } else {
        delete (URL as unknown as { revokeObjectURL?: typeof URL.revokeObjectURL }).revokeObjectURL;
      }
    }
  });

  it('analyzes common SuiteScript modules and API calls', () => {
    const analysis = analyzeSuiteScript(`
      /**
       * @NApiVersion 2.1
       * @NScriptType UserEventScript
       */
      define(['N/record', 'N/search'], (record, search) => {
        function beforeLoad(context) {
          record.load({ type: record.Type.CUSTOMER, id: 1 });
          search.create({ type: search.Type.CUSTOMER, columns: ['entity', 'custbody_sales_region'] });
          var task = record.create({ type: 'customrecord_task' });
          file.load({ id: '/SuiteScripts/lib/helper.js' });
          return task.getValue({ fieldId: 'custrecord_task_owner' });
        }
        return { beforeLoad };
      });
    `);

    expect(analysis.apiVersions).toEqual(['2.1']);
    expect(analysis.entryPoints).toContain('beforeLoad');
    expect(analysis.fieldIds).toEqual(['custbody_sales_region', 'custrecord_task_owner', 'entity']);
    expect(analysis.fileReferences).toEqual(['/SuiteScripts/lib/helper.js']);
    expect(analysis.modules).toEqual(['N/record', 'N/search']);
    expect(analysis.recordApis).toContain('record.load');
    expect(analysis.recordTypes).toEqual(['customer', 'customrecord_task']);
    expect(analysis.searchApis).toContain('search.create');
  });

  it('recognizes common SuiteScript 2.x script entry points without script-type specific page access', () => {
    const analysis = analyzeSuiteScript(`
      /** @NApiVersion 2.x */
      define(['N/ui/serverWidget'], function(serverWidget) {
        function pageInit(context) {}
        function onRequest(context) {}
        function execute(context) {}
        return { pageInit, onRequest, execute };
      });
    `);

    expect(analysis.apiVersions).toEqual(['2.x']);
    expect(analysis.entryPoints).toEqual(['execute', 'onRequest', 'pageInit']);
    expect(analysis.modules).toEqual(['N/ui/serverWidget']);
  });

  it('converts legacy JavaScript snippets into reviewable SuiteScript 2.x starter code', () => {
    const conversion = convertJavaScriptSnippetToSuiteScript(`
      var customer = nlapiLoadRecord('customer', customerId);
      var email = nlapiLookupField('customer', customerId, 'email');
      nlapiSetFieldValue('custbody_status', email);
      nlapiSubmitRecord(customer);
      nlapiDeleteRecord('customer', customerId);
    `);

    expect(conversion.modules).toEqual(['N/currentRecord', 'N/record', 'N/search']);
    expect(conversion.transformations).toEqual([
      'nlapiDeleteRecord -> record.delete review stub',
      'nlapiLoadRecord -> record.load',
      'nlapiLookupField -> search.lookupFields',
      'nlapiSetFieldValue -> currentRecord.setValue',
      'nlapiSubmitRecord -> record.save',
    ]);
    expect(conversion.output).toContain('/** @NApiVersion 2.1 */');
    expect(conversion.output).toContain("define([\"N/currentRecord\",\"N/record\",\"N/search\"]");
    expect(conversion.output).toContain("record.load({ type: 'customer', id: customerId })");
    expect(conversion.output).toContain("search.lookupFields({ type: 'customer', id: customerId, columns: ['email'] })");
    expect(conversion.output).toContain("currentRecord.setValue({ fieldId: 'custbody_status', value: email })");
    expect(conversion.output).toContain('customer.save()');
    expect(conversion.output).toContain('review before enabling destructive action');
  });

  it('generates a saved search snippet from a known id', () => {
    const snippet = generateSavedSearchSnippet('customsearch_demo', 'customer');
    expect(() => new Function(snippet)).not.toThrow();
    expect(snippet).toContain('@NApiVersion 2.1');
    expect(snippet).toContain("define(['N/search']");
    expect(snippet).toContain('search.load({ id: "customsearch_demo" })');
    expect(snippet).toContain('const runSavedSearch');
    expect(snippet).toContain('MAX_ROWS = 10000');
    expect(snippet).toContain('truncated: pagedData.count > rows.length');
    expect(snippet).toContain('getText(descriptor.column)');
    expect(snippet).toContain('return {\n    runSavedSearch,\n  };');
  });

  it('generates a valid bounded starter search when no saved search id is visible', () => {
    const snippet = generateSavedSearchSnippet('', 'customer');

    expect(() => new Function(snippet)).not.toThrow();
    expect(snippet).toContain('search.create({ type: "customer", filters: [], columns: [] })');
    expect(snippet).not.toContain('search.load({ type:');
  });

  it('executes the generated module with stable column keys and a hard row bound', () => {
    const snippet = generateSavedSearchSnippet('customsearch_demo', 'customer');
    const columns = [
      { label: 'Customer', name: 'entity', join: null, summary: null },
      { label: 'Customer', name: 'entity', join: null, summary: null },
      { label: '', name: 'amount', join: 'transaction', summary: 'SUM' },
    ];
    const results = [1, 2].map((id) => ({
      id: String(id),
      recordType: 'customer',
      getText: (column: typeof columns[number]) => column.name === 'entity' ? `Customer ${id}` : '',
      getValue: (column: typeof columns[number]) => column.name === 'amount' ? id * 10 : id,
    }));
    const savedSearch = {
      columns,
      runPaged: vi.fn(() => ({
        count: results.length,
        fetch: vi.fn(() => ({ data: results })),
        pageRanges: [{ index: 0 }],
      })),
    };
    const search = { load: vi.fn(() => savedSearch) };
    let generatedModule: { runSavedSearch(options?: { maxRows?: number }): Record<string, unknown> } | undefined;
    const define = (_dependencies: string[], factory: (searchModule: typeof search) => typeof generatedModule) => {
      generatedModule = factory(search);
    };

    new Function('define', snippet)(define);
    const output = generatedModule!.runSavedSearch({ maxRows: 1 }) as {
      columns: Array<{ key: string }>;
      rowCount: number;
      rows: Array<{ texts: Record<string, string>; values: Record<string, number> }>;
      totalCount: number;
      truncated: boolean;
    };

    expect(search.load).toHaveBeenCalledWith({ id: 'customsearch_demo' });
    expect(output.columns.map((column) => column.key)).toEqual([
      'Customer',
      'Customer__2',
      'amount__transaction__SUM',
    ]);
    expect(output).toMatchObject({ rowCount: 1, totalCount: 2, truncated: true });
    expect(output.rows[0]?.values).toEqual({
      Customer: 1,
      Customer__2: 1,
      amount__transaction__SUM: 10,
    });
    expect(output.rows[0]?.texts).toEqual({
      Customer: 'Customer 1',
      Customer__2: 'Customer 1',
    });
  });

  it('captures visible saved search criteria and result tables for stronger snippets', () => {
    document.body.innerHTML = `
      <table caption="Criteria">
        <thead><tr><th>Filter</th><th>Operator</th><th>Value</th></tr></thead>
        <tbody><tr><td>Entity Status</td><td>anyof</td><td>Customer</td></tr></tbody>
      </table>
      <table caption="Results">
        <thead><tr><th>Column</th><th>Summary</th></tr></thead>
        <tbody><tr><td>Amount</td><td>SUM</td></tr></tbody>
      </table>
    `;

    const model = buildSavedSearchExportModel(
      'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=customsearch_demo&searchtype=customer',
      document,
    );
    const snippet = generateSavedSearchSnippet(model.id, model.searchType, model);

    expect(model.criteria).toHaveLength(1);
    expect(model.columns).toHaveLength(1);
    expect(snippet).toContain('visibleDefinition');
    expect(snippet).toContain('Entity Status');
    expect(snippet).toContain('Amount');
    expect(snippet).toContain('does not infer hidden filters');
    expect(generateSavedSearchSnippet(model.id, model.searchType, model)).toBe(snippet);
  });

  it('extracts the saved search id from a NetSuite Next results route', () => {
    document.body.innerHTML = `
      <table caption="Results">
        <thead><tr><th>Column</th></tr></thead>
        <tbody><tr><td>Amount</td></tr></tbody>
      </table>
    `;

    const model = buildSavedSearchExportModel(
      'https://td3050000.app.netsuite.com/next/saved-search-results/1823',
      document,
    );

    expect(model.id).toBe('1823');
    expect(model.columns).toHaveLength(1);
  });

  it('renders saved search export copy controls for the generated snippet', async () => {
    const container = document.createElement('section');
    const scope = new LifecycleScope();
    const previousUrl = window.location.href;
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/search/savedsearch.nl?id=42';
    const fixture = (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM;
    fixture.setURL(pageUrl);
    document.body.append(container);
    try {
      renderSavedSearchExporterPanel(container, { scope, url: pageUrl });

      expect(container.textContent).toContain('Copy snippet');
      expect(container.textContent).toContain('Copy Workbench JSON');
      expect(container.textContent).toContain('Copy Workbench Markdown');
      expect(container.querySelector<HTMLTextAreaElement>('[data-testid="saved-search-visible-dom-snippet"]')?.value)
        .toContain("define(['N/search']");
    } finally {
      await scope.dispose();
      container.remove();
      fixture.setURL(previousUrl);
    }
  });

  it('builds a saved search workbench report from visible criteria, results, formulas, and options', () => {
    window.location.href = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=customsearch_demo&searchtype=transaction';
    document.body.innerHTML = `
      <table caption="Criteria">
        <thead><tr><th>Filter</th><th>Operator</th><th>Value</th></tr></thead>
        <tbody><tr><td>Formula (Text)</td><td>is</td><td>CASE WHEN {entity.status} IS NULL THEN 'No Status' ELSE {entity.status} END</td></tr></tbody>
      </table>
      <table id="div__body" class="uir-list-body">
        <thead><tr><th data-nsps-id="columnheader__entity">Customer</th><th data-nsps-id="columnheader__amount">Amount</th></tr></thead>
        <tbody><tr><td>Acme</td><td>42.00</td></tr></tbody>
      </table>
      <label for="status">Status</label>
      <select id="status" name="status">
        <option value="open" selected>Open</option>
        <option value="closed">Closed</option>
      </select>
      <button>Run</button>
      <button>Save</button>
    `;

    const report = buildSavedSearchWorkbenchReport(
      'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=customsearch_demo&searchtype=transaction',
      document,
    );
    const markdown = serializeSavedSearchWorkbenchMarkdown(report);

    expect(report.definition.id).toBe('customsearch_demo');
    expect(report.definition.criteria).toHaveLength(1);
    expect(report.resultInspection.columns.map((column) => column.id)).toEqual(['entity', 'amount']);
    expect(report.formulas[0]?.fields).toEqual(['entity.status']);
    expect(report.fieldOptions.fields[0]).toMatchObject({ fieldId: 'status', optionCount: 2, selectedCount: 1 });
    expect(markdown).toContain('RaccoDeck reads only the current visible DOM');
    expect(markdown).toContain('Visible result columns: 2');
    expect(markdown).not.toContain('<button>Run</button>');
    expect(markdown).not.toContain('<button>Save</button>');
  });

  it('keeps SuiteQL history deduped and capped', () => {
    const first = createSuiteQlHistoryEntry('select id from customer', 10, new Date('2026-01-01T00:00:00Z'));
    const duplicate = createSuiteQlHistoryEntry(' SELECT   id   FROM customer ', 3, new Date('2026-01-02T00:00:00Z'));
    const second = createSuiteQlHistoryEntry('select id from transaction', 1, new Date('2026-01-03T00:00:00Z'));

    expect(normalizeSuiteQlHistory([duplicate, first, second], 2).map((entry) => entry.query)).toEqual([
      'SELECT   id   FROM customer',
      'select id from transaction',
    ]);
  });

  it('keeps SuiteQL snippets read-only, deduped, named, and capped', () => {
    const first = createSuiteQlSnippetEntry('select id from customer', 'Customer ids', new Date('2026-01-01T00:00:00Z'));
    const duplicate = createSuiteQlSnippetEntry(' SELECT   id   FROM customer ', 'Duplicate', new Date('2026-01-02T00:00:00Z'));
    const second = createSuiteQlSnippetEntry('with customers as (select id from customer) select * from customers', '', new Date('2026-01-03T00:00:00Z'));
    const unsafe = createSuiteQlSnippetEntry('delete from customer', 'Unsafe', new Date('2026-01-04T00:00:00Z'));

    expect(normalizeSuiteQlSnippets([duplicate, first, unsafe, second], 2).map((entry) => ({
      name: entry.name,
      query: entry.query,
    }))).toEqual([
      { name: 'Duplicate', query: 'SELECT   id   FROM customer' },
      {
        name: 'with customers as (select id from customer) select * from customers',
        query: 'with customers as (select id from customer) select * from customers',
      },
    ]);
  });

  it('materializes SuiteQL patterns with local variables and SQL literal escaping', () => {
    const pattern = BUILT_IN_SUITEQL_PATTERNS.find((entry) => entry.id === 'recent-transactions')!;
    const variables = normalizeSuiteQlVariables([
      createSuiteQlVariableEntry('limit', '10', new Date('2026-01-01T00:00:00Z')),
      createSuiteQlVariableEntry('startDate', "2026-01-01' OR 1=1 --", new Date('2026-01-02T00:00:00Z')),
      { name: 'bad variable', value: 'unsafe', updatedAt: '2026-01-03T00:00:00Z' },
    ]);
    const query = materializeSuiteQlPattern(pattern, variables);

    expect(variables.map((entry) => entry.name)).toEqual(['limit', 'startdate']);
    expect(query).not.toContain('entity');
    expect(query).toContain('ORDER BY trandate DESC');
    expect(query).toContain('FETCH FIRST 10 ROWS ONLY');
    expect(isReadOnlySuiteQl(query)).toBe(true);
  });

  it('serializes SuiteQL rows to CSV with escaping', () => {
    expect(
      serializeSuiteQlRowsToCsv([
        { id: 1, name: 'Acme, Inc.' },
        { id: 2, name: 'Quote "Test"', email: 'billing@example.com' },
      ]),
    ).toBe('id,name,email\n1,"Acme, Inc.",\n2,"Quote ""Test""",billing@example.com');
  });

  it('serializes SuiteQL rows to dependency-free OpenXML xlsx', () => {
    const xlsx = serializeSuiteQlRowsToXlsx([
      { id: 1, name: 'Acme & Sons' },
      { id: 2, name: '<script>alert(1)</script>', email: 'billing@example.com' },
    ]);
    const payload = new TextDecoder().decode(xlsx);

    expect(Array.from(xlsx.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(payload).toContain('SuiteQL Results');
    expect(payload).toContain('Acme &amp; Sons');
    expect(payload).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(payload).toContain('billing@example.com');
  });

  it('builds bounded SuiteQL result explanations for mixed and sparse columns', () => {
    const explanation = buildSuiteQlResultExplanation(
      [
        { id: 1, amount: '42.50', payload: '{"ok":true}', memo: 'Short memo' },
        { id: 'ALT-2', amount: null, payload: '[1,2]', memo: 'x'.repeat(120) },
        { id: 3, amount: '7', active: 'true', memo: '' },
      ],
      2,
    );

    expect(explanation.profileLimit).toBe(2);
    expect(explanation.warnings).toContain('id has mixed detected value types: number, text.');
    expect(explanation.columnProfiles.find((profile) => profile.column === 'id')).toMatchObject({
      detectedKinds: ['number', 'text'],
      emptyCount: 0,
      nonEmptyCount: 3,
      sampleValues: ['1', 'ALT-2'],
    });
    expect(explanation.columnProfiles.find((profile) => profile.column === 'amount')).toMatchObject({
      detectedKinds: ['number'],
      emptyCount: 1,
      nonEmptyCount: 2,
      sampleValues: ['42.50', '7'],
    });
    expect(explanation.columnProfiles.find((profile) => profile.column === 'payload')).toMatchObject({
      detectedKinds: ['json-like'],
      emptyCount: 1,
      nonEmptyCount: 2,
      sampleValues: ['{"ok":true}', '[1,2]'],
    });
    expect(explanation.columnProfiles.find((profile) => profile.column === 'active')).toMatchObject({
      detectedKinds: ['boolean'],
      emptyCount: 2,
      nonEmptyCount: 1,
      sampleValues: ['true'],
    });
    expect(explanation.columnProfiles.find((profile) => profile.column === 'memo')?.sampleValues[1]).toHaveLength(80);
  });

  it('serializes saved search rows to dependency-free Excel-compatible HTML', () => {
    document.body.innerHTML = `
      <table id="div__body" class="uir-list-body">
        <thead><tr><th data-nsps-id="columnheader__entity">Customer</th><th data-nsps-id="columnheader__amount">Amount</th></tr></thead>
        <tbody><tr><td>Acme & Sons</td><td>=42.00</td></tr></tbody>
      </table>
    `;

    const exportData = buildSearchResultExport('https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl', document);
    const excel = serializeSavedSearchRowsToExcelHtml(exportData);

    expect(excel).toContain('<title>NetSuite saved search results</title>');
    expect(excel).toContain('<td>Acme &amp; Sons</td>');
    expect(excel).toContain('<td>=42.00</td>');
  });

  it('serializes saved search rows to dependency-free OpenXML xlsx', () => {
    document.body.innerHTML = `
      <table id="div__body" class="uir-list-body">
        <thead><tr><th data-nsps-id="columnheader__entity">Customer</th><th data-nsps-id="columnheader__amount">Amount</th></tr></thead>
        <tbody><tr><td>Acme & Sons</td><td>=42.00</td></tr></tbody>
      </table>
    `;

    const exportData = buildSearchResultExport('https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl', document);
    const xlsx = serializeSavedSearchRowsToXlsx(exportData);
    const payload = new TextDecoder().decode(xlsx);

    expect(Array.from(xlsx.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(payload).toContain('xl/workbook.xml');
    expect(payload).toContain('xl/worksheets/sheet1.xml');
    expect(payload).toContain('Acme &amp; Sons');
    expect(payload).toContain('=42.00');
    expect(payload).toContain('t="inlineStr"');
    expect(payload).not.toContain('<script');
  });

  it('builds stable sanitized saved search download filenames', () => {
    document.body.innerHTML = `
      <table id="div__body" class="uir-list-body">
        <thead><tr><th data-nsps-id="columnheader__entity">Customer</th><th data-nsps-id="columnheader__amount">Amount</th></tr></thead>
        <tbody><tr><td>Acme & Sons</td><td>42.00</td></tr></tbody>
      </table>
    `;

    const exportData = buildSearchResultExport(
      'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823&searchtype=transaction',
      document,
    );

    expect(buildSavedSearchResultFilename(exportData, 'xlsx', 'Transaction Search - NetSuite (Example Company)')).toBe(
      'netsuite-transaction-search-search-1823-1-visible-rows.xlsx',
    );
    expect(buildSavedSearchResultFilename(exportData, '.xls', 'CON')).toBe(
      'netsuite-saved-search-results-transaction-search-1823-1-visible-rows.xls',
    );

    expect(buildSavedSearchResultFilename(
      { ...exportData, url: 'https://td3050000.app.netsuite.com/next/saved-search-results/1823' },
      'json',
      'EoPT Open Invoices',
    )).toBe('netsuite-eopt-open-invoices-search-1823-1-visible-rows.json');
  });

  it('downloads saved search JSON, CSV, and Markdown with stable filenames', async () => {
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const blobs: Blob[] = [];
    const downloads: string[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        blobs.push(blob);
        return `blob:nsp-${blobs.length}`;
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    vi.stubGlobal('location', {
      href: 'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823&searchtype=transaction',
    });
    document.title = 'Transaction Search - NetSuite (Example Company)';
    document.body.innerHTML = `
      <table id="div__body" class="uir-list-body">
        <thead><tr><th data-nsps-id="columnheader__entity">Customer</th><th data-nsps-id="columnheader__amount">Amount</th></tr></thead>
        <tbody><tr><td>Acme & Sons</td><td>42.00</td></tr></tbody>
      </table>
    `;
    try {
      const container = document.createElement('section');
      renderSearchResultExporterPanel(container);

      expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
        'Copy for Google Sheets',
        'Copy JSON',
        'Copy CSV',
        'Copy Markdown',
        'Copy table',
        'Download .json',
        'Download .csv',
        'Download .md',
        'Download .xlsx',
        'Download .xls',
      ]);
      for (const label of ['Download .json', 'Download .csv', 'Download .md']) {
        Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
          .find((button) => button.textContent === label)
          ?.click();
      }

      expect(downloads).toEqual([
        'netsuite-transaction-search-search-1823-1-visible-rows.json',
        'netsuite-transaction-search-search-1823-1-visible-rows.csv',
        'netsuite-transaction-search-search-1823-1-visible-rows.md',
      ]);
      expect(blobs.map((blob) => blob.type)).toEqual([
        'application/json;charset=utf-8',
        'text/csv;charset=utf-8',
        'text/markdown;charset=utf-8',
      ]);
      expect(await blobs[0].text()).toContain('"rows"');
      expect(await blobs[1].text()).toContain('entity,amount');
      expect(await blobs[2].text()).toContain('| Customer | Amount |');
    } finally {
      vi.unstubAllGlobals();
      clickSpy.mockRestore();
      if (originalCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreateObjectUrl });
      } else {
        delete (URL as unknown as { createObjectURL?: typeof URL.createObjectURL }).createObjectURL;
      }
      if (originalRevokeObjectUrl) {
        Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevokeObjectUrl });
      } else {
        delete (URL as unknown as { revokeObjectURL?: typeof URL.revokeObjectURL }).revokeObjectURL;
      }
    }
  });

  it('builds field and sublist metadata reports from record fixtures', () => {
    loadFixture('netsuite-redwood-record.html');

    const report = buildFieldSublistMetadataReport(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );

    expect(report.fields.map((field) => field.id)).toEqual(['entity', 'trandate']);
    expect(report.sublists).toEqual([
      {
        id: 'item',
        label: 'Items',
        rowCount: 1,
        columnCount: 2,
        columns: [
          { id: 'item', index: 0, label: 'Item' },
          { id: 'quantity', index: 1, label: 'Quantity' },
        ],
      },
    ]);
    expect(report.capture).toEqual({ fieldsTruncated: false, sublistsTruncated: false, truncated: false });
  });

  it('renders bounded Next metadata from embedded content into the panel document', () => {
    location.href = 'https://td3050000.app.netsuite.com/next/sales-order/6606';
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    Object.defineProperty(document.querySelector<HTMLIFrameElement>('#classicIframe')!, 'src', {
      configurable: true,
      value: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
    });
    contentDocument.body.innerHTML = Array.from(
      { length: FIELD_SUBLIST_METADATA_FIELD_LIMIT + 20 },
      (_value, index) => index === 0
        ? '<span id="field0_fs_lbl">Field 0</span><input id="field0" value="Value 0">'
        : `<span id="field${index}_fs_lbl">Field ${index}</span><span id="field${index}_fs">Value ${index}</span>`,
    ).join('');
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);
    const uiAdapter = resolveNetSuiteUiAdapter(document);
    const report = buildFieldSublistMetadataReport(location.href, contentDocument, document);

    renderFieldSublistMetadataPanel(container, {
      uiAdapter,
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });

    expect(report.context.uiMode).toBe('next');
    expect(report.fields.find((field) => field.id === 'field0')?.valueKind).toBe('input');
    expect(container.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(container.textContent).toContain(`record | next | ${FIELD_SUBLIST_METADATA_FIELD_LIMIT} fields`);
    expect(container.textContent).toContain('bounded result');
    expect(container.querySelectorAll('table tbody tr')).toHaveLength(250);
    expect(container.textContent).toContain('Table preview limited to 250 fields');
  });

  it('exports visible record fields and sublists as JSON/CSV snapshots', () => {
    loadFixture('netsuite-redwood-record.html');

    const snapshot = buildRecordExportSnapshot(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );

    expect(snapshot.fields.map((field) => [field.id, field.label, field.value])).toEqual([
      ['entity', 'Customer', 'Acme Redwood'],
      ['trandate', 'Date', '2/2/2026'],
    ]);
    expect(snapshot.sublists.map((sublist) => [sublist.id, sublist.label, sublist.rowCount])).toEqual([
      ['item', 'Items', 1],
    ]);
    expect(serializeRecordFieldsToCsv(snapshot)).toContain('entity,Customer,Acme Redwood,redwood');
    expect(serializeRecordSublistsToCsv(snapshot)).toContain('item,Items,1,2,item; quantity,redwood');
  });

  it('inspects saved search result columns and serializes Markdown', () => {
    loadFixture('netsuite-saved-search-results.html');

    const inspection = buildSavedSearchResultInspection(
      'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823',
      document,
    );

    expect(inspection.columns.map((column) => [column.id, column.label, column.sort, column.summary])).toEqual([
      ['entity', 'Customer', 'ascending', undefined],
      ['amount', 'Amount', undefined, 'sum'],
      ['status', 'Status', undefined, undefined],
    ]);
    expect(serializeSavedSearchColumnsToMarkdown(inspection.columns)).toContain('| 2 | Amount | amount | data-column-id |  | sum |');
  });

  it('exports visible saved search result rows as CSV, Markdown, and JSON-ready values', () => {
    loadFixture('netsuite-saved-search-results.html');

    const exportData = buildSearchResultExport(
      'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823',
      document,
    );

    expect(exportData.rows).toEqual([
      {
        index: 0,
        cells: ['Acme', '42.00', 'Open'],
        valuesByColumn: {
          entity: 'Acme',
          amount: '42.00',
          status: 'Open',
        },
      },
    ]);
    expect(serializeSavedSearchRowsToCsv(exportData)).toBe('entity,amount,status\nAcme,42.00,Open');
    expect(serializeSavedSearchRowsToMarkdown(exportData)).toContain('| Acme | 42.00 | Open |');
  });

  it('supports Redwood saved search result tables with NetSuite td column headers', () => {
    document.body.innerHTML = `
      <table id="div__body" class="uir-list-body">
        <thead>
          <tr class="uir-list-headerrow">
            <td class="uir-list-header-td" data-label="Edit | View" data-nsps-id="columnheader__null" data-nsps-type="columnheader">
              <div class="listheader">Edit | View</div>
            </td>
            <td class="uir-list-header-td" data-label="Internal ID" data-nsps-id="columnheader__Transction_INTALID10_raw" data-nsps-type="columnheader">
              <div class="listheader">Internal ID</div>
            </td>
            <td class="uir-list-header-td" data-label="Date" data-nsps-id="columnheader__Transaction_TRANDATE_raw" data-nsps-type="columnheader">
              <div class="listheader">Date</div>
            </td>
            <td class="uir-list-header-td" data-label="Amount Remaining" data-nsps-id="columnheader__Transaction_AMOUNTREMAINING_raw" data-nsps-type="columnheader">
              <div class="listheader">Amount Remaining</div>
            </td>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>View</td>
            <td>18823</td>
            <td>12/02/2026</td>
            <td>1,292.36</td>
          </tr>
        </tbody>
      </table>
    `;

    const exportData = buildSearchResultExport(
      'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823',
      document,
    );

    expect(exportData.resultTableFound).toBe(true);
    expect(exportData.columns.map((column) => [column.id, column.label])).toEqual([
      ['edit_view_1', 'Edit | View'],
      ['transction_intalid10_raw', 'Internal ID'],
      ['transaction_trandate_raw', 'Date'],
      ['transaction_amountremaining_raw', 'Amount Remaining'],
    ]);
    expect(exportData.rows[0]?.valuesByColumn.transaction_amountremaining_raw).toBe('1,292.36');
  });
});

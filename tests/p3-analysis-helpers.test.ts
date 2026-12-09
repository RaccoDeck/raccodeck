// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { advancedPdfTemplateDocumenterManifest } from '../src/modules/advanced-pdf-template-documenter/module.manifest';
import {
  collectPdfTemplateSummaries,
  collectPdfTemplateWorkbenchReport,
  renderAdvancedPdfTemplateDocumenterPanel,
  serializePdfTemplateWorkbenchMarkdown,
} from '../src/modules/advanced-pdf-template-documenter/module.entry';
import {
  DATASET_WORKBOOK_LINK_LIMIT,
  DATASET_WORKBOOK_LINK_SCAN_LIMIT,
  DATASET_WORKBOOK_ROW_LIMIT,
  DATASET_WORKBOOK_TABLE_LIMIT,
  DATASET_WORKBOOK_TABLE_SCAN_LIMIT,
  DATASET_WORKBOOK_VALUE_LENGTH_LIMIT,
  collectDatasetWorkbookReport,
  detectDatasetWorkbookReportPageKind,
  generateDatasetWorkbookReviewScript,
  generateDatasetWorkbookTypeScript,
  renderDatasetWorkbookReportExporterPanel,
  serializeDatasetWorkbookReportMarkdown,
} from '../src/modules/dataset-workbook-report-exporter/module.entry';
import { datasetWorkbookReportExporterManifest } from '../src/modules/dataset-workbook-report-exporter/module.manifest';
import {
  buildFormulaAutocompleteSuggestions,
  collectFormulaReferences,
  extractFormulaFields,
} from '../src/modules/formula-helper-documenter/module.entry';
import { formulaHelperDocumenterManifest } from '../src/modules/formula-helper-documenter/module.manifest';
import {
  collectVisibleSuiteScriptSources,
  exportSuiteScriptMatches,
  searchVisibleSuiteScript,
  suiteScriptMatchesToCsv,
  suiteScriptMatchesToJson,
  suiteScriptMatchesToText,
} from '../src/modules/suitescript-visible-file-search/module.entry';
import { suiteScriptVisibleFileSearchManifest } from '../src/modules/suitescript-visible-file-search/module.manifest';
import { collectWorkflowFinderItems } from '../src/modules/workflow-field-finder/module.entry';
import { workflowFieldFinderManifest } from '../src/modules/workflow-field-finder/module.manifest';

describe('P3 analysis helper feature batch', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('searches visible SuiteScript source blocks only', () => {
    document.body.innerHTML = `
      <textarea id="media">define(['N/record'], function(record) {
        function execute() { return record.load({ type: 'customer', id: 1 }); }
      });</textarea>
    `;

    const matches = searchVisibleSuiteScript(document, 'record.load');

    expect(matches).toHaveLength(1);
    expect(matches[0].sourceId).toBe('media');
    expect(matches[0].line).toBe(2);
  });

  it('ignores hidden SuiteScript source blocks', () => {
    document.body.innerHTML = `
      <textarea id="visible">define(['N/record'], function(record) {
        function execute() { return record.load({ type: 'customer', id: 1 }); }
      });</textarea>
      <textarea id="hidden-source" hidden>define(['N/record'], function(record) {
        function execute() { return record.delete({ type: 'customer', id: 1 }); }
      });</textarea>
      <div aria-hidden="true">
        <code id="aria-hidden-source">define(['N/search'], function(search) { return {}; });</code>
      </div>
      <pre id="display-hidden-source" style="display: none;">require(['N/file'], function(file) { file.load({ id: 1 }); });</pre>
    `;

    expect(collectVisibleSuiteScriptSources(document).map((source) => source.id)).toEqual(['visible']);
    expect(searchVisibleSuiteScript(document, 'delete')).toHaveLength(0);
    expect(searchVisibleSuiteScript(document, 'record.load')).toHaveLength(1);
  });

  it('supports partial and whole-word SuiteScript searches plus JSON, CSV, and TXT exports', () => {
    document.body.innerHTML = `
      <textarea id="media" aria-label="SuiteScript file">define(['N/record'], function(record) {
        const recordLoader = {};
        function execute() { return record.load({ type: 'customer', id: 1 }); }
      });</textarea>
    `;

    const partialMatches = searchVisibleSuiteScript(document, 'record');
    const wholeWordMatches = searchVisibleSuiteScript(document, 'record', { wholeWord: true });

    expect(partialMatches.map((match) => match.line)).toEqual([1, 2, 3]);
    expect(wholeWordMatches.map((match) => match.line)).toEqual([1, 3]);
    expect(suiteScriptMatchesToJson(wholeWordMatches)).toContain('"sourceLabel": "SuiteScript file"');
    expect(suiteScriptMatchesToCsv(wholeWordMatches).split('\n')[0]).toBe('sourceLabel,sourceId,line,column,context');
    expect(suiteScriptMatchesToCsv(wholeWordMatches)).toContain('"function execute() { return record.load({ type: \'customer\', id: 1 }); }"');
    expect(suiteScriptMatchesToText(wholeWordMatches)).toContain('SuiteScript file:3:37');
    expect(exportSuiteScriptMatches(wholeWordMatches, 'json')).toContain('"line": 3');
    expect(exportSuiteScriptMatches(wholeWordMatches, 'csv')).toContain('sourceLabel,sourceId,line,column,context');
    expect(exportSuiteScriptMatches(wholeWordMatches, 'txt')).toContain('SuiteScript file:1:12');
  });

  it('documents visible formula expressions and referenced fields', () => {
    window.location.href = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79&e=T';
    document.body.innerHTML = `
      <textarea name="formulatext">CASE WHEN {amount} > 0 THEN NVL({entity}, 'None') ELSE 'Zero' END</textarea>
    `;

    expect(extractFormulaFields('{entity.id} || {amount}')).toEqual(['amount', 'entity.id']);
    const references = collectFormulaReferences(document);

    expect(references).toHaveLength(1);
    expect(references[0].fields).toEqual(['amount', 'entity']);
    expect(references[0].functions).toContain('NVL');

    document.body.innerHTML += `
      <div class="uir-field-wrapper">
        <span id="entity_fs_lbl">Customer</span>
        <input id="entity" value="Acme" />
      </div>
    `;

    const suggestions = buildFormulaAutocompleteSuggestions('ent', document);
    expect(suggestions).toEqual(expect.arrayContaining([
      expect.objectContaining({ insertText: '{entity}', kind: 'field' }),
    ]));
    expect(buildFormulaAutocompleteSuggestions('nvl', document)).toEqual(expect.arrayContaining([
      expect.objectContaining({ insertText: 'NVL()', kind: 'function' }),
    ]));
  });

  it('indexes workflow fields, states, actions, and transitions', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Workflow Name"><span id="name_fs_lbl">Name</span><input id="name" value="Approval"></div>
      <a id="state_pending" href="/app/common/workflow/setup/workflowstate.nl?id=1">State Pending Approval</a>
      <button id="action_approve">Action Approve</button>
      <table><tbody><tr><td id="transition_to_approved">Transition to Approved</td></tr></tbody></table>
    `;

    const items = collectWorkflowFinderItems(document);

    expect(items.map((item) => item.kind)).toEqual(expect.arrayContaining(['field', 'state', 'action', 'transition']));
  });

  it('summarizes visible Advanced PDF and FreeMarker template blocks', () => {
    document.body.innerHTML = '<textarea id="template"></textarea>';
    document.querySelector<HTMLTextAreaElement>('#template')!.value =
      '<pdf><body>${record.tranid}<#list record.item as item>${item.item}</#list></body></pdf>';

    const summaries = collectPdfTemplateSummaries(document);

    expect(summaries).toHaveLength(1);
    expect(summaries[0].hasPdfRoot).toBe(true);
    expect(summaries[0].directives).toContain('list');
    expect(summaries[0].variables).toEqual(['item.item', 'record.tranid']);
  });

  it('builds a visible-DOM Advanced PDF workbench report without native actions', () => {
    document.title = 'Advanced PDF/HTML Template - NetSuite';
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span id="name_fs_lbl">Name</span>
        <input id="name" value="Invoice PDF">
      </div>
      <div class="uir-field-wrapper">
        <span id="scriptid_fs_lbl">Script ID</span>
        <input id="scriptid" value="CUSTTMPL_INVOICE_PDF">
      </div>
      <textarea id="template"></textarea>
      <button>Preview</button>
      <button>Save</button>
    `;
    document.querySelector<HTMLTextAreaElement>('#template')!.value =
      '<pdf><body>${record.tranid}<#if record.entity>${record.entity}</#if></body></pdf>';

    const report = collectPdfTemplateWorkbenchReport(document, 'https://td3050000.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=104');
    const markdown = serializePdfTemplateWorkbenchMarkdown(report);
    const container = document.createElement('section');
    renderAdvancedPdfTemplateDocumenterPanel(container);

    expect(report.fields).toEqual(expect.arrayContaining([
      { id: 'name', label: 'Name', value: 'Invoice PDF' },
      { id: 'scriptid', label: 'Script ID', value: 'CUSTTMPL_INVOICE_PDF' },
    ]));
    expect(report.templates).toHaveLength(1);
    expect(report.templates[0].directives).toContain('if');
    expect(markdown).toContain('Visible DOM only');
    expect(markdown).toContain('CUSTTMPL_INVOICE_PDF');
    expect(container.textContent).toContain('Copy JSON');
    expect(container.textContent).toContain('Copy Markdown');
    expect(container.textContent).not.toContain('Preview');
    expect(container.textContent).not.toContain('Save');
  });

  it('exports visible dataset/workbook/report links and tables', () => {
    document.body.innerHTML = `
      <a href="/app/common/reporting/workbook.nl?id=42&_csrf=secret-token">Revenue Workbook</a>
      <a href="/app/common/dataset/dataset.nl?id=77&token=hidden-token">Revenue Dataset</a>
      <table><thead><tr><th>Dataset</th><th>Column</th></tr></thead><tbody><tr><td>Sales</td><td>Amount</td></tr></tbody></table>
    `;

    const report = collectDatasetWorkbookReport(document, 'https://td3050000.app.netsuite.com/app/common/reporting/workbook.nl?id=42');
    const script = generateDatasetWorkbookReviewScript(report);
    const typeScript = generateDatasetWorkbookTypeScript(report);
    const container = document.createElement('section');
    renderDatasetWorkbookReportExporterPanel(
      container,
      document,
      'https://td3050000.app.netsuite.com/app/common/reporting/workbook.nl?id=42',
    );

    expect(report.exportable).toBe(true);
    expect(report.pageKind).toBe('workbook');
    expect(report.pageType).toBe('workbook');
    expect(report.links).toHaveLength(2);
    expect(report.links[0].kind).toBe('workbook');
    expect(report.links.map((link) => link.href).join(' ')).not.toMatch(/csrf|token/);
    expect(report.tables).toHaveLength(1);
    expect(script).toContain("define(['N/query']");
    expect(script).toContain('This does not reconstruct hidden SuiteAnalytics dataset, workbook, or report definitions.');
    expect(script).toContain('"Revenue Workbook"');
    expect(typeScript).toContain("import query = require('N/query');");
    expect(typeScript).toContain('satisfies readonly VisibleAsset[]');
    expect(typeScript).toContain('createReviewQuery(): query.Query | undefined');
    expect(typeScript).toContain('Hidden workbook/dataset query definitions');
    expect(container.textContent).toContain('Copy Markdown');
    expect(container.textContent).toContain('Copy SuiteScript review scaffold');
    expect(container.textContent).toContain('Copy SuiteScript 2.x TypeScript');
  });

  it('hides SuiteScript export controls when no workbook or dataset query evidence is visible', () => {
    document.body.innerHTML = '<p>Plain NetSuite setup page with no analytics query evidence.</p>';

    const report = collectDatasetWorkbookReport(document, 'https://td3050000.app.netsuite.com/app/center/card.nl');
    const container = document.createElement('section');
    renderDatasetWorkbookReportExporterPanel(
      container,
      document,
      'https://td3050000.app.netsuite.com/app/center/card.nl',
    );

    expect(report.exportable).toBe(false);
    expect(report.links).toHaveLength(0);
    expect(report.tables).toHaveLength(0);
    expect(container.textContent).toContain('not a supported NetSuite dataset, workbook, or report page');
    expect(container.textContent).not.toContain('Copy SuiteScript 2.x TypeScript');
  });

  it('strictly recognizes NetSuite dataset, workbook, and report contexts', () => {
    document.title = 'NetSuite';
    document.body.innerHTML = '<h1>Ordinary record</h1><table aria-label="Report"><tr><td>Result</td></tr></table>';

    expect(detectDatasetWorkbookReportPageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/dataset/dataset.nl?id=7',
    )).toBe('dataset');
    expect(detectDatasetWorkbookReportPageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/reporting/workbook.nl?id=8',
    )).toBe('workbook');
    expect(detectDatasetWorkbookReportPageKind(
      document,
      'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl?cr=9',
    )).toBe('report');
    expect(detectDatasetWorkbookReportPageKind(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&reportid=9',
    )).toBe('unsupported');
    expect(detectDatasetWorkbookReportPageKind(
      document,
      'http://td3050000.app.netsuite.com/app/reporting/reportrunner.nl',
    )).toBe('unsupported');
    expect(detectDatasetWorkbookReportPageKind(
      document,
      'https://example.com/app/reporting/reportrunner.nl',
    )).toBe('unsupported');
  });

  it('fail-closes unrelated pages even when their DOM contains report-like evidence', () => {
    document.body.innerHTML = `
      <a href="/app/common/reporting/workbook.nl?id=42">Revenue Workbook</a>
      <table aria-label="Report results"><tr><th>Result</th></tr><tr><td>42</td></tr></table>
    `;
    const report = collectDatasetWorkbookReport(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&dataset=42',
    );

    expect(report.exportable).toBe(false);
    expect(report.pageKind).toBe('unsupported');
    expect(report.links).toEqual([]);
    expect(report.tables).toEqual([]);
  });

  it('keeps only visible same-origin sanitized evidence and excludes sensitive columns and RaccoDeck DOM', () => {
    document.body.innerHTML = `
      <a href="/app/common/reporting/workbook.nl?id=42&_csrf=secret&token=hidden">Revenue Workbook</a>
      <a href="https://evil.example/report?id=4">External Report</a>
      <a hidden href="/app/common/dataset/dataset.nl?id=8">Hidden Dataset</a>
      <div data-nsp-workbench-host><a href="/app/common/dataset/dataset.nl?id=9">RaccoDeck Dataset</a></div>
      <table aria-label="Report results">
        <tr><th>Result</th><th>Access Token</th><th>URL</th></tr>
        <tr><td>Revenue</td><td>do-not-export</td><td>https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl?id=4&signature=secret</td></tr>
      </table>
      <div data-nsp-overlay-portal><table aria-label="Report"><tr><td>RaccoDeck row</td></tr></table></div>
    `;

    const report = collectDatasetWorkbookReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/reporting/workbook.nl?id=42&_csrf=source-secret',
    );
    const output = JSON.stringify(report);

    expect(report.links).toHaveLength(1);
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].headers).toEqual(['Result', 'URL']);
    expect(report.url).not.toMatch(/csrf|source-secret/);
    expect(output).not.toMatch(/evil\.example|Hidden Dataset|RaccoDeck|do-not-export|signature=secret|token=hidden/);
  });

  it('bounds links, tables, rows, and values and reports deterministic completeness metadata', () => {
    const links = Array.from(
      { length: DATASET_WORKBOOK_LINK_LIMIT + 1 },
      (_, index) => `<a href="/app/common/dataset/dataset.nl?id=${index}">Dataset ${index}</a>`,
    ).join('');
    const tables = Array.from(
      { length: DATASET_WORKBOOK_TABLE_LIMIT + 1 },
      (_, index) => `<table aria-label="Report ${index}"><tr><th>Result</th></tr><tr><td>${index}</td></tr></table>`,
    ).join('');
    document.body.innerHTML = `${links}${tables}<p>${'x'.repeat(DATASET_WORKBOOK_VALUE_LENGTH_LIMIT + 50)}</p>`;
    document.querySelector('a')!.textContent = `Dataset ${'x'.repeat(DATASET_WORKBOOK_VALUE_LENGTH_LIMIT + 50)}`;

    const report = collectDatasetWorkbookReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/dataset/dataset.nl?id=7',
    );
    const markdown = serializeDatasetWorkbookReportMarkdown(report);

    expect(report.links).toHaveLength(DATASET_WORKBOOK_LINK_LIMIT);
    expect(report.tables).toHaveLength(DATASET_WORKBOOK_TABLE_LIMIT);
    expect(report.capturedRowCount).toBe(DATASET_WORKBOOK_TABLE_LIMIT);
    expect(report.totalRelevantLinkCount).toBe(DATASET_WORKBOOK_LINK_LIMIT + 1);
    expect(report.totalRelevantTableCount).toBe(DATASET_WORKBOOK_TABLE_LIMIT + 1);
    expect(report.truncated).toBe(true);
    expect(Math.max(...report.links.map((link) => link.label.length))).toBeLessThanOrEqual(DATASET_WORKBOOK_VALUE_LENGTH_LIMIT);
    expect(markdown).toContain('Truncated: yes');
    expect(markdown).toContain(`limit ${DATASET_WORKBOOK_LINK_LIMIT}`);
  });

  it('caps the global visible row budget across report tables', () => {
    const rows = Array.from(
      { length: DATASET_WORKBOOK_ROW_LIMIT + 1 },
      (_, index) => `<tr><td>${index}</td></tr>`,
    ).join('');
    document.body.innerHTML = `<table aria-label="Report results"><tr><th>Result</th></tr>${rows}</table>`;

    const report = collectDatasetWorkbookReport(
      document,
      'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl?cr=9',
    );

    expect(report.capturedRowCount).toBe(DATASET_WORKBOOK_ROW_LIMIT);
    expect(report.totalRelevantRowCount).toBe(DATASET_WORKBOOK_ROW_LIMIT + 1);
    expect(report.truncated).toBe(true);
  });

  it('exposes explicit scan limits and versioned manifest metadata', () => {
    expect(DATASET_WORKBOOK_LINK_SCAN_LIMIT).toBeGreaterThan(DATASET_WORKBOOK_LINK_LIMIT);
    expect(DATASET_WORKBOOK_TABLE_SCAN_LIMIT).toBeGreaterThan(DATASET_WORKBOOK_TABLE_LIMIT);
    expect(datasetWorkbookReportExporterManifest.version).toBe('0.2.0');
  });

  it('keeps analysis helpers explicit about their default state', () => {
    const manifests = [
      suiteScriptVisibleFileSearchManifest,
      formulaHelperDocumenterManifest,
      workflowFieldFinderManifest,
      advancedPdfTemplateDocumenterManifest,
      datasetWorkbookReportExporterManifest,
    ];

    expect(manifests.map((manifest) => manifest.defaultEnabled)).toEqual([false, false, false, false, false]);
    expect(manifests.map((manifest) => manifest.riskLevel)).toEqual(['export', 'write', 'export', 'write', 'export']);
  });
});

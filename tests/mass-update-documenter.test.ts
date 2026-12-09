// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import {
  MASS_UPDATE_FIELD_LIMIT,
  MASS_UPDATE_ROW_LIMIT,
  MASS_UPDATE_TABLE_LIMIT,
  MASS_UPDATE_TABLE_SCAN_LIMIT,
  MASS_UPDATE_VALUE_LENGTH_LIMIT,
  collectMassUpdateReport,
  detectMassUpdatePageKind,
  renderMassUpdateDocumenterPanel,
  serializeMassUpdateReportToMarkdown,
} from '../src/modules/mass-update-documenter/module.entry';
import { massUpdateDocumenterManifest } from '../src/modules/mass-update-documenter/module.manifest';

describe('mass update documenter', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('documents visible mass update fields and tables without executing anything', () => {
    document.title = 'Mass Update Customer Status';
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Record Type">
        <span id="recordtype_fs_lbl">Record Type</span>
        <span id="recordtype_fs">Customer</span>
      </div>
      <div class="uir-field-wrapper" data-nsps-label="Update Field">
        <span id="updatefield_fs_lbl">Update Field</span>
        <span id="updatefield_fs">Status</span>
      </div>
      <table aria-label="Mass Update Criteria">
        <thead><tr><th>Criteria</th><th>Value</th></tr></thead>
        <tbody><tr><td>Status</td><td>Inactive</td></tr></tbody>
      </table>
    `;

    const report = collectMassUpdateReport(document, 'https://td3050000.app.netsuite.com/app/common/bulk/bulkprocessing.nl?id=1');

    expect(report.isLikelyMassUpdatePage).toBe(true);
    expect(report.fields.map((field) => field.id)).toEqual(['recordtype', 'updatefield']);
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].caption).toBe('Mass Update Criteria');
  });

  it('does not treat unrelated pages as likely mass updates', () => {
    document.title = 'Customer';
    document.body.innerHTML = '<table><tbody><tr><td>Name</td><td>Acme</td></tr></tbody></table>';

    const report = collectMassUpdateReport(document, 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1');

    expect(report.isLikelyMassUpdatePage).toBe(false);
    expect(report.fields).toHaveLength(0);
    expect(report.tables).toHaveLength(0);
  });

  it('does not export update-like script page fields when the page is not a mass update target', () => {
    document.body.innerHTML = `
      <h1>Script</h1>
      <div class="uir-field-wrapper" data-nsps-label="Scheduled Script">
        <span id="scriptid_fs_lbl">Scheduled Script</span>
        <span id="scriptid_fs">customscript_mass_update_helper</span>
      </div>
      <table aria-label="Deployments">
        <thead><tr><th>Status</th><th>Update</th></tr></thead>
        <tbody><tr><td>Released</td><td>Customer cleanup</td></tr></tbody>
      </table>
    `;

    const report = collectMassUpdateReport(document, 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1');

    expect(report.isLikelyMassUpdatePage).toBe(false);
    expect(report.fields).toHaveLength(0);
    expect(report.tables).toHaveLength(0);
  });

  it('does not classify NetSuite notice pages as mass update pages only because of their URL', () => {
    document.title = 'Notice';
    document.body.innerHTML = `
      <div class="uir-page-title">Notice</div>
      <div class="uir-message-box">Page not found</div>
      <a href="javascript:history.back()">Go Back</a>
    `;

    const report = collectMassUpdateReport(document, 'https://td3050000.app.netsuite.com/app/common/bulk/bulkprocessing.nl');

    expect(report.isLikelyMassUpdatePage).toBe(false);
    expect(report.fields).toHaveLength(0);
    expect(report.tables).toHaveLength(0);
  });

  it('strictly recognizes HTTPS NetSuite Mass Update page kinds', () => {
    document.title = 'Mass Update';
    document.body.innerHTML = '<h1>Mass Update</h1>';

    expect(detectMassUpdatePageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/bulk/bulkprocessing.nl',
    )).toBe('setup');
    expect(detectMassUpdatePageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/bulk/bulkstatus.nl',
    )).toBe('status');
    expect(detectMassUpdatePageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/bulk/bulkresult.nl',
    )).toBe('result');
    expect(detectMassUpdatePageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/bulk/bulklist.nl',
    )).toBe('list');
    expect(detectMassUpdatePageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1&name=mass_update',
    )).toBe('unsupported');
    expect(detectMassUpdatePageKind(
      document,
      'http://td3050000.app.netsuite.com/app/common/bulk/bulkprocessing.nl',
    )).toBe('unsupported');
    expect(detectMassUpdatePageKind(
      document,
      'https://outside.example/app/common/bulk/bulkprocessing.nl',
    )).toBe('unsupported');
  });

  it('fail-closes unrelated pages with mass-update-like DOM and exposes no copy actions', () => {
    document.title = 'Customer mass update helper';
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Update Field">
        <span id="updatefield_fs_lbl">Update Field</span><span id="updatefield_fs">Status</span>
      </div>
      <table aria-label="Mass Update Criteria"><tr><th>Criteria</th></tr><tr><td>Status</td></tr></table>
    `;
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1&bulk=T';
    const report = collectMassUpdateReport(document, pageUrl);
    const container = document.createElement('section');
    renderMassUpdateDocumenterPanel(container, document, pageUrl);

    expect(report.exportable).toBe(false);
    expect(report.pageKind).toBe('unsupported');
    expect(report.fields).toEqual([]);
    expect(report.tables).toEqual([]);
    expect(container.textContent).toContain('not a supported NetSuite Mass Update page');
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('exports only visible sanitized fields/tables and excludes sensitive and RaccoDeck evidence', () => {
    document.title = 'Mass Update';
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Update Field">
        <span id="updatefield_fs_lbl">Update Field</span><span id="updatefield_fs">Status</span>
      </div>
      <div class="uir-field-wrapper" data-nsps-label="Access Token">
        <span id="token_fs_lbl">Access Token</span><span id="token_fs">do-not-export</span>
      </div>
      <div hidden class="uir-field-wrapper" data-nsps-label="Update Hidden">
        <span id="hiddenupdate_fs_lbl">Update Hidden</span><span id="hiddenupdate_fs">hidden-value</span>
      </div>
      <div data-nsp-workbench-host class="uir-field-wrapper" data-nsps-label="Update RaccoDeck">
        <span id="nspupdate_fs_lbl">Update RaccoDeck</span><span id="nspupdate_fs">RaccoDeck value</span>
      </div>
      <table aria-label="Mass Update Results">
        <tr><th>Status</th><th>Secret Token</th><th>URL</th></tr>
        <tr><td>Complete</td><td>do-not-export</td><td>https://td3050000.app.netsuite.com/app/common/bulk/bulkstatus.nl?id=1&signature=secret</td></tr>
      </table>
      <div data-nsp-overlay-portal><table aria-label="Mass Update"><tr><td>RaccoDeck row</td></tr></table></div>
    `;

    const report = collectMassUpdateReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/bulk/bulkprocessing.nl?_csrf=source-secret',
    );
    const output = JSON.stringify(report);

    expect(report.fields.map((field) => field.id)).toEqual(['updatefield']);
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].headers).toEqual(['Status', 'URL']);
    expect(report.url).not.toMatch(/csrf|source-secret/);
    expect(output).not.toMatch(/do-not-export|hidden-value|RaccoDeck|signature=secret/);
  });

  it('bounds fields and tables with explicit completeness metadata', () => {
    const fields = Array.from(
      { length: MASS_UPDATE_FIELD_LIMIT + 1 },
      (_, index) => `<div class="uir-field-wrapper" data-nsps-label="Update Field ${index}"><span id="update${index}_fs_lbl">Update Field ${index}</span><span id="update${index}_fs">Value ${index}</span></div>`,
    ).join('');
    const tables = Array.from(
      { length: MASS_UPDATE_TABLE_LIMIT + 1 },
      (_, index) => `<table aria-label="Mass Update Results ${index}"><tr><th>Status</th></tr><tr><td>Complete</td></tr></table>`,
    ).join('');
    document.body.innerHTML = fields + tables;

    const report = collectMassUpdateReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/bulk/bulkprocessing.nl',
    );
    const markdown = serializeMassUpdateReportToMarkdown(report);

    expect(report.fields).toHaveLength(MASS_UPDATE_FIELD_LIMIT);
    expect(report.tables).toHaveLength(MASS_UPDATE_TABLE_LIMIT);
    expect(report.totalRelevantFieldCount).toBe(MASS_UPDATE_FIELD_LIMIT + 1);
    expect(report.totalRelevantTableCount).toBe(MASS_UPDATE_TABLE_LIMIT + 1);
    expect(report.truncated).toBe(true);
    expect(markdown).toContain('Truncated: yes');
  });

  it('caps the global row budget and individual visible values', () => {
    const oversized = 'x'.repeat(MASS_UPDATE_VALUE_LENGTH_LIMIT + 50);
    const rows = Array.from(
      { length: MASS_UPDATE_ROW_LIMIT + 1 },
      (_, index) => `<tr><td>${index === 0 ? oversized : `Complete ${index}`}</td></tr>`,
    ).join('');
    document.body.innerHTML = `<table aria-label="Mass Update Results"><tr><th>Status</th></tr>${rows}</table>`;

    const report = collectMassUpdateReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/bulk/bulkstatus.nl',
    );

    expect(report.capturedRowCount).toBe(MASS_UPDATE_ROW_LIMIT);
    expect(report.totalRelevantRowCount).toBe(MASS_UPDATE_ROW_LIMIT + 1);
    expect(report.tables[0].rows[0][0]).toHaveLength(MASS_UPDATE_VALUE_LENGTH_LIMIT);
    expect(report.truncated).toBe(true);
  });

  it('publishes explicit scan/value limits and versioned manifest metadata', () => {
    expect(MASS_UPDATE_TABLE_SCAN_LIMIT).toBeGreaterThan(MASS_UPDATE_TABLE_LIMIT);
    expect(MASS_UPDATE_VALUE_LENGTH_LIMIT).toBeGreaterThan(0);
    expect(massUpdateDocumenterManifest.version).toBe('0.2.0');
  });

  it('renders panel controls and Markdown export', () => {
    document.title = 'Mass Update';
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Mass Update Title">
        <span id="title_fs_lbl">Title</span>
        <input id="title" value="Customer cleanup">
      </div>
    `;
    const container = document.createElement('section');

    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/bulk/bulkprocessing.nl';
    renderMassUpdateDocumenterPanel(container, document, pageUrl);
    const markdown = serializeMassUpdateReportToMarkdown(collectMassUpdateReport(document, pageUrl));

    expect(container.textContent).toContain('1/1 mass-update field');
    expect(container.textContent).toContain('Customer cleanup');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy JSON',
      'Copy Markdown',
    ]);
    expect(markdown).toContain('# Mass update documentation');
    expect(markdown).toContain('| title | Mass Update Title | Customer cleanup |');
  });

  it('stays default-off and export-scoped', () => {
    expect(massUpdateDocumenterManifest.defaultEnabled).toBe(false);
    expect(massUpdateDocumenterManifest.riskLevel).toBe('export');
    expect(massUpdateDocumenterManifest.netSuiteApis).toEqual(['dom', 'url']);
  });
});

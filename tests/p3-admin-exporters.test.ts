// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { bundleSuiteAppInventoryManifest } from '../src/modules/bundle-suiteapp-inventory/module.manifest';
import {
  BUNDLE_SUITEAPP_ACTION_LIMIT,
  BUNDLE_SUITEAPP_CARD_SCAN_LIMIT,
  BUNDLE_SUITEAPP_ROW_LIMIT,
  buildBundleSuiteAppInventoryReport,
  detectBundleSuiteAppPageKind,
  renderBundleSuiteAppInventoryPanel,
  serializeBundleSuiteAppInventoryCsv,
  serializeBundleSuiteAppInventoryMarkdown,
} from '../src/modules/bundle-suiteapp-inventory/module.entry';
import { fileCabinetNavigatorManifest } from '../src/modules/file-cabinet-navigator/module.manifest';
import { collectFileCabinetLinks } from '../src/modules/file-cabinet-navigator/module.entry';
import { rolePermissionExporterManifest } from '../src/modules/role-permission-exporter/module.manifest';
import { buildRolePermissionReport } from '../src/modules/role-permission-exporter/module.entry';
import { scriptDeploymentSummaryManifest } from '../src/modules/script-deployment-summary/module.manifest';
import { buildScriptDeploymentSummaryReport } from '../src/modules/script-deployment-summary/module.entry';
import { workflowDocumentationGeneratorManifest } from '../src/modules/workflow-documentation-generator/module.manifest';
import { buildWorkflowDocumentationReport } from '../src/modules/workflow-documentation-generator/module.entry';

const URL = 'https://td3050000.app.netsuite.com/app/setup/role.nl?id=3';

describe('P3 admin/exporter feature batch', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('detects role permission-like tables', () => {
    document.body.innerHTML = `
      <table id="permissions_splits">
        <thead><tr><th>Permission</th><th>Level</th></tr></thead>
        <tbody><tr><td>Transactions</td><td>View</td></tr></tbody>
      </table>
    `;

    const report = buildRolePermissionReport(document, URL);

    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].headers).toEqual(['Permission', 'Level']);
  });

  it('builds a workflow state sketch from visible workflow markup', () => {
    document.body.innerHTML = `
      <a id="state_pending">State Pending Approval</a>
      <a id="state_approved">State Approved</a>
      <div class="uir-field-wrapper" data-nsps-label="Workflow Status">
        <span id="workflowstatus_fs_lbl">Workflow Status</span><span id="workflowstatus">Released</span>
      </div>
      <table>
        <caption>Workflow Transitions</caption>
        <thead><tr><th>From State</th><th>Action</th><th>To State</th></tr></thead>
        <tbody><tr><td>Pending Approval</td><td>Approve</td><td>Approved</td></tr></tbody>
      </table>
    `;

    const report = buildWorkflowDocumentationReport(document, 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=1');

    expect(report.states).toContain('Pending Approval');
    expect(report.states).toContain('Approved');
    expect(report.actions[0]).toMatchObject({ label: 'Approve', state: 'Pending Approval', targetState: 'Approved' });
    expect(report.transitions[0]).toMatchObject({ from: 'Pending Approval', action: 'Approve', to: 'Approved' });
    expect(report.fields.map((field) => field.id)).toContain('workflowstatus');
    expect(report.mermaid).toContain('flowchart TD');
    expect(report.mermaid).toContain('-->|Approve|');
    expect(report.tables).toHaveLength(1);
  });

  it('summarizes script/deployment fields and related tables', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Script ID">
        <span id="scriptid_fs_lbl">Script ID</span><span id="scriptid">customscript_demo</span>
      </div>
      <table><thead><tr><th>Parameter</th><th>Value</th></tr></thead><tbody><tr><td>custscript_flag</td><td>T</td></tr></tbody></table>
    `;

    const report = buildScriptDeploymentSummaryReport(document, 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1');

    expect(report.fields.map((field) => field.id)).toContain('scriptid');
    expect(report.tables).toHaveLength(1);
  });

  it('detects bundle and SuiteApp inventory tables', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Bundle Name">
        <span id="bundlename_fs_lbl">Bundle Name</span><span id="bundlename">ACS Tools</span>
      </div>
      <div class="uir-field-wrapper" data-nsps-label="Installed Version">
        <span id="installedversion_fs_lbl">Installed Version</span><span id="installedversion">1.2.3</span>
      </div>
      <input type="button" value="Update" disabled>
      <button type="button">Installed</button>
      <table>
        <thead><tr><th>Bundle</th><th>Version</th><th>Installed</th></tr></thead>
        <tbody><tr><td>ACS Tools</td><td>1.2.3</td><td>Yes</td></tr></tbody>
      </table>
    `;

    const report = buildBundleSuiteAppInventoryReport(document, 'https://td3050000.app.netsuite.com/app/bundler/installedbundles.nl');
    const markdown = serializeBundleSuiteAppInventoryMarkdown(report);

    expect(report.isLikelyBundleSuiteAppPage).toBe(true);
    expect(report.pageKind).toBe('installed-bundles');
    expect(report.metadataFields).toEqual([
      { id: 'bundlename', label: 'Bundle Name', value: 'ACS Tools' },
      { id: 'installedversion', label: 'Installed Version', value: '1.2.3' },
    ]);
    expect(report.actions).toEqual([
      { disabled: true, kind: 'update', label: 'Update' },
      { disabled: false, kind: 'install', label: 'Installed' },
    ]);
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].rows[0]).toContain('ACS Tools');
    expect(markdown).toContain('## Visible metadata');
    expect(markdown).toContain('| Bundle Name | `bundlename` | ACS Tools |');
    expect(markdown).toContain('| Update | update | disabled |');
  });

  it('detects SuiteApp control center upgrade and status grids', () => {
    document.body.innerHTML = `
      <h1>SuiteApp Control Center</h1>
      <table aria-label="SuiteApp Control Center">
        <thead><tr><th>SuiteApp</th><th>Current Version</th><th>Available Upgrade</th><th>Status</th></tr></thead>
        <tbody><tr><td>Inventory Adjustment Approvals</td><td>2.0.0</td><td>2.1.0</td><td>Update available</td></tr></tbody>
      </table>
    `;

    const report = buildBundleSuiteAppInventoryReport(document, 'https://td3050000.app.netsuite.com/suiteapp/ui/controlcenter.nl');
    const markdown = serializeBundleSuiteAppInventoryMarkdown(report);

    expect(report.isLikelyBundleSuiteAppPage).toBe(true);
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].headers).toEqual(['SuiteApp', 'Current Version', 'Available Upgrade', 'Status']);
    expect(report.tables[0].rows[0]).toEqual(['Inventory Adjustment Approvals', '2.0.0', '2.1.0', 'Update available']);
    expect(markdown).toContain('| Inventory Adjustment Approvals | 2.0.0 | 2.1.0 | Update available |');
  });

  it('detects visible SuiteApp marketplace cards', () => {
    document.body.innerHTML = `
      <h1>SuiteApps</h1>
      <div data-widget="Card">
        <span class="suiteapp-card-title">Inventory Adjustment Approvals</span>
        <span class="suiteapp-card-publisher">The Vested Group</span>
      </div>
      <div data-widget="Card" data-status="installed">
        <h2>Kamino SuiteApp</h2>
        <span class="suiteapp-card-vendor">Kamino Instituicao de Pagamento LTDA</span>
      </div>
    `;

    const report = buildBundleSuiteAppInventoryReport(document, 'https://td3050000.app.netsuite.com/suiteapp/ui/marketplace.nl');
    const markdown = serializeBundleSuiteAppInventoryMarkdown(report);

    expect(report.isLikelyBundleSuiteAppPage).toBe(true);
    expect(report.cards).toEqual([
      { id: '', name: 'Inventory Adjustment Approvals', publisher: 'The Vested Group', status: '', version: '' },
      { id: '', name: 'Kamino SuiteApp', publisher: 'Kamino Instituicao de Pagamento LTDA', status: 'installed', version: '' },
    ]);
    expect(markdown).toContain('## Visible SuiteApp cards');
    expect(markdown).toContain('| Inventory Adjustment Approvals |  | The Vested Group |  | visible |');
    expect(markdown).toContain('| Kamino SuiteApp |  | Kamino Instituicao de Pagamento LTDA |  | installed |');
  });

  it('does not report generic version tables as bundle inventory outside bundle pages', () => {
    document.body.innerHTML = `
      <h1>Script</h1>
      <div data-widget="Card">
        <span class="suiteapp-card-title">Runtime Library</span>
        <span class="suiteapp-card-publisher">Internal</span>
      </div>
      <table>
        <thead><tr><th>Bundle</th><th>Version</th><th>Installed</th></tr></thead>
        <tbody><tr><td>Runtime library</td><td>1.0</td><td>Yes</td></tr></tbody>
      </table>
    `;

    const report = buildBundleSuiteAppInventoryReport(document, 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1');

    expect(report.isLikelyBundleSuiteAppPage).toBe(false);
    expect(report.cards).toHaveLength(0);
    expect(report.tables).toHaveLength(0);
  });

  it('requires an HTTPS NetSuite page and does not trust bundle-like query parameters', () => {
    document.title = 'SuiteApp Marketplace';
    document.body.innerHTML = '<h1>SuiteApp Marketplace</h1>';

    expect(detectBundleSuiteAppPageKind(
      document,
      'https://outside.example/suiteapp/ui/marketplace.nl',
    )).toBe('unsupported');
    expect(detectBundleSuiteAppPageKind(
      document,
      'http://td3050000.app.netsuite.com/suiteapp/ui/marketplace.nl',
    )).toBe('unsupported');
    document.title = 'Script';
    document.body.innerHTML = '<h1>Script</h1>';
    expect(detectBundleSuiteAppPageKind(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?memo=bundle-suiteapp',
    )).toBe('unsupported');
  });

  it('fails closed without copy actions on an unsupported page', () => {
    const container = document.createElement('div');
    document.body.append(container);

    renderBundleSuiteAppInventoryPanel(container);

    expect(container.textContent).toContain('Bundle/SuiteApp page: Not detected');
    expect(container.querySelectorAll('button')).toHaveLength(0);
    expect(container.querySelector('textarea')).toBeNull();
  });

  it('excludes hidden and sensitive evidence and sanitizes exported URLs', () => {
    document.body.innerHTML = `
      <style>.fixture-hidden { display: none; }</style>
      <h1>SuiteApp Control Center</h1>
      <div class="uir-field-wrapper" data-nsps-label="Bundle URL">
        <span id="bundleurl_fs_lbl">Bundle URL</span>
        <span id="bundleurl">https://td3050000.app.netsuite.com/app/bundler/bundle.nl?id=7&amp;_csrf=secret#private</span>
      </div>
      <div class="uir-field-wrapper" data-nsps-label="API Token">
        <span id="apitoken_fs_lbl">API Token</span><span id="apitoken">custom-secret</span>
      </div>
      <button class="fixture-hidden">Update hidden package</button>
      <div data-nsp-workbench-host><button>Install RaccoDeck UI</button></div>
      <div data-widget="Card" hidden><h2>Hidden SuiteApp</h2></div>
      <table aria-label="SuiteApp Control Center">
        <thead><tr><th>SuiteApp</th><th>Version</th><th>Access Token</th></tr></thead>
        <tbody><tr><td>Safe App</td><td>1.0</td><td>table-secret</td></tr></tbody>
      </table>
    `;

    const report = buildBundleSuiteAppInventoryReport(
      document,
      'https://td3050000.app.netsuite.com/suiteapp/ui/controlcenter.nl?_csrf=secret#private',
    );
    const json = JSON.stringify(report);

    expect(report.url).toBe('https://td3050000.app.netsuite.com/suiteapp/ui/controlcenter.nl');
    expect(report.metadataFields).toEqual([
      {
        id: 'bundleurl',
        label: 'Bundle URL',
        value: 'https://td3050000.app.netsuite.com/app/bundler/bundle.nl?id=7',
      },
    ]);
    expect(report.tables[0].headers).toEqual(['SuiteApp', 'Version']);
    expect(report.tables[0].rows[0]).toEqual(['Safe App', '1.0']);
    expect(json).not.toMatch(/secret|private|apitoken|hidden suiteapp|powertoys ui|update hidden/i);
  });

  it('bounds controls and card candidate scanning with visible truncation metadata', () => {
    const controls = Array.from({ length: BUNDLE_SUITEAPP_ACTION_LIMIT + 1 }, (_, index) => {
      const button = document.createElement('button');
      button.textContent = `Update package ${index}`;
      return button;
    });
    const card = document.createElement('article');
    card.innerHTML = '<h2>Repeated SuiteApp</h2>';
    const root = {
      ownerDocument: document,
      querySelector: () => null,
      querySelectorAll: (selector: string) => {
        if (selector.startsWith('button,')) return controls;
        if (selector.startsWith('[data-widget="Card"]')) {
          return Array.from({ length: BUNDLE_SUITEAPP_CARD_SCAN_LIMIT + 1 }, () => card);
        }
        return [];
      },
    } as unknown as ParentNode;

    const report = buildBundleSuiteAppInventoryReport(
      root,
      'https://td3050000.app.netsuite.com/suiteapp/ui/marketplace.nl',
    );

    expect(report.capturedActionCount).toBe(BUNDLE_SUITEAPP_ACTION_LIMIT);
    expect(report.totalRelevantActionCount).toBe(BUNDLE_SUITEAPP_ACTION_LIMIT + 1);
    expect(report.capturedCardCount).toBe(1);
    expect(report.truncated).toBe(true);
  });

  it('reports value truncation instead of silently claiming completeness', () => {
    const longVersion = `v${'1'.repeat(2_100)}`;
    document.body.innerHTML = `
      <h1>SuiteApp Marketplace</h1>
      <article data-widget="Card" data-version="${longVersion}"><h2>Bounded SuiteApp</h2></article>
    `;

    const report = buildBundleSuiteAppInventoryReport(
      document,
      'https://td3050000.app.netsuite.com/suiteapp/ui/marketplace.nl',
    );

    expect(report.cards[0].version).toHaveLength(report.valueLengthLimit);
    expect(report.truncated).toBe(true);
  });

  it('bounds inventory rows and exports deterministic CSV', () => {
    const heading = document.createElement('th');
    heading.textContent = 'Bundle';
    const headingRow = document.createElement('tr');
    headingRow.append(heading);
    const cell = document.createElement('td');
    cell.textContent = 'ACS Tools';
    const dataRow = document.createElement('tr');
    dataRow.append(cell);
    const table = document.createElement('table');
    table.setAttribute('aria-label', 'Installed Bundles');
    table.querySelectorAll = ((selector: string) => {
      if (selector === 'thead th, tr:first-child th') return [heading];
      if (selector === 'tr') return [headingRow, ...Array.from({ length: BUNDLE_SUITEAPP_ROW_LIMIT + 1 }, () => dataRow)];
      return [];
    }) as unknown as typeof table.querySelectorAll;
    const root = {
      ownerDocument: document,
      querySelector: () => null,
      querySelectorAll: (selector: string) => selector === 'table' ? [table] : [],
    } as unknown as ParentNode;

    const report = buildBundleSuiteAppInventoryReport(
      root,
      'https://td3050000.app.netsuite.com/app/bundler/installedbundles.nl',
    );
    const csv = serializeBundleSuiteAppInventoryCsv(report);

    expect(report.capturedRowCount).toBe(BUNDLE_SUITEAPP_ROW_LIMIT);
    expect(report.totalRelevantRowCount).toBe(BUNDLE_SUITEAPP_ROW_LIMIT + 1);
    expect(report.truncated).toBe(true);
    expect(csv).toContain('source,section,row,id,name,publisher,version,status,label,value,cellsJson');
    expect(csv).toContain('table,Installed Bundles,1');
    expect(csv).toContain('ACS Tools');
  });

  it('collects visible File Cabinet file, folder, and media links', () => {
    document.body.innerHTML = `
      <a href="/app/common/media/mediaitem.nl?id=9418">script.js</a>
      <a href="/app/common/media/folder.nl?id=10">SuiteScripts</a>
      <a href="/core/media/media.nl?id=5&c=TD3050000">Download</a>
    `;

    const links = collectFileCabinetLinks(document, 'https://td3050000.app.netsuite.com/app/common/media/folder.nl?id=10');

    expect(links.map((link) => link.kind)).toEqual(['file', 'folder', 'media']);
    expect(links.map((link) => link.id)).toEqual(['9418', '10', '5']);
  });

  it('keeps the admin/export batch non-write and default-disabled', () => {
    const manifests = [
      rolePermissionExporterManifest,
      workflowDocumentationGeneratorManifest,
      scriptDeploymentSummaryManifest,
      bundleSuiteAppInventoryManifest,
      fileCabinetNavigatorManifest,
    ];

    expect(manifests.map((manifest) => manifest.defaultEnabled)).toEqual([false, false, false, false, false]);
    expect(manifests.map((manifest) => manifest.riskLevel)).toEqual(['export', 'export', 'export', 'export', 'export']);
    expect(bundleSuiteAppInventoryManifest.version).toBe('0.2.0');
  });
});

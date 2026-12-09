// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import {
  ROLE_PERMISSION_ROW_LIMIT,
  ROLE_PERMISSION_TABLE_LIMIT,
  buildRolePermissionReport,
  renderRolePermissionExporterPanel,
  serializeRolePermissionCsv,
  serializeRolePermissionMarkdown,
} from '../src/modules/role-permission-exporter/module.entry';
import { rolePermissionExporterManifest } from '../src/modules/role-permission-exporter/module.manifest';

const ROLE_URL = 'https://td3050000.app.netsuite.com/app/setup/role.nl?id=3&_csrf=secret&h=secret';

function loadRolePage(): void {
  document.documentElement.innerHTML = `
    <head><title>Role</title></head>
    <body>
      <h1>Role</h1>
      <div class="uir-field-wrapper" data-nsps-label="Name">
        <span id="name_fs_lbl">Name</span><span id="name">Demo administrator</span>
      </div>
      <div class="uir-field-wrapper" data-nsps-label="Center Type">
        <span id="centertype_fs_lbl">Center Type</span><span id="centertype">Classic Center</span>
      </div>
      <div class="uir-field-wrapper" data-nsps-label="Access Token">
        <span id="accesstoken_fs_lbl">Access Token</span><span id="accesstoken">must-not-export</span>
      </div>
      <table id="transactions_splits">
        <caption>Transactions permissions</caption>
        <thead><tr><th>Permission</th><th>Level</th><th>Restriction</th></tr></thead>
        <tbody>
          <tr><td>Sales Order</td><td>View</td><td>Subsidiary</td></tr>
          <tr><td>Accounting, Lists</td><td>Full</td><td>None</td></tr>
        </tbody>
      </table>
      <table id="setup_splits">
        <caption>Setup</caption>
        <thead><tr><th>Permission</th><th>Access</th></tr></thead>
        <tbody><tr><td>Manage Accounting Periods</td><td>View</td></tr></tbody>
      </table>
      <table id="recent_activity">
        <thead><tr><th>Date</th><th>Event</th></tr></thead>
        <tbody><tr><td>Today</td><td>Access granted</td></tr></tbody>
      </table>
    </body>
  `;
}

describe('role permission exporter', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
    window.history.replaceState({}, '', '/');
  });

  it('captures visible role metadata and normalized permission rows in three formats', () => {
    loadRolePage();
    const report = buildRolePermissionReport(document, ROLE_URL);

    expect(report.isLikelyRolePage).toBe(true);
    expect(report.url).toBe('https://td3050000.app.netsuite.com/app/setup/role.nl?id=3');
    expect(report.metadataFields).toEqual([
      { id: 'centertype', label: 'Center Type', value: 'Classic Center' },
      { id: 'name', label: 'Name', value: 'Demo administrator' },
    ]);
    expect(report.tables.map((table) => table.caption)).toEqual(['Transactions permissions', 'Setup']);
    expect(report.capturedRowCount).toBe(3);
    expect(report.totalVisibleRowCount).toBe(3);
    expect(report.tableLimit).toBe(50);
    expect(report.rowLimit).toBe(5000);
    expect(report.truncated).toBe(false);
    expect(report.entries[0]).toMatchObject({
      level: 'View',
      permission: 'Sales Order',
      row: 1,
      section: 'Transactions permissions',
    });
    expect(report.levelCounts).toEqual([
      { count: 2, level: 'View' },
      { count: 1, level: 'Full' },
    ]);

    const markdown = serializeRolePermissionMarkdown(report);
    expect(markdown).toContain('Captured rows: 3/3');
    expect(markdown).toContain('| Name | `name` | Demo administrator |');
    expect(markdown).toContain('| View | 2 |');
    expect(markdown).not.toContain('must-not-export');
    expect(markdown).not.toContain('_csrf');

    const csv = serializeRolePermissionCsv(report);
    expect(csv.split('\n')[0]).toBe('section,row,permission,level,Restriction');
    expect(csv).toContain('Transactions permissions,2,"Accounting, Lists",Full,None');
    expect(JSON.stringify(report)).not.toContain('must-not-export');
  });

  it('refuses generic permission-like tables outside a role page', () => {
    document.body.innerHTML = `
      <h1>Employee</h1>
      <table><thead><tr><th>Access</th><th>Level</th></tr></thead><tbody><tr><td>Portal</td><td>View</td></tr></tbody></table>
    `;

    const report = buildRolePermissionReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/entity/employee.nl?id=4',
    );

    expect(report.isLikelyRolePage).toBe(false);
    expect(report.tables).toHaveLength(0);
    expect(report.entries).toHaveLength(0);
  });

  it('bounds visible tables explicitly without mutating the DOM', () => {
    document.body.innerHTML = [
      '<h1>Role</h1>',
      ...Array.from({ length: ROLE_PERMISSION_TABLE_LIMIT + 1 }, (_, index) => `
        <table><caption>Permissions ${index + 1}</caption><thead><tr><th>Permission</th><th>Level</th></tr></thead>
        <tbody><tr><td>Permission ${index + 1}</td><td>View</td></tr></tbody></table>
      `),
    ].join('');

    const report = buildRolePermissionReport(document, ROLE_URL);

    expect(report.tables).toHaveLength(ROLE_PERMISSION_TABLE_LIMIT);
    expect(report.capturedRowCount).toBe(ROLE_PERMISSION_TABLE_LIMIT);
    expect(report.totalVisibleRowCount).toBe(ROLE_PERMISSION_TABLE_LIMIT + 1);
    expect(report.truncated).toBe(true);
    expect(ROLE_PERMISSION_ROW_LIMIT).toBe(5000);
    expect(document.querySelectorAll('table')).toHaveLength(ROLE_PERMISSION_TABLE_LIMIT + 1);
  });

  it('renders explicit page guidance or the complete export toolbar', () => {
    document.body.innerHTML = '<h1>Employee</h1>';
    window.history.replaceState({}, '', '/app/common/entity/employee.nl?id=4');
    const container = document.createElement('section');
    renderRolePermissionExporterPanel(container);
    expect(container.textContent).toContain('Role page: Not detected');
    expect(container.querySelectorAll('button')).toHaveLength(0);

    loadRolePage();
    window.history.replaceState({}, '', '/app/setup/role.nl?id=3');
    renderRolePermissionExporterPanel(container);
    expect(container.textContent).toContain('Captured permission rows: 3/3');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy Markdown',
      'Copy JSON',
      'Copy CSV',
    ]);
  });

  it('keeps the module export-only, default-off, and versioned independently', () => {
    expect(rolePermissionExporterManifest.version).toBe('0.2.0');
    expect(rolePermissionExporterManifest.defaultEnabled).toBe(false);
    expect(rolePermissionExporterManifest.riskLevel).toBe('export');
    expect(rolePermissionExporterManifest.netSuiteApis).toEqual(['dom', 'url']);
  });
});

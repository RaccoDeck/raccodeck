// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import {
  buildScriptDeploymentSummaryReport,
  detectScriptDeploymentPageKind,
  renderScriptDeploymentSummaryPanel,
  SCRIPT_DEPLOYMENT_FIELD_LIMIT,
  SCRIPT_DEPLOYMENT_TABLE_LIMIT,
  serializeScriptDeploymentSummaryCsv,
  serializeScriptDeploymentSummaryMarkdown,
} from '../src/modules/script-deployment-summary/module.entry';
import { scriptDeploymentSummaryManifest } from '../src/modules/script-deployment-summary/module.manifest';

const SCRIPT_URL =
  'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=42&_csrf=secret&oauth_token=hidden';

function loadScriptPage(): void {
  document.documentElement.innerHTML = `
    <head><title>Script</title></head>
    <body>
      <h1>Script</h1>
      <div class="uir-field-wrapper">
        <span id="scriptid_fs_lbl">Script ID</span><span id="scriptid">customscript_demo</span>
      </div>
      <div class="uir-field-wrapper">
        <span id="scripthelp_fs_lbl">Script help URL</span>
        <span id="scripthelp">https://td3050000.app.netsuite.com/app/help.nl?id=9&amp;_csrf=hidden</span>
      </div>
      <div class="uir-field-wrapper">
        <span id="scripttoken_fs_lbl">Script token</span><span id="scripttoken">must-not-export</span>
      </div>
      <input id="hiddenstatus" type="hidden" value="must-not-export-hidden">
      <label for="hiddenstatus">Deployment Status</label>
      <table>
        <caption>Deployments</caption>
        <thead><tr><th>Deployment ID</th><th>Title</th><th>Status</th><th>Log Level</th><th>Secret Token</th></tr></thead>
        <tbody>
          <tr><td>customdeploy_demo_1</td><td>Demo | one</td><td>Released</td><td>Audit</td><td>hidden-one</td></tr>
          <tr><td>customdeploy_demo_2</td><td>Demo two</td><td>Released</td><td>Debug</td><td>hidden-two</td></tr>
          <tr><td>customdeploy_demo_3</td><td>Demo three</td><td>Testing</td><td>Error</td><td>hidden-three</td></tr>
        </tbody>
      </table>
      <table>
        <caption>Other records</caption>
        <thead><tr><th>Name</th><th>Value</th></tr></thead>
        <tbody><tr><td>Deployment mentioned only in a row</td><td>Ignore me</td></tr></tbody>
      </table>
    </body>
  `;
}

describe('script deployment summary', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('detects only supported NetSuite script and deployment paths', () => {
    expect(detectScriptDeploymentPageKind(SCRIPT_URL)).toBe('script');
    expect(detectScriptDeploymentPageKind(
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=7',
    )).toBe('deployment');
    expect(detectScriptDeploymentPageKind(
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=7',
    )).toBe('deployment');
    expect(detectScriptDeploymentPageKind(
      'https://td3050000.app.netsuite.com/app/setup/role.nl?id=3',
    )).toBe('unsupported');
    expect(detectScriptDeploymentPageKind(
      'https://example.com/app/common/scripting/script.nl?id=3',
    )).toBe('unsupported');
  });

  it('builds a bounded JSON-safe report from structural visible evidence', () => {
    loadScriptPage();
    const report = buildScriptDeploymentSummaryReport(document, SCRIPT_URL);

    expect(report.isLikelyScriptDeploymentPage).toBe(true);
    expect(report.pageKind).toBe('script');
    expect(report.url).toBe('https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=42');
    expect(report.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'scripthelp', label: 'Script help URL' }),
      expect.objectContaining({ id: 'scriptid', label: 'Script ID', value: 'customscript_demo' }),
    ]));
    expect(report.tables).toHaveLength(1);
    expect(report.tables[0].headers).toEqual(['Deployment ID', 'Title', 'Status', 'Log Level']);
    expect(report.entries).toHaveLength(3);
    expect(report.entries[0]).toMatchObject({
      deploymentId: 'customdeploy_demo_1',
      logLevel: 'Audit',
      status: 'Released',
      title: 'Demo | one',
    });
    expect(report.statusCounts).toEqual([
      { count: 2, status: 'Released' },
      { count: 1, status: 'Testing' },
    ]);

    const json = JSON.stringify(report);
    expect(json).not.toContain('must-not-export');
    expect(json).not.toContain('hidden-one');
    expect(json).not.toContain('_csrf');
    expect(json).not.toContain('oauth_token');
    expect(json).not.toContain('labelElement');
  });

  it('exports deterministic Markdown and CSV without invoking another module', () => {
    loadScriptPage();
    const report = buildScriptDeploymentSummaryReport(document, SCRIPT_URL);
    const markdown = serializeScriptDeploymentSummaryMarkdown(report);
    const csv = serializeScriptDeploymentSummaryCsv(report);

    expect(markdown).toContain('## Visible status summary');
    expect(markdown).toContain('| Released | 2 |');
    expect(markdown).toContain('Demo \\| one');
    expect(csv).toContain('section,row,Deployment ID,Title,Status,Log Level');
    expect(csv).toContain('Deployments,1,customdeploy_demo_1,Demo | one,Released,Audit');
  });

  it('rejects unsupported pages and renders no export actions', () => {
    document.body.innerHTML = `
      <h1>Role</h1>
      <table><thead><tr><th>Deployment</th><th>Status</th></tr></thead><tbody><tr><td>Demo</td><td>Released</td></tr></tbody></table>
    `;
    const report = buildScriptDeploymentSummaryReport(
      document,
      'https://td3050000.app.netsuite.com/app/setup/role.nl?id=3',
    );
    expect(report.isLikelyScriptDeploymentPage).toBe(false);
    expect(report.fields).toHaveLength(0);
    expect(report.tables).toHaveLength(0);
    expect(report.entries).toHaveLength(0);

    const container = document.createElement('section');
    renderScriptDeploymentSummaryPanel(container);
    expect(container.textContent).toContain('Script/deployment page: Not detected');
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('reports explicit truncation at field and table limits', () => {
    document.body.innerHTML = [
      ...Array.from({ length: SCRIPT_DEPLOYMENT_FIELD_LIMIT + 1 }, (_, index) => `
        <div class="uir-field-wrapper">
          <span id="scriptfield${index}_fs_lbl">Script field ${index}</span>
          <span id="scriptfield${index}">value-${index}</span>
        </div>
      `),
      ...Array.from({ length: SCRIPT_DEPLOYMENT_TABLE_LIMIT + 1 }, (_, index) => `
        <table aria-label="Deployment table ${index}">
          <thead><tr><th>Deployment ID</th><th>Status</th></tr></thead>
          <tbody><tr><td>customdeploy_${index}</td><td>Released</td></tr></tbody>
        </table>
      `),
    ].join('');

    const report = buildScriptDeploymentSummaryReport(document, SCRIPT_URL);
    expect(report.fields).toHaveLength(SCRIPT_DEPLOYMENT_FIELD_LIMIT);
    expect(report.tables).toHaveLength(SCRIPT_DEPLOYMENT_TABLE_LIMIT);
    expect(report.totalRelevantFieldCount).toBe(SCRIPT_DEPLOYMENT_FIELD_LIMIT + 1);
    expect(report.totalRelevantTableCount).toBe(SCRIPT_DEPLOYMENT_TABLE_LIMIT + 1);
    expect(report.truncated).toBe(true);
  });

  it('keeps the feature export-only, default-off, and versioned', () => {
    expect(scriptDeploymentSummaryManifest.version).toBe('0.2.0');
    expect(scriptDeploymentSummaryManifest.riskLevel).toBe('export');
    expect(scriptDeploymentSummaryManifest.defaultEnabled).toBe(false);
    expect(scriptDeploymentSummaryManifest.netSuiteApis).toEqual(['dom', 'url']);
  });
});

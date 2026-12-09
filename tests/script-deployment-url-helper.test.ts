// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildScriptDeploymentUrlReport,
  detectScriptDeploymentUrlPageKind,
  renderScriptDeploymentUrlHelperPanel,
  SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT,
  SCRIPT_DEPLOYMENT_URL_NODE_SCAN_LIMIT,
  serializeScriptDeploymentUrlsMarkdown,
} from '../src/modules/script-deployment-url-helper/module.entry';
import { scriptDeploymentUrlHelperManifest } from '../src/modules/script-deployment-url-helper/module.manifest';

describe('script deployment URL helper', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('collects visible hosting URLs and generates Suitelet/RESTlet candidates', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper"><span id="scriptid_fs_lbl">Script ID</span><span id="scriptid_fs">customscript_demo_suitelet</span></div>
      <div class="uir-field-wrapper"><span id="deployid_fs_lbl">Deployment ID</span><span id="deployid_fs">customdeploy_demo_suitelet</span></div>
      <a href="/app/site/hosting/scriptlet.nl?script=customscript_demo_suitelet&deploy=customdeploy_demo_suitelet&_csrf=secret">External URL</a>
      <span>https://td3050000.app.netsuite.com/app/site/hosting/restlet.nl?script=customscript_demo_restlet&deploy=customdeploy_demo_restlet&OAuth_Token=secret</span>
    `;

    const report = buildScriptDeploymentUrlReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=22',
    );

    expect(report.scriptId).toBe('customscript_demo_suitelet');
    expect(report.deployId).toBe('customdeploy_demo_suitelet');
    expect(report.existingUrls.map((candidate) => candidate.kind)).toEqual(['suitelet', 'restlet']);
    expect(JSON.stringify(report.existingUrls)).not.toMatch(/csrf|oauth|secret/i);
    expect(report.generatedUrls.map((candidate) => candidate.url)).toEqual([
      'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=customscript_demo_suitelet&deploy=customdeploy_demo_suitelet',
      'https://td3050000.app.netsuite.com/app/site/hosting/restlet.nl?script=customscript_demo_suitelet&deploy=customdeploy_demo_suitelet',
    ]);
  });

  it('uses URL params as a fallback for generated URLs', () => {
    document.body.innerHTML = '';

    const report = buildScriptDeploymentUrlReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?script=123&deploy=1',
    );

    expect(report.scriptId).toBe('123');
    expect(report.deployId).toBe('1');
    expect(report.generatedUrls).toHaveLength(2);
  });

  it('rejects cross-origin, malformed, hidden, and unsupported URL evidence', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper"><span id="scriptid_fs_lbl">Script ID</span><span id="scriptid_fs">not a valid id</span></div>
      <div class="uir-field-wrapper"><span id="deployid_fs_lbl">Deployment ID</span><span id="deployid_fs">customdeploy_valid</span></div>
      <a href="https://outside.example/app/site/hosting/scriptlet.nl?script=1&deploy=1">Outside</a>
      <a href="/app/site/hosting/scriptlet.nl.evil?script=1&deploy=1">Lookalike</a>
      <input type="hidden" value="/app/site/hosting/restlet.nl?script=1&deploy=1">
    `;
    const report = buildScriptDeploymentUrlReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=22&_csrf=hidden#private',
    );

    expect(report.isLikelyScriptDeploymentPage).toBe(true);
    expect(report.scriptId).toBeUndefined();
    expect(report.deployId).toBe('customdeploy_valid');
    expect(report.existingUrls).toHaveLength(0);
    expect(report.generatedUrls).toHaveLength(0);
    expect(report.rejectedUrlCount).toBe(2);
    expect(report.url).toBe('https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=22');
    expect(report.warnings.join(' ')).toContain('valid visible script ID');
    expect(report.warnings.join(' ')).toContain('2 cross-origin or invalid');
  });

  it('recognizes only supported HTTPS NetSuite admin paths', () => {
    expect(detectScriptDeploymentUrlPageKind(
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1',
    )).toBe('script');
    expect(detectScriptDeploymentUrlPageKind(
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=1',
    )).toBe('deployment');
    expect(detectScriptDeploymentUrlPageKind(
      'https://outside.example/app/common/scripting/script.nl?id=1',
    )).toBe('unsupported');
    expect(detectScriptDeploymentUrlPageKind(
      'http://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1',
    )).toBe('unsupported');
    expect(detectScriptDeploymentUrlPageKind(
      'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=1&deploy=1',
    )).toBe('unsupported');
  });

  it('renders copy actions without executing URLs', () => {
    vi.stubGlobal('location', {
      href: 'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?script=123&deploy=1',
      origin: 'https://td3050000.app.netsuite.com',
    });
    const openSpy = vi.spyOn(window, 'open');
    const container = document.createElement('section');

    renderScriptDeploymentUrlHelperPanel(container);

    expect(container.textContent).toContain('No Suitelet, RESTlet, or deployment URL is executed automatically.');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toContain('Copy all URLs');
    expect(container.textContent).toContain('Generated Suitelet URL');
    expect(container.textContent).toContain('Generated copy-only candidates');
    expect(container.querySelectorAll('a')).toHaveLength(0);
    expect(container.querySelectorAll('code')).toHaveLength(2);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('renders unsupported pages without export actions', () => {
    vi.stubGlobal('location', {
      href: 'https://td3050000.app.netsuite.com/app/setup/role.nl?id=3',
      origin: 'https://td3050000.app.netsuite.com',
    });
    const container = document.createElement('section');
    renderScriptDeploymentUrlHelperPanel(container);

    expect(container.textContent).toContain('Script/deployment page: Not detected');
    expect(container.querySelectorAll('button')).toHaveLength(0);
    expect(container.querySelectorAll('a')).toHaveLength(0);
  });

  it('exports deterministic Markdown and reports discovery bounds', () => {
    document.body.innerHTML = Array.from(
      { length: SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT + 1 },
      (_, index) => `<a href="/app/site/hosting/scriptlet.nl?script=1&deploy=1&candidate=${index}">Candidate ${index}</a>`,
    ).join('');
    const report = buildScriptDeploymentUrlReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?script=1&deploy=1',
    );
    const markdown = serializeScriptDeploymentUrlsMarkdown(report);

    expect(report.existingUrls).toHaveLength(SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT);
    expect(report.detectedUrlCount).toBe(SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT + 1);
    expect(report.truncated).toBe(true);
    expect(report.candidateLimit).toBe(SCRIPT_DEPLOYMENT_URL_CANDIDATE_LIMIT);
    expect(report.nodeScanLimit).toBe(SCRIPT_DEPLOYMENT_URL_NODE_SCAN_LIMIT);
    expect(markdown).toContain('## Existing visible hosting URLs');
    expect(markdown).toContain('## Generated copy-only candidates');
    expect(markdown).toContain('Truncated: yes');
  });

  it('stays default-off and export-scoped', () => {
    expect(scriptDeploymentUrlHelperManifest.defaultEnabled).toBe(false);
    expect(scriptDeploymentUrlHelperManifest.version).toBe('0.2.0');
    expect(scriptDeploymentUrlHelperManifest.riskLevel).toBe('export');
    expect(scriptDeploymentUrlHelperManifest.netSuiteApis).toEqual(['dom', 'url']);
  });
});

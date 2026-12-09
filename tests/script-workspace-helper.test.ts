// @vitest-environment happy-dom

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  normalizeScriptId,
  normalizeDeployId,
  inferScriptMetadata,
  generateSdfManifestXml,
  generateSdfDeployXml,
  generateSdfObjectXml,
  buildSdfProjectScaffold,
  createSdfZipArchive,
} from '../src/modules/script-workspace-helper/sdf-scaffold';
import { renderScriptWorkspaceHelperPanel } from '../src/modules/script-workspace-helper/module.entry';
import type { ScriptWorkspaceContext } from '../src/core/netsuite/script-workspace';

const mockContext: ScriptWorkspaceContext = {
  pageKind: 'suitelet',
  safeCurrentUrl: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=101',
  url: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=101',
  scriptId: 'customscript_invoice_approver',
  deployId: 'customdeploy_inv_app_prod',
  fileId: '4502',
  visibleFields: {
    name: 'Invoice Approver Suitelet',
    scripttype: 'Suitelet',
    scriptfile: '/SuiteScripts/invoice_approver.js',
  },
  sources: [
    {
      id: 'src-1',
      label: 'invoice_approver.js',
      size: 1500,
      modules: ['N/record', 'N/ui/serverWidget'],
      entryPoints: ['onRequest'],
      apiVersions: ['2.1'],
      fieldIds: ['custpage_approve'],
      recordTypes: ['invoice'],
      moduleSummary: {
        entryPoints: ['onRequest'],
        nativeModules: ['N/record'],
        relativeModules: [],
        suiteScriptsModules: [],
        totalDependencies: 1,
      },
    },
  ],
  visibleLinks: [],
  visibleOrCopyOnlyHostingUrls: [],
};

describe('script-workspace-helper SDF scaffold generator', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('normalizes script and deployment IDs with standard NetSuite prefixes', () => {
    expect(normalizeScriptId('my_test_script')).toBe('customscript_my_test_script');
    expect(normalizeScriptId('customscript_already_prefixed')).toBe('customscript_already_prefixed');
    expect(normalizeScriptId('')).toBe('customscript_sample_script');
    expect(normalizeScriptId('Script & Symbols')).toBe('customscript_script___symbols');

    expect(normalizeDeployId('1')).toBe('customdeploy_1');
    expect(normalizeDeployId('customdeploy_prod')).toBe('customdeploy_prod');
    expect(normalizeDeployId('')).toBe('customdeploy_1');
  });

  it('infers script metadata accurately from context and entry points', () => {
    const meta = inferScriptMetadata(mockContext);
    expect(meta.scriptId).toBe('customscript_invoice_approver');
    expect(meta.deployId).toBe('customdeploy_inv_app_prod');
    expect(meta.scriptTypeTag).toBe('suitelet');
    expect(meta.scriptTypeLabel).toBe('Suitelet');
    expect(meta.scriptFilename).toBe('invoice_approver.js');
    expect(meta.scriptTitle).toBe('Invoice Approver Suitelet');
  });

  it('infers UserEvent, ClientScript, MapReduce and RESTlet script types', () => {
    const ueContext: ScriptWorkspaceContext = {
      ...mockContext,
      pageKind: 'script-record',
      visibleFields: { scripttype: 'User Event' },
      sources: [{ ...mockContext.sources[0], entryPoints: ['beforeLoad', 'afterSubmit'] }],
    };
    expect(inferScriptMetadata(ueContext).scriptTypeTag).toBe('usereventscript');

    const csContext: ScriptWorkspaceContext = {
      ...mockContext,
      pageKind: 'script-record',
      visibleFields: { scripttype: 'Client' },
      sources: [{ ...mockContext.sources[0], entryPoints: ['pageInit', 'fieldChanged'] }],
    };
    expect(inferScriptMetadata(csContext).scriptTypeTag).toBe('clientscript');

    const mrContext: ScriptWorkspaceContext = {
      ...mockContext,
      pageKind: 'script-record',
      visibleFields: { scripttype: 'Map/Reduce' },
      sources: [{ ...mockContext.sources[0], entryPoints: ['getInputData', 'map'] }],
    };
    expect(inferScriptMetadata(mrContext).scriptTypeTag).toBe('mapreducescript');

    const restContext: ScriptWorkspaceContext = {
      ...mockContext,
      pageKind: 'restlet',
      visibleFields: {},
      sources: [],
    };
    expect(inferScriptMetadata(restContext).scriptTypeTag).toBe('restlet');
  });

  it('builds complete SDF project scaffold with all mandatory files', () => {
    const scaffold = buildSdfProjectScaffold(mockContext);
    expect(scaffold.projectName).toBe('customscript_invoice_approver');
    expect(scaffold.files.length).toBe(9);

    const filePaths = scaffold.files.map((f) => f.path);
    expect(filePaths).toContain('src/manifest.xml');
    expect(filePaths).toContain('src/deploy.xml');
    expect(filePaths).toContain('.gitignore');
    expect(filePaths).toContain('package.json');
    expect(filePaths).toContain('src/Objects/customscript_invoice_approver.xml');
    expect(filePaths).toContain('src/FileCabinet/SuiteScripts/invoice_approver.js');

    const manifest = scaffold.files.find((f) => f.path === 'src/manifest.xml')!;
    expect(manifest.content).toContain('<manifest projecttype="ACCOUNTCUSTOMIZATION">');
    expect(manifest.content).toContain('<projectname>customscript_invoice_approver</projectname>');

    const deploy = scaffold.files.find((f) => f.path === 'src/deploy.xml')!;
    expect(deploy.content).toContain('~/FileCabinet/SuiteScripts/invoice_approver.js');
    expect(deploy.content).toContain('~/Objects/customscript_invoice_approver.xml');

    const objectXml = scaffold.files.find((f) => f.path.startsWith('src/Objects/'))!;
    expect(objectXml.content).toContain('<suitelet scriptid="customscript_invoice_approver">');
    expect(objectXml.content).toContain('<scriptdeployment scriptid="customdeploy_inv_app_prod">');
  });

  it('creates a binary ZIP archive using JSZip', async () => {
    const scaffold = buildSdfProjectScaffold(mockContext);
    const zipBlob = await createSdfZipArchive(scaffold);
    expect(zipBlob).toBeDefined();
    expect(zipBlob.size).toBeGreaterThan(100);
  });

  it('renders SDF scaffold section and interactive controls in helper panel', async () => {
    document.body.innerHTML = `
      <form id="main_form">
        <label for="name">Name</label><label for="scriptid">Script ID</label>
        <label for="deployid">Deployment ID</label><label for="scripttype">Script Type</label>
        <input type="text" id="name" value="Invoice Approver" />
        <input type="text" id="scriptid" value="customscript_invoice_approver" />
        <input type="text" id="deployid" value="customdeploy_inv_app" />
        <input type="text" id="scripttype" value="Suitelet" />
      </form>
    `;

    const container = document.createElement('div');
    await renderScriptWorkspaceHelperPanel(container, {
      url: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=101',
    });

    expect(container.textContent).toContain('SuiteCloud SDF & Git Project Scaffold');
    expect(container.textContent).toContain('Project Tree');

    const downloadBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Download SDF Project'));
    expect(downloadBtn).toBeDefined();

    const copyObjBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Copy Object XML'));
    expect(copyObjBtn).toBeDefined();
  });
});

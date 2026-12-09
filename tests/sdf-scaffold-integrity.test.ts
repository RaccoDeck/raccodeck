// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  buildSdfProjectScaffold, generateSdfManifestXml, generateSdfObjectXml,
  generateSuiteScriptBoilerplate, inferScriptMetadata, normalizeScriptId,
} from '../src/modules/script-workspace-helper/sdf-scaffold';
import type { ScriptWorkspaceContext } from '../src/core/netsuite/script-workspace';
import { renderScriptWorkspaceHelperPanel } from '../src/modules/script-workspace-helper/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
const context: ScriptWorkspaceContext = {
  pageKind: 'script-record', url: 'https://demo.app.netsuite.com/app/common/scripting/script.nl?id=1',
  safeCurrentUrl: 'https://demo.app.netsuite.com/app/common/scripting/script.nl?id=1',
  scriptId: 'customscript_demo', deployId: 'customdeploy_demo', visibleFields: { name: 'A & B <review> "x"', scripttype: 'Suitelet' },
  sources: [], visibleLinks: [], visibleOrCopyOnlyHostingUrls: [],
};
function source(entryPoints: string[]) {
  return { id: 'synthetic', label: 'demo.js', size: 0, entryPoints, modules: [], apiVersions: ['2.1'],
    fieldIds: [], recordTypes: ['customer'], moduleSummary: { entryPoints, nativeModules: [], relativeModules: [], suiteScriptsModules: [], totalDependencies: 0 } };
}
function parse(xml: string) {
  const result = new DOMParser().parseFromString(xml, 'application/xml');
  expect(result.querySelector('parsererror')).toBeNull(); return result;
}
describe('SDF export integrity', () => {
  it('round trips XML values without creating elements from names', () => {
    const manifest = parse(generateSdfManifestXml(context.visibleFields.name));
    expect(manifest.querySelector('projectname')?.textContent).toBe(context.visibleFields.name);
    const object = parse(generateSdfObjectXml(inferScriptMetadata(context)));
    expect(object.querySelector('name')?.textContent).toBe(context.visibleFields.name);
    expect(object.querySelector('review')).toBeNull();
    expect(object.querySelector('notifyowner')?.textContent).toBe('T');
  });
  it.each([
    ['Workflow Action', 'workflowactionscript', 'onAction'], ['Portlet', 'portlet', 'render'],
  ])('preserves declared %s despite a generic execute helper', (scripttype, tag, entryPoint) => {
    const metadata = inferScriptMetadata({ ...context, visibleFields: { scripttype }, sources: [source(['execute'])] });
    expect(metadata.scriptTypeTag).toBe(tag);
    let returned: Record<string, unknown> = {};
    // Only a generated clean-room fixture is evaluated; no page/user source or NetSuite API runs.
    new Function('define', generateSuiteScriptBoilerplate(metadata))((_deps: string[], factory: Function) => { returned = factory({}, {}, {}); });
    expect(Object.keys(returned)).toEqual([entryPoint]); expect(typeof returned[entryPoint]).toBe('function');
    const xml = parse(generateSdfObjectXml(metadata));
    if (tag === 'portlet') expect(xml.querySelector('portlettype')?.textContent).toBe('HTML');
    else expect(xml.querySelector('scriptdeployment')).toBeNull(); // no guessed deployment record type
  });
  it('infers onAction and render only when the observed entry points are unambiguous', () => {
    expect(inferScriptMetadata({ ...context, visibleFields: {}, sources: [source(['onAction'])] }).scriptTypeTag).toBe('workflowactionscript');
    expect(inferScriptMetadata({ ...context, visibleFields: {}, sources: [source(['render'])] }).scriptTypeTag).toBe('portlet');
    expect(() => inferScriptMetadata({ ...context, visibleFields: {}, sources: [source(['onAction', 'onRequest'])] })).toThrow();
    expect(() => inferScriptMetadata({ ...context, visibleFields: {}, sources: [] })).toThrow();
  });
  it.each(['Scheduled', 'Map/Reduce'])('uses NOTSCHEDULED for %s deployments', (scripttype) => {
    const xml = parse(generateSdfObjectXml(inferScriptMetadata({ ...context, visibleFields: { scripttype } })));
    expect(xml.querySelector('scriptdeployment > status')?.textContent).toBe('NOTSCHEDULED');
  });
  it.each(['Client', 'User Event', 'Workflow Action'])('omits an incomplete %s deployment instead of inventing a record type', (scripttype) => {
    const scaffold = buildSdfProjectScaffold({ ...context, visibleFields: { scripttype }, sources: [source([])] });
    const xml = parse(scaffold.files.find((file) => file.path.startsWith('src/Objects/'))!.content);
    expect(xml.querySelector('scriptdeployment')).toBeNull();
    expect(scaffold.warnings).toContain('deployment-record-type-required');
  });
  it('uses a consistent CLI src root and exports no account credentials', () => {
    const scaffold = buildSdfProjectScaffold(context), files = new Map(scaffold.files.map((file) => [file.path, file.content]));
    expect(files.has('src/manifest.xml')).toBe(true); expect(files.has('src/deploy.xml')).toBe(true);
    expect(files.get('suitecloud.config.js')).toContain('defaultProjectFolder');
    expect(files.get('suitecloud.config.js')).toContain('src');
    expect(files.get('src/project.json')).toBe('{}\n');
    const deployment = parse(files.get('src/deploy.xml')!);
    for (const path of deployment.querySelectorAll('path')) expect(files.has(`src/${path.textContent!.replace(/^~\//, '')}`)).toBe(true);
    expect(scaffold.warnings).toContain('not-account-validated');
  });
  it('rejects unknown type tags, invalid paths and overlong IDs without truncation', () => {
    const metadata = inferScriptMetadata(context);
    expect(() => generateSdfObjectXml({ ...metadata, scriptTypeTag: 'suitelet><x' })).toThrow();
    expect(() => generateSuiteScriptBoilerplate({ ...metadata, scriptTypeTag: 'unsupported' })).toThrow();
    expect(() => generateSdfObjectXml({ ...metadata, scriptFilename: '../payload.js' })).toThrow();
    expect(() => normalizeScriptId('customscript_' + 'a'.repeat(40))).toThrow();
    expect(() => buildSdfProjectScaffold({ ...context, sources: [{ ...source([]), label: 'source.ts' }] })).toThrow();
  });
  it('keeps the read-only helper usable when generation cannot verify a script type', async () => {
    document.body.innerHTML = '<input id="name" value="Unknown type"><input id="scriptid" value="customscript_demo">';
    const container = document.createElement('div');
    await expect(renderScriptWorkspaceHelperPanel(container, { url: context.url })).resolves.toBeUndefined();
    expect(container.querySelector('[data-sdf-state="unavailable"][role="status"]')).not.toBeNull();
    expect(container.textContent).toContain('Copy context JSON');
    expect(container.querySelector('[data-sdf-download]')).toBeNull();
    document.body.innerHTML = '';
  });
  it('does not replace a panel after its lifecycle ends during source analysis', async () => {
    const scope = new LifecycleScope(), container = document.createElement('section');
    container.textContent = 'Preserved panel';
    const pending = renderScriptWorkspaceHelperPanel(container, { scope, url: context.url });
    await scope.dispose(); await pending;
    expect(container.textContent).toBe('Preserved panel');
  });
});

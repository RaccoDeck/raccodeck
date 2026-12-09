// Anonymous real-browser source-reader regression. Never navigates to NetSuite.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder, By } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [engine, reportRoot, driverPath] = process.argv.slice(2);
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox <fresh .local report root> [existing Firefox driver]');
assert.ok(reportRoot, 'Fresh report root required');
assert.ok(engine === 'firefox' || !driverPath, 'Driver path is Firefox only');
const directory = resolve(reportRoot, engine);
const within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within), 'Reports stay below .local');
assert.equal(existsSync(directory), false, 'Existing reports preserved');
if (engine === 'firefox') assert.ok(driverPath && existsSync(resolve(driverPath)), 'Existing explicit Firefox driver required, never download');
mkdirSync(directory, { recursive: true });
const toolPaths = ['tools/browser-checkbox-reader-fixture.mjs', 'tools/qualification-fingerprint.mjs'];
const report = {
  engine, environment: 'anonymous-localhost-source-fixture', result: 'running', startedAt: new Date().toISOString(),
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), toolPaths), checks: [], errors: [],
  limitations: [
    'Actual checkbox/table readers, adapter, Form Documentation/Snapshot builders and Markdown serializers; synthetic DOM, not installed extension or authenticated NetSuite.',
    'Synthetic HTTPS NetSuite URL arguments are explicit data for pure builder qualification; browser remains on localhost. No production host guard is replaced.',
    'Rendered evidence is actual serialized report text in a fixture preview, not feature-panel, Workbench, locale, activation, clipboard or authorization qualification.',
    'Workbench launch and browser runtime/storage adapters refuse effects; no page-context API or account request is supplied.',
    'Checkbox checked flag maps to T/F; indeterminate visual semantics, hidden-first control resolution, JET and account-specific wrappers are not qualified.',
  ],
};
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
const sourcePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const contextUrl = 'https://1234567.app.netsuite.com/app/common/search/search.nl?id=796&e=T';
const entry = `
import { collectNetSuiteFields, readElementValue } from ${sourcePath('src/core/netsuite/dom-fields.ts')};
import { buildFormDocumentationReport, serializeFormDocumentationMarkdown } from ${sourcePath('src/modules/form-field-documentation-generator/module.entry.ts')};
import { buildPageSnapshot, serializePageSnapshotToMarkdown } from ${sourcePath('src/modules/page-snapshot-exporter/module.entry.ts')};
import { snapshotDomTable } from ${sourcePath('src/core/netsuite/dom-tables.ts')};
import { isComputedVisibleElement } from ${sourcePath('src/core/dom/visible.ts')};
const visible=element=>isComputedVisibleElement(element,'[id^="nsp-"], [data-nsp-workbench-host]');
const native=[...document.querySelectorAll('#source input')];
let events=0; for(const input of native)for(const name of ['input','change'])input.addEventListener(name,()=>events++);
const frame=document.createElement('iframe'); frame.title='Synthetic cross-realm checkbox'; document.getElementById('frame-slot').append(frame);
frame.contentDocument.body.innerHTML='<span id="frame_flag_fs"><input type="checkbox" checked value="T"></span>';
const frameInput=frame.contentDocument.querySelector('input'); frameInput.checked=false;
frame.contentDocument.head.innerHTML='<style>.child-hidden{display:none}</style>';
frame.contentDocument.body.insertAdjacentHTML('beforeend','<table><tr><td>Frame visible<span class="child-hidden">HIDDEN_FRAME</span><span id="nsp-frame-peer">OWNED_FRAME</span></td><td>Frame second</td></tr></table>');
const tableSource=document.getElementById('table-source'),tableNodes=[...tableSource.querySelectorAll('*')],tableInput=tableSource.querySelector('input');
tableInput.value='Current synthetic property';
let tableEvents=0;for(const name of ['input','change'])tableInput.addEventListener(name,()=>tableEvents++);
const tableWitness=()=>({html:tableSource.outerHTML,same:tableNodes.every(node=>tableSource.contains(node)),value:tableInput.value,events:tableEvents,focus:document.activeElement===tableInput});
const witness=()=>({html:document.getElementById('source').outerHTML,states:native.map(input=>({id:input.id,value:input.value,checked:input.checked,disabled:input.disabled,same:document.getElementById(input.id)===input})),events,frame:{html:frame.contentDocument.body.innerHTML,checked:frameInput.checked,value:frameInput.value,same:frame.contentDocument.querySelector('input')===frameInput}});
window.checkboxFixture={
  witness,
  tableCapture(){
    tableInput.focus();const before=tableWitness(),frameHtml=frame.contentDocument.body.innerHTML;
    const snapshot=buildPageSnapshot(document,${JSON.stringify(contextUrl)},'2026-10-22T00:00:00.000Z');
    const raw=snapshotDomTable(document.getElementById('policy-table'));
    const capped=snapshotDomTable(document.getElementById('policy-table'),0,{maxRows:1,isVisible:visible});
    const child=snapshotDomTable(frame.contentDocument.querySelector('table'),0,{isVisible:visible});
    return {before,after:tableWitness(),tables:snapshot.tables,redacted:snapshot.capture.sensitiveValuesRedacted,markdown:serializePageSnapshotToMarkdown(snapshot),raw,capped,child,frameUnchanged:frame.contentDocument.body.innerHTML===frameHtml};
  },
  capture(){
    const before=witness(),fields=collectNetSuiteFields(document).map(({id,fieldKind,value})=>({id,fieldKind,value}));
    const form=buildFormDocumentationReport(${JSON.stringify(contextUrl)},document,${JSON.stringify(contextUrl)});
    const snapshot=buildPageSnapshot(document,${JSON.stringify(contextUrl)},'2026-10-22T00:00:00.000Z');
    return {before,after:witness(),fields,formAllowed:form.qualification.allowed,form:form.fields.map(({id,valuePreview})=>[id,valuePreview]),snapshotAllowed:snapshot.supportedPage,snapshot:snapshot.fields.map(({id,value})=>[id,value]),formMarkdown:serializeFormDocumentationMarkdown(form),snapshotMarkdown:serializePageSnapshotToMarkdown(snapshot),frameValue:readElementValue(frame.contentDocument.getElementById('frame_flag_fs'))};
  },
  preview(){const value=this.capture();document.getElementById('output').textContent=value.formMarkdown+'\\n\\n'+value.snapshotMarkdown;return value;}
};`;
const bootstrap = `window.fixtureHealth={errors:[],console:[],policy:[],effects:0};window.addEventListener('error',e=>window.fixtureHealth.errors.push(String(e.error||e.message)),true);window.addEventListener('unhandledrejection',e=>window.fixtureHealth.errors.push(String(e.reason)));document.addEventListener('securitypolicyviolation',e=>window.fixtureHealth.policy.push(e.effectiveDirective));for(const level of ['warn','error']){const original=console[level];console[level]=(...args)=>{window.fixtureHealth.console.push(args.map(String).join(' '));original(...args);};}`;
let server, browser, evaluate, click, screenshot, close;
async function check(name, action) {
  try { await action(); assert.deepEqual(await evaluate(() => window.fixtureHealth), { errors: [], console: [], policy: [], effects: 0 }); report.checks.push({ name, result: 'passed' }); }
  catch (error) { report.checks.push({ name, result: 'failed', error: String(error) }); throw error; }
  finally { save(); }
}
const initial = [['checked_flag', 'T'], ['default_flag', 'T'], ['disabled_flag', 'T'], ['nested_flag', 'F'], ['unchecked_flag', 'F']];
function assertCapture(value, expected = initial) {
  assert.deepEqual(value.before, value.after, 'Pure capture preserves nodes, attributes, values, checked flags and input/change event count');
  assert.deepEqual(value.fields, expected.map(([id, state]) => ({ id, fieldKind: 'checkbox', value: state })));
  assert.equal(value.formAllowed, true); assert.equal(value.snapshotAllowed, true);
  assert.deepEqual(value.form, expected); assert.deepEqual(value.snapshot, expected);
  assert.equal(value.frameValue, 'F', 'Current unchecked state wins over initial checked attribute in another realm');
  for (const markdown of [value.formMarkdown, value.snapshotMarkdown]) {
    for (const [id, state] of expected) assert.ok(markdown.split('\n').find(line => line.includes(`| ${id} |`))?.includes(`| ${state} |`), `${id} has truthful serialized state`);
  }
}
try {
  save();
  await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), __RACCODECK_FEATURE_DEFAULTS__: JSON.stringify('off') },
    plugins: [{ name: 'checkbox-source-fixture', enforce: 'pre', resolveId(id) {
      if (id === 'checkbox-source-fixture' || id.replaceAll('\\', '/') === resolve('checkbox-source-fixture').replaceAll('\\', '/')) return '\0checkbox-entry';
      if (id === 'wxt/browser') return '\0checkbox-browser';
      if (id.replaceAll('\\', '/').endsWith('/ui-kit/workbench')) return '\0checkbox-launch';
    }, load(id) {
      if (id === '\0checkbox-entry') return entry;
      if (id === '\0checkbox-browser') return `const refuse=()=>{window.fixtureHealth.effects++;throw Error('Fixture refuses browser effects')};export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},runtime:{sendMessage:refuse},storage:{local:{get:refuse,set:refuse,remove:refuse},onChanged:{addListener:refuse,removeListener:refuse}}};`;
      if (id === '\0checkbox-launch') return `export function openWorkbench(){window.fixtureHealth.effects++;throw Error('Fixture refuses feature launch');}`;
    } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'checkbox-source-fixture', formats: ['iife'], name: 'CheckboxSourceFixture', fileName: () => 'fixture.js' } } });
  const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
  const markup = `<div class="uir-field-wrapper"><label id="checked_flag_fs_lbl" for="checked_flag">Checked</label><input id="checked_flag" type="checkbox" checked value="T"></div>
    <div class="uir-field-wrapper"><label id="unchecked_flag_fs_lbl" for="unchecked_flag">Unchecked</label><input id="unchecked_flag" type="checkbox" value="T"></div>
    <div class="uir-field-wrapper"><label id="default_flag_fs_lbl" for="default_flag">Default HTML value</label><input id="default_flag" type="checkbox" checked></div>
    <div class="uir-field-wrapper"><label id="disabled_flag_fs_lbl" for="disabled_flag">Disabled, still checked</label><input id="disabled_flag" type="checkbox" disabled checked value="F"></div>
    <div class="uir-field-wrapper"><span id="nested_flag_fs_lbl">Nested unchecked</span><span id="nested_flag_fs"><input id="nested_flag_input" type="checkbox" value="T"></span></div>`;
  const tables = `<table id="policy-table"><caption>Visible caption<span hidden>HIDDEN_CAPTION</span><span id="nsp-caption">OWNED_CAPTION</span></caption>
    <thead><tr><th>Public<span class="fixture-hidden">HIDDEN_HEADER</span></th><th hidden>HIDDEN_SLOT</th><th>Authorization</th></tr></thead>
    <tbody><tr hidden><td>HIDDEN_ROW</td><td>Hidden</td><td>Hidden</td></tr>
    <tr><td>Visible<span class="fixture-hidden">HIDDEN_CELL</span><span data-nsp-workbench-host>OWNED_CELL</span><input value="Initial synthetic property"><table><tr><td>NESTED_MARKER</td></tr></table> tail</td><td hidden>HIDDEN_MIDDLE</td><td>SYNTHETIC_REDACT_ME</td></tr></tbody></table>
    <table id="plain-table"><tr hidden><td>HIDDEN_NARROW</td></tr><tr><td>Alpha</td><td>Beta</td><td>Gamma</td></tr></table>
    <table id="header-table"><thead hidden><tr><th>HIDDEN_STRUCTURE</th><th>HIDDEN_OTHER</th></tr></thead><tbody><tr><td>First data</td><td>Kept</td></tr></tbody></table>`;
  const html = `<!doctype html><html><head><title>Checkbox and table source reader fixture</title><style>.nsp-checkbox-fixture{font:14px Arial;margin:24px}.nsp-checkbox-fixture #source{display:flex;gap:20px;flex-wrap:wrap}.nsp-checkbox-fixture #output{white-space:pre-wrap;overflow-wrap:anywhere}.nsp-checkbox-fixture iframe{height:60px;width:240px}.nsp-checkbox-fixture .fixture-hidden{display:none}</style></head><body class="nsp-checkbox-fixture"><h1>Observed reader output — synthetic source fixture</h1><p>No NetSuite session. Actual serialized output, not extension UI.</p><div id="source">${markup}</div><div id="table-source">${tables}</div><div id="frame-slot"></div><pre id="output" data-nsp-injected="checkbox-fixture"></pre><script src="/health.js"></script><script src="/fixture.js"></script></body></html>`;
  server = createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (req.url === '/fixture.js' || req.url === '/health.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(req.url === '/fixture.js' ? bundle : bootstrap); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (req.url !== '/') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'none'; form-action 'none'" }); res.end(html);
  });
  await new Promise((ready, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', ready); });
  report.url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    browser = await chromium.launch({ channel: 'chromium', headless: true }); close = () => browser.close();
    const page = await browser.newPage({ viewport: { width: 1200, height: 950 } }); report.version = browser.version();
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(report.url).origin ? route.continue() : route.abort('blockedbyclient'));
    evaluate = fn => page.evaluate(fn); click = selector => page.locator(selector).click(); screenshot = name => page.screenshot({ path: join(directory, name), caret: 'initial' }); await page.goto(report.url);
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(resolve(driverPath))).build(); close = () => browser.quit();
    report.version = String((await browser.getCapabilities()).get('browserVersion')); await browser.manage().window().setRect({ width: 1200, height: 1050 });
    evaluate = fn => browser.executeScript(fn); click = selector => browser.findElement(By.css(selector)).click(); screenshot = async name => writeFileSync(join(directory, name), await browser.takeScreenshot(), 'base64'); await browser.get(report.url);
  }
  await check('actual collectors and serializers preserve unchecked state without native edits', async () => { const value = await evaluate(() => window.checkboxFixture.capture()); assertCapture(value); assert.equal(value.before.events, 0); report.initial = value; });
  await check('actual user toggle is read freshly, not from initial checked attribute or value', async () => {
    await click('#unchecked_flag'); const value = await evaluate(() => window.checkboxFixture.capture());
    assertCapture(value, [['checked_flag', 'T'], ['default_flag', 'T'], ['disabled_flag', 'T'], ['nested_flag', 'F'], ['unchecked_flag', 'T']]);
    assert.equal(value.before.events, 2);
    await click('#unchecked_flag'); const restored = await evaluate(() => window.checkboxFixture.capture()); assertCapture(restored); assert.equal(restored.before.events, 4);
  });
  await check('serialized report preview retains values and native state through screenshot', async () => {
    const before = await evaluate(() => window.checkboxFixture.preview()); assertCapture(before);
    await screenshot('checkbox-report.png'); const after = await evaluate(() => window.checkboxFixture.capture()); assertCapture(after); assert.deepEqual(after.before, before.before);
    assert.equal(await evaluate(() => location.href), report.url);
  });
  await check('actual Snapshot excludes hidden and owned table text without shifting redaction columns', async () => {
    const value=await evaluate(()=>window.checkboxFixture.tableCapture());
    assert.deepEqual(value.before,value.after);assert.equal(value.before.focus,true);assert.equal(value.before.events,0);assert.equal(value.frameUnchanged,true);
    assert.deepEqual(value.tables,[
      {caption:'Visible caption',headers:['Public','Column 2','Authorization'],rows:[['Visible tail','','[redacted]']],truncated:false},
      {caption:'plain-table',headers:['Column 1','Column 2','Column 3'],rows:[['Alpha','Beta','Gamma']],truncated:false},
      {caption:'header-table',headers:['Column 1','Column 2'],rows:[['First data','Kept']],truncated:false},
    ]);
    assert.equal(value.redacted,1);
    const tableMarkdown=value.markdown.split('## Tables')[1];assert.ok(tableMarkdown);
    for(const marker of ['HIDDEN_','OWNED_','NESTED_MARKER','SYNTHETIC_REDACT_ME'])assert.ok(!tableMarkdown.includes(marker),marker);
    report.tables=value;
  });
  await check('owning-frame CSS, visible-row budget and default raw policy stay distinct', async()=>{
    const value=await evaluate(()=>window.checkboxFixture.tableCapture());
    assert.deepEqual(value.child,{caption:'table-1',headers:['Column 1','Column 2'],rows:[['Frame visible','Frame second']]});
    assert.deepEqual(value.capped.rows,[['Visible tail','','SYNTHETIC_REDACT_ME']]);
    assert.ok(JSON.stringify(value.raw).includes('HIDDEN_ROW'));assert.ok(JSON.stringify(value.raw).includes('OWNED_CELL'));
    assert.deepEqual(value.before,value.after);assert.equal(value.frameUnchanged,true);
    await screenshot('table-report.png');
    const after=await evaluate(()=>window.checkboxFixture.tableCapture());assert.deepEqual(after.before,value.before);
  });
  report.result = 'passed';
} catch (error) { report.result = 'failed'; report.errors.push(String(error?.stack ?? error)); process.exitCode = 1; }
finally {
  try { if (close) { await close(); report.browserClosed = true; } } catch (error) { report.result = 'failed'; report.errors.push(`Browser closure: ${error}`); process.exitCode = 1; }
  try { if (server?.listening) { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); report.serverClosed = !server.listening; } } catch (error) { report.result = 'failed'; report.errors.push(`Server closure: ${error}`); process.exitCode = 1; }
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), toolPaths);
  if (report.sourceFingerprintAfter !== report.sourceFingerprint || report.fixtureFingerprintAfter !== report.fixtureFingerprint) { report.result = 'failed'; report.errors.push('Source/tool changed during qualification'); process.exitCode = 1; }
  report.finishedAt = new Date().toISOString(); save();
}

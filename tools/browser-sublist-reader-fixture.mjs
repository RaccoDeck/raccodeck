// Real sublist readers/builders on an anonymous local fixture, not a NetSuite session.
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
assert.ok(['chrome', 'firefox'].includes(engine) && reportRoot, 'Use chrome|firefox <fresh .local report root> [existing Firefox driver]');
assert.ok(engine === 'firefox' || !driverPath, 'Driver is Firefox only');
if (engine === 'firefox') assert.ok(driverPath && existsSync(resolve(driverPath)), 'Existing explicit Firefox driver required, never download');
const directory = resolve(reportRoot, engine), within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within), 'Reports stay below .local');
assert.equal(existsSync(directory), false, 'Existing reports preserved');
mkdirSync(directory, { recursive: true });
const fixturePath = 'tests/fixtures/netsuite-sublist-technical-rows.html';
const toolPaths = ['tools/browser-sublist-reader-fixture.mjs', 'tools/qualification-fingerprint.mjs', fixturePath];
const report = {
  engine, environment: 'anonymous-localhost-source-readers', result: 'running', startedAt: new Date().toISOString(), checks: [], errors: [],
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), toolPaths),
  limitations: [
    'Actual sublist metadata/value readers, adapter, Form Documentation/Snapshot builders and Markdown serializers on synthetic Classic content inside Next-shaped local host.',
    'Only explicitly marked machine button/add-placeholder rows are excluded. Empty rows, cell buttons/links, nested table exclusion and inline-edited existing rows are positive controls.',
    'Synthetic HTTPS NetSuite URL is explicit builder data only. No host guard replaced; browser stays on anonymous localhost with disposable profile.',
    'Serialized text preview is not feature UI, Workbench, installed extension, native API, account write or authenticated NetSuite evidence. Generic Snapshot.tables is not qualified.',
    'Runtime/storage/Workbench-launch adapters refuse effects. No Copy/Open, clipboard, remote request or successful provider/authorization receiver is supplied.',
  ],
};
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
const path = value => JSON.stringify(resolve(value).replaceAll('\\', '/'));
const entry = `
import {collectNetSuiteSublistMetadata,collectNetSuiteSublistRows,getNetSuiteColumnIdFromHeader} from ${path('src/core/netsuite/dom-fields.ts')};
import {buildFormDocumentationReport,serializeFormDocumentationMarkdown} from ${path('src/modules/form-field-documentation-generator/module.entry.ts')};
import {buildPageSnapshot,serializePageSnapshotToMarkdown} from ${path('src/modules/page-snapshot-exporter/module.entry.ts')};
const url='https://12345.app.netsuite.com/app/common/search/search.nl?id=796&e=T';
const frame=document.getElementById('classicIframe');
function start(){
 const child=frame.contentDocument,table=child.getElementById('returnfields_splits'),input=child.getElementById('fixture_inline_field'),controls=[...child.querySelectorAll('input,button,select')];let events=0;
 for(const control of controls)for(const event of ['input','change'])control.addEventListener(event,()=>events++);
 const witness=()=>({html:table.outerHTML,events,tableSame:child.getElementById('returnfields_splits')===table,inputSame:child.getElementById('fixture_inline_field')===input,value:input.value,focused:child.activeElement===input});
 window.sublistFixture={
  witness,
  nspsCapture(stamp){
   const headers=[...child.querySelectorAll('#returnfields_headerrow>td')];
   headers.forEach((header,index)=>{header.removeAttribute('data-column-id');header.setAttribute('data-nsps-id',(index===0?'column_Field__returnfields_results_tab_':'column_Field__returnfields_results_tab_Summary__returnfields_results_tab_')+stamp);});
   const before=witness(),sublist=collectNetSuiteSublistMetadata(document)[0],form=buildFormDocumentationReport(url,child,url);
   document.getElementById('output').textContent=serializeFormDocumentationMarkdown(form);
   return {before,after:witness(),ids:sublist.columns.map(column=>column.id),technical:headers.map(header=>getNetSuiteColumnIdFromHeader(header)??null),formIds:form.sublists[0].columns.map(column=>column.id)};
  },
  capture(){const before=witness(),sublist=collectNetSuiteSublistMetadata(document)[0],rows=collectNetSuiteSublistRows(sublist),capped=collectNetSuiteSublistRows(sublist,6,1);
   const form=buildFormDocumentationReport(url,child,url),snapshot=buildPageSnapshot(child,url,'2026-10-22T00:00:00.000Z');
   return {before,after:witness(),sublist:{id:sublist.id,rowCount:sublist.rowCount,columnCount:sublist.columnCount,columns:sublist.columns.map(({id,label})=>[id,label]),contentSame:sublist.element.ownerDocument===child},rows,capped,
    formAllowed:form.qualification.allowed,form:form.sublists.map(({id,rowCount,columnCount})=>[id,rowCount,columnCount]),snapshotAllowed:snapshot.supportedPage,snapshot:snapshot.sublists.map(({id,rowCount,columnCount})=>[id,rowCount,columnCount]),
    formMarkdown:serializeFormDocumentationMarkdown(form),snapshotMarkdown:serializePageSnapshotToMarkdown(snapshot)};},
  preview(){const captured=this.capture();document.getElementById('output').textContent=captured.formMarkdown+'\\n\\n'+captured.snapshotMarkdown;return captured;}
 };
}
if(frame.contentDocument?.getElementById('returnfields_splits'))start();else frame.addEventListener('load',start,{once:true});`;
const bootstrap = `window.fixtureHealth={errors:[],console:[],policy:[],effects:0};window.addEventListener('error',e=>window.fixtureHealth.errors.push(String(e.error||e.message)),true);window.addEventListener('unhandledrejection',e=>window.fixtureHealth.errors.push(String(e.reason)));document.addEventListener('securitypolicyviolation',e=>window.fixtureHealth.policy.push(e.effectiveDirective));for(const level of ['warn','error']){const original=console[level];console[level]=(...args)=>{window.fixtureHealth.console.push(args.map(String).join(' '));original(...args);};}`;
let server, browser, evaluate, focus, screenshot, close;
async function check(name, action) {
  try { await action(); assert.deepEqual(await evaluate(() => window.fixtureHealth), { errors: [], console: [], policy: [], effects: 0 }); report.checks.push({ name, result: 'passed' }); }
  catch (error) { report.checks.push({ name, result: 'failed', error: String(error) }); throw error; }
  finally { save(); }
}
const expected = [['Line A', '2'], ['Line B', '3'], ['', ''], ['Details', '4'], ['Edited line', '5'], ['Linked line', '6'], ['BundleNested', '7']];
function assertCapture(value) {
  assert.deepEqual(value.before, value.after, 'Readers preserve exact native DOM, nodes, values, focus and events'); assert.equal(value.before.events, 0);
  assert.deepEqual(value.sublist, { id: 'returnfields', rowCount: 7, columnCount: 2, columns: [['field', 'Field'], ['summarytype', 'Summary']], contentSame: true });
  assert.deepEqual(value.rows.map(row => [row.values.field.value, row.values.summarytype.value]), expected);
  assert.deepEqual(value.rows.map(row => row.line), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(value.capped.map(row => row.values.field.value), ['Line A', 'Line B', '', 'Details', 'Edited line', 'Linked line']);
  assert.equal(value.formAllowed, true); assert.equal(value.snapshotAllowed, true);
  assert.deepEqual(value.form, [['returnfields', 7, 2]]); assert.deepEqual(value.snapshot, [['returnfields', 7, 2]]);
  for (const markdown of [value.formMarkdown, value.snapshotMarkdown]) assert.ok(markdown.split('\n').find(line => line.includes('| returnfields |'))?.includes('| 7 | 2 |'));
}
try {
  save();
  await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), __RACCODECK_FEATURE_DEFAULTS__: JSON.stringify('off') },
    plugins: [{ name: 'sublist-reader-source-fixture', enforce: 'pre', resolveId(id) {
      if (id === 'sublist-reader-source-fixture' || id.replaceAll('\\', '/') === resolve('sublist-reader-source-fixture').replaceAll('\\', '/')) return '\0sublist-entry';
      if (id === 'wxt/browser') return '\0sublist-browser';
      if (id.replaceAll('\\', '/').endsWith('/ui-kit/workbench')) return '\0sublist-launch';
    }, load(id) {
      if (id === '\0sublist-entry') return entry;
      if (id === '\0sublist-browser') return `const refuse=()=>{window.fixtureHealth.effects++;throw Error('Fixture refuses browser effects')};export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},runtime:{sendMessage:refuse},storage:{local:{get:refuse,set:refuse,remove:refuse},onChanged:{addListener:refuse,removeListener:refuse}}};`;
      if (id === '\0sublist-launch') return `export function openWorkbench(){window.fixtureHealth.effects++;throw Error('Fixture refuses launch');}`;
    } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'sublist-reader-source-fixture', formats: ['iife'], name: 'SublistReaderSourceFixture', fileName: () => 'fixture.js' } } });
  const bundle = readFileSync(join(directory, 'bundle/fixture.js')), content = readFileSync(fixturePath);
  const html = `<!doctype html><html><head><title>Sublist reader source fixture</title><style>.nsp-sublist-fixture{font:14px Arial;margin:20px}.nsp-sublist-fixture iframe{height:350px;width:100%;box-sizing:border-box}.nsp-sublist-fixture pre{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body class="nsp-sublist-fixture" data-page-theme="next"><h1>Seven business rows — synthetic source reader fixture</h1><p>Button bar and Add Row are not data. No NetSuite session or installed extension.</p><iframe id="classicIframe" src="/content" title="Synthetic native sublist"></iframe><pre id="output" data-nsp-injected="sublist-preview"></pre><script src="/health.js"></script><script defer src="/fixture.js"></script></body></html>`;
  server = createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (req.url === '/fixture.js' || req.url === '/health.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(req.url === '/fixture.js' ? bundle : bootstrap); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (!['/', '/content'].includes(req.url)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'none'; form-action 'none'" }); res.end(req.url === '/content' ? content : html);
  });
  await new Promise((ready, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', ready); });
  report.url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    browser = await chromium.launch({ channel: 'chromium', headless: true }); close = () => browser.close();
    const page = await browser.newPage({ viewport: { width: 1200, height: 1100 } }); report.version = browser.version();
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(report.url).origin ? route.continue() : route.abort('blockedbyclient'));
    evaluate = fn => page.evaluate(fn); focus = () => page.frameLocator('#classicIframe').locator('#fixture_inline_field').focus();
    screenshot = name => page.screenshot({ path: join(directory, name), caret: 'initial' }); await page.goto(report.url);
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(resolve(driverPath))).build(); close = () => browser.quit();
    report.version = String((await browser.getCapabilities()).get('browserVersion')); await browser.manage().window().setRect({ width: 1200, height: 1200 });
    evaluate = fn => browser.executeScript(fn);
    focus = async () => { await browser.switchTo().frame(await browser.findElement(By.id('classicIframe'))); await browser.findElement(By.id('fixture_inline_field')).click(); await browser.switchTo().defaultContent(); };
    screenshot = async name => writeFileSync(join(directory, name), await browser.takeScreenshot(), 'base64'); await browser.get(report.url);
  }
  const deadline = Date.now() + 12000;
  while (!await evaluate(() => !!window.sublistFixture) && Date.now() < deadline) await new Promise(done => setTimeout(done, 40));
  await check('actual metadata, values and two serializers agree on seven business rows', async () => { const value = await evaluate(() => window.sublistFixture.capture()); assertCapture(value); report.initial = value; });
  await check('focusing the existing inline editor does not turn its business row into a technical row', async () => { await focus(); const value = await evaluate(() => window.sublistFixture.capture()); assertCapture(value); assert.equal(value.before.focused, true); });
  await check('actual serialized preview and screenshot preserve exact focused native content', async () => {
    const value = await evaluate(() => window.sublistFixture.preview()); assertCapture(value); await screenshot('sublist-report.png');
    const after = await evaluate(() => window.sublistFixture.capture()); assertCapture(after); assert.deepEqual(after.before, value.before);
    assert.equal(await evaluate(() => location.href), report.url); assert.equal(await evaluate(() => document.title), 'Sublist reader source fixture');
  });
  await check('volatile NSPS identities stay out of technical anchors and produce stable metadata keys', async () => {
    const values=await evaluate(()=>['1792784303513','1792789999999'].map(stamp=>window.sublistFixture.nspsCapture(stamp)));
    for(const value of values) {
      assert.deepEqual(value.ids,['field_1','summary_2']);
      assert.deepEqual(value.formIds,['field_1','summary_2']);
      assert.deepEqual(value.technical,[null,null]);
      assert.deepEqual(value.before,value.after);
      assert.equal(value.before.events,0);
    }
    await screenshot('sublist-nsps-identity.png');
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

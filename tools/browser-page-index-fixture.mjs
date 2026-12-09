// Anonymous source-panel qualification, never connects to an authenticated browser.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder, By, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [engine, reportRoot, driverPath] = process.argv.slice(2);
assert.ok(['chrome', 'firefox'].includes(engine) && reportRoot, 'Use chrome|firefox <fresh .local report root> [existing Firefox driver]');
assert.ok(engine === 'firefox' || !driverPath, 'Driver is Firefox only');
if (engine === 'firefox') assert.ok(driverPath && existsSync(resolve(driverPath)), 'Existing explicit Firefox driver required; never download');
const directory = resolve(reportRoot, engine), within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within), 'Reports stay below .local');
assert.equal(existsSync(directory), false, 'Preserve old evidence; use a fresh report root');
mkdirSync(directory, { recursive: true });
const toolPaths = ['tools/browser-page-index-fixture.mjs', 'tools/qualification-fingerprint.mjs'];
const report = {
  engine, result: 'running', startedAt: new Date().toISOString(), checks: [], errors: [], screenshots: [], interactions: [],
  environment: 'anonymous-localhost-source-panel', sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), toolPaths),
  limitations: [
    'Real Page Local Index collector and renderer, adapter, computed visibility, table/status primitives and ENFR catalogues; synthetic Classic-in-Next content only.',
    'Direct panel render in a fixture ShadowRoot with neutral fixture layout; not Workbench layout, launch authorization, module activation or installed extension evidence.',
    'Context HTTPS URL is explicit data; browser stays on localhost. No production host guard replaced, no account request, native API, Copy or Open.',
    'Runtime/storage/Workbench-launch adapters refuse effects. No successful provider, authorization or execution receiver is invented.',
    'Viewport widths 1200/700, not phone/JET/occlusion/composed-tree/locale-subscription qualification. Firefox uses existing driver and fresh anonymous profile.',
  ],
};
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
const path = value => JSON.stringify(resolve(value).replaceAll('\\', '/'));
const entry = `
import {collectPageLocalIndex,renderPageLocalIndexPanel} from ${path('src/modules/page-local-index/module.entry.ts')};
import {resolveNetSuiteUiAdapter} from ${path('src/core/netsuite/ui-adapter.ts')};
import {setTestLocale,disposeLocaleRuntime} from ${path('src/ui/i18n.ts')};
const url='https://12345.app.netsuite.com/app/common/search/search.nl?id=796&e=T';
const child=document.getElementById('classicIframe').contentDocument;
const native=[...child.querySelectorAll('input')];let events=0;
for(const input of native)for(const name of ['input','change'])input.addEventListener(name,()=>events++);
const host=document.getElementById('nsp-index-fixture-panel'),shadow=host.attachShadow({mode:'open'});
const style=document.createElement('style');style.textContent=':host{display:block;font:14px Arial;color:#182b44;background:#fff;border:1px solid #cad4df;padding:16px;box-sizing:border-box}:host .toolbar{display:flex;flex-wrap:wrap;gap:8px}:host input{max-width:100%;box-sizing:border-box;padding:8px}:host table{width:100%;border-collapse:collapse}:host th,:host td{padding:8px;text-align:left;border-bottom:1px solid #dde4ed}:host .muted{color:#455b72}';
const panel=document.createElement('section');shadow.append(style,panel);
window.indexFixture={
  native(){return {html:child.body.innerHTML,events,inputs:native.map(input=>({same:child.getElementById(input.id)===input,id:input.id,value:input.value,checked:input.checked,disabled:input.disabled,readOnly:input.readOnly}))};},
  mount(locale){setTestLocale(locale);renderPageLocalIndexPanel(panel,{url,uiAdapter:resolveNetSuiteUiAdapter(document)});},
  capture(){const status=panel.querySelector('[role="status"]'),input=panel.querySelector('input[type="search"]'),table=panel.querySelector('table'),box=table.getBoundingClientRect();return {
    items:collectPageLocalIndex(child,url),text:panel.textContent,rows:panel.querySelectorAll('tbody tr').length,
    status:{text:status.textContent,hidden:status.hidden,live:status.getAttribute('aria-live'),atomic:status.getAttribute('aria-atomic')},
    input:{label:input.getAttribute('aria-label'),value:input.value,focused:shadow.activeElement===input,same:!this.input||this.input===input},
    headers:panel.querySelectorAll('th[scope="col"]').length,overflow:host.scrollWidth>host.clientWidth+1||document.body.scrollWidth>innerWidth+1,
    geometry:{tableLeft:box.left,tableRight:box.right,viewport:innerWidth},native:this.native(),location:location.href,title:document.title,
  };},
  rememberInput(){this.input=panel.querySelector('input[type="search"]');},
  dispose(){panel.replaceChildren();disposeLocaleRuntime();host.remove();return this.native();}
};`;
const bootstrap = `window.fixtureHealth={errors:[],console:[],policy:[],effects:0};window.addEventListener('error',e=>window.fixtureHealth.errors.push(String(e.error||e.message)),true);window.addEventListener('unhandledrejection',e=>window.fixtureHealth.errors.push(String(e.reason)));document.addEventListener('securitypolicyviolation',e=>window.fixtureHealth.policy.push(e.effectiveDirective));for(const level of ['warn','error']){const original=console[level];console[level]=(...args)=>{window.fixtureHealth.console.push(args.map(String).join(' '));original(...args);};}`;
let server, browser, evaluate, fill, screenshot, resize, close, baseline;
async function check(name, action) {
  try { await action(); assert.deepEqual(await evaluate(() => window.fixtureHealth), { errors: [], console: [], policy: [], effects: 0 }); report.checks.push({ name, result: 'passed' }); }
  catch (error) { report.checks.push({ name, result: 'failed', error: String(error) }); throw error; }
  finally { save(); }
}
const expectedIds = ['field:disabled', 'field:absent', 'field:memo', 'field:readonly', 'sublist:item'];
function assertState(value) {
  assert.deepEqual(value.items.map(item => `${item.kind}:${item.id}`), expectedIds);
  assert.deepEqual(value.native, baseline, 'Native nodes/HTML/values/event counts are unchanged');
  assert.equal(value.location, report.url); assert.equal(value.title, 'Page Local Index — source fixture');
  assert.equal(value.headers, 5); assert.equal(value.overflow, false);
  assert.ok(value.geometry.tableLeft >= 0 && value.geometry.tableRight <= value.geometry.viewport + 1);
  assert.ok(!value.text.includes('Hidden translation') && !value.text.includes('Hidden list'));
}
try {
  save();
  await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), __RACCODECK_FEATURE_DEFAULTS__: JSON.stringify('off') },
    plugins: [{ name: 'page-index-source-panel', enforce: 'pre', resolveId(id) {
      if (id === 'page-index-source-fixture' || id.replaceAll('\\', '/') === resolve('page-index-source-fixture').replaceAll('\\', '/')) return '\0index-entry';
      if (id === 'wxt/browser') return '\0index-browser';
      if (id.replaceAll('\\', '/').endsWith('/ui-kit/workbench')) return '\0index-launch';
    }, load(id) {
      if (id === '\0index-entry') return entry;
      if (id === '\0index-browser') return `const refuse=()=>{window.fixtureHealth.effects++;throw Error('Fixture refuses browser effects')};export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},runtime:{sendMessage:refuse},storage:{local:{get:refuse,set:refuse,remove:refuse},onChanged:{addListener:refuse,removeListener:refuse}}};`;
      if (id === '\0index-launch') return `export function openWorkbench(){window.fixtureHealth.effects++;throw Error('Fixture refuses launch');}`;
    } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'page-index-source-fixture', formats: ['iife'], name: 'PageIndexSourceFixture', fileName: () => 'fixture.js' } } });
  const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
  const content = `<!doctype html><html><head><style>.nsp-index-source .hidden-translation{display:none}.nsp-index-source .hidden-value{visibility:hidden}.nsp-index-source .hidden-list{display:none}</style></head><body class="nsp-index-source">
    <div><span id="memo_fs_lbl">Memo</span><input id="memo" value="Visible memo"></div>
    <div><span id="disabled_fs_lbl">Disabled</span><input id="disabled" disabled value="Kept"></div>
    <div><span id="readonly_fs_lbl">Readonly</span><input id="readonly" readonly value="Kept too"></div>
    <div><span id="absent_fs_lbl">Label only</span></div>
    <div class="hidden-translation"><span id="translation_fs_lbl">Hidden translation</span><input id="translation" value="Not visible"></div>
    <div><span id="value_fs_lbl">Hidden value</span><input id="value" class="hidden-value" value="Not visible"></div>
    <div><span id="secret_fs_lbl">Hidden input</span><input type="hidden" id="secret" value="Not visible"></div>
    <table id="item_splits"><tr><th>Item</th></tr><tr><td>Visible item</td></tr></table>
    <div class="hidden-list"><table id="hidden_splits"><tr><th>Hidden list</th></tr></table></div>
    <div data-nsp-workbench-host><span id="owned_fs_lbl">Owned</span><input id="owned" value="Not native"></div></body></html>`;
  const html = `<!doctype html><html><head><title>Page Local Index — source fixture</title><style>.nsp-index-fixture{font:14px Arial;margin:16px;background:#f3f5f7}.nsp-index-fixture iframe{height:170px;width:100%;box-sizing:border-box}.nsp-index-fixture h1{font-size:20px}</style></head><body class="nsp-index-fixture" data-page-theme="next"><h1>Page Local Index — synthetic source panel</h1><p>Anonymous fixture, not a NetSuite session or installed extension.</p><iframe id="classicIframe" src="/content" title="Synthetic native content"></iframe><div id="nsp-index-fixture-panel" data-nsp-workbench-host></div><script src="/health.js"></script><script defer src="/fixture.js"></script></body></html>`;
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
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } }); report.version = browser.version();
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(report.url).origin ? route.continue() : route.abort('blockedbyclient'));
    evaluate = fn => page.evaluate(fn); fill = text => page.locator('#nsp-index-fixture-panel input[type="search"]').fill(text);
    resize = width => page.setViewportSize({ width, height: 900 }); screenshot = name => page.screenshot({ path: join(directory, name), caret: 'initial' }); await page.goto(report.url);
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(resolve(driverPath))).build(); close = () => browser.quit();
    report.version = String((await browser.getCapabilities()).get('browserVersion')); resize = width => browser.manage().window().setRect({ width, height: 1000 }); await resize(1200);
    evaluate = fn => browser.executeScript(fn);
    fill = async text => { const host = await browser.findElement(By.id('nsp-index-fixture-panel')); const input = await (await host.getShadowRoot()).findElement(By.css('input[type="search"]')); await input.click(); await browser.actions().keyDown(Key.CONTROL).sendKeys('a').keyUp(Key.CONTROL).sendKeys(text || Key.BACK_SPACE).perform(); };
    screenshot = async name => writeFileSync(join(directory, name), await browser.takeScreenshot(), 'base64'); await browser.get(report.url);
  }
  const deadline = Date.now() + 12000;
  while (!await evaluate(() => !!window.indexFixture) && Date.now() < deadline) await new Promise(done => setTimeout(done, 40));
  baseline = await evaluate(() => window.indexFixture.native()); assert.equal(baseline.events, 0);
  for (const locale of ['en', 'fr']) for (const width of [1200, 700]) {
    await resize(width); await evaluate(() => { window.indexFixture.input = undefined; });
    if (locale === 'fr') await evaluate(() => window.indexFixture.mount('fr')); else await evaluate(() => window.indexFixture.mount('en'));
    await evaluate(() => window.indexFixture.rememberInput());
    await check(`${locale}/${width}: visible index, no-match status and reset preserve native content`, async () => {
      const initial = await evaluate(() => window.indexFixture.capture()); assertState(initial); assert.equal(initial.rows, 5); assert.equal(initial.status.hidden, true);
      await fill('zz-no-such-item'); const empty = await evaluate(() => window.indexFixture.capture()); report.interactions.push({ locale, width, phase: 'filter', state: empty }); assertState(empty); assert.equal(empty.input.value, 'zz-no-such-item'); assert.equal(empty.rows, 0);
      assert.deepEqual(empty.status, { hidden: false, text: locale === 'fr' ? 'Aucun élément indexé ne correspond à ce filtre.' : 'No indexed items match this filter.', live: 'polite', atomic: 'true' });
      assert.equal(empty.input.focused, true); assert.equal(empty.input.same, true);
      const filename = `${locale}-${width}-empty.png`; await screenshot(filename); assert.deepEqual(await evaluate(() => window.indexFixture.capture()), empty); report.screenshots.push(filename);
      await fill(''); const restored = await evaluate(() => window.indexFixture.capture()); assertState(restored); assert.equal(restored.rows, 5); assert.equal(restored.status.hidden, true); assert.equal(restored.status.text, ''); assert.equal(restored.input.focused, true); assert.equal(restored.input.same, true);
      const restoredFilename = `${locale}-${width}-restored.png`; await screenshot(restoredFilename); report.screenshots.push(restoredFilename);
    });
  }
  await check('fixture disposal preserves exact native nodes and source DOM', async () => assert.deepEqual(await evaluate(() => window.indexFixture.dispose()), baseline));
  report.result = 'passed';
} catch (error) { report.result = 'failed'; report.errors.push(String(error?.stack ?? error)); process.exitCode = 1; }
finally {
  try { if (close) { await close(); report.browserClosed = true; } } catch (error) { report.result = 'failed'; report.errors.push(`Browser closure: ${error}`); process.exitCode = 1; }
  try { if (server?.listening) { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); report.serverClosed = !server.listening; } } catch (error) { report.result = 'failed'; report.errors.push(`Server closure: ${error}`); process.exitCode = 1; }
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), toolPaths);
  if (report.sourceFingerprintAfter !== report.sourceFingerprint || report.fixtureFingerprintAfter !== report.fixtureFingerprint) { report.result = 'failed'; report.errors.push('Source/tool changed during qualification'); process.exitCode = 1; }
  report.finishedAt = new Date().toISOString(); save();
}

// Disposable source-component fixture. All values are synthetic; no account
// request is forwarded. This is not an installed extension or MAIN-world UAT.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import ts from 'typescript';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const engine = process.argv[2];
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox');
const fixturePath = 'tools/browser-saved-search-exporter.mjs';
const directory = resolve('.local/qualification/saved-search-exporter/source-fixture', engine);
mkdirSync(directory, { recursive: true });
const modulePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const originalBridgePath = JSON.stringify(resolve('src/core/page-bridge/page-bridge.ts').replaceAll('\\', '/') + '?source-fixture-original');
const workbenchSource = ts.createSourceFile('workbench.tsx', readFileSync('src/core/ui-kit/workbench.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const styleFunctions = workbenchSource.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === 'getStyleText');
assert.equal(styleFunctions.length, 1, 'Extract exactly the current Workbench stylesheet');
const styleFunction = styleFunctions[0];
assert.equal(styleFunction.parameters.length, 0);
assert.equal(styleFunction.body.statements.length, 1);
const statement = styleFunction.body.statements[0];
assert.ok(ts.isReturnStatement(statement) && ts.isTemplateExpression(statement.expression));
const template = statement.expression;
assert.equal(template.head.text, '');
assert.equal(template.templateSpans.length, 1);
assert.ok(ts.isIdentifier(template.templateSpans[0].expression) && template.templateSpans[0].expression.text === 'redwoodPrimitiveCss');
const cssTail = template.templateSpans[0].literal.text;
const report = {
  engine, environment: 'source-component-fixture', checks: [], geometry: [],
  sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(process.cwd(), [fixturePath]),
  limitations: [
    'No installed content script, authenticated NetSuite account, native operation, or permissions qualification.',
    'Chromium uses a synthetic NetSuite HTTPS URL whose every request is fulfilled in memory; none is forwarded.',
    'Only readSavedSearchDefinition is replaced at its module boundary with a controlled synthetic response. This does not qualify its MAIN-world transport or NetSuite N/search.',
    'Real renderer, inspection lifetime, template read service, clipboard helper and application dictionaries run. Browser storage, clipboard completion and locale persistence use explicit in-memory adapters.',
    'No template mutation, native Run/Save, download completion or real clipboard permission is exercised.',
    'Firefox uses localhost and the unchanged HTTPS target guard refuses the panel. Firefox checks cover refusal, translation, layout, isolation and cleanup only; positive exporter interactions remain unqualified.',
    'Workbench CSS is extracted exactly, but shell orchestration and installed-extension startup have separate qualification.',
  ],
};

const browserAdapter = `
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
window.fixtureIo={definitionMode:'pending',libraryMode:'pending',clipboardMode:'success',definitionCalls:0,libraryCalls:0,clipboardCalls:0,mutationCalls:0,
 definitionPending:[],libraryPending:[],clipboardPending:[],copied:[],store:{},deferred,
 definition(id,type){this.definitionCalls++;this.lastDefinitionArgs=[id,type];
  if(this.definitionMode==='pending'){const task=deferred();this.definitionPending.push(task);return task.promise;}
  if(this.definitionMode==='failed')return Promise.resolve({ok:false,error:'SYNTHETIC_PRIVATE_DEFINITION_ERROR'});
  return Promise.resolve(structuredClone(this.definitionResult));},
 read(keys){const names=Array.isArray(keys)?keys:[keys];const result=()=>Object.fromEntries(names.map(key=>[key,structuredClone(this.store[key])]));
  if(!names.includes('nspSavedSearchTemplates'))return Promise.resolve(result());
  this.libraryCalls++;
  if(this.libraryMode==='pending'){const task=deferred();this.libraryPending.push({resolve:()=>task.resolve(result()),reject:task.reject});return task.promise;}
  if(this.libraryMode==='failed')return Promise.reject(new Error('SYNTHETIC_PRIVATE_LIBRARY_ERROR'));
  return Promise.resolve(result());},
 copy(text){this.clipboardCalls++;this.copied.push(text);
  if(this.clipboardMode==='pending'){const task=deferred();this.clipboardPending.push(task);return task.promise;}
  if(this.clipboardMode==='failed')return Promise.reject(new Error('SYNTHETIC_PRIVATE_CLIPBOARD_ERROR'));
  return Promise.resolve();}
};
export const browser={runtime:{id:'source-fixture',sendMessage:async()=>{window.fixtureIo.mutationCalls++;throw new Error('No fixture receiver');}},
 i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},
 storage:{local:{get:keys=>window.fixtureIo.read(keys),set:async()=>{throw new Error('Fixture storage is read-only');}},
 onChanged:{addListener:()=>{},removeListener:()=>{}}}};`;

const entry = `
import {renderSavedSearchExporterPanel} from ${modulePath('src/modules/saved-search-exporter/module.entry.ts')};
import {LifecycleScope} from ${modulePath('src/core/lifecycle-scope.ts')};
import {redwoodPrimitiveCss} from ${modulePath('src/core/ui-kit/redwood-primitives.ts')};
import {initializeLocale,setLocalePreference,t,disposeLocaleRuntime} from ${modulePath('src/ui/i18n.ts')};
import {getObserverBusDiagnostics} from ${modulePath('src/core/observer/observer-bus.ts')};
window.fixtureErrors=[];window.networkAttempts=0;
window.addEventListener('error',event=>window.fixtureErrors.push(event.message));
window.addEventListener('unhandledrejection',event=>window.fixtureErrors.push(String(event.reason)));
window.fetch=async()=>{window.networkAttempts++;throw new Error('Fixture prohibits network forwarding');};
const io=window.fixtureIo;
io.definitionResult={ok:true,data:{id:'42',searchType:'transaction',settings:[],filterExpression:[['mainline','is','T']],columns:[{name:'tranid',label:'Synthetic reference'}]}};
io.store.nspSavedSearchTemplates=[{id:'synthetic-template',name:'Synthetic template',createdAt:'2026-09-12T00:00:00.000Z',searchType:'transaction',model:{id:'42',searchType:'transaction',criteria:[],columns:[]}}];
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:text=>io.copy(text)}});
const shadow=document.getElementById('nsp-command-center').attachShadow({mode:'open'});
const style=document.createElement('style');style.textContent=redwoodPrimitiveCss+${JSON.stringify(cssTail)};
const backdrop=document.createElement('div');backdrop.className='backdrop';
const shell=document.createElement('section');shell.className='workbench nsp-rds-scope';
const header=document.createElement('header');header.className='workbench-header';
const title=document.createElement('h1');title.textContent='Command Center';header.append(title);
const grid=document.createElement('div');grid.className='workbench-grid workbench-grid-compact';
const main=document.createElement('main');main.className='workbench-main';
const featureHeader=document.createElement('div');featureHeader.className='feature-header';
const heading=document.createElement('h2');heading.textContent='Saved Search Exporter';featureHeader.append(heading);
const container=document.createElement('div');container.className='feature-stage';
const footer=document.createElement('footer');footer.textContent='Synthetic source fixture — no account access';
main.append(featureHeader,container);grid.append(main);shell.append(header,grid,footer);backdrop.append(shell);
const sibling=document.createElement('div');sibling.id='fixture-sibling';
const siblingButton=document.createElement('button');siblingButton.textContent='Unrelated sibling';
const siblingInput=document.createElement('textarea');siblingInput.rows=2;siblingInput.value='Unrelated content';
sibling.append(siblingButton,siblingInput);shadow.append(style,sibling,backdrop);
const siblingStyles=()=>[siblingButton,siblingInput].map(node=>{const css=getComputedStyle(node);return [css.color,css.backgroundColor,css.border,css.fontSize,css.padding].join('|');});
const baseline=siblingStyles();
let scope;let busy=false;const busyHistory=[];
const element=id=>container.querySelector('[data-testid="saved-search-'+id+'"]');
const helpers={close:()=>{},openFeature:async()=>{throw new Error('Native feature navigation is outside this fixture');},setBusy:value=>{busy=value;busyHistory.push(value);},setStatus:()=>{}};
window.fixture={container,shadow,element,
 async start(){await scope?.dispose();scope=new LifecycleScope();await initializeLocale();await setLocalePreference('en');
  renderSavedSearchExporterPanel(container,{scope,url:location.href},helpers);},
 async stop(){await scope?.dispose();disposeLocaleRuntime();},
 language:value=>setLocalePreference(value),
 settleDefinition(){io.definitionPending.shift()?.resolve(structuredClone(io.definitionResult));},
 settleLibrary(){io.libraryPending.shift()?.resolve();},
 settleClipboard(ok=true){const task=io.clipboardPending.shift();if(ok)task?.resolve();else task?.reject(new Error('SYNTHETIC_PRIVATE_CLIPBOARD_ERROR'));},
 snapshot(){return {busy,busyHistory,definitionCalls:io.definitionCalls,libraryCalls:io.libraryCalls,clipboardCalls:io.clipboardCalls,mutationCalls:io.mutationCalls,
  code:element('code-21')?.value,copyStatus:element('copy-status')?.textContent,definitionStatus:element('definition-status')?.textContent,
  copiedLabel:t('inspectionCopyComplete','Copied'),failureLabel:t('savedSearchCopyFailed'),
  copyDisabled:['copy-code','copy-snippet','copy-json','copy-markdown','copy-templates'].map(id=>element(id)?.disabled),
  rootBusy:element('exporter-panel')?.getAttribute('aria-busy'),readDisabled:element('load-definition')?.disabled,
  allDisabled:[...container.querySelectorAll('button,input,textarea')].every(node=>node.disabled),
  controls:container.querySelectorAll('button,input,textarea').length,content:container.textContent,
  overflow:container.scrollWidth>container.clientWidth+2,stageTop:container.getBoundingClientRect().top,headerBottom:featureHeader.getBoundingClientRect().bottom,
  shellTop:shell.getBoundingClientRect().top,shellBottom:shell.getBoundingClientRect().bottom,viewportHeight:innerHeight,viewportWidth:innerWidth,
  edgeGap:parseFloat(getComputedStyle(backdrop).paddingBottom),siblingUnchanged:JSON.stringify(baseline)===JSON.stringify(siblingStyles()),
  observers:getObserverBusDiagnostics().activeSubscriptions,networkAttempts:window.networkAttempts};}
};`;

await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  plugins: [{ name: 'saved-search-exporter-source-fixture', enforce: 'pre', resolveId(id) {
    if (id.endsWith('saved-search-exporter-fixture')) return '\0exporter-entry';
    if (id === 'wxt/browser') return '\0fixture-browser';
    if (/\/page-bridge\/page-bridge(?:\.ts)?$/.test(id)) return '\0fixture-definition-read';
    if (id.endsWith('/ui-kit/workbench')) return '\0fixture-workbench';
    if (id.endsWith('/ui-language-preference')) return '\0fixture-locale';
  }, load(id) {
    if (id === '\0exporter-entry') return entry;
    if (id === '\0fixture-browser') return browserAdapter;
    if (id === '\0fixture-definition-read') return `export * from ${originalBridgePath}; export const readSavedSearchDefinition=(id,type)=>window.fixtureIo.definition(id,type);`;
    if (id === '\0fixture-workbench') return 'export const openWorkbench=()=>{throw new Error("No fixture Workbench orchestration");};';
    if (id === '\0fixture-locale') return 'export const readUiLanguagePreference=async()=>({preference:"en"});export const setUiLanguagePreference=async()=>{};export const subscribeToUiLanguagePreference=()=>()=>{};';
  } }],
  build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'saved-search-exporter-fixture', formats: ['iife'], name: 'SavedSearchExporterFixture', fileName: () => 'fixture.js' } },
});
assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed while building fixture');
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>Transaction Search — synthetic fixture</title></head><body style="margin:16px;font:14px Arial;background:#f4f3f1">
<main id="native-content"><h1>Transaction Search</h1><input name="searchtype" value="transaction"><p>All values on this page are synthetic.</p></main>
<div id="nsp-command-center" data-nsp-workbench-host></div><script src="/fixture.js"></script></body></html>`;
const content = path => path === '/fixture.js' ? { type: 'text/javascript; charset=utf-8', body: bundle } : { type: 'text/html; charset=utf-8', body: html };
const server = createServer((request, response) => { const data = content(new URL(request.url, 'http://localhost').pathname); response.writeHead(200, { 'content-type': data.type }); response.end(data.body); });
await new Promise(done => server.listen(0, '127.0.0.1', done));
let evaluate, close, screenshot, viewport, click, fill;
const wait = async predicate => { const until = Date.now() + 12000; while (Date.now() < until) { if (await evaluate(predicate)) return; await new Promise(done => setTimeout(done, 40)); } throw new Error('Exporter fixture did not settle'); };
const check = async (name, action) => { await action(); assert.deepEqual(await evaluate(() => window.fixtureErrors), []); report.checks.push(name); console.log(`PASS ${engine}: ${name}`); };
const geometry = state => {
  assert.equal(state.overflow, false, 'Feature stage must not overflow horizontally');
  assert.ok(state.shellTop >= 112 && state.shellBottom <= state.viewportHeight - state.edgeGap + 1, 'Shell must stay below native menu and within viewport');
  assert.ok(state.stageTop >= state.headerBottom, 'Content must not overlap feature header');
  assert.equal(state.siblingUnchanged, true, 'Exporter CSS must not affect unrelated sibling controls');
  report.geometry.push({ viewportWidth: state.viewportWidth, viewportHeight: state.viewportHeight, shellTop: state.shellTop, shellBottom: state.shellBottom, stageTop: state.stageTop, headerBottom: state.headerBottom, overflow: state.overflow });
};
try {
  if (engine === 'chrome') {
    const browser = await chromium.launch({ channel: 'chromium', headless: true }); close = () => browser.close(); report.version = browser.version();
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.route('**/*', route => { const data = content(new URL(route.request().url()).pathname); return route.fulfill({ status: 200, contentType: data.type, body: data.body }); });
    evaluate = (fn, arg) => page.evaluate(fn, arg);
    screenshot = name => page.screenshot({ path: join(directory, name), caret: 'initial' });
    viewport = (width, height) => page.setViewportSize({ width, height });
    click = id => page.locator(`[data-testid="saved-search-${id}"]`).click();
    fill = (id, value) => page.locator(`[data-testid="saved-search-${id}"]`).fill(value);
    await page.goto('https://1234567.app.netsuite.com/app/common/search/savedsearch.nl?id=42&searchtype=transaction');
  } else {
    const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
    close = () => driver.quit(); report.version = String((await driver.getCapabilities()).get('browserVersion'));
    evaluate = (fn, arg) => driver.executeScript(fn, arg);
    screenshot = async name => writeFileSync(join(directory, name), await driver.takeScreenshot(), 'base64');
    viewport = (width, height) => driver.manage().window().setRect({ width, height: height + 130 });
    await viewport(1280, 900);
    await driver.get(`http://127.0.0.1:${server.address().port}/app/common/search/savedsearch.nl?id=42&searchtype=transaction`);
  }
  await wait(() => Boolean(window.fixture));
  if (engine === 'chrome') {
    await check('independent initial definition and library reads preserve aggregate busy state', async () => {
      await evaluate(() => window.fixture.start());
      let state = await evaluate(() => window.fixture.snapshot());
      assert.equal(state.definitionCalls, 1); assert.equal(state.libraryCalls, 1); assert.equal(state.busy, true); assert.equal(state.rootBusy, 'true');
      assert.equal(state.code, ''); assert.equal(state.copyDisabled[0], true);
      await evaluate(() => window.fixture.settleDefinition());
      await wait(() => window.fixture.snapshot().code.includes('search.createColumn'));
      state = await evaluate(() => window.fixture.snapshot()); assert.equal(state.busy, true); assert.equal(state.copyDisabled[4], true);
      await evaluate(() => window.fixture.settleLibrary()); await wait(() => !window.fixture.snapshot().busy);
      state = await evaluate(() => window.fixture.snapshot()); assert.equal(state.rootBusy, 'false'); assert.equal(state.copyDisabled[4], false); geometry(state);
      assert.deepEqual(await evaluate(() => window.fixtureIo.lastDefinitionArgs), ['42', 'transaction']);
      await screenshot('exporter-en-desktop.png');
    });
    await check('real EN/FR translation preserves draft nodes, code, details, format and keyboard focus', async () => {
      await fill('variable-name', 'orderSearch');
      await evaluate(() => window.fixture.container.querySelectorAll('details').forEach(node => { node.open = true; }));
      await fill('template-name', 'Factures — synthetic draft'); await fill('template-import', '{"draft":"unsubmitted"}');
      await click('version-10');
      await evaluate(() => {
        const f = window.fixture; const input = f.element('template-import'); input.focus({ preventScroll: true }); input.setSelectionRange(2, 8);
        window.retained = { input, name: f.element('template-name'), variable: f.element('variable-name'), codes: ['21', '10', 'move'].map(id => f.element('code-' + id)),
          values: ['21', '10', 'move'].map(id => f.element('code-' + id).value), details: [...f.container.querySelectorAll('details')], label: f.element('copy-code').textContent };
      });
      await evaluate(() => window.fixture.language('fr'));
      assert.equal(await evaluate(() => {
        const f = window.fixture, saved = window.retained;
        return f.element('template-import') === saved.input && f.element('template-name') === saved.name && f.element('variable-name') === saved.variable
          && saved.input.value === '{"draft":"unsubmitted"}' && saved.name.value === 'Factures — synthetic draft' && saved.variable.value === 'orderSearch'
          && f.shadow.activeElement === saved.input && saved.input.selectionStart === 2 && saved.input.selectionEnd === 8
          && saved.codes.every((node, index) => node.value === saved.values[index]) && !saved.codes[1].hidden && saved.codes[0].hidden && saved.codes[2].hidden
          && saved.details.every(node => node.isConnected && node.open) && f.element('copy-code').textContent !== saved.label;
      }), true);
      assert.equal((await evaluate(() => window.fixture.snapshot())).definitionCalls, 1);
      await viewport(740, 620); await evaluate(() => { window.fixture.container.scrollTop = 0; });
      geometry(await evaluate(() => window.fixture.snapshot())); await screenshot('exporter-fr-laptop.png');
      await viewport(420, 620); geometry(await evaluate(() => window.fixture.snapshot())); await screenshot('exporter-fr-narrow.png');
      await evaluate(() => window.fixture.language('en')); await viewport(1280, 900);
    });
    await check('one clipboard lock waits for confirmation and retains pending state across language changes', async () => {
      await evaluate(() => { window.fixtureIo.clipboardMode = 'pending'; }); await click('copy-code');
      await wait(() => window.fixtureIo.clipboardCalls === 1);
      let state = await evaluate(() => window.fixture.snapshot()); assert.ok(state.copyDisabled.every(Boolean)); assert.notEqual(state.copyStatus, state.copiedLabel);
      await evaluate(() => {
        for (const id of ['copy-snippet', 'copy-json', 'copy-markdown', 'copy-templates']) window.fixture.element(id).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      assert.equal((await evaluate(() => window.fixture.snapshot())).clipboardCalls, 1);
      await evaluate(() => window.fixture.language('fr')); assert.ok((await evaluate(() => window.fixture.snapshot())).copyDisabled.every(Boolean));
      await evaluate(() => window.fixture.settleClipboard()); await wait(() => !window.fixture.snapshot().busy);
      state = await evaluate(() => window.fixture.snapshot()); assert.equal(state.copyStatus, state.copiedLabel); assert.ok(state.copyDisabled.every(value => !value));
      assert.equal(await evaluate(() => window.fixtureIo.copied[0] === window.fixture.element('code-10').value), true);
    });
    await check('clipboard rejection is localized without false success or raw error leakage', async () => {
      await evaluate(() => { window.fixtureIo.clipboardMode = 'failed'; }); await click('copy-code');
      await wait(() => !window.fixture.snapshot().busy);
      const state = await evaluate(() => window.fixture.snapshot()); assert.equal(state.clipboardCalls, 2); assert.equal(state.copyStatus, state.failureLabel);
      assert.notEqual(state.copyStatus, state.copiedLabel); assert.ok(!state.content.includes('SYNTHETIC_PRIVATE_CLIPBOARD_ERROR'));
    });
    await check('failed explicit definition refresh clears all old code without changing the template draft', async () => {
      await evaluate(() => { window.fixtureIo.definitionMode = 'pending'; }); await click('load-definition');
      assert.equal(await evaluate(() => ['21', '10', 'move'].every(id => window.fixture.element('code-' + id).value === '')), true);
      assert.equal((await evaluate(() => window.fixture.snapshot())).copyDisabled[0], true);
      await evaluate(() => window.fixtureIo.definitionPending.shift().resolve({ ok: false, error: 'SYNTHETIC_PRIVATE_DEFINITION_ERROR' }));
      await wait(() => !window.fixture.snapshot().busy);
      const state = await evaluate(() => window.fixture.snapshot()); assert.equal(state.code, ''); assert.equal(state.copyDisabled[0], true);
      assert.ok(!state.content.includes('SYNTHETIC_PRIVATE_DEFINITION_ERROR')); assert.ok(state.definitionStatus.length > 0);
      assert.equal(await evaluate(() => window.fixture.element('template-name').value), 'Factures — synthetic draft');
    });
    await check('real route invalidation rejects late reads and keeps retired controls inert through translation', async () => {
      await click('load-definition'); const before = await evaluate(() => window.fixture.snapshot());
      await evaluate(() => { history.pushState({}, '', location.href.replace('id=42', 'id=43')); window.dispatchEvent(new PopStateEvent('popstate')); });
      await wait(() => window.fixture.snapshot().allDisabled);
      await evaluate(() => window.fixture.settleDefinition()); await evaluate(() => window.fixture.language('en'));
      await evaluate(() => window.fixture.element('load-definition').dispatchEvent(new MouseEvent('click', { bubbles: true })));
      const state = await evaluate(() => window.fixture.snapshot()); assert.equal(state.definitionCalls, before.definitionCalls); assert.equal(state.code, ''); assert.equal(state.allDisabled, true);
      assert.equal(state.busy, false); assert.equal(state.rootBusy, 'false');
      await screenshot('exporter-stale.png');
    });
  } else {
    await check('unchanged HTTPS inspection guard refuses localhost before any definition or storage read', async () => {
      await evaluate(() => window.fixture.start()); const state = await evaluate(() => window.fixture.snapshot());
      assert.ok(state.controls > 0); assert.equal(state.allDisabled, true); assert.equal(state.definitionCalls, 0); assert.equal(state.libraryCalls, 0); assert.equal(state.code, '');
      geometry(state); await screenshot('exporter-firefox-refused-en.png');
    });
    await check('refused Firefox panel translates in place and stays disabled on laptop and narrow layouts', async () => {
      await evaluate(() => { window.retained = { input: window.fixture.element('template-import'), code: window.fixture.element('code-21'), label: window.fixture.element('copy-code').textContent }; });
      await evaluate(() => window.fixture.language('fr')); await viewport(740, 620);
      let state = await evaluate(() => window.fixture.snapshot()); geometry(state); assert.equal(state.allDisabled, true);
      assert.equal(await evaluate(() => window.retained.input === window.fixture.element('template-import') && window.retained.code === window.fixture.element('code-21') && window.retained.label !== window.fixture.element('copy-code').textContent), true);
      await screenshot('exporter-firefox-refused-fr-laptop.png'); await viewport(420, 620);
      state = await evaluate(() => window.fixture.snapshot()); geometry(state); assert.equal(state.allDisabled, true);
      await screenshot('exporter-firefox-refused-fr-narrow.png');
      await evaluate(() => window.fixture.element('load-definition').dispatchEvent(new MouseEvent('click', { bubbles: true })));
      assert.equal((await evaluate(() => window.fixture.snapshot())).definitionCalls, 0);
    });
  }
  await check('scope disposal removes owned panel and observer subscriptions without changing its sibling', async () => {
    await evaluate(() => window.fixture.stop()); await wait(() => window.fixture.snapshot().observers === 0);
    const state = await evaluate(() => window.fixture.snapshot()); assert.equal(state.controls, 0); assert.equal(state.siblingUnchanged, true);
    assert.equal(state.mutationCalls, 0); assert.equal(state.networkAttempts, 0); assert.equal(state.busy, false);
  });
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during browser qualification');
  assert.equal(fingerprintPaths(process.cwd(), [fixturePath]), report.fixtureFingerprint, 'Fixture changed during qualification');
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.error = String(error); process.exitCode = 1; console.error(error); await screenshot?.('failure.png').catch(() => {});
} finally {
  try { await evaluate?.(() => window.fixture?.stop()); } catch (error) { report.panelCleanupError = String(error); report.result = 'failed'; process.exitCode = 1; }
  try { await close?.(); } catch (error) { report.browserCleanupError = String(error); report.result = 'failed'; process.exitCode = 1; }
  await new Promise(done => server.close(done));
  writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
}

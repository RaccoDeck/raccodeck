// Source component fixture only: disposable profiles, synthetic DOM, no account.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, relative, resolve, join, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder, By, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const engine = process.argv[2];
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox');
const options = new Map();
for (let i = 4; i < process.argv.length; i += 2) {
  const key = process.argv[i], value = process.argv[i + 1];
  assert.ok(['--locale', '--firefox-driver'].includes(key) && value && !options.has(key), 'Invalid optional arguments');
  options.set(key, value);
}
const locale = options.get('--locale') ?? 'en';
assert.ok(['en', 'fr'].includes(locale), 'Use --locale en|fr');
const directory = resolve(process.argv[3] ?? '.local/qualification/field-option-lifecycle', engine);
const privateRelative = relative(resolve('.local'), directory);
assert.ok(privateRelative && privateRelative !== '..' && !privateRelative.startsWith(`..${sep}`) && !isAbsolute(privateRelative), 'Reports require a fresh .local subdirectory');
assert.equal(existsSync(directory), false, 'Existing engine reports preserved; choose a fresh report root');
mkdirSync(dirname(directory), { recursive: true }); mkdirSync(directory);
const catalog = JSON.parse(readFileSync(resolve(`public/_locales/${locale}/messages.json`), 'utf8'));
const expectedHelp = catalog.fieldOptionDraftActivationRequired.message;
const expectedBlocked = catalog.fieldOptionDraftBlocked.message;
const path = (value) => JSON.stringify(resolve(value).replaceAll('\\', '/'));
const report = { engine, locale, startedAt: new Date().toISOString(), result: 'running', environment: 'source-component-fixture', checks: [], errors: [],
  sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(process.cwd(), ['tools/browser-field-option-lifecycle.mjs']),
  limitations: ['Synthetic localhost Saved Search DOM, not installed content scripts or live NetSuite.',
    'Typed write transport is a refusing counter; no native or account mutation is executed.',
    'Inspection session target/lifetime is a localhost fixture adapter; real NetSuite URL/iframe guards are unit-tested separately.',
    'Does not qualify activation acknowledgement, native draft staleness or write audit.',
    'Related responses are inert explicit fixture catalogs behind a controlled pending fetch, not account/network evidence.',
    'Actual setTestLocale and packaged catalogs select EN/FR; no fake translator or positive runtime/provider/receiver.',
    'Firefox requires an existing explicit/PATH geckodriver; browser streams unavailable/null. Coordinator inspects screenshots; bounds cover synthetic component layout only.'] };
const entry = `
import entry, { mountSavedSearchFieldFinderLauncher, renderFieldOptionInspectorPanel } from ${path('src/modules/field-option-inspector/module.entry.ts')};
import { applyFieldHighlights, clearFieldHighlights } from ${path('src/modules/field-highlighter/module.entry.ts')};
import { LifecycleScope } from ${path('src/core/lifecycle-scope.ts')};
import { resolveNetSuiteUiAdapter } from ${path('src/core/netsuite/ui-adapter.ts')};
import { setTestLocale, getLocaleSnapshot, disposeLocaleRuntime } from ${path('src/ui/i18n.ts')};
import { claimOverlay, OVERLAY_LAYER } from ${path('src/core/ui-kit/overlay-layer-manager.ts')};
let scope; let retained;
let resolveRelated; let relatedRequests=0; let peer;
window.writeCalls = 0; window.snapshotCalls = 0; window.nativeCalls = 0;
window.trustedFinderPointers = 0;
document.addEventListener('pointerdown', event => {
  if (event.isTrusted && event.composedPath().some(node => node instanceof Element
    && node.matches('[data-nsp-field-finder-launcher], [aria-label="Close Field Finder"]'))) window.trustedFinderPointers++;
}, true);
window.confirm = () => true;
window.fetch = async url => {
  const target=new URL(url,location.href);
  if(target.origin!==location.origin || target.pathname!=='/app/common/search/search.nl'
    || target.searchParams.get('sel')!=='rffield' || !['FOCUS190','FOCUS190ALT'].includes(target.searchParams.get('resultjoin')))
    throw new Error('Fixture network is disabled');
  relatedRequests++;return new Promise(resolve=>{resolveRelated=resolve;});
};
window.fixture = {
  start() { setTestLocale(${JSON.stringify(locale)}); scope = new LifecycleScope(); mountSavedSearchFieldFinderLauncher({url:location.href,scope});
    document.querySelector('#native-bottom').addEventListener('click', () => window.nativeCalls++); },
  retain() { retained = document.querySelector('[data-nsp-remove-results-below]'); },
  async stop() { await entry.onDisable?.({url:location.href,scope}); await scope?.dispose(); },
  disposeLocale() { disposeLocaleRuntime(); },
  relatedCatalog() {
    const options=document.querySelector('[data-name="rffield"][data-options]');
    options.dataset.options=JSON.stringify([{value:'FOCUS190',text:'System Notes Fields...'},{value:'FOCUS190ALT',text:'Line System Notes Fields...'}]);
  },
  relatedPending() { return Boolean(resolveRelated); },
  finishRelated() {
    if(!resolveRelated)throw Error('No pending inert Related response');
    const option=document.createElement('div');option.className='ns-dropdown';option.dataset.name='rffield';
    option.dataset.options=JSON.stringify(['AI Used','Context','Date','Field','New Value','Old Value','Record','Record ID','Record Type','Role','Set by','Type'].map((text,index)=>({value:'FOCUS190.field'+index,text})));
    const finish=resolveRelated;resolveRelated=undefined;finish(new Response(option.outerHTML));
  },
  openPeer() {
    peer=claimOverlay({document,owner:'finder-focus-fixture-peer',slot:'keyboard',layer:OVERLAY_LAYER.critical,onRequestClose:()=>{}});
    const button=document.createElement('button');button.textContent='Peer keyboard owner';peer.host.append(button);button.focus();
    const onKey=event=>{if(peer?.consumeEscape(event)){event.preventDefault();document.removeEventListener('keydown',onKey,true);peer.release();peer=undefined;}};
    document.addEventListener('keydown',onKey,true);scope.add(()=>{document.removeEventListener('keydown',onKey,true);peer?.release();peer=undefined;});
  },
  state() {
    const host=document.querySelector('[data-nsp-field-finder-palette]');let active=document.activeElement;
    while(active?.shadowRoot?.activeElement)active=active.shadowRoot.activeElement;
    return {native:this.nativeSnapshot(),nativeDOM:['inpt_filterfilter_3','inpt_rffield_15','native-bottom','currency'].map(id=>document.getElementById(id)?.outerHTML),currency:document.getElementById('currency').value,
      active:active?{id:active.id,tag:active.tagName,className:active.className,value:active.value??null,label:active.getAttribute('aria-label'),expanded:active.getAttribute('aria-expanded')}:null,
      relatedRequests,
      status:host?.shadowRoot?.querySelector('.nsp-field-finder-status')?.textContent??null,hidden:host?.hidden??null,
      locale:getLocaleSnapshot(),health:window.fixtureHealth,viewport:{width:innerWidth,height:innerHeight},writes:window.writeCalls,snapshots:window.snapshotCalls};
  },
  clickRetained() { retained.click(); },
  inspect() { const fields=resolveNetSuiteUiAdapter(document).collectFields();
    const field=fields.find(field=>field.id==='currency'); if(!field) throw new Error('Missing fixture field');
    applyFieldHighlights([field]);
    window.siblingStyle=field.valueElement.getAttribute('style');
    renderFieldOptionInspectorPanel(document.querySelector('#inspector'),{url:location.href,scope});
    const search=document.querySelector('#inspector input[type=search]'); search.value='currency'; search.dispatchEvent(new Event('input'));
  },
  clearSibling() { clearFieldHighlights(document); },
  nativeSnapshot() {
    return ['inpt_filterfilter_3', 'inpt_rffield_15'].map(id => {
      const input = document.getElementById(id), rect = input.getBoundingClientRect();
      return { inputId: id, value: input.value, fieldId: input.parentElement.querySelector('input[type=hidden]').value,
        connected: input.isConnected, visibility: getComputedStyle(input).visibility,
        width: rect.width, height: rect.height,
        hit: document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === input };
    });
  },
  geometry() {
    const palette=document.querySelector('[data-nsp-field-finder-palette]');
    const root=palette.shadowRoot;
    const row=root.querySelector('.nsp-field-finder-row');
    const label=row.querySelector('.nsp-field-finder-label-text');
    const title=root.querySelector('.nsp-field-finder-toolbar-title');
    const rect=palette.getBoundingClientRect(); const titleRect=title.getBoundingClientRect();
    const status=root.querySelector('.nsp-field-finder-status'),footer=status.getBoundingClientRect(),grid=root.querySelector('.nsp-field-finder-grid').getBoundingClientRect();
    const range=document.createRange();range.selectNodeContents(status);
    const textRects=[...range.getClientRects()].map(r=>({x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}));
    return {tracks:getComputedStyle(row).gridTemplateColumns.split(' ').length,
      labelWidth:label.getBoundingClientRect().width,x:rect.x,y:rect.y,right:rect.right,bottom:rect.bottom,
      viewportWidth:innerWidth,viewportHeight:innerHeight,
      titleVisible:document.elementFromPoint(titleRect.x+5,titleRect.y+5)===palette,
      target:palette.dataset.nspFieldFinderTarget,multi:palette.dataset.nspFieldFinderMultiselect,
      status:status.textContent,footer:{x:footer.x,y:footer.y,right:footer.right,bottom:footer.bottom,width:footer.width,height:footer.height,clientHeight:status.clientHeight,scrollHeight:status.scrollHeight},
      grid:{x:grid.x,y:grid.y,right:grid.right,bottom:grid.bottom},textRects};
  },
};`;
const bootstrap = `
const health=window.fixtureHealth={installed:true,errors:[],console:[],policyViolations:[]};window.fixtureErrors=health.errors;
const describe=value=>{try{return typeof value==='string'?value:value instanceof Error?String(value.stack||value):JSON.stringify(value)}catch{return '[unserializable]'}};
window.addEventListener('error',event=>health.errors.push(String(event.error?.stack||event.message)));
window.addEventListener('unhandledrejection',event=>health.errors.push(describe(event.reason)));
for(const level of ['warn','error']){const original=console[level];console[level]=function(...args){health.console.push({level,message:args.map(describe).join(' ')});return Reflect.apply(original,this,args)}}
document.addEventListener('securitypolicyviolation',event=>health.policyViolations.push({directive:event.effectiveDirective,blocked:event.blockedURI,source:event.sourceFile,line:event.lineNumber}));`;
let server;
async function prepareFixture() {
await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  plugins: [{ name: 'explicit-fixture-boundaries', enforce: 'pre', resolveId(id) {
    if (id.endsWith('field-option-lifecycle-fixture')) return '\0entry';
    if (id === 'wxt/browser') return '\0browser';
    if (id.endsWith('/ui-kit/workbench')) return '\0workbench';
    if (id.endsWith('/page-bridge/page-write-runner')) return '\0write';
    if (id.endsWith('/ui-kit/inspection-panel-session')) return '\0session';
  }, load(id) {
    if (id === '\0entry') return entry;
    if (id === '\0browser') return `export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}};`;
    if (id === '\0workbench') return 'export const openWorkbench=()=>{};';
    if (id === '\0write') return `export const runRecordWriteOperation=async(operation)=>{if(operation.kind==='savedSearchDraftSnapshot')window.snapshotCalls++;else window.writeCalls++;return {ok:false,error:'Fixture refuses native writes'};};`;
    if (id === '\0session') return `import {LifecycleScope} from ${path('src/core/lifecycle-scope.ts')};
      export const createInspectionPanelSession=(root,context)=>{const scope=new LifecycleScope();
        const dispose=()=>{root.remove();void scope.dispose();};context.scope?.add(dispose);
        return {scope,signal:scope.signal,target:{contentDocument:document,expectedUrl:location.href,liveUrl:()=>location.href},
          isCurrent:()=>root.isConnected&&!scope.signal.aborted,dispose};};`;
  }}], build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
    lib: { entry: 'field-option-lifecycle-fixture', formats: ['iife'], name: 'FieldOptionLifecycle', fileName: () => 'fixture.js' } } });
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
server = createServer((req, res) => {
  if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
  if (req.url === '/fixture.js') { res.writeHead(200, {'content-type':'text/javascript'}); res.end(bundle); return; }
  if (req.url === '/errors.js') { res.writeHead(200, {'content-type':'text/javascript'}); res.end(bootstrap); return; }
  if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (req.url !== '/app/common/search/search.nl?id=42') { res.writeHead(404); res.end(); return; }
  res.writeHead(200, {'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'"});
  res.end(`<!doctype html><html><head><title>Field Option lifecycle fixture</title>
    <style>.nsp-fixture{font:14px Arial;margin:24px;background:#fbf9f8;color:#312d2a}.nsp-fixture input,.nsp-fixture select,.nsp-fixture button{font:inherit}.nsp-fixture #inspector{margin-top:36px;max-width:780px}.nsp-fixture #results_tab_wrapper{position:relative;z-index:11;min-height:360px;background:#fff}.nsp-fixture #native-menu{position:fixed;z-index:100;background:#eee;width:200px;height:30px}</style><script src="/errors.js"></script></head>
    <body class="nsp-fixture"><h1>Saved Search — synthetic fixture</h1><p>No account or native writes.</p>
    <form id="search_form"><h2>Criteria</h2>
    <span class="nldropdown"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text" value="Internal ID" placeholder="Filter by Name or ID"><input type="hidden" name="filterfilter" value="internalid">
      <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"},{"value":"entityid","text":"Name"},{"value":"email","text":"Email"}]'></div></span>
    <div id="results_tab_wrapper"><h2>Results</h2>
    <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" value="Display Name" placeholder="Filter by Name or ID"><input type="hidden" name="rffield" value="Account_DISPLAYNAME">
      <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"},{"value":"Account_DISPLAYNAME","text":"Display Name"},{"value":"email","text":"Email"}]'></div></span>
    <table><tbody><tr><td class="uir-button-wrapper"><div><div><button id="native-bottom" class="uir-button" type="button">Move To Bottom</button></div></div></td></tr></tbody></table></div>
    <div id="native-menu" hidden>Native menu fixture</div>
    <div class="uir-field-wrapper" data-nsps-label="Currency" data-field-name="currency"><span id="currency_fs_lbl">Currency</span>
      <select id="currency" name="currency"><option value="1">CAD</option><option value="2" selected>USD</option></select></div></form>
    <div id="inspector"></div><script src="/fixture.js"></script></body></html>`);
});
await new Promise((done,reject) => { server.once('error',reject); server.listen(0, '127.0.0.1', done); });
}
let browser;
let evaluate;
let rawScreenshot;
let close;
let resize;
let pointerClick;
let escape;
let searchFinder;
let browserHealth = () => ({ pageErrors: null, console: null });
const writeReport = () => writeFileSync(join(directory,'checks.json'), JSON.stringify(report,null,2)+'\n');
writeReport();
const health = async () => {
  const documentHealth = await evaluate(() => window.fixtureHealth);
  assert.equal(documentHealth?.installed, true, 'Early health bootstrap installed');
  for (const key of ['errors', 'console', 'policyViolations']) assert.deepEqual(documentHealth[key], [], key);
  const streams = browserHealth();
  if (streams.pageErrors !== null) assert.deepEqual(streams.pageErrors, [], 'Browser errors');
  if (streams.console !== null) assert.deepEqual(streams.console, [], 'Browser warnings/errors');
  return { document: documentHealth, browser: streams };
};
const screenshot = async name => {
  const before = await evaluate(() => window.fixture.state());
  await rawScreenshot(name);
  const after = await evaluate(() => window.fixture.state());
  (report.screenshots ??= []).push({name,before,after}); writeReport();
  for (const key of ['native','nativeDOM','currency','active','status','hidden','writes','snapshots']) assert.deepEqual(after[key],before[key], 'Screenshot preserves '+key);
};
function existingDriver() {
  const explicit = options.get('--firefox-driver');
  const candidates = explicit ? [resolve(explicit)] : (process.env.PATH ?? '').split(delimiter).map(folder => join(folder, process.platform === 'win32' ? 'geckodriver.exe' : 'geckodriver'));
  const found = candidates.find(candidate => existsSync(candidate));
  assert.ok(found, 'An existing --firefox-driver or PATH geckodriver is required; downloads forbidden');
  return found;
}
const waitFor = async (fn) => {
  const end = Date.now() + 10000;
  while (Date.now() < end) { if (await evaluate(fn)) return; await new Promise(done => setTimeout(done, 40)); }
  throw new Error('Fixture did not settle');
};
const check = async (name, action) => {
  try { await action(); const evidence = await health(); report.checks.push({name,result:'passed',health:evidence}); console.log(`PASS ${engine} ${locale}: ${name}`); }
  catch(error) { report.checks.push({name,result:'failed',error:String(error)}); throw error; }
  finally { writeReport(); }
};
const assertNativeVisible = async (stage, activeInputId) => {
  const snapshot = await evaluate(() => window.fixture.nativeSnapshot());
  (report.nativeSnapshots ??= []).push({ stage, snapshot });
  assert.deepEqual(snapshot.map(({ inputId, value, fieldId, connected, visibility }) => ({ inputId, value, fieldId, connected, visibility })), [
    { inputId: 'inpt_filterfilter_3', value: 'Internal ID', fieldId: 'internalid', connected: true, visibility: 'visible' },
    { inputId: 'inpt_rffield_15', value: 'Display Name', fieldId: 'Account_DISPLAYNAME', connected: true, visibility: 'visible' },
  ], stage + ': existing native field label and ID must stay visibly intact');
  // A Finder may legitimately cover an unrelated control farther down the page.
  // Its own anchored selector must remain painted and pointer-reachable.
  assert.ok(snapshot.filter(row => !activeInputId || row.inputId === activeInputId).every(row => row.hit), stage + ': active native selector must retain its hit area');
  assert.ok(snapshot.every(({ width, height }) => width > 100 && height > 10), stage + ': native field geometry must stay usable');
};
try {
  await prepareFixture();
  const url = `http://127.0.0.1:${server.address().port}/app/common/search/search.nl?id=42`;
  if (engine === 'chrome') {
    browser = await chromium.launch({channel:'chromium',headless:true});
    close = () => browser.close();
    const page = await browser.newPage({viewport:{width:1200,height:850}});
    const pageErrors = [], consoleMessages = [];
    page.on('pageerror', error => pageErrors.push(String(error)));
    page.on('console', message => { if (['warning','error'].includes(message.type())) consoleMessages.push({level:message.type(),message:message.text()}); });
    browserHealth = () => ({pageErrors:[...pageErrors],console:[...consoleMessages]});
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort('blockedbyclient'));
    report.version = browser.version(); evaluate = (fn) => page.evaluate(fn);
    pointerClick = (selector) => page.locator(selector).click();
    escape = () => page.keyboard.press('Escape');
    searchFinder = (text) => page.locator('.nsp-field-finder-query').fill(text);
    resize = (width,height) => page.setViewportSize({width,height});
    rawScreenshot = (name) => page.screenshot({path:join(directory,name),caret:'initial'});
    await page.goto(url);
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(existingDriver())).build();
    close = () => browser.quit();
    await browser.manage().window().setRect({width:1200,height:950});
    report.version = String((await browser.getCapabilities()).get('browserVersion'));
    report.browserStreams = {pageErrors:null,console:null,limitation:'WebDriver streams unavailable; document health bootstrap checked'};
    evaluate = (fn) => browser.executeScript(fn);
    pointerClick = async (selector, shadow = false) => {
      const element = shadow
        ? await browser.executeScript('return document.querySelector("[data-nsp-field-finder-palette]").shadowRoot.querySelector(arguments[0])', selector)
        : await browser.findElement(By.css(selector));
      await element.click();
    };
    escape = () => browser.actions().sendKeys(Key.ESCAPE).perform();
    searchFinder = async (text) => {
      const query = await browser.executeScript('return document.querySelector("[data-nsp-field-finder-palette]").shadowRoot.querySelector(".nsp-field-finder-query")');
      // WebDriver clear() blurs search inputs in Firefox. Use real editing
      // keys so query input events and subsequent Escape retain their target.
      await query.click();
      await browser.actions().keyDown(Key.CONTROL).sendKeys('a').keyUp(Key.CONTROL).sendKeys(Key.BACK_SPACE).perform();
      if (text) await query.sendKeys(text);
    };
    resize = (width,height) => browser.manage().window().setRect({width,height});
    rawScreenshot = async (name) => writeFileSync(join(directory,name), await browser.takeScreenshot(), 'base64');
    await browser.get(url);
  }
  await waitFor(() => Boolean(window.fixture));
  await evaluate(() => window.fixture.start());
  assert.equal((await evaluate(() => window.fixture.state())).locale.language, locale, 'Actual locale override');
  await check('Populated Results and Criteria controls stay visible through Finder inspection', async () => {
    await assertNativeVisible('before');
    for (const selector of [
      '[data-nsp-field-finder-target="inpt_rffield_15"][data-nsp-field-finder-launcher]',
      '[data-nsp-field-finder-target="inpt_filterfilter_3"][data-nsp-field-finder-launcher]',
    ]) {
      const activeInputId = selector.includes('rffield') ? 'inpt_rffield_15' : 'inpt_filterfilter_3';
      await pointerClick(selector);
      await waitFor(() => !document.querySelector('[data-nsp-field-finder-palette]').hidden);
      await assertNativeVisible('open ' + selector, activeInputId);
      await searchFinder('internal');
      await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').shadowRoot.querySelectorAll('.nsp-field-finder-row').length === 1);
      await assertNativeVisible('query ' + selector, activeInputId);
      await screenshot(selector.includes('rffield') ? 'populated-results-inspection.png' : 'populated-criteria-inspection.png');
      await pointerClick('[aria-label="Close Field Finder"]', true);
      await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
      await assertNativeVisible('close ' + selector);
      await pointerClick(selector);
      await waitFor(() => {
        const host = document.querySelector('[data-nsp-field-finder-palette]');
        return !host.hidden && host.shadowRoot.activeElement === host.shadowRoot.querySelector('.nsp-field-finder-query');
      });
      await assertNativeVisible('reopen ' + selector, activeInputId);
      await searchFinder('');
      await escape();
      await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
      await assertNativeVisible('Escape ' + selector);
    }
    assert.deepEqual(await evaluate(() => ({ writes: window.writeCalls, native: window.nativeCalls })), { writes: 0, native: 0 });
  });
  await check('Native-focus and empty-query Escape dismiss Finder without editing controls', async () => {
    for (const id of ['inpt_filterfilter_3','inpt_rffield_15']) {
      await pointerClick(`[data-nsp-field-finder-target="${id}"][data-nsp-field-finder-launcher]`);
      await waitFor(() => {
        const host=document.querySelector('[data-nsp-field-finder-palette]');
        return !host.hidden && host.shadowRoot.activeElement===host.shadowRoot.querySelector('.nsp-field-finder-query');
      });
      // Real pointer focus on the native control, not a synthetic key dispatch
      // or query focus that would miss the live Results failure.
      await pointerClick('#'+id);
      await waitFor(() => document.activeElement?.id==='inpt_filterfilter_3' || document.activeElement?.id==='inpt_rffield_15');
      assert.equal(await evaluate(() => document.activeElement?.id),id);
      assert.deepEqual(await evaluate(() => {
        const host=document.querySelector('[data-nsp-field-finder-palette]');
        return {hidden:host.hidden,target:host.dataset.nspFieldFinderTarget};
      }),{hidden:false,target:id},'Native focus must leave this Finder visible before Escape');
      await escape();
      await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
      await assertNativeVisible('native-focus Escape '+id);
      await screenshot('native-escape-'+id+'.png');
      await pointerClick(`[data-nsp-field-finder-target="${id}"][data-nsp-field-finder-launcher]`);
      await searchFinder('zzzz no matching native field');
      await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').shadowRoot.querySelectorAll('.nsp-field-finder-row').length===0);
      assert.equal(await evaluate(() => document.querySelector('[data-nsp-field-finder-palette]').hidden),false,'Empty-query Finder must be visible before Escape');
      await escape();
      await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
      await assertNativeVisible('empty-query Escape '+id);
      await screenshot('empty-query-escape-'+id+'.png');
      await pointerClick(`[data-nsp-field-finder-target="${id}"][data-nsp-field-finder-launcher]`);
      await searchFinder('');
      await pointerClick('[aria-label="Close Field Finder"]',true);
      await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
    }
    assert.deepEqual(await evaluate(() => ({writes:window.writeCalls,snapshots:window.snapshotCalls,native:window.nativeCalls})),{writes:0,snapshots:0,native:0});
  });
  // The live defect: native Results content at 11 painted above the Finder's
  // former panel layer at 10. Assert paint/hit behavior, not a particular token.
  await check('Results Finder paints above native Results content and below native menus', async () => {
    const before = await evaluate(() => ['inpt_filterfilter_3', 'inpt_rffield_15'].map(id => document.getElementById(id).value));
    await pointerClick('[data-nsp-field-finder-target="inpt_rffield_15"][data-nsp-field-finder-launcher]');
    await waitFor(() => !document.querySelector('[data-nsp-field-finder-palette]').hidden);
    await waitFor(() => {
      const root=document.querySelector('[data-nsp-field-finder-palette]').shadowRoot;
      return root.activeElement===root.querySelector('.nsp-field-finder-query');
    });
    const geometry = await evaluate(() => window.fixture.geometry());
    assert.equal(geometry.titleVisible, true, 'Results Finder must paint above native wrapper z-index 11');
    assert.equal(await evaluate(() => {
      const host = document.querySelector('[data-nsp-field-finder-palette]');
      return ['.nsp-field-finder-query', '[aria-label="Close Field Finder"]', '.nsp-field-finder-row'].every(selector => {
        const control = host.shadowRoot.querySelector(selector), rect = control.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === host;
      });
    }), true, 'Search, Close and field rows must receive pointers above native Results content');
    assert.equal(await evaluate(() => {
      const host = document.querySelector('[data-nsp-field-finder-palette]');
      return Number(getComputedStyle(host).zIndex) <= 99;
    }), true, 'Finder must remain below the native menu band');
    await evaluate(() => {
      const title = document.querySelector('[data-nsp-field-finder-palette]').shadowRoot.querySelector('.nsp-field-finder-toolbar-title').getBoundingClientRect();
      const menu = document.querySelector('#native-menu');
      menu.style.left = title.x + 'px'; menu.style.top = title.y + 'px'; menu.hidden = false;
    });
    assert.equal(await evaluate(() => {
      const menu = document.querySelector('#native-menu'), rect = menu.getBoundingClientRect();
      return document.elementFromPoint(rect.x + 5, rect.y + 5) === menu;
    }), true, 'Native menu must retain pointer precedence above Finder');
    await screenshot('results-native-menu-precedence.png');
    await evaluate(() => { document.querySelector('#native-menu').hidden = true; });
    assert.equal((await evaluate(() => window.fixture.geometry())).titleVisible, true);
    await screenshot('results-over-native-wrapper.png');
    await pointerClick('[aria-label="Close Field Finder"]', true);
    await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
    await pointerClick('[data-nsp-field-finder-target="inpt_rffield_15"][data-nsp-field-finder-launcher]');
    await waitFor(() => !document.querySelector('[data-nsp-field-finder-palette]').hidden);
    // Reopening defers query focus until the next task. Send Escape only once
    // the real keyboard target has received focus, not merely on visibility.
    await waitFor(() => {
      const root = document.querySelector('[data-nsp-field-finder-palette]').shadowRoot;
      return root.activeElement === root.querySelector('.nsp-field-finder-query');
    });
    await escape();
    await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
    assert.ok(await evaluate(() => window.trustedFinderPointers >= 3), 'Launcher and Close must receive real pointer gestures');
    assert.deepEqual(await evaluate(() => ['inpt_filterfilter_3', 'inpt_rffield_15'].map(id => document.getElementById(id).value)), before);
    assert.deepEqual(await evaluate(() => ({ writes: window.writeCalls, native: window.nativeCalls })), { writes: 0, native: 0 });
  });
  await check('Criteria and Results use aligned readable tracks at desktop and narrow widths', async () => {
    report.geometry=[];
    for (const width of [1200,700]) {
      await resize(width,850);
      for (const target of ['inpt_filterfilter_3','inpt_rffield_15']) {
        await evaluate(() => document.querySelector('[data-nsp-field-finder-palette]')?.dispatchEvent(new Event('nsp-field-finder-close')));
        await pointerClick(`[data-nsp-field-finder-target="${target}"][data-nsp-field-finder-launcher]`);
        await waitFor(() => !document.querySelector('[data-nsp-field-finder-palette]').hidden);
        await waitFor(() => {
          const root=document.querySelector('[data-nsp-field-finder-palette]').shadowRoot;
          return root.activeElement===root.querySelector('.nsp-field-finder-query');
        });
        const geometry=await evaluate(() => window.fixture.geometry());
        report.geometry.push(geometry);
        await screenshot(`${target.includes('filterfilter')?'criteria':'results'}-${width}.png`);
        const narrow=geometry.viewportWidth<=760;
        assert.equal(geometry.tracks,target.includes('filterfilter')?(narrow?4:5):(narrow?5:6),JSON.stringify(geometry));
        assert.ok(geometry.labelWidth>100,`Field labels must stay readable: ${JSON.stringify(geometry)}`);
        assert.ok(geometry.x>=11 && geometry.y>=11 && geometry.right<=geometry.viewportWidth-11 && geometry.bottom<=geometry.viewportHeight-11,`Finder must fit viewport: ${JSON.stringify(geometry)}`);
        assert.equal(geometry.titleVisible,true,'Finder heading must not be painted behind another surface');
        assert.equal(geometry.status,expectedHelp,'Actual packaged localized neutral prerequisites');
        assert.doesNotMatch(geometry.status,/^(enable|activate|activez|activer)\b/i,'Help must not assert disabled state or instruct activation');
        assert.match(geometry.status,locale==='fr'?/nécessitent/:/require/,'Neutral prerequisite wording');
        const footer=geometry.footer;
        assert.ok(footer.width>0 && footer.height>0,'Prerequisite footer is rendered');
        assert.ok(footer.x>=geometry.x && footer.right<=geometry.right && footer.y>=geometry.y && footer.bottom<=geometry.bottom,`Footer inside palette: ${JSON.stringify(geometry)}`);
        assert.ok(footer.x>=0 && footer.right<=geometry.viewportWidth && footer.y>=0 && footer.bottom<=geometry.viewportHeight,'Footer inside actual viewport');
        assert.ok(footer.y>=geometry.grid.bottom-.5,'Footer must not overlap result grid/rows');
        assert.ok(footer.scrollHeight<=footer.clientHeight,'Footer must not vertically clip localized help');
        assert.ok(geometry.textRects.length>0 && geometry.textRects.every(rect=>rect.x>=footer.x-.5 && rect.right<=footer.right+.5 && rect.y>=footer.y-.5 && rect.bottom<=footer.bottom+.5),'Every localized text line fits footer');
        await assertNativeVisible(`${locale} geometry ${width} ${target}`,target);
      }
    }
    await evaluate(() => document.querySelector('[data-nsp-field-finder-palette]').dispatchEvent(new Event('nsp-field-finder-close')));
    await resize(1200,850);
  });
  await check('Results magnifier repeatedly opens and closes without native edits', async () => {
    const before=await evaluate(() => ['inpt_filterfilter_3','inpt_rffield_15'].map(id=>document.getElementById(id).value));
    for(let attempt=0;attempt<12;attempt++) {
      await evaluate(() => document.querySelector('[data-nsp-field-finder-target="inpt_rffield_15"][data-nsp-field-finder-launcher]').click());
      await waitFor(() => !document.querySelector('[data-nsp-field-finder-palette]').hidden);
      assert.equal(await evaluate(() => document.querySelector('[data-nsp-field-finder-palette]').dataset.nspFieldFinderTarget),'inpt_rffield_15');
      await evaluate(() => document.querySelector('[data-nsp-field-finder-palette]').shadowRoot.querySelector('[aria-label="Close Field Finder"]').click());
      await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
    }
    assert.deepEqual(await evaluate(() => ['inpt_filterfilter_3','inpt_rffield_15'].map(id=>document.getElementById(id).value)),before);
    assert.deepEqual(await evaluate(() => ({writes:window.writeCalls,native:window.nativeCalls})),{writes:0,native:0});
  });
  await check('Real Finder mount remains usable and isolated in Shadow DOM', async () => {
    await pointerClick('[data-nsp-field-finder-target="inpt_rffield_15"][data-nsp-field-finder-launcher]');
    await waitFor(() => !document.querySelector('[data-nsp-field-finder-palette]').hidden);
    await waitFor(() => {
      const root=document.querySelector('[data-nsp-field-finder-palette]').shadowRoot;
      return root.activeElement===root.querySelector('.nsp-field-finder-query');
    });
    assert.equal(await evaluate(() => document.querySelector('[data-nsp-field-finder-palette]').shadowRoot.querySelectorAll('.nsp-field-finder-row').length), 3);
    const initialStatus=await evaluate(() => window.fixture.state().status);
    assert.equal(initialStatus,expectedHelp,'Initial actual localized prerequisites');
    await screenshot('finder-open.png');
    await searchFinder('Display Name');
    await waitFor(() => {const labels=[...document.querySelector('[data-nsp-field-finder-palette]').shadowRoot.querySelectorAll('.nsp-field-finder-label-text')];return labels.length===1 && labels[0].textContent==='Display Name'});
    await pointerClick('.nsp-field-finder-row .nsp-field-finder-label-text',true);
    await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').shadowRoot.querySelector('.nsp-field-finder-status').textContent.includes('[content-runtime]'));
    const blockedStatus=await evaluate(() => window.fixture.state().status);
    assert.notEqual(blockedStatus,initialStatus,'Actual operation outcome replaces prerequisite help');
    assert.ok(blockedStatus.startsWith(expectedBlocked),'Actual localized service refusal');
    assert.match(blockedStatus,/\[content-runtime\]/,'Actual inactive runtime stage, no fabricated provider');
    assert.equal(await evaluate(() => window.nativeCalls), 0);
    await screenshot('draft-edit-blocked.png');
    for(const query of ['internal','']) {
      await searchFinder(query);
      await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').shadowRoot.querySelectorAll('.nsp-field-finder-row').length>0);
      assert.equal(await evaluate(() => window.fixture.state().status),blockedStatus,'Ordinary filtering preserves authoritative refusal');
    }
    await pointerClick('[aria-label="Close Field Finder"]',true);
    await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
    await pointerClick('[data-nsp-field-finder-target="inpt_rffield_15"][data-nsp-field-finder-launcher]');
    await waitFor(() => {const host=document.querySelector('[data-nsp-field-finder-palette]');return !host.hidden && host.shadowRoot.activeElement===host.shadowRoot.querySelector('.nsp-field-finder-query')});
    assert.equal(await evaluate(() => window.fixture.state().status),blockedStatus,'Reopening preserves authoritative refusal');
    await assertNativeVisible('refusal survives filter/reopen','inpt_rffield_15');
    assert.deepEqual(await evaluate(() => ({writes:window.writeCalls,snapshots:window.snapshotCalls,native:window.nativeCalls})),{writes:0,snapshots:0,native:0},'No typed/native writer dispatch or snapshot');
    report.refusal={initial:initialStatus,blocked:blockedStatus,diagnostic:'content-runtime',limits:'Actual service refusal in localhost synthetic form; no native account authority or MAIN execution'};
    await screenshot('draft-edit-blocked-reopen.png');
    await escape();await waitFor(() => document.querySelector('[data-nsp-field-finder-palette]').hidden);
  });
  await check('Inspection keeps sibling field highlight and native selected value', async () => {
    await evaluate(() => window.fixture.inspect());
    assert.equal(await evaluate(() => document.querySelector('#currency').getAttribute('style') === window.siblingStyle), true);
    assert.equal(await evaluate(() => document.querySelector('#currency').value), '2');
    await screenshot('inspection-coexistence.png');
  });
  await check('Related async rendering retains real keyboard focus and respects peer Escape ownership', async () => {
    await evaluate(()=>window.fixture.relatedCatalog());
    await pointerClick('[data-nsp-field-finder-target="inpt_rffield_15"][data-nsp-field-finder-launcher]');
    await waitFor(()=>{const host=document.querySelector('[data-nsp-field-finder-palette]');return !host.hidden && host.shadowRoot.activeElement===host.shadowRoot.querySelector('.nsp-field-finder-query');});
    await searchFinder('');
    await pointerClick('[aria-label="Expand System Notes"]',true);
    await waitFor(()=>window.fixture.relatedPending());
    assert.equal((await evaluate(()=>window.fixture.state())).active.label,'Expand System Notes');
    await evaluate(()=>window.fixture.finishRelated());
    await waitFor(()=>document.querySelector('[data-nsp-field-finder-palette]').shadowRoot.querySelectorAll('.nsp-field-finder-related-child').length===12);
    const expanded=await evaluate(()=>window.fixture.state());
    assert.equal(expanded.active.label,'Collapse System Notes');assert.equal(expanded.active.expanded,'true');
    await screenshot('related-async-focused.png');
    await evaluate(()=>window.fixture.openPeer());
    await escape();
    await waitFor(()=>!document.querySelector('[data-nsp-overlay-owner="finder-focus-fixture-peer"]'));
    assert.equal((await evaluate(()=>window.fixture.state())).hidden,false,'Peer Escape must not close Finder');
    await pointerClick('[aria-label="Collapse System Notes"]',true);
    await escape();
    await waitFor(()=>document.querySelector('[data-nsp-field-finder-palette]').hidden);
    assert.equal((await evaluate(()=>window.fixture.state())).active.id,'inpt_rffield_15','Owned dismissal returns to current native input');
    await assertNativeVisible('Related Escape','inpt_rffield_15');
    await pointerClick('[data-nsp-field-finder-target="inpt_rffield_15"][data-nsp-field-finder-launcher]');
    await waitFor(()=>{const host=document.querySelector('[data-nsp-field-finder-palette]');return !host.hidden && host.shadowRoot.activeElement===host.shadowRoot.querySelector('.nsp-field-finder-query');});
    await pointerClick('[aria-label="Expand Line System Notes"]',true);
    await waitFor(()=>window.fixture.relatedPending());
    await pointerClick('#inpt_filterfilter_3');
    await evaluate(()=>window.fixture.finishRelated());
    await waitFor(()=>document.querySelector('[data-nsp-field-finder-palette]').hidden);
    assert.equal((await evaluate(()=>window.fixture.state())).active.id,'inpt_filterfilter_3','Outside pointer/native focus is not reclaimed');
    assert.deepEqual(await evaluate(()=>({writes:window.writeCalls,snapshots:window.snapshotCalls,native:window.nativeCalls,requests:window.fixture.state().relatedRequests})),{writes:0,snapshots:0,native:0,requests:2});
    await screenshot('related-outside-focus.png');
  });
  await check('Disable removes action, wrapper, separator and palette; retained action is inert', async () => {
    await evaluate(() => window.fixture.retain());
    await evaluate(() => window.fixture.stop());
    await assertNativeVisible('disable');
    await evaluate(() => { window.fixture.clickRetained(); document.querySelector('#native-bottom').click(); });
    await new Promise(done => setTimeout(done, 120));
    assert.deepEqual(await evaluate(() => ({ owned:document.querySelectorAll('[data-nsp-remove-results-below], [data-nsp-remove-results-below-host], [data-nsp-remove-results-below-separator], [data-nsp-field-finder-palette], [data-nsp-field-finder-launcher], [data-nsp-overlay-owner="field-option-inspector"]').length,
      writes:window.writeCalls, native:window.nativeCalls, sibling:document.querySelector('#currency').getAttribute('style') === window.siblingStyle,
      highlighted:document.querySelector('#currency').hasAttribute('data-nsp-field-highlight')})), {owned:0,writes:0,native:1,sibling:true,highlighted:true});
    await screenshot('disabled.png');
  });
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during fixture run');
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.error = String(error); report.errors.push(String(error.stack || error)); process.exitCode=1; console.error(error);
  try { report.focusAtFailure = await evaluate?.(() => {
    const host = document.querySelector('[data-nsp-field-finder-palette]');
    return { document: document.activeElement?.outerHTML.slice(0, 400), shadow: host?.shadowRoot?.activeElement?.outerHTML.slice(0, 400), query: host?.shadowRoot?.querySelector('.nsp-field-finder-query')?.value, target: host?.dataset.nspFieldFinderTarget, hidden: host?.hidden };
  }); } catch (diagnosticError) { report.errors.push('Failure focus diagnostic: '+String(diagnosticError)); }
  if (rawScreenshot && evaluate) { try { await screenshot('failure.png'); } catch (captureError) { report.errors.push('Failure screenshot: '+String(captureError)); } }
} finally {
  const failure = (stage,error) => { report.errors.push(stage+': '+String(error)); report.result='failed'; process.exitCode=1; };
  if (evaluate) {
    try {
      await evaluate(async () => { window.fixture?.clearSibling(); await window.fixture?.stop(); });
      await assertNativeVisible('final cleanup');
      report.finalCleanup = await evaluate(() => ({owned:document.querySelectorAll('[data-nsp-remove-results-below], [data-nsp-remove-results-below-host], [data-nsp-remove-results-below-separator], [data-nsp-field-finder-palette], [data-nsp-field-finder-launcher], [data-nsp-overlay-owner="field-option-inspector"]').length,state:window.fixture.state()}));
      assert.equal(report.finalCleanup.owned,0,'Final owned surface cleanup');
      assert.equal(report.finalCleanup.state.writes,0,'No writer dispatch after cleanup');
      assert.equal(report.finalCleanup.state.snapshots,0,'No native snapshot dispatch');
      report.finalHealth=await health();
      await evaluate(() => window.fixture.disposeLocale());
    } catch (error) { failure('Final document cleanup/health',error); }
  }
  try { await close?.(); report.browserClosed=Boolean(close); } catch (error) { report.browserClosed=false; failure('Browser close',error); }
  try { if (server?.listening) await new Promise((done,reject) => server.close(error => error?reject(error):done())); report.serverClosed=true; } catch (error) { report.serverClosed=false; failure('Server close',error); }
  try {
    report.sourceFingerprintAfter=sourceFingerprint(process.cwd());
    report.fixtureFingerprintAfter=fingerprintPaths(process.cwd(),['tools/browser-field-option-lifecycle.mjs']);
    assert.equal(report.sourceFingerprintAfter,report.sourceFingerprint,'Source changed during fixture run');
    assert.equal(report.fixtureFingerprintAfter,report.fixtureFingerprint,'Fixture tooling changed during run');
  } catch (error) { failure('Freshness',error); }
  report.finishedAt=new Date().toISOString();writeReport();
}

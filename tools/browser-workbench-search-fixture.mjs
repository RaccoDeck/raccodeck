// Anonymous source-component probe only. Never connects to an installed extension/account.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder, By, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const engine = process.argv[2];
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox <fresh .local report root> --locale en|fr [--firefox-driver existingpath]');
assert.ok(process.argv[3] && !process.argv[3].startsWith('--'), 'Explicit fresh report root required');
const options = new Map();
for (let i = 4; i < process.argv.length; i += 2) {
  const key = process.argv[i], value = process.argv[i + 1];
  assert.ok(['--locale', '--firefox-driver'].includes(key) && value && !options.has(key), 'Invalid optional arguments');
  options.set(key, value);
}
const locale = options.get('--locale');
assert.ok(['en', 'fr'].includes(locale), 'Explicit --locale en|fr required');
assert.ok(engine === 'firefox' || !options.has('--firefox-driver'), 'Driver option is Firefox only');
const directory = resolve(process.argv[3], engine);
const privateRelative = relative(resolve('.local'), directory);
assert.ok(privateRelative && privateRelative !== '..' && !privateRelative.startsWith(`..${sep}`) && !isAbsolute(privateRelative), 'Reports must stay below .local');
assert.equal(existsSync(directory), false, 'Existing reports preserved; choose a fresh report root');
mkdirSync(dirname(directory), { recursive: true });
mkdirSync(directory);
const toolPaths = ['tools/browser-workbench-search-fixture.mjs', 'tools/qualification-fingerprint.mjs'];
const path = value => JSON.stringify(resolve(value).replaceAll('\\', '/'));
const catalog = JSON.parse(readFileSync(resolve(`public/_locales/${locale}/messages.json`), 'utf8'));
const report = {
  engine, locale, startedAt: new Date().toISOString(), result: 'running', environment: 'anonymous-localhost-source-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), toolPaths),
  checks: [], screenshots: [], errors: [],
  limitations: [
    'Actual Vite-built Workbench presenter, catalog metadata, locale catalogs, lifecycle, theme and overlay manager. Direct presentation is fixture setup, not launch-policy acceptance.',
    'Only the feature loader renders an authored panel with textarea/nested scroll marker; no real feature implementation or activation runs.',
    'WXT read/storage subscriptions are local doubles. Runtime sends, storage writes, launchFeature and resolveFeatureLaunch refuse/count any attempt; no success provider/receiver is invented.',
    'Anonymous disposable browser profiles, synthetic localhost form only; no installed artifact, authenticated account, native NetSuite, IME or mobile claim.',
    'Firefox requires existing explicit/PATH geckodriver, never a download. Its browser console streams are unavailable; early document errors/rejections/CSP/warnings are checked.',
    'Cleanup observes host/claim DOM, real observer diagnostics, adapter subscriptions and stale input effects; it does not enumerate every private browser listener.',
  ],
};
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
save();

// All DOM mutation in this entry belongs to the explicitly authored synthetic
// panel/setup. Search interaction below uses pointer/keyboard browser APIs only.
const entry = `
import { presentWorkbench } from ${path('src/core/ui-kit/workbench.tsx')};
import { contentFeatureRegistry } from ${path('src/core/content-feature-registry.ts')};
import { setTestLocale, getLocaleSnapshot, disposeLocaleRuntime } from ${path('src/ui/i18n.ts')};
import { getObserverBusDiagnostics } from ${path('src/core/observer/observer-bus.ts')};
let input, panel, textarea, scroll, oldInput;
const root=()=>document.getElementById('nsp-command-center')?.shadowRoot;
const search=()=>root()?.querySelector('[data-nsp-workbench-search]');
function scrollGeometry(element){
  if(!element)return null;
  const bounds=element.getBoundingClientRect(),last=element.lastElementChild?.getBoundingClientRect();
  return {top:bounds.top,bottom:bounds.bottom,x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2,clientHeight:element.clientHeight,scrollHeight:element.scrollHeight,scrollTop:element.scrollTop,lastTop:last?.top,lastBottom:last?.bottom};
}
window.fixtureCounters={launch:0,authorization:0,runtime:0,writes:0,subscriptions:0,mounts:0,disposed:0,native:0,peer:0};
const native=document.getElementById('native-reference'),peer=document.getElementById('peer-control');
document.getElementById('native-click').addEventListener('click',()=>window.fixtureCounters.native++);
peer.addEventListener('click',()=>window.fixtureCounters.peer++);
window.fixture={
  start(){setTestLocale(${JSON.stringify(locale)});},
  open(docked=false){presentWorkbench({initialFeatureId:'page-diagnostics',docked,context:{url:location.href,frame:{isTopFrame:true}}});},
  capture(){input=search();panel=root().querySelector('[data-search-fixture-panel]');textarea=panel.querySelector('textarea');scroll=panel.querySelector('[data-search-fixture-scroll]');textarea.value='Synthetic nested draft retained';scroll.scrollTop=73;},
  retain(){oldInput=search();},
  probeRetired(){if(!oldInput||oldInput.isConnected)throw Error('Expected detached retained search');oldInput.value='retired-input-must-not-affect-current';oldInput.dispatchEvent(new Event('input',{bubbles:true}));},
  frames(){return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));},
  disposeLocale(){disposeLocaleRuntime();},
  state(){const r=root(),s=search(),p=r?.querySelector('[data-search-fixture-panel]'),t=p?.querySelector('textarea'),v=p?.querySelector('[data-search-fixture-scroll]'),w=r?.querySelector('.workbench'),b=w?.getBoundingClientRect();
    return {locale:getLocaleSnapshot(),hostCount:document.querySelectorAll('#nsp-command-center').length,
      claims:[...document.querySelectorAll('[data-nsp-overlay-owner]')].map(e=>e.getAttribute('data-nsp-overlay-owner')),
      busy:w?.getAttribute('aria-busy'),docked:w?.classList.contains('is-docked')??false,
      compact:r?.querySelector('.workbench-grid')?.classList.contains('workbench-grid-compact')??null,
      rail:!!r?.querySelector('[data-nsp-feature-rail]'),rows:[...r?.querySelectorAll('.feature-list [data-feature-id]')??[]].map(e=>e.dataset.featureId),
      rowGeometry:[...r?.querySelectorAll('.feature-list [data-feature-id]')??[]].map(e=>({id:e.dataset.featureId,height:e.getBoundingClientRect().height})),
      listGeometry:scrollGeometry(r?.querySelector('.feature-list')),
      recommendationsGeometry:scrollGeometry(r?.querySelector('.icon-grid')),
      railBottom:r?.querySelector('.feature-rail')?.getBoundingClientRect().bottom,
      mainTop:r?.querySelector('.workbench-main')?.getBoundingClientRect().top,
      input:{value:s?.value??null,start:s?.selectionStart??null,end:s?.selectionEnd??null,same:!!s&&s===input,connected:s?.isConnected??false,focused:!!s&&r.activeElement===s},
      active:r?.activeElement?.getAttribute('data-search-fixture-textarea')!==null&&r?.activeElement?.tagName==='TEXTAREA'?'panel':r?.activeElement===s&&s?'search':document.activeElement?.id??null,
      panel:{same:!!p&&p===panel,textareaSame:!!t&&t===textarea,scrollSame:!!v&&v===scroll,value:t?.value??null,scroll:v?.scrollTop??null},
      retiredConnected:oldInput?.isConnected??null,counts:{...window.fixtureCounters},observer:getObserverBusDiagnostics(),
      native:{same:document.getElementById('native-reference')===native,value:native.value,html:native.outerHTML,peerSame:document.getElementById('peer-control')===peer},
      nativeFocused:document.activeElement===native,
      labels:{search:r?.querySelector('.workbench-search-label')?.textContent,browse:r?.querySelector('[data-nsp-workbench-browse-all]')?.textContent},
      bounds:b?{left:b.left,right:b.right,top:b.top,bottom:b.bottom}:null,viewport:{width:innerWidth,height:innerHeight},overflow:document.body.scrollWidth>innerWidth,
      launchers:contentFeatureRegistry.filter(f=>f.surface==='launcher'&&f.runtime!=='background').map(f=>f.id)};
  }
};`;
const bootstrap = `
const health=window.fixtureHealth={installed:true,errors:[],console:[],policyViolations:[]};
const describe=x=>{try{return x instanceof Error?String(x.stack||x):typeof x==='string'?x:JSON.stringify(x)}catch{return '[unserializable]'}};
window.addEventListener('error',e=>health.errors.push(String(e.error?.stack||e.message||'Resource error')),true);
window.addEventListener('unhandledrejection',e=>health.errors.push(describe(e.reason)));
for(const level of ['warn','error']){const previous=console[level];console[level]=function(...args){health.console.push({level,message:args.map(describe).join(' ')});return Reflect.apply(previous,this,args)}}
document.addEventListener('securitypolicyviolation',e=>health.policyViolations.push({directive:e.effectiveDirective,blocked:e.blockedURI}));`;

let server, browser, evaluate, click, type, press, resize, rawScreenshot, close, wheel;
let streams = () => ({ errors: null, console: null });
function existingDriver() {
  const explicit = options.get('--firefox-driver');
  const candidates = explicit ? [resolve(explicit)] : (process.env.PATH ?? '').split(delimiter).map(folder => join(folder, process.platform === 'win32' ? 'geckodriver.exe' : 'geckodriver'));
  const found = candidates.find(candidate => existsSync(candidate));
  assert.ok(found, 'Existing --firefox-driver or PATH geckodriver required; downloads forbidden');
  return found;
}
const waitFor = async fn => {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await evaluate(fn)) return; await new Promise(done => setTimeout(done, 40)); }
  throw new Error('Expected fixture state did not settle within 12 seconds');
};
const state = () => evaluate(() => window.fixture.state());
async function health() {
  const h = await evaluate(() => window.fixtureHealth);
  assert.equal(h?.installed, true);
  for (const key of ['errors', 'console', 'policyViolations']) assert.deepEqual(h[key], [], key);
  const browserStreams = streams();
  for (const value of Object.values(browserStreams)) if (value !== null) assert.deepEqual(value, []);
  const value = await state();
  for (const key of ['launch', 'authorization', 'runtime', 'writes']) assert.equal(value.counts[key], 0, key);
  assert.deepEqual(value.native, nativeBaseline);
  assert.equal(value.counts.native, nativeClicks);
  assert.equal(value.counts.peer, peerClicks);
  return { document: h, browserStreams };
}
async function screenshot(name) {
  const before = await state();
  await rawScreenshot(name);
  const after = await state();
  for (const key of ['input', 'panel', 'active', 'native', 'counts']) assert.deepEqual(after[key], before[key], `Screenshot preserves ${key}`);
  report.screenshots.push({ name, before, after }); save();
}
async function check(name, action) {
  try { await action(); report.checks.push({ name, result: 'passed', health: await health() }); }
  catch (error) { report.checks.push({ name, result: 'failed', error: String(error) }); throw error; }
  finally { save(); }
}
function editing(value, expected, rail) {
  assert.deepEqual(value.input, { value: expected, start: expected.length, end: expected.length, same: true, connected: true, focused: true });
  assert.equal(value.rail, rail); assert.equal(value.compact, !rail);
  assert.deepEqual(value.panel, panelBaseline);
}
function geometry(value) {
  assert.ok(value.bounds.left >= 0 && value.bounds.right <= value.viewport.width + 1);
  assert.ok(value.bounds.top >= 0 && value.bounds.bottom <= value.viewport.height + 1);
  assert.equal(value.overflow, false);
}
let nativeBaseline, panelBaseline, observerBaseline, nativeClicks = 0, peerClicks = 0;
try {
  await build({ configFile: false, logLevel: 'warn',
    define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), __RACCODECK_FEATURE_DEFAULTS__: JSON.stringify('off') },
    plugins: [{ name: 'workbench-search-explicit-fixture-adapters', enforce: 'pre',
      resolveId(id) {
        const normalized = id.replaceAll('\\', '/');
        if (id === 'workbench-search-fixture' || normalized === resolve('workbench-search-fixture').replaceAll('\\', '/')) return '\0search-entry';
        if (id === 'wxt/browser') return '\0search-browser';
        if (normalized.endsWith('/content-orchestrator')) return '\0search-launch';
        if (normalized.endsWith('/feature-launch-service')) return '\0search-policy';
        if (normalized.endsWith('/feature-loader')) return '\0search-loader';
        if (normalized.endsWith('/storage/feature-toggles')) return '\0search-storage';
        // Preserve real definition/manifest metadata; runtime entry imports in
        // catalog lazy loaders are deliberately not part of this shell probe.
        if (/module\.entry(?:\.ts)?$/.test(normalized)) return '\0search-unused-entry';
      },
      load(id) {
        if (id === '\0search-entry') return entry;
        if (id === '\0search-browser') return `const refuse=async()=>{window.fixtureCounters.writes++;throw Error('Fixture refuses storage writes')};export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},runtime:{sendMessage:async()=>{window.fixtureCounters.runtime++;throw Error('Fixture refuses runtime dispatch')}},storage:{local:{get:async()=>({}),set:refuse,remove:refuse},onChanged:{addListener(){},removeListener(){}}}};`;
        if (id === '\0search-launch') return `export const getLatestFeatureLaunchIntent=()=>({generation:0,pending:false});export const launchFeature=async()=>{window.fixtureCounters.launch++;return {ok:false,error:'Fixture refuses launch/activation'};};`;
        if (id === '\0search-policy') return `export const resolveFeatureLaunch=async()=>{window.fixtureCounters.authorization++;throw Error('Fixture does not supply launch authorization')};`;
        if (id === '\0search-storage') return `export const subscribeToFeatureStorage=()=>{window.fixtureCounters.subscriptions++;let active=true;return()=>{if(active){active=false;window.fixtureCounters.subscriptions--;}};};`;
        if (id === '\0search-unused-entry') return 'export default {};';
        if (id === '\0search-loader') return `export async function loadFeatureEntry(){return {renderPanel(container,context){window.fixtureCounters.mounts++;const panel=document.createElement('section');panel.dataset.searchFixturePanel='1';const label=document.createElement('label');label.textContent='Authored synthetic panel draft';const textarea=document.createElement('textarea');textarea.dataset.searchFixtureTextarea='1';label.append(textarea);const scroll=document.createElement('div');scroll.dataset.searchFixtureScroll='1';scroll.style.cssText='height:100px;overflow:auto';const marker=document.createElement('div');marker.style.height='600px';marker.textContent='Synthetic nested scroll marker';scroll.append(marker);panel.append(label,scroll);container.append(panel);context.scope.add(()=>{window.fixtureCounters.disposed++;panel.remove();});}};}`;
      },
    }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
      lib: { entry: 'workbench-search-fixture', formats: ['iife'], name: 'WorkbenchSearchFixture', fileName: () => 'fixture.js' },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
  const html = `<!doctype html><html lang="${locale}" data-theme="light"><head><meta charset="utf-8"><title>Anonymous Workbench source fixture</title><style>.nsp-workbench-fixture{margin:0;font:14px Arial;background:#f5f4f2}.nsp-workbench-fixture #native-strip{height:100px;box-sizing:border-box;padding:10px}.nsp-workbench-fixture #native-reference{width:150px}</style></head><body class="nsp-workbench-fixture"><div id="native-strip"><label>Synthetic reference<input id="native-reference" value="Native unchanged"></label><button id="native-click">Native reference click</button><button id="peer-control">Peer control</button></div><script src="/health.js"></script><script src="/fixture.js"></script></body></html>`;
  server = createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (req.url === '/fixture.js' || req.url === '/health.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(req.url === '/fixture.js' ? bundle : bootstrap); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (req.url !== '/') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; frame-src 'none'" }); res.end(html);
  });
  await new Promise((ready, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', ready); });
  const url = `http://127.0.0.1:${server.address().port}/`;
  report.url = url;
  if (engine === 'chrome') {
    browser = await chromium.launch({ channel: 'chromium', headless: true }); close = () => browser.close();
    const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
    const errors = [], consoleMessages = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('console', message => { if (['warning', 'error'].includes(message.type())) consoleMessages.push(message.text()); });
    streams = () => ({ errors: [...errors], console: [...consoleMessages] });
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort('blockedbyclient'));
    report.version = browser.version(); evaluate = fn => page.evaluate(fn);
    click = (selector, shadow = true) => page.locator(shadow ? `#nsp-command-center ${selector}` : selector).click();
    type = text => page.keyboard.type(text); press = key => page.keyboard.press(key);
    wheel = async (point, delta) => { await page.mouse.move(point.x, point.y); await page.mouse.wheel(0, delta); };
    resize = (width, height) => page.setViewportSize({ width, height });
    rawScreenshot = name => page.screenshot({ path: join(directory, name), caret: 'initial' });
    await page.goto(url);
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(existingDriver())).build();
    close = () => browser.quit();
    report.version = String((await browser.getCapabilities()).get('browserVersion'));
    evaluate = fn => browser.executeScript(fn);
    click = async (selector, shadow = true) => {
      const element = shadow ? await browser.executeScript('return document.getElementById("nsp-command-center").shadowRoot.querySelector(arguments[0])', selector) : await browser.findElement(By.css(selector));
      await element.click();
    };
    type = text => browser.actions().sendKeys(text).perform();
    wheel = (point, delta) => browser.actions().scroll(Math.round(point.x), Math.round(point.y), 0, delta, 'viewport', 100).perform();
    press = key => key === 'Control+a' ? browser.actions().keyDown(Key.CONTROL).sendKeys('a').keyUp(Key.CONTROL).perform() : browser.actions().sendKeys({ Backspace: Key.BACK_SPACE, Escape: Key.ESCAPE, Tab: Key.TAB }[key] ?? key).perform();
    resize = async (width, height) => {
      await browser.manage().window().setRect({ width, height });
      const actual = await evaluate(() => ({ width: innerWidth, height: innerHeight }));
      await browser.manage().window().setRect({ width: width + width - actual.width, height: height + height - actual.height });
    };
    rawScreenshot = async name => writeFileSync(join(directory, name), await browser.takeScreenshot(), 'base64');
    await browser.get(url); await resize(1200, 850);
  }
  await waitFor(() => !!window.fixture); await evaluate(() => window.fixture.start());
  nativeBaseline = (await state()).native; observerBaseline = (await state()).observer;
  assert.equal((await state()).locale.language, locale);
  const clear = async () => { await press('Control+a'); await press('Backspace'); };
  for (const width of [1200, 700]) for (const docked of [false, true]) {
    const mode = `${width}-${docked ? 'docked' : 'modal'}`;
    await resize(width, 850);
    await check(`${mode}: continuous keyboard search and clear preserve input/panel`, async () => {
      await click('#native-reference', false);
      await evaluate(docked ? () => window.fixture.open(true) : () => window.fixture.open(false));
      // Wait for the presenter's actual pending opening focus, not an arbitrary delay.
      await waitFor(() => window.fixture.state().busy === 'false' && window.fixture.state().input.focused);
      await evaluate(() => window.fixture.capture()); panelBaseline = (await state()).panel;
      assert.equal(panelBaseline.scroll, 73); assert.equal((await state()).docked, docked);
      assert.equal((await state()).labels.search, catalog.workbenchSearchLabel.message);
      editing(await state(), '', false); geometry(await state());
      await click('[data-nsp-workbench-search]'); // One focus pointer for this uninterrupted typing sequence.
      await type('Page Diagnostics');
      editing(await state(), 'Page Diagnostics', true);
      // EN exact phrase is required even in FR: metadata can legitimately yield no rows in FR.
      if (locale === 'en') assert.ok((await state()).rows.includes('page-diagnostics'));
      await screenshot(`${mode}-filtered.png`);
      await clear(); editing(await state(), '', false); await screenshot(`${mode}-cleared.png`);
      await type('   '); editing(await state(), '   ', false);
      await clear(); await type(' qzx-no-matching-feature-175 ');
      editing(await state(), ' qzx-no-matching-feature-175 ', true); assert.deepEqual((await state()).rows, []);
      await clear(); await type('page-diagnostics'); editing(await state(), 'page-diagnostics', true);
      assert.deepEqual((await state()).rows, ['page-diagnostics']);
      const singleResult = (await state()).rowGeometry;
      assert.equal(singleResult.length, 1);
      assert.ok(singleResult[0].height >= 32 && singleResult[0].height <= 80,
        `A two-line single launcher must remain a compact clickable row, not stretch through the rail: ${JSON.stringify(singleResult)}`);
      await clear(); editing(await state(), '', false);
    });
    await check(`${mode}: moving focus after first character has no deferred steal`, async () => {
      await type('P'); editing(await state(), 'P', true);
      await click('[data-search-fixture-textarea]');
      await evaluate(() => window.fixture.frames());
      assert.equal((await state()).active, 'panel'); assert.deepEqual((await state()).panel, panelBaseline);
      await click('[data-nsp-workbench-search]'); await clear(); editing(await state(), '', false);
    });
    await check(`${mode}: Browse all preserves the connected editor, panel and no-match semantics`, async () => {
      await click('[data-nsp-workbench-browse-all]');
      let value = await state(); assert.equal(value.rail, true); assert.deepEqual(value.rows, value.launchers); assert.deepEqual(value.panel, panelBaseline);
      assert.equal(value.input.same, true, 'Browse retains the actual search input');
      assert.equal(value.labels.browse, catalog.workbenchHideList.message);
      assert.ok(value.listGeometry.clientHeight > 0 && value.listGeometry.scrollHeight > value.listGeometry.clientHeight, 'Full catalogue retains its independent scrollport');
      await wheel(value.listGeometry, 50000);
      await waitFor(() => { const list=window.fixture.state().listGeometry; return list.scrollTop >= list.scrollHeight-list.clientHeight-1; });
      value = await state();
      assert.ok(value.listGeometry.lastTop >= value.listGeometry.top-1 && value.listGeometry.lastBottom <= value.listGeometry.bottom+1, 'Last launcher can be reached through real wheel input');
      assert.deepEqual(value.panel, panelBaseline);
      await screenshot(`${mode}-catalog-bottom.png`);
      await wheel(value.listGeometry, -50000);
      await waitFor(() => window.fixture.state().listGeometry.scrollTop <= 1);
      if (width === 700) {
        value = await state();
        assert.ok(value.listGeometry.bottom <= value.railBottom+1 && value.railBottom <= value.mainTop+1, 'Narrow rail and catalogue do not overlap the active feature');
        assert.ok(value.recommendationsGeometry.clientHeight >= 32 && value.recommendationsGeometry.bottom <= value.listGeometry.top+1, 'Recommendations have a visible separate scrollport');
        await wheel(value.recommendationsGeometry, 50000);
        await waitFor(() => { const region=window.fixture.state().recommendationsGeometry; return region.scrollTop >= region.scrollHeight-region.clientHeight-1; });
        value = await state();
        assert.ok(value.recommendationsGeometry.lastTop >= value.recommendationsGeometry.top-1 && value.recommendationsGeometry.lastBottom <= value.recommendationsGeometry.bottom+1, 'Last recommended shortcut is fully reachable through real wheel input');
        assert.equal(value.listGeometry.scrollTop, 0, 'Recommendations do not scroll the catalogue');
        assert.deepEqual(value.panel, panelBaseline);
        await screenshot(`${mode}-recommendations-bottom.png`);
        await wheel(value.recommendationsGeometry, -50000);
        await waitFor(() => window.fixture.state().recommendationsGeometry.scrollTop <= 1);
      }
      await click('[data-nsp-workbench-search]');
      await type('qzx-no-matching-feature-175'); assert.deepEqual((await state()).rows, []);
      await clear(); value = await state(); assert.equal(value.rail, true); assert.deepEqual(value.rows, value.launchers);
      await click('[data-nsp-workbench-browse-all]'); assert.equal((await state()).rail, false);
      assert.deepEqual((await state()).panel, panelBaseline);
      assert.equal((await state()).input.same, true);
      await click('[data-nsp-workbench-search]');
      await type('Page Diagnostics'); await screenshot(`${mode}-restored-filter.png`); geometry(await state());
      await evaluate(() => window.fixture.retain());
      if (docked) await click('[data-nsp-workbench-close]'); else await press('Escape');
      await waitFor(() => window.fixture.state().hostCount === 0 && window.fixture.state().counts.subscriptions === 0);
      assert.equal((await state()).claims.includes('command-center'), false);
      assert.equal((await state()).nativeFocused, true, 'Close restores the original synthetic reference focus');
      const observed = (await state()).observer;
      assert.equal(observed.activeRoots, observerBaseline.activeRoots); assert.equal(observed.activeSubscriptions, observerBaseline.activeSubscriptions); assert.equal(observed.callbackFailures, 0);
      await screenshot(`${mode}-cleanup.png`);
    });
    await check(`${mode}: close/reopen ignores retained old-node event`, async () => {
      await evaluate(docked ? () => window.fixture.open(true) : () => window.fixture.open(false));
      await waitFor(() => window.fixture.state().busy === 'false' && window.fixture.state().input.focused);
      await evaluate(() => window.fixture.capture()); const before = await state();
      await evaluate(() => window.fixture.probeRetired()); await evaluate(() => window.fixture.frames());
      const after = await state();
      for (const key of ['input', 'panel', 'rows', 'counts']) assert.deepEqual(after[key], before[key]);
      await click('[data-nsp-workbench-close]'); await waitFor(() => window.fixture.state().hostCount === 0);
      await click('#native-click', false); nativeClicks++; await click('#peer-control', false); peerClicks++;
    });
  }
  await evaluate(() => window.fixture.disposeLocale());
  assert.equal((await state()).counts.mounts, (await state()).counts.disposed);
  report.finalState = await state(); report.finalHealth = await health(); report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.errors.push(String(error?.stack ?? error)); process.exitCode = 1;
  try { if (rawScreenshot) await screenshot('failure.png'); } catch (captureError) { report.errors.push(`Failure capture: ${captureError}`); }
} finally {
  // Closing the disposable browser remains mandatory even when assertions fail.
  try {
    if (close) {
      await close();
      if (engine === 'chrome') assert.equal(browser.isConnected(), false, 'Disposable Chromium disconnected');
      // WebDriver quit resolves after the DELETE-session acknowledgement;
      // Chromium additionally exposes an explicit connection-state check.
      report.browserClosed = true;
      report.closureVerification = engine === 'chrome' ? 'close resolved; isConnected false' : 'WebDriver quit DELETE-session acknowledged';
    }
  } catch (error) { report.errors.push(`Browser closure: ${error}`); report.result = 'failed'; process.exitCode = 1; }
  try { if (server?.listening) { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); report.serverClosed = !server.listening; } } catch (error) { report.errors.push(`Server closure: ${error}`); report.result = 'failed'; process.exitCode = 1; }
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), toolPaths);
  if (report.sourceFingerprintAfter !== report.sourceFingerprint || report.fixtureFingerprintAfter !== report.fixtureFingerprint) {
    report.result = 'failed'; report.errors.push('Source or tool changed during qualification'); process.exitCode = 1;
  }
  report.finishedAt = new Date().toISOString(); save();
}

// Anonymous local source fixture: real snippet renderer inside real Workbench.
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
mkdirSync(dirname(directory), { recursive: true }); mkdirSync(directory);
const toolPaths = ['tools/browser-snippet-library-fixture.mjs', 'tools/qualification-fingerprint.mjs'];
const path = value => JSON.stringify(resolve(value).replaceAll('\\', '/'));
const catalog = JSON.parse(readFileSync(resolve(`public/_locales/${locale}/messages.json`), 'utf8'));
const expected = locale === 'fr'
  ? { label: 'Filtrer les snippets', empty: 'Aucun snippet ne correspond à ce filtre.' }
  : { label: 'Filter snippets', empty: 'No snippets match this filter.' };
const titles = ['Current record field values', 'Saved search load smoke read', 'SuiteQL SELECT template'];
const missingQuery = 'missing-snippet-fixture-178';
const report = {
  engine, locale, startedAt: new Date().toISOString(), result: 'running', environment: 'anonymous-localhost-source-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), toolPaths),
  checks: [], screenshots: [], errors: [],
  limitations: [
    'Actual Vite-built snippet-library entry and core snippet catalog rendered inside actual Workbench, locale, scope, theme and overlay manager. Direct presenter setup does not qualify feature launch authorization.',
    'Narrow feature-loader adapter delegates only snippet-library to its actual entry. Other runtime entries remain unloaded; real registry definitions/manifests are retained.',
    'WXT readlike storage and subscription doubles only. Runtime, writes, launchFeature and resolveFeatureLaunch refuse/count; no successful provider/receiver/activation is invented.',
    'No Copy control or clipboard API is invoked, and no snippet is executed. Built-in string-includes fixture checks are not execution tests or security certification.',
    'Disposable anonymous browser and localhost synthetic native controls only. No installed artifact, authenticated account, native NetSuite, IME or mobile proof.',
    'Firefox requires an existing explicit/PATH driver; downloads forbidden. Browser error/console streams unavailable there; early document health remains checked.',
    'Cleanup proves observable hosts/claims, observer diagnostics and subscription release, not exhaustive enumeration of private listeners.',
  ],
};
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
save();

// Setup opens the real presenter and captures references. No filter value/event
// mutations occur in evaluation: all filter editing is real keyboard input.
const entry = `
import { presentWorkbench } from ${path('src/core/ui-kit/workbench.tsx')};
import { setTestLocale, getLocaleSnapshot, disposeLocaleRuntime } from ${path('src/ui/i18n.ts')};
import { getObserverBusDiagnostics } from ${path('src/core/observer/observer-bus.ts')};
let capturedInput,capturedPanel;
const root=()=>document.getElementById('nsp-command-center')?.shadowRoot;
const filter=()=>root()?.querySelector('[data-testid="snippet-library-filter"]');
const box=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth};};
window.fixtureCounters={launch:0,authorization:0,runtime:0,writes:0,subscriptions:0,mounts:0,disposed:0,native:0,peer:0,panelButtons:0};
const native=document.getElementById('native-reference'),peer=document.getElementById('peer-control');
document.getElementById('native-click').addEventListener('click',()=>window.fixtureCounters.native++);
peer.addEventListener('click',()=>window.fixtureCounters.peer++);
document.addEventListener('click',event=>{if(event.composedPath().some(node=>node instanceof Element&&node.tagName==='BUTTON'&&node.closest('.nsp-snippet-library-panel')))window.fixtureCounters.panelButtons++;},true);
window.fixture={
  start(){setTestLocale(${JSON.stringify(locale)});},
  open(docked=false){presentWorkbench({initialFeatureId:'snippet-library',docked,context:{url:location.href,frame:{isTopFrame:true}}});},
  capture(){capturedInput=filter();capturedPanel=root()?.querySelector('.nsp-snippet-library-panel');if(!capturedInput||!capturedPanel)throw Error('Actual snippet panel/filter missing');},
  frames(){return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));},
  disposeLocale(){disposeLocaleRuntime();},
  state(){const r=root(),s=filter(),p=r?.querySelector('.nsp-snippet-library-panel'),list=p?.querySelector('[data-testid="snippet-library-list"]'),w=r?.querySelector('.workbench'),empty=p?.querySelector('[data-testid="snippet-library-empty"]');
    const cards=[...list?.querySelectorAll('article')??[]];
    const labels=s?[...s.labels??[]].map(e=>e.textContent?.trim()):[];
    return {locale:getLocaleSnapshot(),hostCount:document.querySelectorAll('#nsp-command-center').length,
      claims:[...document.querySelectorAll('[data-nsp-overlay-owner]')].map(e=>e.getAttribute('data-nsp-overlay-owner')),
      busy:w?.getAttribute('aria-busy'),docked:w?.classList.contains('is-docked')??false,
      openingFocused:!!r&&r.activeElement===r.querySelector('[data-nsp-workbench-search]'),
      input:{value:s?.value??null,start:s?.selectionStart??null,end:s?.selectionEnd??null,same:!!s&&s===capturedInput,connected:s?.isConnected??false,focused:!!s&&r.activeElement===s,labels,ariaLabel:s?.getAttribute('aria-label')??null,placeholder:s?.placeholder??null},
      labelGeometry:s?[...s.labels??[]].map(e=>({text:e.textContent?.trim(),bounds:box(e),display:getComputedStyle(e).display,visibility:getComputedStyle(e).visibility})):[],
      panel:{same:!!p&&p===capturedPanel,count:r?.querySelectorAll('.nsp-snippet-library-panel').length??0},
      rows:cards.map(e=>e.querySelector('strong')?.textContent),
      empty:{count:p?.querySelectorAll('[data-testid="snippet-library-empty"]').length??0,text:empty?.textContent?.trim()??null,hidden:empty?empty.hidden||getComputedStyle(empty).display==='none'||getComputedStyle(empty).visibility==='hidden':true,role:empty?.getAttribute('role')??null,live:empty?.getAttribute('aria-live')??null},
      counts:{...window.fixtureCounters},observer:getObserverBusDiagnostics(),
      native:{same:document.getElementById('native-reference')===native,value:native.value,html:native.outerHTML,peerSame:document.getElementById('peer-control')===peer},nativeFocused:document.activeElement===native,
      geometry:{workbench:box(w),panel:box(p),filter:box(s),list:box(list),empty:box(empty),cards:cards.map(box),stage:box(r?.querySelector('.feature-stage'))},
      viewport:{width:innerWidth,height:innerHeight},overflow:document.body.scrollWidth>innerWidth};
  }
};`;
const bootstrap = `
const health=window.fixtureHealth={installed:true,errors:[],console:[],policyViolations:[]};
const describe=x=>{try{return x instanceof Error?String(x.stack||x):typeof x==='string'?x:JSON.stringify(x)}catch{return '[unserializable]'}};
window.addEventListener('error',e=>health.errors.push(String(e.error?.stack||e.message||'Resource error')),true);
window.addEventListener('unhandledrejection',e=>health.errors.push(describe(e.reason)));
for(const level of ['warn','error']){const previous=console[level];console[level]=function(...args){health.console.push({level,message:args.map(describe).join(' ')});return Reflect.apply(previous,this,args)}}
document.addEventListener('securitypolicyviolation',e=>health.policyViolations.push({directive:e.effectiveDirective,blocked:e.blockedURI}));`;

let server, browser, evaluate, click, type, press, resize, rawScreenshot, close;
let nativeBaseline, observerBaseline, nativeClicks = 0, peerClicks = 0;
let streams = () => ({ errors: null, console: null });
function existingDriver() {
  const explicit = options.get('--firefox-driver');
  const candidates = explicit ? [resolve(explicit)] : (process.env.PATH ?? '').split(delimiter).map(folder => join(folder, process.platform === 'win32' ? 'geckodriver.exe' : 'geckodriver'));
  const found = candidates.find(candidate => existsSync(candidate));
  assert.ok(found, 'Existing --firefox-driver or PATH geckodriver required; downloads forbidden');
  return found;
}
const state = () => evaluate(() => window.fixture.state());
async function waitFor(fn) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await evaluate(fn)) return; await new Promise(done => setTimeout(done, 40)); }
  throw new Error('Expected source fixture state did not settle within 12 seconds');
}
async function health() {
  const h = await evaluate(() => window.fixtureHealth);
  assert.equal(h?.installed, true);
  for (const key of ['errors', 'console', 'policyViolations']) assert.deepEqual(h[key], [], key);
  const browserStreams = streams();
  for (const value of Object.values(browserStreams)) if (value !== null) assert.deepEqual(value, []);
  const value = await state();
  for (const key of ['launch', 'authorization', 'runtime', 'writes', 'panelButtons']) assert.equal(value.counts[key], 0, key);
  assert.deepEqual(value.native, nativeBaseline);
  assert.equal(value.counts.native, nativeClicks); assert.equal(value.counts.peer, peerClicks);
  return { document: h, browserStreams };
}
async function screenshot(name) {
  const before = await state(); await rawScreenshot(name); const after = await state();
  for (const key of ['input', 'panel', 'rows', 'empty', 'native', 'nativeFocused', 'counts']) assert.deepEqual(after[key], before[key], `Screenshot preserves ${key}`);
  report.screenshots.push({ name, before, after }); save();
}
async function check(name, action) {
  try { await action(); report.checks.push({ name, result: 'passed', health: await health() }); }
  catch (error) { report.checks.push({ name, result: 'failed', error: String(error) }); throw error; }
  finally { save(); }
}
function editing(value, query) {
  assert.equal(value.input.value, query); assert.equal(value.input.start, query.length); assert.equal(value.input.end, query.length);
  for (const key of ['same', 'connected', 'focused']) assert.equal(value.input[key], true, key);
  assert.deepEqual(value.panel, { same: true, count: 1 });
  assert.ok(value.input.labels.includes(expected.label), 'Visible associated label provides the accessible name');
  assert.ok(value.labelGeometry.some(label=>label.text===expected.label&&label.bounds.height>0&&label.bounds.width>0&&label.display!=='none'&&label.visibility==='visible'), 'Associated label is painted');
  if (value.input.ariaLabel !== null) assert.equal(value.input.ariaLabel, expected.label, 'ARIA override agrees with visible name');
  assert.equal(value.input.placeholder, catalog.snippetLibraryFilterPlaceholder.message);
}
function rows(value, expectedTitles) {
  assert.deepEqual(value.rows, expectedTitles);
  assert.ok(value.empty.count <= 1, 'Never duplicate empty-status nodes');
  if (expectedTitles.length === 0) {
    assert.equal(value.empty.count, 1); assert.equal(value.empty.hidden, false); assert.equal(value.empty.text, expected.empty);
    assert.equal(value.empty.role, 'status'); assert.equal(value.empty.live, 'polite');
  } else assert.equal(value.empty.hidden, true, 'Matched cards do not leave a visible empty message');
}
function geometry(value) {
  const b = value.geometry.workbench;
  assert.ok(b && b.left >= 0 && b.right <= value.viewport.width + 1 && b.top >= 0 && b.bottom <= value.viewport.height + 1, 'Shell fits actual viewport');
  assert.equal(value.overflow, false, 'Native document has no horizontal overflow');
  for (const key of ['stage', 'panel', 'filter', 'list']) {
    const item = value.geometry[key]; assert.ok(item && item.width > 0, `${key} has usable width`);
    assert.ok(item.scrollWidth <= item.clientWidth + 1, `${key} does not overflow horizontally: ${JSON.stringify(item)}`);
    assert.ok(item.left >= b.left - 1 && item.right <= b.right + 1, `${key} stays inside shell`);
  }
  if (!value.empty.hidden) {
    const item = value.geometry.empty;
    assert.ok(item.height > 0 && item.left >= b.left - 1 && item.right <= b.right + 1 && item.bottom <= b.bottom + 1, 'No-match status is visible inside shell');
  }
}

try {
  assert.equal(catalog.snippetLibraryFilterLabel?.message, expected.label, 'Actual packaged label');
  assert.equal(catalog.snippetLibraryNoMatches?.message, expected.empty, 'Actual packaged empty message');
  assert.ok(catalog.snippetLibraryFilterPlaceholder?.message, 'Actual packaged placeholder');
  await build({ configFile: false, logLevel: 'warn',
    define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), __RACCODECK_FEATURE_DEFAULTS__: JSON.stringify('off') },
    plugins: [{ name: 'snippet-library-explicit-source-fixture-adapters', enforce: 'pre',
      resolveId(id, importer) {
        const normalized = id.replaceAll('\\', '/');
        if (id === 'snippet-library-fixture' || normalized === resolve('snippet-library-fixture').replaceAll('\\', '/')) return '\0snippet-entry';
        if (id === 'wxt/browser') return '\0snippet-browser';
        if (normalized.endsWith('/content-orchestrator')) return '\0snippet-launch';
        if (normalized.endsWith('/feature-launch-service')) return '\0snippet-policy';
        if (normalized.endsWith('/feature-loader')) return '\0snippet-loader';
        if (normalized.endsWith('/storage/feature-toggles')) return '\0snippet-storage';
        // Only non-target runtime entry imports are omitted; definition/manifest
        // metadata and the target's complete actual entry remain unmodified.
        if (/module\.entry(?:\.ts)?$/.test(normalized) && !normalized.includes('/snippet-library/') && !importer?.replaceAll('\\', '/').includes('/snippet-library/')) return '\0snippet-unused-entry';
      },
      load(id) {
        if (id === '\0snippet-entry') return entry;
        if (id === '\0snippet-browser') return `const refuse=async()=>{window.fixtureCounters.writes++;throw Error('Fixture refuses storage writes')};export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},runtime:{sendMessage:async()=>{window.fixtureCounters.runtime++;throw Error('Fixture refuses runtime dispatch')}},storage:{local:{get:async()=>({}),set:refuse,remove:refuse},onChanged:{addListener(){},removeListener(){}}}};`;
        if (id === '\0snippet-launch') return `export const getLatestFeatureLaunchIntent=()=>({generation:0,pending:false});export const launchFeature=async()=>{window.fixtureCounters.launch++;return {ok:false,error:'Fixture refuses launch/activation'};};`;
        if (id === '\0snippet-policy') return `export const resolveFeatureLaunch=async()=>{window.fixtureCounters.authorization++;throw Error('Fixture supplies no launch authorization')};`;
        if (id === '\0snippet-storage') return `export const subscribeToFeatureStorage=()=>{window.fixtureCounters.subscriptions++;let active=true;return()=>{if(active){active=false;window.fixtureCounters.subscriptions--;}};};`;
        if (id === '\0snippet-unused-entry') return 'export default {};';
        if (id === '\0snippet-loader') return `import entry from ${path('src/modules/snippet-library/module.entry.ts')};export async function loadFeatureEntry(feature){if(feature.id!=='snippet-library')throw Error('Fixture refuses other feature panels');return {...entry,async renderPanel(container,context,helpers){window.fixtureCounters.mounts++;context.scope.add(()=>{window.fixtureCounters.disposed++;});return entry.renderPanel(container,context,helpers);}};}`;
      },
    }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
      lib: { entry: 'snippet-library-fixture', formats: ['iife'], name: 'SnippetLibraryFixture', fileName: () => 'fixture.js' },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
  const html = `<!doctype html><html lang="${locale}" data-theme="light"><head><meta charset="utf-8"><title>Anonymous snippet-library source fixture</title><style>.nsp-snippet-fixture{margin:0;font:14px Arial;background:#f5f4f2}.nsp-snippet-fixture #native-strip{height:100px;box-sizing:border-box;padding:10px}.nsp-snippet-fixture #native-reference{width:150px}</style></head><body class="nsp-snippet-fixture"><div id="native-strip"><label>Synthetic reference<input id="native-reference" value="Native unchanged"></label><button id="native-click">Native reference click</button><button id="peer-control">Peer control</button></div><script src="/health.js"></script><script src="/fixture.js"></script></body></html>`;
  server = createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (req.url === '/fixture.js' || req.url === '/health.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(req.url === '/fixture.js' ? bundle : bootstrap); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (req.url !== '/') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; frame-src 'none'" }); res.end(html);
  });
  await new Promise((ready, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', ready); });
  const url = `http://127.0.0.1:${server.address().port}/`; report.url = url;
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
    resize = (width, height) => page.setViewportSize({ width, height });
    rawScreenshot = name => page.screenshot({ path: join(directory, name), caret: 'initial' });
    await page.goto(url);
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(existingDriver())).build(); close = () => browser.quit();
    report.version = String((await browser.getCapabilities()).get('browserVersion'));
    evaluate = fn => browser.executeScript(fn);
    click = async (selector, shadow = true) => {
      const element = shadow ? await browser.executeScript('return document.getElementById("nsp-command-center").shadowRoot.querySelector(arguments[0])', selector) : await browser.findElement(By.css(selector));
      await element.click();
    };
    type = text => browser.actions().sendKeys(text).perform();
    press = key => key === 'Control+a' ? browser.actions().keyDown(Key.CONTROL).sendKeys('a').keyUp(Key.CONTROL).perform() : browser.actions().sendKeys({ Backspace: Key.BACK_SPACE, Escape: Key.ESCAPE }[key] ?? key).perform();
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
    await check(`${mode}: actual named filter and initial three builtin cards`, async () => {
      await click('#native-reference', false);
      await evaluate(docked ? () => window.fixture.open(true) : () => window.fixture.open(false));
      // Observe the actual presenter's pending opening focus before moving it.
      await waitFor(() => window.fixture.state().busy === 'false' && window.fixture.state().openingFocused && window.fixture.state().rows.length === 3);
      await evaluate(() => window.fixture.capture());
      await click('[data-testid="snippet-library-filter"]'); // Only filter focus click for this whole editing sequence.
      let value = await state(); editing(value, ''); rows(value, titles); geometry(value);
      assert.equal(value.docked, docked); assert.equal(value.viewport.width, width);
      await screenshot(`${mode}-named-filter-cards.png`);
    });
    await check(`${mode}: continuous keyboard no-match, duplicate guard and localized polite status`, async () => {
      await type(missingQuery); let value = await state(); editing(value, missingQuery); rows(value, []); geometry(value);
      await screenshot(`${mode}-no-match.png`);
      await clear(); value = await state(); editing(value, ''); rows(value, titles);
      await type(missingQuery); value = await state(); editing(value, missingQuery); rows(value, []);
      await clear(); await type('another-missing-fixture-178'); value = await state(); editing(value, 'another-missing-fixture-178'); rows(value, []);
      await health();
    });
    await check(`${mode}: literal N/search API match, clear and trim-only emptiness`, async () => {
      await clear(); await type('N/search'); let value = await state(); editing(value, 'N/search'); rows(value, [titles[1]]); geometry(value);
      await screenshot(`${mode}-api-match.png`);
      await clear(); value = await state(); editing(value, ''); rows(value, titles); geometry(value);
      await type('   '); value = await state(); editing(value, '   '); rows(value, titles); geometry(value);
      await clear(); value = await state(); editing(value, ''); rows(value, titles);
      await screenshot(`${mode}-cleared.png`);
    });
    await check(`${mode}: own shell/panel cleanup preserves native and peer controls`, async () => {
      if (docked) await click('[data-nsp-workbench-close]'); else await press('Escape');
      await waitFor(() => window.fixture.state().hostCount === 0 && window.fixture.state().counts.subscriptions === 0);
      await evaluate(() => window.fixture.frames());
      const value = await state(); assert.equal(value.panel.count, 0); assert.equal(value.claims.includes('command-center'), false); assert.equal(value.nativeFocused, true);
      assert.equal(value.observer.activeRoots, observerBaseline.activeRoots); assert.equal(value.observer.activeSubscriptions, observerBaseline.activeSubscriptions); assert.equal(value.observer.callbackFailures, 0);
      assert.equal(value.counts.mounts, value.counts.disposed);
      await screenshot(`${mode}-cleanup.png`);
      await click('#native-click', false); nativeClicks++; await click('#peer-control', false); peerClicks++;
    });
  }
  report.finalState = await state(); report.finalHealth = await health();
  await evaluate(() => window.fixture.disposeLocale()); report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.errors.push(String(error?.stack ?? error)); process.exitCode = 1;
  try { if (rawScreenshot) await screenshot('failure.png'); } catch (captureError) { report.errors.push(`Failure capture: ${captureError}`); }
} finally {
  try {
    if (close) {
      await close(); if (engine === 'chrome') assert.equal(browser.isConnected(), false, 'Disposable Chromium disconnected');
      report.browserClosed = true; report.closureVerification = engine === 'chrome' ? 'close resolved; isConnected false' : 'WebDriver quit DELETE-session acknowledged';
    }
  } catch (error) { report.errors.push(`Browser closure: ${error}`); report.result = 'failed'; process.exitCode = 1; }
  try { if (server?.listening) { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); report.serverClosed = !server.listening; } } catch (error) { report.errors.push(`Server closure: ${error}`); report.result = 'failed'; process.exitCode = 1; }
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), toolPaths);
  if (report.sourceFingerprintAfter !== report.sourceFingerprint || report.fixtureFingerprintAfter !== report.fixtureFingerprint) {
    report.result = 'failed'; report.errors.push('Source or tool changed during qualification'); process.exitCode = 1;
  }
  report.finishedAt = new Date().toISOString(); save();
}

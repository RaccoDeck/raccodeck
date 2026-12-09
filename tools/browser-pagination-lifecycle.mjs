// Source fixture only. Anonymous browsers, localhost, no authenticated account.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder, By } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [engine, output, driver] = process.argv.slice(2);
assert.ok(['chrome', 'firefox'].includes(engine) && output, 'Use chrome|firefox <fresh .local root> [existing Firefox driver]');
const directory = resolve(output, engine);
const within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within));
assert.equal(existsSync(directory), false, 'Preserve previous reports');
if (engine === 'firefox') assert.ok(driver && existsSync(resolve(driver)), 'Existing driver required; downloads forbidden');
mkdirSync(directory, { recursive: true });
const toolPaths = ['tools/browser-pagination-lifecycle.mjs', 'tests/fixtures/sublist-pagination-enhancer.html'];
const report = { engine, result: 'running', environment: 'anonymous-localhost-source-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), toolPaths),
  checks: [], errors: [], limitations: ['Real source entry and shared observer bus on authored pagination DOM; not an installed extension or NetSuite UAT.',
    'Native change events only affect synthetic selects. No account/API/activation/authorization or universal shell compatibility is qualified.',
    'Firefox browser error streams unavailable; in-document errors and CSP violations checked. Screenshots require coordinator visual review.'] };
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
const source = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const entry = `
import {SublistPaginationEnhancerEntry} from ${source('src/modules/sublist-pagination-enhancer/module.entry.ts')};
import {getObserverBusDiagnostics,subscribeDomMutations} from ${source('src/core/observer/observer-bus.ts')};
import {setTestLocale,disposeLocaleRuntime} from ${source('src/ui/i18n.ts')};
const entry=new SublistPaginationEnhancerEntry();let peer=0;
const stopPeer=subscribeDomMutations('pagination-browser-peer',()=>peer++);
setTestLocale('en');
window.fixture={
 start(){entry.onEnable({url:location.href,settings:{autoExpand:false,showAdHocControl:true}});},
 state(){return {values:[...document.querySelectorAll('select')].map(el=>[el.id,el.value]),pills:document.querySelectorAll('[data-nsp-sublist-pagination-pill]').length,
  inspect:document.querySelector('[aria-label*="Sublist Workbench"]')!==null,subscriptions:getObserverBusDiagnostics().activeSubscriptions,peer,
  itemButton:document.getElementById('itemrange').previousElementSibling.querySelector('button')?.getAttribute('aria-label'),health:window.health};},
 replace(){const old=document.getElementById('itemrange'),next=old.cloneNode(true);next.value=old.value;old.replaceWith(next);window.oldPager=old;},
 stop(){entry.onDisable();},
 cleanup(){entry.onDisable();stopPeer();disposeLocaleRuntime();},
 bounds(){return [...document.querySelectorAll('[data-nsp-sublist-pagination-pill]')].map(el=>{const r=el.getBoundingClientRect();return {x:r.x,right:r.right,y:r.y,bottom:r.bottom,width:r.width};});}
};window.fixture.start();`;
const bootstrap = `window.health={errors:[],policy:[]};window.addEventListener('error',e=>window.health.errors.push(String(e.error||e.message)));window.addEventListener('unhandledrejection',e=>window.health.errors.push(String(e.reason)));document.addEventListener('securitypolicyviolation',e=>window.health.policy.push(e.effectiveDirective));`;
let server, browser, evaluate, click, screenshot, close, resize;
const settle = async fn => { const end = Date.now() + 10000; while (Date.now() < end) { if (await evaluate(fn)) return; await new Promise(done => setTimeout(done, 30)); } throw Error('Fixture did not settle'); };
async function check(name, action) {
  try { await action(); assert.deepEqual((await evaluate(() => window.fixture.state())).health, { errors: [], policy: [] }); report.checks.push({ name, result: 'passed' }); }
  catch (error) { report.checks.push({ name, result: 'failed', error: String(error) }); throw error; }
  finally { save(); }
}
try {
  save();
  await build({ configFile: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
    plugins: [{ name: 'pagination-source-fixture', enforce: 'pre', resolveId(id) {
      if (id.endsWith('pagination-source-fixture')) return '\0entry';
      if (id === 'wxt/browser') return '\0browser';
    }, load(id) {
      if (id === '\0entry') return entry;
      if (id === '\0browser') return `export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}};`;
    } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
      lib: { entry: 'pagination-source-fixture', formats: ['iife'], name: 'PaginationFixture', fileName: () => 'fixture.js' } } });
  const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
  const html = readFileSync('tests/fixtures/sublist-pagination-enhancer.html', 'utf8')
    .replace('</head>', `<script src="/health.js"></script><style>body{font:14px Arial;margin:20px}body .uir-list-pagesize,body .listpagelinks{display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:8px;border:1px solid #ddd}body table{margin-bottom:20px}body .uir-field{display:inline-block;height:24px;overflow:hidden}</style></head>`)
    .replace('</body>', '<label>Ordinary department <select id="department"><option value="one">One</option><option value="all">All</option></select></label><script src="/fixture.js"></script></body>');
  server = createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (req.url === '/fixture.js' || req.url === '/health.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(req.url === '/fixture.js' ? bundle : bootstrap); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (req.url !== '/') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; form-action 'none'" }); res.end(html);
  });
  await new Promise((ready, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', ready); });
  report.url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    browser = await chromium.launch({ channel: 'chromium', headless: true }); close = () => browser.close();
    const page = await browser.newPage({ viewport: { width: 1200, height: 950 } }); report.version = browser.version();
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(report.url).origin ? route.continue() : route.abort('blockedbyclient'));
    evaluate = fn => page.evaluate(fn); click = selector => page.locator(selector).click(); resize = width => page.setViewportSize({ width, height: 950 });
    screenshot = name => page.screenshot({ path: join(directory, name) }); await page.goto(report.url);
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(resolve(driver))).build(); close = () => browser.quit();
    report.version = String((await browser.getCapabilities()).get('browserVersion')); resize = width => browser.manage().window().setRect({ width, height: 1050 }); await resize(1200);
    evaluate = fn => browser.executeScript(fn); click = selector => browser.findElement(By.css(selector)).click(); screenshot = async name => writeFileSync(join(directory, name), await browser.takeScreenshot(), 'base64'); await browser.get(report.url);
  }
  await settle(() => window.fixture?.state().pills > 0);
  await check('activation mounts controls without mutating ordinary or native selections', async () => {
    const state = await evaluate(() => window.fixture.state()); assert.equal(state.subscriptions, 2); assert.equal(state.inspect, false);
    assert.equal(state.values.find(([id]) => id === 'department')[1], 'one'); assert.equal(state.values.find(([id]) => id === 'itemrange')[1], '1');
    report.initial = state;
  });
  await check('real click selects native All then refreshes the fold control', async () => {
    await click('#item_tab [data-nsp-sublist-pagination-pill] button');
    await settle(() => window.fixture.state().itemButton === 'Show 25');
    assert.equal((await evaluate(() => window.fixture.state())).values.find(([id]) => id === 'itemrange')[1], 'all');
    await screenshot('pagination-desktop.png');
  });
  await check('replacement pager is targeted instead of detached former control', async () => {
    await evaluate(() => window.fixture.replace());
    await settle(() => window.fixture.state().itemButton === 'Show 25');
    await click('#item_tab [data-nsp-sublist-pagination-pill] button');
    await settle(() => window.fixture.state().itemButton.startsWith('Show all'));
    assert.equal(await evaluate(() => window.oldPager.value), 'all');
    assert.equal((await evaluate(() => window.fixture.state())).values.find(([id]) => id === 'itemrange')[1], '1');
  });
  await check('narrow viewport keeps actual controls visible outside fixed-height field wrapper', async () => {
    // The authored fixture starts this native subtab hidden. Reveal it before
    // measuring its toolbar; zero-size hidden controls are not paint failures.
    await evaluate(() => { document.getElementById('systeminformation_layer').style.display = 'block'; });
    await resize(700); const bounds = await evaluate(() => window.fixture.bounds());
    for (const box of bounds) { assert.ok(box.width > 0 && box.x >= 0 && box.right <= 700); }
    await screenshot('pagination-narrow.png'); report.bounds = bounds;
  });
  await check('disable removes controls and subscription without disabling peer observation', async () => {
    const before = await evaluate(() => window.fixture.state()); await evaluate(() => window.fixture.stop());
    await evaluate(() => { document.body.append(document.createElement('hr')); });
    await settle(() => window.fixture.state().pills === 0);
    const after = await evaluate(() => window.fixture.state()); assert.deepEqual(after.values, before.values); assert.equal(after.subscriptions, 1);
    assert.ok(after.peer > before.peer, 'Peer still receives post-disable mutations');
    await screenshot('pagination-disabled.png'); await evaluate(() => window.fixture.cleanup());
    assert.equal((await evaluate(() => window.fixture.state())).subscriptions, 0);
  });
  report.result = 'passed';
} catch (error) { report.result = 'failed'; report.errors.push(String(error?.stack ?? error)); process.exitCode = 1; }
finally {
  try { if (close) { await close(); report.browserClosed = true; } } catch (error) { report.result = 'failed'; report.errors.push(String(error)); process.exitCode = 1; }
  try { if (server?.listening) { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); report.serverClosed = true; } } catch (error) { report.result = 'failed'; report.errors.push(String(error)); process.exitCode = 1; }
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), toolPaths);
  if (report.sourceFingerprintAfter !== report.sourceFingerprint || report.fixtureFingerprintAfter !== report.fixtureFingerprint) { report.result = 'failed'; report.errors.push('Source or fixture changed'); process.exitCode = 1; }
  save();
}

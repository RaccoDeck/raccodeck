// Actual DOM reader on synthetic localhost data; no account, provider or extension.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [engine, output, driverPath] = process.argv.slice(2);
assert.ok(['chrome', 'firefox'].includes(engine) && output, 'Use chrome|firefox <fresh .local output> [existing Firefox driver]');
if (engine === 'firefox') assert.ok(driverPath && existsSync(resolve(driverPath)), 'Existing driver required');
const directory = resolve(output, engine), within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within));
assert.equal(existsSync(directory), false, 'Preserve previous reports');
mkdirSync(directory, { recursive: true });
const fixturePath = 'tests/fixtures/saved-search-visible-definition.html';
const paths = [fixturePath, 'tools/browser-search-visible-definition.mjs', 'tools/qualification-fingerprint.mjs'];
const report = { engine, environment: 'anonymous-localhost-source-reader', result: 'running', checks: [], errors: [], sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), paths),
  limitations: ['Actual visible-definition reader on synthetic DOM; no installed extension, native saved-definition API, NetSuite account, clipboard or storage.', 'Only the module-local DOM capture is qualified, not all exporter UI or authenticated flows.'] };
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
const source = JSON.stringify(resolve('src/modules/saved-search-exporter/visible-definition.ts').replaceAll('\\', '/'));
const entry = `import {collectVisibleSavedSearchDefinition} from ${source};
window.fixtureErrors=[];window.addEventListener('error',e=>window.fixtureErrors.push(String(e.error||e.message)));window.addEventListener('unhandledrejection',e=>window.fixtureErrors.push(String(e.reason)));
window.captureFixture=()=>{const before=document.body.innerHTML;const model=collectVisibleSavedSearchDefinition(document);return {model,unchanged:before===document.body.innerHTML};};`;
let browser, server, evaluate, close;
try {
  save();
  await build({ configFile: false, publicDir: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') }, plugins: [{ name: 'visible-definition-fixture', resolveId(id) { if (id === 'capture-fixture' || id.replaceAll('\\', '/').endsWith('/capture-fixture')) return '\0capture-entry'; }, load(id) { if (id === '\0capture-entry') return entry; } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'capture-fixture', formats: ['iife'], name: 'CaptureFixture', fileName: () => 'fixture.js' } } });
  const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
  const html = readFileSync(fixturePath, 'utf8').replace('</body>', '<script defer src="/fixture.js"></script></body>');
  server = createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (!['/', '/fixture.js'].includes(req.url)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': req.url === '/fixture.js' ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'" }); res.end(req.url === '/fixture.js' ? bundle : html);
  });
  await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
  report.url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    browser = await chromium.launch({ channel: 'chromium', headless: true }); close = () => browser.close(); report.version = browser.version();
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    page.on('pageerror', error => report.errors.push(String(error))); page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(report.url).origin ? route.continue() : route.abort());
    evaluate = fn => page.evaluate(fn); await page.goto(report.url); await page.screenshot({ path: join(directory, 'capture.png') });
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(resolve(driverPath))).build(); close = () => browser.quit();
    report.version = String((await browser.getCapabilities()).get('browserVersion')); await browser.manage().window().setRect({ width: 900, height: 800 });
    evaluate = fn => browser.executeScript(fn); await browser.get(report.url); writeFileSync(join(directory, 'capture.png'), await browser.takeScreenshot(), 'base64');
  }
  const deadline = Date.now() + 12000;
  while (!await evaluate(() => typeof window.captureFixture === 'function') && Date.now() < deadline) await new Promise(done => setTimeout(done, 40));
  const result = await evaluate(() => window.captureFixture());
  assert.equal(result.unchanged, true); assert.deepEqual(result.model.criteria, []); assert.equal(result.model.columns.length, 1);
  assert.equal(result.model.columns[0].title, 'returnfields');
  assert.deepEqual(result.model.columns[0].rows, [['FIELD', 'FUNCTION', 'FORMULA'], ['Name', '', ''], ['Formula (Numeric)', '', 'NVL({quantity},0)']]);
  report.checks.push({ name: 'only visible native Results; no hidden/owned/value/layout contamination', result: 'passed' });
  report.checks.push({ name: 'exact visible rows and formula; original DOM unchanged', result: 'passed' });
  assert.deepEqual(await evaluate(() => window.fixtureErrors), []); assert.deepEqual(report.errors, []); report.result = 'passed';
} catch (error) { report.errors.push(String(error?.stack ?? error)); report.result = 'failed'; process.exitCode = 1; }
finally {
  try { if (close) { await close(); report.browserClosed = true; } } catch (error) { report.errors.push(String(error)); report.result = 'failed'; process.exitCode = 1; }
  try { if (server?.listening) { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); report.serverClosed = true; } } catch (error) { report.errors.push(String(error)); report.result = 'failed'; process.exitCode = 1; }
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), paths);
  if (report.sourceFingerprint !== report.sourceFingerprintAfter || report.fixtureFingerprint !== report.fixtureFingerprintAfter) { report.errors.push('Source or fixture changed'); report.result = 'failed'; process.exitCode = 1; }
  save();
}

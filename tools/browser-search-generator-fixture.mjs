// Pure source generator fixture. No installed extension, provider or NetSuite session.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { parse } from 'acorn';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [engine, output, driverPath] = process.argv.slice(2);
assert.ok(['chrome', 'firefox'].includes(engine) && output, 'Use chrome|firefox <fresh .local output> [existing Firefox driver]');
if (engine === 'firefox') assert.ok(driverPath && existsSync(resolve(driverPath)), 'Explicit existing driver required');
const directory = resolve(output, engine), within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within));
assert.equal(existsSync(directory), false, 'Preserve existing evidence');
mkdirSync(directory, { recursive: true });
const toolPaths = ['tools/browser-search-generator-fixture.mjs', 'tools/qualification-fingerprint.mjs'];
const report = { engine, environment: 'anonymous-localhost-pure-generator', result: 'running', checks: [], errors: [], sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), toolPaths),
  limitations: ['Actual source generators and schema validation run in disposable browsers, no provider/transport/authorization replacement.', 'Generated artifacts are parsed and displayed, never executed in these browser checks. Local argument semantics are separate unit evidence.', 'No API read/run/save, clipboard, extension installation, settings, account access or authenticated UI qualification.'] };
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
const source = JSON.stringify(resolve('src/modules/saved-search-exporter/suitescript-export.ts').replaceAll('\\', '/'));
const entry = `import {generateSuiteScript21,generateSuiteScript10,generateMoveAccountScript} from ${source};
window.fixtureErrors=[];window.addEventListener('error',event=>window.fixtureErrors.push(String(event.error||event.message)));window.addEventListener('unhandledrejection',event=>window.fixtureErrors.push(String(event.reason)));
const snapshot={id:'customsearch_generator_fixture',searchType:'inventoryitem',settings:[],filterExpression:[['type','anyof','InvtPart']],columns:[{name:'itemid',function:'none',sort:'NONE',label:'Name'},{name:'formulanumeric',formula:'NVL({quantity},0)',function:'round',sort:'DESC',label:'Rounded'}]};
const options={includeLabels:true,includeResultLoop:false,variableName:'savedSearch'};
window.generatorFixture={modern:generateSuiteScript21(snapshot,options),legacy:generateSuiteScript10({...snapshot,columns:[snapshot.columns[0]]},options),move:generateMoveAccountScript(snapshot)};
document.getElementById('code').textContent=window.generatorFixture.modern;`;
let browser, server, evaluate, close, screenshot;
try {
  save();
  await build({ configFile: false, publicDir: false, logLevel: 'warn', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') }, plugins: [{ name: 'pure-generator-fixture', resolveId(id) { if (id === 'pure-generator-fixture' || id.replaceAll('\\', '/').endsWith('/pure-generator-fixture')) return '\0generator-entry'; }, load(id) { if (id === '\0generator-entry') return entry; } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'pure-generator-fixture', formats: ['iife'], name: 'PureGeneratorFixture', fileName: () => 'fixture.js' } } });
  const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
  const html = '<!doctype html><html><head><title>Pure search generator fixture</title><style>.nsp-generator-fixture{font:14px Arial;margin:20px}.nsp-generator-fixture pre{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body class="nsp-generator-fixture"><h1>Generated search — synthetic data only</h1><p>No NetSuite API is loaded or executed.</p><pre id="code"></pre><script defer src="/fixture.js"></script></body></html>';
  server = createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (!['/', '/fixture.js'].includes(req.url)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': req.url === '/fixture.js' ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'" }); res.end(req.url === '/fixture.js' ? bundle : html);
  });
  await new Promise((ready, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', ready); });
  report.url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    browser = await chromium.launch({ channel: 'chromium', headless: true }); close = () => browser.close(); report.version = browser.version();
    const page = await browser.newPage({ viewport: { width: 740, height: 1000 } });
    page.on('pageerror', error => report.errors.push(String(error)));
    page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
    page.on('requestfailed', request => report.errors.push(`${request.url()}: ${request.failure()?.errorText}`));
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(report.url).origin ? route.continue() : route.abort());
    evaluate = fn => page.evaluate(fn); screenshot = () => page.screenshot({ path: join(directory, 'generator-preview.png') }); await page.goto(report.url);
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(resolve(driverPath))).build(); close = () => browser.quit();
    report.version = String((await browser.getCapabilities()).get('browserVersion')); await browser.manage().window().setRect({ width: 740, height: 1100 });
    evaluate = fn => browser.executeScript(fn); screenshot = async () => writeFileSync(join(directory, 'generator-preview.png'), await browser.takeScreenshot(), 'base64'); await browser.get(report.url);
  }
  const deadline = Date.now() + 12000;
  while (!await evaluate(() => !!window.generatorFixture) && Date.now() < deadline) await new Promise(done => setTimeout(done, 40));
  const result = await evaluate(() => window.generatorFixture);
  report.runtimeErrors = await evaluate(() => window.fixtureErrors ?? []);
  assert.ok(result, `Generator fixture failed to initialize: ${JSON.stringify(report.runtimeErrors)}`);
  for (const code of Object.values(result)) parse(code, { ecmaVersion: 'latest' });
  for (const name of ['modern', 'move']) {
    assert.ok(result[name].includes('type: "inventoryitem"')); assert.ok(!result[name].includes('search.Type.INVENTORYITEM'));
    assert.ok(!result[name].includes('function: "none"')); assert.ok(result[name].includes('function: "round"'));
    assert.ok(result[name].includes('sort: search.Sort.NONE')); assert.ok(result[name].includes('sort: search.Sort.DESC'));
    report.checks.push({ name: `${name}: raw type, function sentinel, real function and sorts`, result: 'passed' });
  }
  assert.ok(!result.legacy.includes('.setSort(')); report.checks.push({ name: 'legacy no-sort stays unsorted', result: 'passed' });
  assert.deepEqual(await evaluate(() => window.fixtureErrors), []);
  assert.deepEqual(report.errors, []);
  await screenshot(); report.result = 'passed';
} catch (error) { report.result = 'failed'; report.errors.push(String(error?.stack ?? error)); process.exitCode = 1; }
finally {
  try { if (close) { await close(); report.browserClosed = true; } } catch (error) { report.errors.push(String(error)); report.result = 'failed'; process.exitCode = 1; }
  try { if (server?.listening) { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); report.serverClosed = true; } } catch (error) { report.errors.push(String(error)); report.result = 'failed'; process.exitCode = 1; }
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), toolPaths);
  if (report.sourceFingerprintAfter !== report.sourceFingerprint || report.fixtureFingerprintAfter !== report.fixtureFingerprint) { report.errors.push('Source or fixture changed'); report.result = 'failed'; process.exitCode = 1; }
  save();
}

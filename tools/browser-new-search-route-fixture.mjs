// Actual production route CANDIDATE predicate only. Not a native receiver/authorization fixture.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parse } from 'acorn';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [engine, output, driverPath] = process.argv.slice(2);
assert.ok(['chrome', 'firefox'].includes(engine) && output, 'Use chrome|firefox <fresh .local output> [existing Firefox driver]');
if (engine === 'firefox') assert.ok(driverPath && existsSync(resolve(driverPath)), 'Existing explicit driver required');
const directory = resolve(output, engine), within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within));
assert.equal(existsSync(directory), false, 'Preserve earlier evidence'); mkdirSync(directory, { recursive: true });
const paths = ['tools/browser-new-search-route-fixture.mjs', 'tools/qualification-fingerprint.mjs'];
const report = { engine, environment: 'anonymous-localhost-production-route-predicate', result: 'running', checks: [], errors: [], sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), paths),
  limitations: ['Only the actual production isNewRelatedDraftUrl predicate, extracted by AST without modification.', 'No receiver, native API, grant, type/form identity certification, mutation, provider, installed extension or NetSuite account behavior is inferred.', 'Actual one-shot receiver with native API doubles is separate unit evidence; authenticated UAT is still required.'] };
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
const source = readFileSync('public/page-write-runner.js', 'utf8'), matches = [];
function visit(node) { if (!node || typeof node !== 'object') return; if (node.type === 'FunctionDeclaration' && node.id?.name === 'isNewRelatedDraftUrl') matches.push(node); for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value); }
visit(parse(source, { ecmaVersion: 'latest' })); assert.equal(matches.length, 1);
const predicate = source.slice(matches[0].start, matches[0].end);
const related = { action: 'add', dropdownName: 'rffield', joinId: 'SN' };
const cases = [
  ['native create reload', 'cu=T&e=F&reload=T&whence=', related, true],
  ['existing typed new draft', 'searchtype=Item&e=F', related, true],
  ['missing create flag', 'e=F&reload=T', related, false],
  ['missing reload flag', 'cu=T&e=F', related, false],
  ['generic false edit', 'e=F', related, false],
  ['wrong create flag', 'cu=F&e=F&reload=T', related, false],
  ['wrong reload flag', 'cu=T&e=F&reload=F', related, false],
  ['duplicate create', 'cu=T&cu=T&e=F&reload=T', related, false],
  ['duplicate reload', 'cu=T&e=F&reload=T&reload=T', related, false],
  ['duplicate edit', 'cu=T&e=F&e=T&reload=T', related, false],
  ['empty explicit type', 'cu=T&e=F&reload=T&searchtype=', related, false],
  ['duplicate explicit type', 'cu=T&e=F&reload=T&searchtype=Item&searchtype=Item', related, false],
  ['saved id', 'cu=T&e=F&reload=T&id=42', related, false],
  ['empty saved identity', 'cu=T&e=F&reload=T&searchid=', related, false],
  ['standard addition candidate', 'cu=T&e=F&reload=T', { action: 'add', dropdownName: 'rffield' }, true],
  ['single removal candidate', 'cu=T&e=F&reload=T', { action: 'remove', dropdownName: 'rffield' }, true],
  ['typed standard addition candidate', 'searchtype=Item&e=F', { action: 'add', dropdownName: 'rffield' }, true],
  ['typed single removal candidate', 'searchtype=Item&e=F', { action: 'remove', dropdownName: 'rffield' }, true],
  ['typed create optional singleton', 'searchtype=Item&e=F&cu=T', related, true],
  ['typed reload optional singleton', 'searchtype=Item&e=F&reload=T', related, true],
  ['typed duplicate create refused', 'searchtype=Item&e=F&cu=T&cu=T', related, false],
  ['typed duplicate reload refused', 'searchtype=Item&e=F&reload=T&reload=T', related, false],
  ['typed wrong create refused', 'searchtype=Item&e=F&cu=F', related, false],
  ['typed wrong reload refused', 'searchtype=Item&e=F&reload=F', related, false],
  ['typed empty create refused', 'searchtype=Item&e=F&cu=', related, false],
  ['typed empty reload refused', 'searchtype=Item&e=F&reload=', related, false],
  ['removal with join refused', 'cu=T&e=F&reload=T', { action: 'remove', dropdownName: 'rffield', joinId: 'SN' }, false],
  ['select refused', 'cu=T&e=F&reload=T', { action: 'select', dropdownName: 'rffield' }, false],
  ['multiselect refused', 'cu=T&e=F&reload=T', { action: 'selectMany', dropdownName: 'rffield' }, false],
  ['remove below refused', 'cu=T&e=F&reload=T', { action: 'removeBelow', dropdownName: 'rffield' }, false],
  ['other Results addition refused', 'cu=T&e=F&reload=T', { action: 'add', dropdownName: 'dffield' }, false],
  ['other Results removal refused', 'cu=T&e=F&reload=T', { action: 'remove', dropdownName: 'dffield' }, false],
];
const script = `window.fixtureErrors=[];addEventListener('error',e=>window.fixtureErrors.push(String(e.error||e.message)));${predicate};window.routeChecks=${JSON.stringify(cases)}.map(([name,query,operation,expected])=>({name,expected,actual:isNewRelatedDraftUrl(operation,new URL('https://12345.app.netsuite.com/app/common/search/search.nl?'+query))}));document.getElementById('results').textContent=window.routeChecks.map(c=>c.name+': '+(c.actual===c.expected?'PASS':'FAIL')).join(String.fromCharCode(10));`;
parse(script, { ecmaVersion: 'latest' });
let browser, server, evaluate, close;
try {
  save();
  server = createServer((req, res) => {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (!['/', '/fixture.js'].includes(req.url)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': req.url === '/fixture.js' ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'none'; form-action 'none'" });
    res.end(req.url === '/fixture.js' ? script : '<!doctype html><meta charset="utf-8"><title>New draft route predicate</title><h1>Production route predicate - synthetic URLs only</h1><p>No native action or authorization receiver is executed.</p><pre id="results"></pre><script defer src="/fixture.js"></script>');
  });
  await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); }); report.url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    browser = await chromium.launch({ channel: 'chromium', headless: true }); close = () => browser.close(); report.version = browser.version();
    const page = await browser.newPage({ viewport: { width: 950, height: 750 } }); page.on('pageerror', error => report.errors.push(String(error)));
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(report.url).origin ? route.continue() : route.abort()); evaluate = fn => page.evaluate(fn); await page.goto(report.url); await page.screenshot({ path: join(directory, 'route.png') });
  } else {
    browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(resolve(driverPath))).build(); close = () => browser.quit(); report.version = String((await browser.getCapabilities()).get('browserVersion'));
    await browser.manage().window().setRect({ width: 950, height: 850 }); evaluate = fn => browser.executeScript(fn); await browser.get(report.url); writeFileSync(join(directory, 'route.png'), await browser.takeScreenshot(), 'base64');
  }
  const actual = await evaluate(() => window.routeChecks); assert.equal(actual.length, cases.length);
  for (const check of actual) { assert.equal(check.actual, check.expected, check.name); report.checks.push({ name: check.name, result: 'passed' }); }
  assert.deepEqual(await evaluate(() => window.fixtureErrors), []); assert.deepEqual(report.errors, []); report.result = 'passed';
} catch (error) { report.errors.push(String(error?.stack ?? error)); report.result = 'failed'; process.exitCode = 1; }
finally {
  try { if (close) { await close(); report.browserClosed = true; } } catch (error) { report.errors.push(String(error)); report.result = 'failed'; process.exitCode = 1; }
  try { if (server?.listening) { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); report.serverClosed = true; } } catch (error) { report.errors.push(String(error)); report.result = 'failed'; process.exitCode = 1; }
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), paths);
  if (report.sourceFingerprint !== report.sourceFingerprintAfter || report.fixtureFingerprint !== report.fixtureFingerprintAfter) { report.errors.push('Source or fixture changed'); report.result = 'failed'; process.exitCode = 1; }
  save();
}

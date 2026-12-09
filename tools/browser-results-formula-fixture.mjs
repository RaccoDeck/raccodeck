// Production target predicate only; no audit, mutation service or account UAT.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parse } from 'acorn';
import ts from 'typescript';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [engine, output, driverPath] = process.argv.slice(2);
assert.ok(['chrome', 'firefox'].includes(engine) && output);
if (engine === 'firefox') assert.ok(driverPath && existsSync(resolve(driverPath)));
const directory = resolve(output, engine), within = relative(resolve('.local'), directory);
assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within));
assert.equal(existsSync(directory), false, 'Preserve earlier evidence');
mkdirSync(directory, { recursive: true });
const sourcePaths = ['src/core/write/formula-draft-replacement.ts', 'src/core/dom/visible.ts', 'src/core/netsuite/formula-inspection.ts'];
const paths = ['tools/browser-results-formula-fixture.mjs', 'tools/qualification-fingerprint.mjs', ...sourcePaths];
function declarations(path, names) {
  const js = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const nodes = parse(js, { ecmaVersion: 'latest', sourceType: 'module' }).body.map(node => node.type === 'ExportNamedDeclaration' ? node.declaration : node).filter(Boolean);
  return names.map(name => {
    const matches = nodes.filter(node => node.type === 'FunctionDeclaration' ? node.id?.name === name : node.type === 'VariableDeclaration' && node.declarations.some(item => item.id.name === name));
    assert.equal(matches.length, 1, name);
    return js.slice(matches[0].start, matches[0].end);
  }).join('\n');
}
const predicate = [declarations(sourcePaths[0], ['FORMULA_TEXT_LIMIT', 'isEligible']), declarations(sourcePaths[1], ['isComputedVisible']), declarations(sourcePaths[2], ['FORMULA_OWNED_SELECTOR', 'FORMULA_SENSITIVE_FIELD_PATTERN'])].join('\n');
const cases = [
  ['mounted native external form owner', '', true],
  ['cached input', "field.form.append(field)", false],
  ['hidden ancestor', "field.parentElement.style.display='none'", false],
  ['wrong owner', "field.setAttribute('form','other'); document.querySelector('form').id='other'", false],
  ['duplicate owner', "document.body.insertAdjacentHTML('beforeend','<form id=returnfields_form></form>')", false],
  ['readonly', 'field.readOnly=true', false],
  ['password type', "field.type='password'", false],
  ['extension owned', "field.closest('table').id='nsp-owned'; field.parentElement.id='nsp-fixture'", false],
  ['wrong route', "url='https://sample.app.netsuite.com/app/common/custom/entitycustfield.nl'", false],
  ['legacy Formula target', "field.id='formulatext'; field.name='formulatext'", true],
];
const checks = cases.map(([name, setup, expected]) => `{document.body.innerHTML='<form id="returnfields_form"></form><table id="returnfields_splits"><tbody><tr><td><input id="rfformula" name="rfformula" form="returnfields_form" value="NVL({quantityonhand},0)"></td></tr></tbody></table>';const field=document.querySelector('input');let url='https://sample.app.netsuite.com/app/common/search/search.nl';${setup};window.formulaChecks.push({name:${JSON.stringify(name)},actual:isEligible(field,url),expected:${expected}});}`).join('\n');
const script = `${predicate}\nwindow.formulaChecks=[];${checks}\ndocument.body.innerHTML='<h1>Results Formula predicate</h1><pre>'+window.formulaChecks.map(c=>(c.actual===c.expected?'PASS ':'FAIL ')+c.name).join(String.fromCharCode(10))+'</pre>'`;
parse(script, { ecmaVersion: 'latest' });
const report = { engine, environment: 'anonymous-localhost-production-predicate', result: 'running', sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), paths), checks: [], errors: [], limitations: ['Actual production isEligible and visibility predicates transpiled and AST-extracted without behavioral replacement.', 'No findUnique qualification, audit, replacement, installed-extension host operation or authenticated NetSuite acceptance.'] };
let server, close, evaluate;
try {
  server = createServer((request, response) => { response.writeHead(200, { 'Content-Type': 'text/html' }); response.end(`<!doctype html><meta charset="utf-8"><body><script>${script}</script></body>`); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  report.url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    const browser = await chromium.launch({ channel: 'chrome', headless: true }); close = () => browser.close(); report.version = browser.version();
    const page = await browser.newPage({ viewport: { width: 950, height: 650 } }); evaluate = fn => page.evaluate(fn); await page.goto(report.url); await page.screenshot({ path: join(directory, 'predicate.png') });
  } else {
    const browser = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(resolve(driverPath))).build(); close = () => browser.quit(); report.version = String((await browser.getCapabilities()).get('browserVersion'));
    await browser.manage().window().setRect({ width: 950, height: 650 }); evaluate = fn => browser.executeScript(fn); await browser.get(report.url); writeFileSync(join(directory, 'predicate.png'), await browser.takeScreenshot(), 'base64');
  }
  const actual = await evaluate(() => window.formulaChecks); assert.equal(actual.length, cases.length);
  for (const check of actual) { assert.equal(check.actual, check.expected, check.name); report.checks.push({ name: check.name, result: 'passed' }); }
  report.result = 'passed';
} catch (error) { report.errors.push(String(error?.stack ?? error)); report.result = 'failed'; process.exitCode = 1; }
finally {
  try { if (close) await close(); } catch (error) { report.errors.push(String(error)); report.result = 'failed'; process.exitCode = 1; }
  if (server?.listening) await new Promise(done => server.close(done));
  report.sourceFingerprintAfter = sourceFingerprint(process.cwd()); report.fixtureFingerprintAfter = fingerprintPaths(process.cwd(), paths);
  if (report.sourceFingerprint !== report.sourceFingerprintAfter || report.fixtureFingerprint !== report.fixtureFingerprintAfter) { report.errors.push('Source or fixture changed'); report.result = 'failed'; process.exitCode = 1; }
  writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
}

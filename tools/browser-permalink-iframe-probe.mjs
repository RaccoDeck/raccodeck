// Diagnostic only: actual extractor across a real iframe realm. No clipboard or entry mounting.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { sourceFingerprint } from './qualification-fingerprint.mjs';
const directory = resolve(process.argv[2] ?? '.local/qualification/permalink-iframe-red-164');
mkdirSync(directory, { recursive: true });
const report = { environment: 'diagnostic-real-iframe-extractor-only', sourceBefore: sourceFingerprint(process.cwd()), limitations: ['Synthetic localhost realm probe only; no entry mounting, native restore, clipboard, installed extension or account workflow.'] };
const entry = `import {extractSearchFilterState} from ${JSON.stringify(resolve('src/modules/saved-search-filter-permalinks/module.entry.ts').replaceAll('\\', '/'))};window.extractSearchFilterState=extractSearchFilterState;`;
await build({ configFile: false, logLevel: 'error', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), 'process.env.NODE_ENV': JSON.stringify('production') }, plugins: [{ name: 'iframe-probe', resolveId(id) { if (id.endsWith('iframe-extractor-probe')) return '\0probe'; if (id === 'wxt/browser') return '\0browser'; }, load(id) { if (id === '\0probe') return entry; if (id === '\0browser') return 'export const browser={i18n:{getMessage:()=>"",getUILanguage:()=>"en"},storage:{local:{get:async()=>({})},onChanged:{addListener:()=>{},removeListener:()=>{}}}};'; } }], build: { outDir: join(directory, 'bundle'), emptyOutDir: false, lib: { entry: 'iframe-extractor-probe', formats: ['iife'], name: 'IframeExtractorProbe', fileName: () => 'probe.js' } } });
const bundle = readFileSync(join(directory, 'bundle/probe.js'));
const server = createServer((request, response) => { response.writeHead(200, { 'content-type': request.url === '/probe.js' ? 'text/javascript' : 'text/html' }); response.end(request.url === '/probe.js' ? bundle : request.url.startsWith('/frame') ? '<!doctype html><html><body></body></html>' : '<!doctype html><html><body><iframe id="probe-frame" src="/frame"></iframe><script src="/probe.js"></script></body></html>'); });
await new Promise(done => server.listen(0, '127.0.0.1', done));
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage(); await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForFunction(() => window.extractSearchFilterState && document.getElementById('probe-frame').contentDocument?.readyState === 'complete');
  report.result = await page.evaluate(() => {
    const frame = document.getElementById('probe-frame'); const doc = frame.contentDocument;
    doc.body.innerHTML = '<form id="searchfilters"><input name="status" value="B"><select name="kind"><option value="x" selected>X</option></select><textarea name="memo">Iframe memo</textarea></form>';
    return { differentConstructors: { input: frame.contentWindow.HTMLInputElement !== HTMLInputElement, select: frame.contentWindow.HTMLSelectElement !== HTMLSelectElement, textarea: frame.contentWindow.HTMLTextAreaElement !== HTMLTextAreaElement }, parentInstance: doc.querySelector('input') instanceof HTMLInputElement, childInstance: doc.querySelector('input') instanceof frame.contentWindow.HTMLInputElement, payload: window.extractSearchFilterState(doc, 'https://synthetic.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=42') };
  });
  report.sourceAfter = sourceFingerprint(process.cwd()); assert.equal(report.sourceAfter, report.sourceBefore, 'Product source changed during diagnostic');
  assert.deepEqual(report.result.differentConstructors, { input: true, select: true, textarea: true }); assert.equal(report.result.parentInstance, false); assert.equal(report.result.childInstance, true);
  assert.deepEqual(report.result.payload, { v: 1, searchId: '42', filters: { status: 'B', kind: 'x', memo: 'Iframe memo' } });
  report.outcome = 'GREEN'; console.log('Actual iframe extractor matches literal payload.');
} catch (error) { report.outcome = 'RED'; report.failure = String(error); console.error(report.failure); process.exitCode = 1; }
finally { await browser?.close(); await new Promise(done => server.close(done)); writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }

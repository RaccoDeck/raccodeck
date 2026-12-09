// Actual modal renderers on a disposable, completely intercepted synthetic page.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { createFsmPortablePlugin } from './fsm-portable-plugin.mjs';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const directory = resolve(process.argv[2] ?? '.local/qualification/panel-coexistence');
mkdirSync(directory, { recursive: true });
const modulePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const origin = 'https://synthetic123.app.netsuite.com';
const url = origin + '/app/common/search/search.nl?fixture=coexistence';
const report = {
  engine: 'chromium', environment: 'browser-source-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(resolve(dirname(fileURLToPath(import.meta.url)), '..'), ['tools/browser-panel-coexistence-fixture.mjs']),
  sourcePackageVersion: JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version,
  checks: [], captures: [], geometries: [], requests: [], limitations: [
    'Actual CSV and Formula Debugger renderers, overlays and cleanup; synthetic input and documents.',
    'No installed extension, native Apply, download, clipboard, account connection or user code execution.',
    'EN/FR and light/dark captures record current appearance, not complete translation or theme qualification.',
    'Authenticated Classic, Redwood and Next, Firefox native coexistence and live UAT remain unqualified.',
  ],
};
const entry = `
import {setTestLocale} from ${modulePath('src/ui/i18n.ts')};
import {renderCsvTemplateModal,closeCsvTemplateModal,buildCsvTemplate,cleanupCsvTemplateGenerator} from ${modulePath('src/modules/csv-template-generator/module.entry.ts')};
import formula from ${modulePath('src/modules/saved-search-formula-debugger/module.entry.ts')};
import {LifecycleScope} from ${modulePath('src/core/lifecycle-scope.ts')};
import {resolveNetSuiteUiAdapter} from ${modulePath('src/core/netsuite/ui-adapter.ts')};
window.fixtureErrors=[];window.forbiddenCalls=[];
window.addEventListener('error',event=>window.fixtureErrors.push(event.message));
window.addEventListener('unhandledrejection',event=>window.fixtureErrors.push(String(event.reason)));
window.fetch=async()=>{window.forbiddenCalls.push('fetch');throw new Error('Fixture refuses network');};
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
 writeText:async()=>{window.forbiddenCalls.push('clipboard');throw new Error('Fixture refuses clipboard');},
 readText:async()=>{window.forbiddenCalls.push('clipboard');throw new Error('Fixture refuses clipboard');},
}});
let frame,formulaScope;
window.fixture={async render({locale='en',embedded=false}){
 cleanupCsvTemplateGenerator(document);await formulaScope?.dispose();
 if(frame?.contentDocument)cleanupCsvTemplateGenerator(frame.contentDocument);
 document.body.replaceChildren();window.fixtureErrors.length=0;window.forbiddenCalls.length=0;
 document.documentElement.lang=locale;setTestLocale(locale);
 const title=document.createElement('h1');title.textContent='Synthetic panel coexistence';document.body.append(title);
 const target=document.createElement('textarea');target.id='formula';target.value='NVL({amount}, 0)';target.setAttribute('aria-label','Synthetic formula');document.body.append(target);
 let doc=document;
 if(embedded){frame=document.createElement('iframe');frame.title='Synthetic content document';frame.style.cssText='width:100%;height:640px;border:1px solid GrayText';
  const loaded=new Promise(resolve=>frame.addEventListener('load',resolve,{once:true}));frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"></head><body><h2>Synthetic embedded content</h2></body></html>';document.body.append(frame);await loaded;doc=frame.contentDocument;doc.documentElement.lang=locale;}
 const result=buildCsvTemplate([{id:'memo',isSublist:false,label:'Synthetic memo — R&D',mandatory:false,sampleValue:'Observed synthetic text'},{id:'item',isSublist:true,label:'Synthetic item',sampleValue:'',sublistId:'item'}]);
 renderCsvTemplateModal(doc,result);
 formulaScope=new LifecycleScope();await formula.onPageLoad({url:location.href,scope:formulaScope,uiAdapter:resolveNetSuiteUiAdapter(document)});
 document.getElementById('nsp-formula-debugger-btn').click();
 return {embedded,csv:!!doc.getElementById('nsp-csv-template-modal'),formula:!!document.getElementById('nsp-formula-debugger-modal')};
 },closeCsv(){closeCsvTemplateModal(frame?.contentDocument?.getElementById('nsp-csv-template-modal')?frame.contentDocument:document);},
 state(){return {formula:!!document.getElementById('nsp-formula-debugger-modal'),csv:!!document.getElementById('nsp-csv-template-modal')||!!frame?.contentDocument?.getElementById('nsp-csv-template-modal'),
  native:document.getElementById('formula')?.value,errors:window.fixtureErrors.slice(),forbidden:window.forbiddenCalls.slice()};},
 async cleanup(){cleanupCsvTemplateGenerator(document);if(frame?.contentDocument)cleanupCsvTemplateGenerator(frame.contentDocument);await formulaScope?.dispose();},
};`;
await build({ configFile: false, logLevel: 'error',
  define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [createFsmPortablePlugin(), { name: 'synthetic-panels', enforce: 'pre', resolveId(id) {
    if (id.replaceAll('\\', '/').endsWith('panel-coexistence-fixture')) return '\0panel-fixture';
    if (id === 'wxt/browser') return '\0synthetic-browser';
  }, load(id) { if (id === '\0panel-fixture') return entry;
    if (id === '\0synthetic-browser') return `export const browser={i18n:{getMessage:()=>'',getUILanguage:()=>document.documentElement.lang||'en'},runtime:{sendMessage:async()=>{throw new Error('Fixture refuses transport');}}};`;
  } }],
  build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
    lib: { entry: 'panel-coexistence-fixture', formats: ['iife'], name: 'PanelFixture', fileName: () => 'fixture.js' } },
});
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  await page.route('**/*', async route => {
    const requestUrl = route.request().url();report.requests.push(requestUrl);
    if (requestUrl === url) await route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:16px;font:14px Arial;background:Canvas;color:CanvasText"><script src="/fixture.js"></script></body></html>' });
    else if (requestUrl === origin + '/fixture.js') await route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: bundle });
    else await route.abort();
  });
  await page.goto(url);await page.waitForFunction(() => window.fixture);
  for (const locale of ['en', 'fr']) for (const embedded of [false, true]) {
    const rendered = await page.evaluate(options => window.fixture.render(options), { locale, embedded });
    assert.equal(rendered.csv, true);assert.equal(rendered.formula, true);
    for (const theme of ['light', 'dark']) for (const width of [1100, 390]) {
      await page.emulateMedia({ colorScheme: theme });await page.setViewportSize({ width, height: 800 });
      await page.evaluate(theme => { document.documentElement.style.colorScheme = theme;const doc=document.querySelector('iframe')?.contentDocument;if(doc)doc.documentElement.style.colorScheme=theme; }, theme);
      const name = `${locale}-${embedded ? 'embedded' : 'same-document'}-${theme}-${width}.png`;
      await page.screenshot({ path: join(directory, name) });report.captures.push(name);
      report.geometries.push(await page.evaluate(() => {
        const modal=document.getElementById('nsp-formula-debugger-modal');const rect=modal.getBoundingClientRect();
        return {viewport:innerWidth,modal:{left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom},documentOverflow:document.documentElement.scrollWidth>innerWidth};
      }));
    }
    await page.evaluate(() => window.fixture.closeCsv());
    let state = await page.evaluate(() => window.fixture.state());
    assert.equal(state.csv, false);assert.equal(state.formula, true, 'Closing CSV preserves the other real modal');
    assert.equal(state.native, 'NVL({amount}, 0)');assert.deepEqual(state.errors, []);assert.deepEqual(state.forbidden, []);
    await page.locator('#nsp-formula-debugger-modal textarea').fill('CASE WHEN {amount} > 0 THEN 1 ELSE 0 END');
    assert.equal(await page.locator('#nsp-formula-debugger-modal textarea').inputValue(), 'CASE WHEN {amount} > 0 THEN 1 ELSE 0 END');
    await page.evaluate(async () => { await window.fixture.cleanup();await window.fixture.cleanup(); });
    state = await page.evaluate(() => window.fixture.state());
    assert.equal(state.csv, false);assert.equal(state.formula, false);assert.deepEqual(state.errors, []);assert.deepEqual(state.forbidden, []);
    report.checks.push(`${locale}/${embedded ? 'embedded' : 'same-document'}: actual modal coexistence, independent close, preserved input and idempotent disable`);
    await page.setViewportSize({ width: 1100, height: 800 });
  }
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during fixture');
  console.log('Chromium panels: ' + report.checks.length + ' coexistence scenarios passed.');
} catch (error) { report.failure = String(error);throw error; }
finally { await browser.close();writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }

// Actual result renderers on disposable local pages. No account session or execution.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';
import { createFsmPortablePlugin } from './fsm-portable-plugin.mjs';

const engine = process.argv[2];
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox <report-directory>');
const directory = resolve(process.argv[3] ?? '.local/qualification/result-integrity', engine);
mkdirSync(directory, { recursive: true });
const modulePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const report = {
  engine, environment: 'browser-source-fixture', sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(process.cwd(), ['tools/browser-result-integrity-fixture.mjs']),
  checks: [], captures: [], geometries: [], limitations: [
    'Synthetic local input and actual source renderers; no installed loader or authenticated NetSuite qualification.',
    'Browser transport, external fetch and clipboard are refused. No user code is run.',
    'Captures record current light/dark and narrow appearance, not complete theme or layout qualification.',
    'Localized integrity notices are checked in EN/FR; older labels and hardcoded light colors still require the UX lot.',
    'Classic/Redwood/Next account profiles, real permissions and native business outcomes remain unqualified.',
    'Draft recovery uses an explicit synthetic banner model; account identity and legacy assignment are separate real-module unit tests.',
    'SuiteRunner mounts the same tab shell as production with already-read fixture view data. Editing is tested; no snippet is run.',
    'Excel shows the actual error and explicit visible-only choice for unsupported pagination metadata. No download or credentialed request is made.',
  ],
};
const entry = `
import {setTestLocale} from ${modulePath('src/ui/i18n.ts')};
import {LifecycleScope} from ${modulePath('src/core/lifecycle-scope.ts')};
import {parseItemStockSummary,renderStockLensPopover,cleanupStockLensHover} from ${modulePath('src/modules/stock-lens-hover/module.entry.ts')};
import {parseVendorBillLines,renderMatchHeaderBadge,updateVendorBillMatchPills} from ${modulePath('src/modules/three-way-match-helper/module.entry.ts')};
import {analyzeThreeWayMatch} from ${modulePath('src/modules/three-way-match-helper/match-comparator.ts')};
import {parseComponentLinesFromDom,renderShortageBadge,highlightShortageRowsInDom} from ${modulePath('src/modules/work-order-shortage-radar/module.entry.ts')};
import {analyzeWorkOrderShortages} from ${modulePath('src/modules/work-order-shortage-radar/shortage-detector.ts')};
import {updateSalesOrderRowsHud} from ${modulePath('src/modules/sales-order-quick-stock-hud/module.entry.ts')};
import {entry as roleDiff} from ${modulePath('src/modules/role-permission-diff-viewer/module.entry.ts')};
import {entry as liveGl,computeLiveSimulation} from ${modulePath('src/modules/gl-impact-live-simulator/module.entry.ts')};
import {parseGlImpactHtml,renderGlContent,mountGlTriggerButton,unmountGlTriggerButton} from ${modulePath('src/modules/gl-impact-quick-view/module.entry.ts')};
import {createDraftRecoveryBanner,getDraftIdentity} from ${modulePath('src/modules/desktop-draft-guardian/module.entry.ts')};
import {computeScopedDraftKey} from ${modulePath('src/modules/desktop-draft-guardian/draft-storage.ts')};
import {renderSuiteRunnerTabShell} from ${modulePath('src/modules/suite-runner-gated/module.entry.ts')};
import {exportActiveTableToStyledExcel,cleanupExcelExportStyler} from ${modulePath('src/modules/excel-export-styler/module.entry.ts')};
window.fixtureErrors=[];window.forbiddenCalls=[];
window.addEventListener('error',e=>window.fixtureErrors.push(e.message));
window.addEventListener('unhandledrejection',e=>window.fixtureErrors.push(String(e.reason)));
window.fetch=async()=>{window.forbiddenCalls.push('fetch');throw new Error('Fixture refuses network');};
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
 writeText:async()=>{window.forbiddenCalls.push('clipboard-write');throw new Error('Fixture refuses clipboard');},
 readText:async()=>{window.forbiddenCalls.push('clipboard-read');throw new Error('Fixture refuses clipboard');},
}});
let scope;
function table(fields){
 const title=document.createElement('h1');title.className='uir-page-title';title.textContent='Synthetic observation';document.body.append(title);
 const table=document.createElement('table');table.id='item_splits';table.className='uir-machine-table';
 const head=document.createElement('tr');for(const name of Object.keys(fields)){const th=document.createElement('th');th.scope='col';th.textContent=name;head.append(th);}
 const row=document.createElement('tr');row.id='item_row_1';row.className='uir-machine-row';
 for(const [name,value] of Object.entries(fields)){const cell=document.createElement('td');cell.dataset.nsField=name;cell.textContent=value;row.append(cell);}
 const body=document.createElement('tbody');body.append(row);table.append(head,body);document.body.append(table);return row;
}
window.fixture={async render({mode,locale}){
 await scope?.dispose();cleanupStockLensHover(document);unmountGlTriggerButton(document);cleanupExcelExportStyler(document);document.body.replaceChildren();scope=new LifecycleScope();
 document.documentElement.lang=locale;setTestLocale(locale);
 const unknown=locale==='fr'?'Inconnu':'Unknown';let correct=false;
 if(mode==='inventory'){
  const root=renderStockLensPopover(document,parseItemStockSummary('Synthetic widget — R&D')).shadowRoot;
  correct=[...root.querySelectorAll('.nsp-stock-val')].every(node=>node.textContent===unknown)&&!root.querySelector('.nsp-avail,table');
 }else if(mode==='threeway'){
  table({item:'Synthetic item',quantity:'2',rate:'5',orderquantity:'2',porate:'5'});
  const summary=analyzeThreeWayMatch(parseVendorBillLines(document));document.querySelector('h1').append(renderMatchHeaderBadge(document,summary));
  updateVendorBillMatchPills(document,summary);correct=summary.overallVerdict==='incomplete'&&summary.unmatchedCount===1;
 }else if(mode==='shortage'){
  table({item:'Synthetic component',quantity:'2'});const summary=analyzeWorkOrderShortages(parseComponentLinesFromDom(document));
  document.querySelector('h1').append(renderShortageBadge(document,summary));highlightShortageRowsInDom(document,summary);
  correct=summary.overallStatus==='incomplete'&&summary.unknownCount===1&&!document.querySelector('.nsp-wo-stockout-row');
 }else if(mode==='stock-hud'){
  table({item:'Synthetic stock',quantity:'2'});updateSalesOrderRowsHud(document);
  correct=document.querySelector('.nsp-so-stock-hud').textContent.includes(locale==='fr'?'inconnue':'unknown');
 }else if(mode==='role-examples'){
  const container=document.createElement('div');container.className='nsp-fixture-result';document.body.append(container);
  roleDiff.renderPanel(container,{url:location.href,scope},{setStatus:()=>{},setBusy:()=>{},close:()=>{},openFeature:()=>{}});
  correct=container.querySelector('[data-testid=role-diff-source-notice]').textContent.includes(locale==='fr'?'illustratifs':'illustrative')
   &&container.querySelector('[data-result-state]').dataset.resultState==='estimated';
 }else if(mode==='gl-live'){
  const pageUrl='https://synthetic123.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=42';
  const amount=value=>locale==='fr'?String(value)+',00':String(value)+'.00';
  for(const [id,value] of [['total_formattedValue',1200],['subtotal_formattedValue',1000],['taxtotal_formattedValue',200]]){
   const input=document.createElement('input');input.id=id;input.value=amount(value);document.body.append(input);
  }
  const row=table({item:'Synthetic widget'});
  const item=document.createElement('span');item.className='item_display';item.textContent='Synthetic widget';row.firstElementChild.append(item);
  for(const [name,value] of [['amount',1000],['tax1amt',200]]){const cell=document.createElement('td');const input=document.createElement('input');input.name=name;input.value=amount(value);cell.append(input);row.append(cell);}
  const container=document.createElement('div');container.className='nsp-fixture-result';document.body.append(container);let status;
  liveGl.renderPanel(container,{url:pageUrl,scope},{setStatus:value=>{status=value;},setBusy:()=>{},close:()=>{},openFeature:()=>{}});
  const result=computeLiveSimulation(document,pageUrl);
  correct=result.provenance?.state==='incomplete'&&status?.tone!=='success'
   &&!container.textContent.includes('1100 Accounts Receivable')&&!container.textContent.includes('2200 Output Tax');
 }else if(mode==='gl-quick'){
  const pageUrl='https://synthetic123.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=42';
  const anchor=document.createElement('div');anchor.className='uir-page-title-firstline';document.body.append(anchor);
  const link=document.createElement('a');link.href='https://synthetic123.app.netsuite.com/app/accounting/transactions/glimpact.nl?id=42';link.textContent='Synthetic native GL link';anchor.append(link);
  mountGlTriggerButton(document,document,pageUrl);
  const drawer=document.createElement('div');drawer.className='nsp-gl-drawer';
  drawer.innerHTML='<div class="nsp-gl-content"></div><div class="nsp-gl-footer"><button class="nsp-gl-copy-tsv"></button><button class="nsp-gl-export-csv"></button><div class="nsp-gl-balance-status"></div></div>';
  document.body.append(drawer);
  const value=locale==='fr'?'1 200,00 €':'$1,200.00';
  const html='<html lang="'+locale+'"><body><table id="glimpact_splits"><tr class="uir-machine-row"><td>Synthetic receivable account</td><td>'+value+'</td><td>0</td><td>Yes</td><td>Synthetic entity</td><td>Observed row</td></tr>'
   +'<tr class="uir-machine-row"><td>Synthetic revenue account</td><td>0</td><td></td><td></td><td>Synthetic entity</td><td>Missing amount</td></tr></table></body></html>';
  const result=parseGlImpactHtml(html);renderGlContent(drawer,result,'42');
  correct=result.rows.length===2&&result.isBalanced!==true&&result.provenance?.state==='incomplete';
 }else if(mode==='draft-recovery'){
  const label=document.createElement('label');label.textContent=locale==='fr'?'Texte synthétique':'Synthetic text';
  const field=document.createElement('textarea');field.name='memo';field.value='Current synthetic text';label.append(field);document.body.append(label);
  const identity=getDraftIdentity(document,field);
  const draft={key:computeScopedDraftKey(identity),identity,fieldId:identity.fieldId,value:'Retained synthetic draft',timestamp:Date.now(),url:location.href};
  const banner=createDraftRecoveryBanner(document,field,draft,()=>{throw new Error('Fixture does not discard drafts');},()=>!scope.signal.aborted);
  label.insertBefore(banner,field);
  field.value='A newer synthetic edit';banner.querySelector('button').click();
  correct=field.value==='A newer synthetic edit'&&banner.textContent.includes(locale==='fr'?'n’a pas été appliqué':'was not applied')&&banner.querySelectorAll('svg[data-nsp-icon]').length===1;
 }else if(mode==='suite-tabs'){
  localStorage.setItem('nspSuiteConsoleTabs','1');
  const container=document.createElement('div');container.className='nsp-fixture-result';document.body.append(container);
  renderSuiteRunnerTabShell(container,{url:location.href,scope},{auditEntries:[],suiteRunnerEnabled:true});
  const edit=(node,value,event='input')=>{node.value=value;node.dispatchEvent(new Event(event,{bubbles:true}));};
  const first=container.querySelector('[data-tab-id="tab-0"]');const source=first.querySelector('[data-testid=suite-runner-source]');
  edit(source,'SELECT 42 AS synthetic_value');edit(first.querySelector('[data-testid=suite-runner-timeout]'),'5000');
  const type=first.querySelector('[data-testid=suite-runner-type]');edit(type,'suitescript2','change');
  edit(source,'// Retained synthetic editor text; never executed');edit(type,'suiteql','change');
  container.querySelector('[data-testid=suite-runner-add-tab]').click();
  const second=container.querySelector('[data-tab-id="tab-1"]');const secondSource=second.querySelector('[data-testid=suite-runner-source]');
  edit(secondSource,'SELECT 84 AS synthetic_value');edit(second.querySelector('[data-testid=suite-runner-timeout]'),'8000');
  const buttons=container.querySelectorAll('[data-testid=suite-runner-tab]');buttons[0].click();buttons[0].click();
  correct=first.querySelector('[data-testid=suite-runner-source]')===source&&source.value==='SELECT 42 AS synthetic_value'
   &&first.querySelector('[data-testid=suite-runner-timeout]').value==='5000'&&first.hidden===false&&second.hidden===true;
  buttons[1].click();buttons[0].click();
  correct=correct&&second.querySelector('[data-testid=suite-runner-source]')===secondSource&&secondSource.value==='SELECT 84 AS synthetic_value'
   &&second.querySelector('[data-testid=suite-runner-timeout]').value==='8000';
 }else if(mode==='excel-incomplete'){
  table({item:'Synthetic displayed row',quantity:'2'});
  const range=document.createElement('input');range.type='hidden';range.name='itemrange';range.value='0';document.body.append(range);
  const dispatched=await exportActiveTableToStyledExcel(document,{}, {signal:scope.signal});
  const toast=document.querySelector('[role=status]');
  correct=dispatched===false&&Boolean(toast?.textContent.includes(locale==='fr'?'Aucun fichier':'No file'))
   &&[...document.querySelectorAll('button')].some(button=>button.textContent.includes(locale==='fr'?'lignes actuellement affichées':'currently displayed rows'));
 }else throw new Error('Unknown fixture mode');
 return {correct,mode,locale,viewport:{width:innerWidth,height:innerHeight},overflow:document.documentElement.scrollWidth>innerWidth};
},async cleanup(){await scope?.dispose();cleanupStockLensHover(document);unmountGlTriggerButton(document);cleanupExcelExportStyler(document);localStorage.removeItem('nspSuiteConsoleTabs');document.body.replaceChildren();return document.body.childElementCount===0;}};
`;
await build({
  configFile: false, logLevel: 'error', define: {
    __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  plugins: [createFsmPortablePlugin(), { name: 'synthetic-result-integrity', enforce: 'pre', resolveId(id) {
    if (id.replaceAll('\\', '/').endsWith('result-integrity-fixture')) return '\0result-integrity';
    if (id === 'wxt/browser') return '\0browser';
  }, load(id) {
    if (id === '\0result-integrity') return entry;
    if (id === '\0browser') return `const refused=async()=>{window.forbiddenCalls?.push('transport');throw new Error('Fixture refuses transport');};
      export const browser={i18n:{getMessage:()=>'',getUILanguage:()=>document.documentElement.lang||'en'},
      runtime:{sendMessage:refused,getURL:path=>new URL(path,location.origin).href},
      storage:{local:{get:async()=>({})},onChanged:{addListener:()=>{},removeListener:()=>{}}}};`;
  } }],
  build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
    lib: { entry: 'result-integrity-fixture', formats: ['iife'], name: 'ResultIntegrityFixture', fileName: () => 'fixture.js' } },
});
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
const server = createServer((request, response) => {
  if (request.url === '/fixture.js') {
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); response.end(bundle);
  } else {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:16px;font:14px Arial;background:Canvas;color:CanvasText"><script src="/fixture.js"></script></body></html>');
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
let evaluate, screenshot, viewport, theme, close;
try {
  const url = `http://127.0.0.1:${server.address().port}/`;
  if (engine === 'chrome') {
    const browser = await chromium.launch({ headless: true }); close = () => browser.close();
    const page = await browser.newPage();
    await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.goto(url); await page.waitForFunction(() => window.fixture);
    evaluate = (fn, argument) => page.evaluate(fn, argument);
    screenshot = path => page.screenshot({ path, fullPage: true });
    viewport = (width, height) => page.setViewportSize({ width, height });
    theme = async color => { await page.emulateMedia({ colorScheme: color }); await page.evaluate(value => { document.documentElement.style.colorScheme = value; }, color); };
  } else {
    const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
    close = () => driver.quit(); await driver.get(url);
    evaluate = (fn, argument) => driver.executeScript('return (' + fn.toString() + ')(arguments[0]);', argument);
    screenshot = async path => writeFileSync(path, Buffer.from(await driver.takeScreenshot(), 'base64'));
    viewport = (width, height) => driver.manage().window().setRect({ width, height });
    theme = color => driver.executeScript('document.documentElement.style.colorScheme=arguments[0]', color);
    await driver.wait(async () => evaluate(() => Boolean(window.fixture)), 10000);
  }
  for (const [width, height, color] of [[1100, 760, 'light'], [1100, 760, 'dark'], [390, 720, 'light'], [390, 720, 'dark']]) {
    await viewport(width, height); await theme(color);
    for (const locale of ['en', 'fr']) {
      for (const mode of ['inventory', 'threeway', 'shortage', 'stock-hud', 'role-examples', 'gl-live', 'gl-quick', 'draft-recovery', 'suite-tabs', 'excel-incomplete']) {
        const state = await evaluate(input => window.fixture.render(input), { mode, locale });
        assert.equal(state.correct, true, `${mode}/${locale}: result or draft integrity failed`);
        assert.deepEqual(await evaluate(() => window.fixtureErrors), []);
        assert.deepEqual(await evaluate(() => window.forbiddenCalls), []);
        const name = `${mode}-${locale}-${width}-${color}.png`;
        await screenshot(join(directory, name)); report.captures.push(name);
        report.geometries.push({ mode, locale, requestedWidth: width, color, ...state.viewport, overflow: state.overflow });
        assert.equal(await evaluate(() => window.fixture.cleanup()), true);
        report.checks.push(`${mode}/${locale}/${width}/${color}: actual renderer, result or draft integrity, no transport`);
      }
    }
  }
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during fixture');
  console.log(`${engine}: ${report.checks.length} result-integrity checks passed.`);
} catch (error) { report.failure = String(error); throw error; }
finally { await close?.(); await new Promise(done => server.close(done)); writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }

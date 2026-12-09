// Disposable source-component qualification. Never forwards a NetSuite request.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import ts from 'typescript';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const engine = process.argv[2];
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox');
const directory = resolve('.local/qualification/saved-search-native/components', engine);
mkdirSync(directory, { recursive: true });
const modulePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
// Same exact stylesheet as Workbench, without executing its orchestration.
const source = ts.createSourceFile('workbench.tsx', readFileSync('src/core/ui-kit/workbench.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const styleFunctions = source.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === 'getStyleText');
assert.equal(styleFunctions.length, 1);
const styleFunction = styleFunctions[0];
assert.equal(styleFunction.parameters.length, 0);
assert.equal(styleFunction.body.statements.length, 1);
const statement = styleFunction.body.statements[0];
assert.ok(ts.isReturnStatement(statement) && ts.isTemplateExpression(statement.expression));
const template = statement.expression;
assert.equal(template.head.text, '');
assert.equal(template.templateSpans.length, 1);
assert.ok(ts.isIdentifier(template.templateSpans[0].expression) && template.templateSpans[0].expression.text === 'redwoodPrimitiveCss');
const cssTail = template.templateSpans[0].literal.text;
const report = { engine, environment: 'source-component-fixture', checks: [],
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), ['tools/browser-saved-search-native.mjs']),
  limitations: [
    'Not an installed content script or authenticated NetSuite account.',
    'Chromium requests are fulfilled in memory at a synthetic NetSuite HTTPS URL; none are forwarded.',
    'Firefox uses localhost with unchanged production host checks: refusal and UI layout only, not authorized delegation.',
    'Storage and locale persistence are in-memory fixture adapters; real activation/guard/executor/audit transition implementations are exercised.',
    'Native handlers are synthetic counters; no real search or Save completion, native machines, JET or permissions are qualified.',
  ] };
const entry = `
import native from ${modulePath('src/modules/saved-search-native-actions/module.entry.ts')};
import {renderSavedSearchExporterPanel} from ${modulePath('src/modules/saved-search-exporter/module.entry.ts')};
import {LifecycleScope} from ${modulePath('src/core/lifecycle-scope.ts')};
import {redwoodPrimitiveCss} from ${modulePath('src/core/ui-kit/redwood-primitives.ts')};
import {AuditStorageMutationExecutor} from ${modulePath('src/core/storage/audit-storage-background.ts')};
import {installLocalAuditStorageMutationExecutor} from ${modulePath('src/core/storage/audit-storage-client.ts')};
import {initializeLocale,setLocalePreference} from ${modulePath('src/ui/i18n.ts')};
import {browser} from 'wxt/browser';
const executor=new AuditStorageMutationExecutor(browser.storage.local);
installLocalAuditStorageMutationExecutor(mutation=>executor.execute(mutation));
window.fixtureErrors=[];window.nativeCount=0;window.openedFeatures=[];
window.addEventListener('error',e=>window.fixtureErrors.push(e.message));
window.addEventListener('unhandledrejection',e=>window.fixtureErrors.push(String(e.reason)));
window.fetch=async()=>{throw new Error('Fixture prohibits network forwarding');};
document.querySelector('#native-form').addEventListener('submit',e=>e.preventDefault());
for(const id of ['native-preview','native-save','native-new'])document.getElementById(id).addEventListener('click',e=>{e.preventDefault();window.nativeCount++;});
const shadow=document.getElementById('nsp-command-center').attachShadow({mode:'open'});
const style=document.createElement('style');style.textContent=redwoodPrimitiveCss+${JSON.stringify(cssTail)};
const backdrop=document.createElement('div');backdrop.className='backdrop';
const shell=document.createElement('section');shell.className='workbench nsp-rds-scope';
const header=document.createElement('header');header.className='workbench-header';
const brand=document.createElement('h1');brand.textContent='Command Center';header.append(brand);
const grid=document.createElement('div');grid.className='workbench-grid workbench-grid-compact';
const main=document.createElement('main');main.className='workbench-main';
const featureHeader=document.createElement('div');featureHeader.className='feature-header';
const heading=document.createElement('h2');heading.textContent='Native Saved Search Actions';featureHeader.append(heading);
const container=document.createElement('div');container.className='feature-stage';
main.append(featureHeader,container);grid.append(main);shell.append(header,grid,document.createElement('footer'));
backdrop.append(shell);shadow.append(style,backdrop);
let runtime, panel;
const pageUrl=location.protocol==='https:'?location.href:'https://12345.app.netsuite.com/app/common/search/search.nl?searchtype=transaction';
const helpers={close:()=>{},openFeature:async id=>{window.openedFeatures.push(id);},setBusy:()=>{},setStatus:()=>{}};
window.fixture={
 async start(owner='native'){
  await panel?.dispose();await runtime?.dispose();runtime=new LifecycleScope();panel=new LifecycleScope();
  await initializeLocale();await setLocalePreference('en');
  await native.onEnable({scope:runtime,url:pageUrl});
  if(owner==='native')native.renderPanel(container,{scope:panel,url:pageUrl},helpers);
  else renderSavedSearchExporterPanel(container,{scope:panel,url:pageUrl},helpers);
 },
 click(kind){container.querySelector('[data-testid="saved-search-native-'+kind+'"]').click();},
 async stop(){await panel?.dispose();await runtime?.dispose();},
 language:value=>setLocalePreference(value),
 snapshot(){return {buttons:Array.from(container.querySelectorAll('[data-testid^="saved-search-native-"]')).map(b=>({id:b.dataset.testid,text:b.textContent,disabled:b.disabled,svg:b.querySelectorAll('svg').length})),
  text:container.textContent,count:window.nativeCount,frames:container.querySelectorAll('iframe').length,
  status:container.querySelector('[role="status"]')?.textContent,audit:window.fixtureStore.highRiskAuditLog||[],
  overflow:container.scrollWidth>container.clientWidth+2,scopeDisposed:panel?.signal.aborted,
  stageTop:container.getBoundingClientRect().top,headerBottom:featureHeader.getBoundingClientRect().bottom,
  shellTop:shell.getBoundingClientRect().top,shellBottom:shell.getBoundingClientRect().bottom,viewportHeight:innerHeight,
  edgeGap:parseFloat(getComputedStyle(backdrop).paddingBottom)};},
 container,shadow
};`;
await build({ configFile:false, logLevel:'warn', define:{__NSP_NETSUITE_BUILD_PROFILE__:JSON.stringify('production')},
  plugins:[{name:'source-fixture',enforce:'pre',resolveId(id){
    if(id.endsWith('saved-search-native-fixture'))return '\0entry';
    if(id==='wxt/browser')return '\0browser';
    if(id.endsWith('/ui-kit/workbench'))return '\0workbench';
    if(id.endsWith('/ui-language-preference'))return '\0locale';
  },load(id){
    if(id==='\0entry')return entry;
    if(id==='\0workbench')return 'export const openWorkbench=()=>{};';
    if(id==='\0locale')return 'export const readUiLanguagePreference=async()=>({preference:"auto"});export const setUiLanguagePreference=async()=>{};export const subscribeToUiLanguagePreference=()=>()=>{};';
    if(id==='\0browser')return `window.fixtureStore={featureToggles:{'saved-search-native-actions':true,'command-palette':true}};
      export const browser={runtime:{id:'fixture',sendMessage:async()=>{throw new Error('No fixture transport');}},i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},
       storage:{local:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(key=>[key,structuredClone(window.fixtureStore[key])])),set:async next=>{Object.assign(window.fixtureStore,structuredClone(next));}},onChanged:{addListener:()=>{},removeListener:()=>{}}}};`;
  }}],build:{outDir:join(directory,'bundle'),emptyOutDir:false,lib:{entry:'saved-search-native-fixture',formats:['iife'],name:'SavedSearchNativeFixture',fileName:()=> 'fixture.js'}}});
const bundle=readFileSync(join(directory,'bundle/fixture.js'));
const html=`<!doctype html><html><head><meta charset="UTF-8"><title>Saved Search source fixture</title></head><body style="margin:16px;font:14px Arial;background:#f4f3f1">
<form id="native-form" name="native_form" method="post" action="/app/common/search/search.nl">
 <input name="searchtype" value="transaction"><button type="button" id="native-preview">Preview</button>
 <button type="submit" id="native-save" name="save_preview">Save &amp; Preview</button>
 <button type="button" id="native-new">New Search</button>
</form><a href="/app/common/search/savedsearchresults.nl?searchid=42">Results</a>
<div id="nsp-command-center" data-nsp-workbench-host></div><script src="/fixture.js"></script></body></html>`;
const content=path=>path==='/fixture.js'?{type:'text/javascript; charset=utf-8',body:bundle}
 :path.startsWith('/app/common/search/savedsearchresults.nl')?{type:'text/html',body:'<!doctype html><title>Synthetic results</title><p>Fixture results page</p>'}
 :{type:'text/html',body:html};
const server=createServer((req,res)=>{const data=content(req.url);res.writeHead(200,{'content-type':data.type});res.end(data.body);});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
let evaluate,close,screenshot,viewport,reload;
const check=async(name,action)=>{await action();assert.deepEqual(await evaluate(()=>window.fixtureErrors),[]);report.checks.push(name);console.log(`PASS ${engine}: ${name}`);};
const wait=async fn=>{const end=Date.now()+12000;while(Date.now()<end){if(await evaluate(fn))return;await new Promise(done=>setTimeout(done,40));}throw new Error('Fixture did not settle');};
try{
 if(engine==='chrome'){
  const browser=await chromium.launch({channel:'chromium',headless:true});close=()=>browser.close();report.version=browser.version();
  const page=await browser.newPage({viewport:{width:1100,height:800}});
  await page.route('**/*',route=>{const data=content(new URL(route.request().url()).pathname);return route.fulfill({status:200,contentType:data.type,body:data.body});});
  evaluate=(fn,arg)=>page.evaluate(fn,arg);screenshot=name=>page.screenshot({path:join(directory,name)});viewport=(width,height)=>page.setViewportSize({width,height});
  reload=()=>page.reload();await page.goto('https://12345.app.netsuite.com/app/common/search/search.nl?searchtype=transaction');
 }else{
  const driver=await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();close=()=>driver.quit();report.version=String((await driver.getCapabilities()).get('browserVersion'));
  evaluate=(fn,arg)=>driver.executeScript(fn,arg);screenshot=async name=>writeFileSync(join(directory,name),await driver.takeScreenshot(),'base64');
  viewport=(width,height)=>driver.manage().window().setRect({width,height:height+130});reload=()=>driver.navigate().refresh();await viewport(1100,800);
  await driver.get(`http://127.0.0.1:${server.address().port}/app/common/search/search.nl?searchtype=transaction`);
 }
 await wait(()=>Boolean(window.fixture));
 await check('mount performs no native action or results request',async()=>{
  await evaluate(()=>window.fixture.start());const state=await evaluate(()=>window.fixture.snapshot());
  assert.equal(state.count,0);assert.equal(state.frames,0);assert.equal(state.buttons.length,engine==='chrome'?4:3);
  // Firefox's localhost POST destination is not the synthetic HTTPS context:
  // the unchanged form guard must omit Save, in addition to disabling actions.
  if(engine==='firefox')assert.ok(!state.buttons.some(button=>button.id.endsWith('-savePreview')));
  assert.ok(state.buttons.every(b=>b.disabled===(engine==='firefox')));assert.ok(state.buttons.every(b=>b.svg===1));
  await screenshot('native-en.png');
 });
 await check('French labels and laptop layout preserve controls and disabled states',async()=>{
  await evaluate(()=>{window.retainedButton=window.fixture.container.querySelector('button');});
  await evaluate(()=>window.fixture.language('fr'));await viewport(740,620);
  const state=await evaluate(()=>window.fixture.snapshot());assert.ok(state.buttons.some(b=>b.text.includes('Exécuter l’aperçu natif')));assert.equal(state.overflow,false);
  assert.ok(state.shellTop>=112 && state.shellBottom<=state.viewportHeight-state.edgeGap+1,JSON.stringify({message:'Shell stays below native menu and within viewport',state}));
  assert.ok(state.stageTop>=state.headerBottom,'Feature content cannot overlap its heading');
  assert.equal(await evaluate(()=>window.retainedButton===window.fixture.container.querySelector('button')),true);
  assert.ok(state.buttons.every(b=>b.disabled===(engine==='firefox')));await screenshot('native-fr-laptop.png');
 });
 if(engine==='chrome'){
  await check('real executor audits one synthetic Save dispatch and refuses reopened-panel retry',async()=>{
   await evaluate(()=>window.fixture.click('savePreview'));await wait(()=>window.fixtureStore.highRiskAuditLog?.[0]?.status==='delegated-unobservable');
   assert.equal((await evaluate(()=>window.fixture.snapshot())).count,1);
   await evaluate(()=>window.fixture.start());assert.ok((await evaluate(()=>window.fixture.snapshot())).buttons.every(b=>b.disabled));
   await evaluate(()=>window.fixture.click('savePreview'));assert.equal((await evaluate(()=>window.fixture.snapshot())).count,1);
  });
  await reload();await wait(()=>Boolean(window.fixture));
  await check('results iframe remains explicit and is removed on panel cleanup',async()=>{
   await evaluate(()=>window.fixture.start());assert.equal((await evaluate(()=>window.fixture.snapshot())).frames,0);
   await evaluate(()=>window.fixture.click('results'));await wait(()=>window.fixture.snapshot().frames===1);
   assert.equal((await evaluate(()=>window.fixture.snapshot())).count,0);await evaluate(()=>window.fixture.stop());
   assert.equal((await evaluate(()=>window.fixture.snapshot())).frames,0);
  });
  // Real browser URL resolution is required: happy-dom does not reproduce
  // <base> redirection of anchor.href/form.action consistently.
  await reload();await wait(()=>Boolean(window.fixture));
  await check('foreign base URL cannot redirect delegated links or the native POST form',async()=>{
   await evaluate(()=>{
    const base=document.createElement('base');base.href='https://unrelated.example/';document.head.append(base);
    const anchor=document.createElement('a');anchor.href='/app/common/search/search.nl';anchor.textContent='New Search';
    document.getElementById('native-new').replaceWith(anchor);
   });
   await evaluate(()=>window.fixture.start());const state=await evaluate(()=>window.fixture.snapshot());
   assert.equal(state.count,0);assert.equal(state.frames,0);
   assert.ok(!state.buttons.some(button=>button.id.endsWith('-create')||button.id.endsWith('-savePreview')));
  });
 }else await check('unchanged HTTPS ownership guard refuses localhost delegation',async()=>{
  await evaluate(()=>window.fixture.click('preview'));assert.equal((await evaluate(()=>window.fixture.snapshot())).count,0);
  assert.equal((await evaluate(()=>window.fixture.snapshot())).audit.length,0);
 });
 await reload();await wait(()=>Boolean(window.fixture));
 await check('exporter renders without native actions or remote iframe; navigation uses feature helper',async()=>{
  await evaluate(()=>window.fixture.start('exporter'));const state=await evaluate(()=>window.fixture.snapshot());
  assert.equal(state.buttons.length,0);assert.equal(state.count,0);assert.equal(state.frames,0);
  await evaluate(()=>Array.from(window.fixture.container.querySelectorAll('button')).find(b=>b.textContent.includes('Open native search actions')).click());
  assert.deepEqual(await evaluate(()=>window.openedFeatures),['saved-search-native-actions']);
  assert.equal((await evaluate(()=>window.fixture.snapshot())).count,0);
 });
 assert.equal(sourceFingerprint(process.cwd()),report.sourceFingerprint,'Source changed during browser qualification');report.result='passed';
}catch(error){report.result='failed';report.error=String(error);process.exitCode=1;console.error(error);await screenshot?.('failure.png').catch(()=>{});}
finally{
 try{await evaluate?.(()=>window.fixture?.stop());}catch{}
 try{await close?.();}catch(error){report.cleanupError=String(error);report.result='failed';process.exitCode=1;}
 await new Promise(done=>server.close(done));writeFileSync(join(directory,'checks.json'),JSON.stringify(report,null,2)+'\n');
}

// Root-executed anonymous source contract fixture; never attaches to a live profile.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [browserName, ...args] = process.argv.slice(2), options = new Map();
for (let index = 0; index < args.length; index += 2) {
  if (!['--report-root', '--firefox-driver'].includes(args[index]) || !args[index + 1] || options.has(args[index])) throw new Error('Invalid arguments');
  options.set(args[index], args[index + 1]);
}
if (!['chrome', 'firefox'].includes(browserName) || !options.has('--report-root')) throw new Error('Usage: chrome|firefox --report-root .local/<fresh-run> [--firefox-driver <existing local driver>]');
const root = process.cwd(), directory = resolve(options.get('--report-root'));
const privateRelative = relative(resolve('.local'), directory);
if (!privateRelative || privateRelative.startsWith(`..${sep}`) || privateRelative === '..' || isAbsolute(privateRelative)) throw new Error('Reports must be in a fresh .local subdirectory');
if (existsSync(directory)) throw new Error('Existing report directory is preserved; choose a fresh one');
mkdirSync(dirname(directory), { recursive: true }); mkdirSync(directory);
const inputs = ['tools/browser-search-favorites-fixture.mjs', 'tools/qualification-fingerprint.mjs'];
const report = {
  schemaVersion: 1, environment: 'anonymous-synthetic-renderer-contract', browser: browserName,
  startedAt: new Date().toISOString(), result: 'running', checks: [], screenshots: [], errors: [], deniedRequests: [],
  sourceBefore: sourceFingerprint(root), fixtureBefore: fingerprintPaths(root, inputs),
  limitations: [
    'Actual exported renderer and LifecycleScope receive explicit controlled HTTPS NetSuite URL arguments on a localhost native document. This tests renderer input/DOM contracts, not real page-origin continuity, host classification, adapter, authenticated picker discovery or account UAT.',
    'No production host/classifier/guard replacements, page-context receivers or extension runtime mocks are used. No extension is installed. The positive type-link structure is a controlled existing contract, not a captured authentic picker href shape.',
    'Fresh anonymous profiles, loopback-only fixture server/proxy, no external navigation or downloads. Native links, stars, Save/Run/Preview and native execution are not clicked.',
    'Owned filter receives real browser input/keydown events dispatched by browser script. OS-level/trusted input, accessibility, preference persistence and native navigation are not qualified.',
    'Desktop and narrow screenshots cover this authored fixture only; no Classic/Redwood/Next theme compatibility is inferred.',
    'Chromium pageerror/console streams and document error/console/CSP bootstrap are checked. Firefox browser streams are unavailable/null; only explicit document bootstrap channels are qualified.',
  ],
};
const sourcePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const entry = `
import { renderNewSearchFavorites, cleanupNewSearchFavoritesDom } from ${sourcePath('src/modules/new-search-favorites/module.entry.ts')};
import { LifecycleScope } from ${sourcePath('src/core/lifecycle-scope.ts')};
const base='https://123456.app.netsuite.com/app/common/search/search.nl';
const typeRow=(id,type,display='')=>'<tr id="'+id+'" style="display:'+display+'"><td><a href="/app/common/search/search.nl?searchtype='+type+'">'+type+'</a></td><td>Native '+type+'</td></tr>';
const picker=(id='types')=>'<table class="listtable" id="'+id+'"><thead><tr id="heading-'+id+'"><th scope="col">Search type</th><th scope="col">Description</th></tr></thead><tbody>'+typeRow('customer-'+id,'Customer')+typeRow('transaction-'+id,'Transaction','table-row')+'<tr id="unrelated-'+id+'"><td colspan="2">Help and native notes</td></tr></tbody></table>';
const criteria='<table class="listtable" id="filters_splits"><thead><tr id="criteria-header"><th scope="col">Filter</th><th scope="col">Description</th></tr></thead><tbody><tr id="criteria1"><td>Name</td><td><input value="Preserve me"></td></tr><tr id="criteria2" style="display:table-row"><td>Type</td><td>Account</td></tr><tr id="criteria3"><td>Inactive</td><td>No</td></tr></tbody></table>';
let scope;
const surface=()=>document.getElementById('nsp-search-favorites-container')?.shadowRoot;
const filter=()=>surface()?.querySelector('input.nsp-search-filter');
function state(){return {
  nativeHTML:document.getElementById('fixture-native').innerHTML,
  rows:[...document.querySelectorAll('tr[id]')].map(row=>({id:row.id,display:row.style.display,style:row.getAttribute('style'),text:[...row.cells].map(cell=>cell.textContent.replace(/[★☆]/g,'').trim()),values:[...row.querySelectorAll('input')].map(input=>input.value)})),
  owned:document.querySelectorAll('#nsp-search-favorites-container,.nsp-nsf-star,style[data-nsp-native-bridge="new-search-favorites"]').length,
  containers:document.querySelectorAll('#nsp-search-favorites-container').length,
  stars:document.querySelectorAll('.nsp-nsf-star').length,
  filterFocused:Boolean(filter() && surface()?.activeElement===filter()),
  sentinel:document.getElementById('fixture-peer')?.outerHTML,
  health:window.favoritesFixtureHealth,
  url:location.href,title:document.title,viewport:{width:innerWidth,height:innerHeight},
};}
window.favoritesFixture={
  state,
  async initialize(mode){
    await scope?.dispose();cleanupNewSearchFavoritesDom(document);
    let body=criteria,url=base;
    if(mode==='editor')url=base+'?id=796&e=T&cu=T';
    if(mode==='editor-decoy-id'){body=picker();url=base+'?id=796';}
    if(mode==='editor-decoy-searchtype'){body=picker();url=base+'?searchtype=Account&cu=T&e=F';}
    if(mode==='editor-decoy-rectype'){body=picker();url=base+'?rectype=-1';}
    if(mode==='criteria-decoy')body=criteria.replace('Name</td>','<a href="/app/common/search/search.nl?searchtype=Account">Account</a></td>');
    if(mode==='empty')body='<table class="listtable"><tr id="empty"><td>No types</td></tr></table>';
    if(mode==='hostile')body='<table class="listtable"><tr id="wrongpath"><td><a href="/app/common/entity/custjob.nl?searchtype=Customer">Wrong path</a></td></tr><tr id="external"><td><a href="https://example.invalid/?searchtype=External">External</a></td></tr><tr id="script"><td><a href="javascript:void(0)?searchtype=Script">Script</a></td></tr></table>';
    if(mode==='positive')body=picker();
    if(mode==='wrong-first')body='<table class="listtable" id="other"><tr id="other-row"><td>Unrelated list before picker</td></tr></table>'+picker();
    if(mode==='ambiguous')body=picker('one')+picker('two');
    if(mode==='nested-nonlist')body='<table class="listtable" id="outer"><tr id="outer-row"><td>Outer note<table><tr id="nested-row"><td><a href="/app/common/search/search.nl?searchtype=Customer">Customer</a></td></tr></table></td></tr></table>';
    if(mode==='ambiguous-row')body='<table class="listtable"><tr id="two-links"><td><a href="/app/common/search/search.nl?searchtype=Customer">Customer</a><a href="/app/common/search/search.nl?searchtype=Item">Item</a></td></tr></table>';
    if(mode==='duplicate-type')body='<table class="listtable"><tr id="duplicate-parameter"><td><a href="/app/common/search/search.nl?searchtype=Customer&amp;searchtype=Item">Ambiguous type</a></td></tr></table>';
    document.getElementById('fixture-native').innerHTML='<h1 class="uir-page-title">'+(mode.startsWith('editor')?'Saved Search editor':'Controlled Search type list')+'</h1>'+body;
    const before=state();scope=new LifecycleScope();
    renderNewSearchFavorites(scope,url,document);
    return {urlInput:url,before,after:state()};
  },
  filter(value){const input=filter();if(!input)throw new Error('Owned filter missing');input.focus();input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));return state();},
  escape(){const input=filter();if(!input)throw new Error('Owned filter missing');input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return {state:state(),value:input.value,focused:surface()?.activeElement===input};},
  async dispose(){await scope?.dispose();scope=undefined;cleanupNewSearchFavoritesDom(document);return state();},
};
`;
const errorBootstrap = `
const health=window.favoritesFixtureHealth={installed:true,errors:[],console:[],policyViolations:[]};
const describe=value=>{try{return typeof value==='string'?value:value instanceof Error?String(value.stack||value):JSON.stringify(value)}catch{return '[unserializable]'}};
window.addEventListener('error',event=>health.errors.push(String(event.error?.stack||event.message)));
window.addEventListener('unhandledrejection',event=>health.errors.push(describe(event.reason)));
for(const level of ['warn','error']){const original=console[level];console[level]=function(...args){health.console.push({level,message:args.map(describe).join(' ')});return Reflect.apply(original,this,args)}}
document.addEventListener('securitypolicyviolation',event=>health.policyViolations.push({directive:event.effectiveDirective,blocked:event.blockedURI,source:event.sourceFile,line:event.lineNumber}));
`;
let harness, server, baseUrl;
const writeReport = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2)+'\n');
writeReport();
const nativeRows = state => state.rows.map(({id,display,text,values})=>({id,display,text,values}));
const assertHealth = state => {
  assert.equal(state.health?.installed,true,'Document error bootstrap must exist');
  for(const key of ['errors','console','policyViolations'])assert.deepEqual(state.health[key],[],`Unexpected document ${key}`);
  const health=harness.health();
  if(health.pageErrors!==null)assert.deepEqual(health.pageErrors,[],'Unexpected browser error');
  if(health.console!==null)assert.deepEqual(health.console,[],'Unexpected browser console warning/error');
  return {document:state.health,browser:health};
};
async function check(name, callback){
  try{const evidence=await callback(),state=await harness.evaluate(()=>window.favoritesFixture.state());const health=assertHealth(state);report.checks.push({name,result:'passed',evidence,health});console.log('PASS '+browserName+': '+name);}
  catch(error){report.checks.push({name,result:'failed',error:String(error)});throw error;}
  finally{writeReport();}
}
async function capture(name){
  const before=await harness.evaluate(()=>window.favoritesFixture.state());
  await harness.screenshot(name);report.screenshots.push(name);
  const after=await harness.evaluate(()=>window.favoritesFixture.state());
  (report.screenshotDiagnostics??=[]).push({name,beforeNativeHTML:before.nativeHTML,afterNativeHTML:after.nativeHTML,beforeSentinel:before.sentinel,afterSentinel:after.sentinel});
  writeReport();
  assert.equal(after.nativeHTML,before.nativeHTML,'Screenshot operation must not mutate native fixture DOM');
  assert.equal(after.sentinel,before.sentinel,'Screenshot operation must preserve peer sentinel');
}
async function initialize(mode){return harness.evaluate(mode=>window.favoritesFixture.initialize(mode),mode);}
async function finish(){return harness.evaluate(()=>window.favoritesFixture.dispose());}
function existingDriver(){
  const explicit=options.get('--firefox-driver');
  const candidates=explicit?[resolve(explicit)]:(process.env.PATH||'').split(delimiter).map(path=>join(path,process.platform==='win32'?'geckodriver.exe':'geckodriver'));
  const found=candidates.find(path=>existsSync(path));if(!found)throw new Error('No local geckodriver; downloads forbidden');return found;
}
async function startBrowser(){
  const proxy='127.0.0.1:'+server.address().port;
  if(browserName==='chrome'){
    const browser=await chromium.launch({channel:'chromium',headless:true,proxy:{server:'http://'+proxy,bypass:'<-loopback>'},args:['--disable-background-networking','--disable-component-update']});
    try{
      const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
      await context.route('**/*',route=>new URL(route.request().url()).origin===baseUrl?route.continue():route.abort('blockedbyclient'));
      const page=await context.newPage(),pageErrors=[],consoleErrors=[];
      page.on('pageerror',error=>pageErrors.push(String(error)));page.on('console',message=>{if(['warning','error'].includes(message.type()))consoleErrors.push({level:message.type(),message:message.text()})});
      report.browserVersion=browser.version();report.profile='Fresh anonymous Playwright context';
      return {navigate:url=>page.goto(url),ready:()=>page.waitForFunction(()=>Boolean(window.favoritesFixture)),evaluate:(fn,arg)=>page.evaluate(fn,arg),
        viewport:(width,height)=>page.setViewportSize({width,height}),screenshot:name=>page.screenshot({path:join(directory,name),fullPage:false,caret:'initial'}),
        health:()=>({pageErrors:[...pageErrors],console:[...consoleErrors]}),close:()=>browser.close()};
    }catch(error){await browser.close();throw error;}
  }
  const optionsFirefox=new firefox.Options().addArguments('-headless')
    .setPreference('network.proxy.allow_hijacking_localhost',true).setPreference('ui.prefersReducedMotion',1)
    .setPreference('datareporting.healthreport.uploadEnabled',false).setPreference('toolkit.telemetry.enabled',false)
    .setPreference('app.update.auto',false).setPreference('extensions.update.enabled',false)
    .setPreference('network.dns.disablePrefetch',true).setPreference('network.prefetch-next',false)
    .setPreference('network.http.speculative-parallel-limit',0).setProxy({proxyType:'manual',httpProxy:proxy,sslProxy:proxy,noProxy:[]});
  const driver=await new Builder().forBrowser('firefox').setFirefoxOptions(optionsFirefox).setFirefoxService(new firefox.ServiceBuilder(existingDriver())).build();
  try{
    report.browserVersion=String((await driver.getCapabilities()).get('browserVersion'));report.profile='Fresh anonymous WebDriver temporary profile';
    return {navigate:url=>driver.get(url),ready:()=>driver.wait(()=>driver.executeScript('return Boolean(window.favoritesFixture)'),10000),evaluate:(fn,arg)=>driver.executeScript(fn,arg),
      viewport:(width,height)=>driver.manage().window().setRect({width,height}),screenshot:async name=>writeFileSync(join(directory,name),await driver.takeScreenshot(),'base64'),
      health:()=>({pageErrors:null,console:null,limitation:'WebDriver browser event streams unavailable; document bootstrap checked separately'}),close:()=>driver.quit()};
  }catch(error){await driver.quit();throw error;}
}
try{
  const built=await build({configFile:false,logLevel:'error',define:{__NSP_NETSUITE_BUILD_PROFILE__:JSON.stringify('production')},
    plugins:[{name:'search-favorites-source-fixture',enforce:'pre',resolveId(id){const normalized=id.replaceAll('\\','/');if(id==='favorites-fixture'||normalized.endsWith('/favorites-fixture'))return '\0favorites-fixture'},load(id){if(id==='\0favorites-fixture')return entry}}],
    build:{write:false,lib:{entry:'favorites-fixture',formats:['iife'],name:'FavoritesFixture',fileName:()=> 'fixture.js'}}});
  const chunks=(Array.isArray(built)?built:[built]).flatMap(result=>result.output).filter(output=>output.type==='chunk');
  assert.equal(chunks.length,1,'Expected self-contained actual-source bundle');const bundle=chunks[0].code;
  writeFileSync(join(directory,'fixture.js'),bundle);report.bundleSha256=createHash('sha256').update(bundle).digest('hex');
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Favorites renderer contract — synthetic fixture</title><style>body{font:15px Arial;margin:20px;color:#312d2a;background:#fbf9f8}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #c9c2ba;padding:8px;text-align:left}input{max-width:90%}#fixture-peer{padding:8px;border:1px solid #739784;background:#eff8f2}#fixture-native{max-width:900px}</style><script src="/errors.js"></script></head><body><p>Anonymous source contract fixture — not NetSuite UAT</p><aside id="fixture-peer" data-nsp-injected="unrelated-feature">Other feature sentinel</aside><main id="fixture-native"></main><script src="/fixture.js"></script></body></html>';
  server=createServer((req,res)=>{
    const target=new URL(req.url||'/',baseUrl||'http://127.0.0.1');
    if(baseUrl&&target.origin!==baseUrl){report.deniedRequests.push({method:req.method,origin:target.origin});res.writeHead(403);res.end();return;}
    if(req.method!=='GET'){res.writeHead(405);res.end();return;}
    if(target.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
    if(target.pathname==='/fixture.js'||target.pathname==='/errors.js'){res.writeHead(200,{'content-type':'text/javascript'});res.end(target.pathname==='/fixture.js'?bundle:errorBootstrap);return;}
    if(target.pathname!=='/'){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'"});res.end(html);
  });
  server.on('connect',(request,socket)=>{report.deniedRequests.push({method:'CONNECT',target:request.url});socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');});
  await new Promise((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done)});baseUrl='http://127.0.0.1:'+server.address().port;report.origin=baseUrl;
  harness=await startBrowser();await harness.viewport(1280,900);await harness.navigate(baseUrl+'/');await harness.ready();
  await check('page identity, meaningful renderer fixture and error bootstrap',async()=>{
    const state=await harness.evaluate(()=>window.favoritesFixture.state());assert.equal(state.url,baseUrl+'/');assert.match(state.title,/Favorites renderer contract/);assert.match(state.sentinel,/Other feature sentinel/);return state;
  });
  for(const mode of ['editor','editor-decoy-id','editor-decoy-searchtype','editor-decoy-rectype','criteria-decoy','empty','hostile','ambiguous','nested-nonlist','ambiguous-row','duplicate-type']){
    await check(mode+': no UI or native row/value mutation',async()=>{
      const initial=await initialize(mode);assert.equal(initial.after.owned,0,'Unqualified page must receive no Favorites UI/bridge');assert.deepEqual(nativeRows(initial.after),nativeRows(initial.before));assert.equal(initial.after.nativeHTML,initial.before.nativeHTML,'Unqualified native DOM must remain byte-identical');assert.equal(initial.after.sentinel,initial.before.sentinel);
      if(mode==='editor')await capture('desktop-editor-unchanged.png');const after=await finish();assert.deepEqual(nativeRows(after),nativeRows(initial.before));assert.equal(after.nativeHTML,initial.before.nativeHTML,'Disposal must not change unqualified native DOM');assert.equal(after.sentinel,initial.before.sentinel);assert.equal(after.owned,0);return {initial,after};
    });
  }
  for(const mode of ['positive','wrong-first']){
    await check(mode+': qualified-row filtering, header isolation, Escape and cleanup',async()=>{
      const initial=await initialize(mode);assert.equal(initial.after.containers,1);assert.equal(initial.after.stars,2);
      const filtered=await harness.evaluate(()=>window.favoritesFixture.filter('Customer'));
      assert.equal(filtered.filterFocused,true,'Owned ShadowRoot filter must actually have focus before Escape');
      assert.equal(filtered.rows.find(row=>row.id==='customer-types').display,'');assert.equal(filtered.rows.find(row=>row.id==='transaction-types').display,'none');
      for(const id of ['heading-types','unrelated-types',...(mode==='wrong-first'?['other-row']:[])])assert.deepEqual(filtered.rows.find(row=>row.id===id),initial.after.rows.find(row=>row.id===id),'Unqualified row/header must stay untouched');
      assert.equal(filtered.sentinel,initial.before.sentinel);await capture('desktop-'+mode+'-filtered.png');
      const escaped=await harness.evaluate(()=>window.favoritesFixture.escape());assert.equal(escaped.value,'');assert.equal(escaped.focused,false);assert.deepEqual(nativeRows(escaped.state),nativeRows(initial.before));
      await harness.evaluate(()=>window.favoritesFixture.filter('none-matches'));const cleaned=await finish();assert.equal(cleaned.owned,0);assert.deepEqual(nativeRows(cleaned),nativeRows(initial.before));assert.equal(cleaned.sentinel,initial.before.sentinel);await capture('desktop-'+mode+'-cleaned.png');return {initial,filtered,escaped,cleaned};
    });
  }
  await check('narrow viewport: editor unchanged and positive filter/cleanup',async()=>{
    await harness.viewport(390,844);const editor=await initialize('editor');assert.equal(editor.after.owned,0);assert.deepEqual(nativeRows(editor.after),nativeRows(editor.before));assert.equal(editor.after.nativeHTML,editor.before.nativeHTML);assert.equal(editor.after.sentinel,editor.before.sentinel);await capture('narrow-editor-unchanged.png');const editorDisposed=await finish();assert.equal(editorDisposed.nativeHTML,editor.before.nativeHTML);assert.equal(editorDisposed.sentinel,editor.before.sentinel);
    const initial=await initialize('positive');assert.equal(initial.after.containers,1);const filtered=await harness.evaluate(()=>window.favoritesFixture.filter('Customer'));assert.equal(filtered.filterFocused,true);assert.equal(filtered.rows.find(row=>row.id==='transaction-types').display,'none');await capture('narrow-filtered.png');
    const cleaned=await finish();assert.equal(cleaned.owned,0);assert.deepEqual(nativeRows(cleaned),nativeRows(initial.before));await capture('narrow-cleaned.png');return {editor,initial,filtered,cleaned};
  });
  report.result='passed';
}catch(error){report.result='failed';report.errors.push(String(error.stack||error));process.exitCode=1;console.error(error);}
finally{
  try{await harness?.close();}catch(error){report.errors.push('Browser close: '+String(error));report.result='failed';process.exitCode=1;}
  try{if(server)await new Promise((done,reject)=>server.close(error=>error?reject(error):done()));}catch(error){report.errors.push('Server close: '+String(error));report.result='failed';process.exitCode=1;}
  report.sourceAfter=sourceFingerprint(root);report.fixtureAfter=fingerprintPaths(root,inputs);
  if(report.sourceAfter!==report.sourceBefore||report.fixtureAfter!==report.fixtureBefore){report.errors.push('Source or fixture changed during run');report.result='failed';process.exitCode=1;}
  report.finishedAt=new Date().toISOString();writeReport();
}

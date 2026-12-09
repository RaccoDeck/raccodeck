// Coordinator-executed anonymous actual-source fixture. Never executes generated MAIN code.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { Network } from 'selenium-webdriver/bidi/network.js';
import { AddInterceptParameters } from 'selenium-webdriver/bidi/addInterceptParameters.js';
import { InterceptPhase } from 'selenium-webdriver/bidi/interceptPhase.js';
import { ProvideResponseParameters } from 'selenium-webdriver/bidi/provideResponseParameters.js';
import { BytesValue, Header } from 'selenium-webdriver/bidi/networkTypes.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';
import { validateLineIdFixtureTransport } from './line-id-fixture-transport-policy.mjs';

const [browserName,...args]=process.argv.slice(2),options=new Map();
for(let i=0;i<args.length;i+=2){if(!['--report-root','--firefox-driver'].includes(args[i])||!args[i+1]||options.has(args[i]))throw new Error('Invalid arguments');options.set(args[i],args[i+1]);}
if(!['chrome','firefox'].includes(browserName)||!options.has('--report-root'))throw new Error('Usage: chrome|firefox --report-root .local/<fresh-run> [--firefox-driver <existing local driver>]');
const root=process.cwd(),directory=resolve(options.get('--report-root')),privateRelative=relative(resolve('.local'),directory);
if(!privateRelative||privateRelative.startsWith(`..${sep}`)||privateRelative==='..'||isAbsolute(privateRelative))throw new Error('Fresh .local subdirectory required');
if(existsSync(directory))throw new Error('Existing reports preserved; choose a fresh directory');
mkdirSync(dirname(directory),{recursive:true});mkdirSync(directory);
const origin='https://synthetic.app.netsuite.com',fixtureUrl=origin+'/app/accounting/transactions/salesord.nl?id=1';
const inputs=['tools/browser-line-id-coalescing-fixture.mjs','tools/qualification-fingerprint.mjs','tools/line-id-fixture-transport-policy.mjs'];
const report={schemaVersion:2,networkContract:'authored-fulfillment-deny-proxy-v2',environment:'anonymous-synthetic-https-source-contract',browser:browserName,startedAt:new Date().toISOString(),result:'running',checks:[],screenshots:[],errors:[],deniedRequests:[],interceptedRequests:[],interceptionErrors:[],browserClosed:false,proxyClosed:false,origin,fixtureUrl,sourceBefore:sourceFingerprint(root),fixtureBefore:fingerprintPaths(root,inputs),limitations:[
  'Actual Line ID, numbering, LifecycleScope, adapter, observer bus, typed getLineIds, background broker and generated source. Only wxt/browser external API transport/executor is controlled.',
  'Actual synthetic HTTPS window location passes unchanged production guards. Sender/frame/document identity is synthetic transport evidence, not real tab authority, TLS/server/account acceptance or installed-extension UAT.',
  'Transport v2 requires exact successful authored GET fulfillment and completed 403 denials with no forwarding/accepted tunnels. Refused loopback CONNECT attempts are retained, not called remote TLS contact. No universal process/OS zero-egress claim. No ignored certificates or DNS/hosts edits.',
  'Executor parses the actual generated envelope and returns explicitly synthetic keys. Generated MAIN source is NEVER evaluated/executed. No NetSuite API content/execution, runtime CPU, JET or native UI compatibility claim.',
  'One unsettled module promise per mount is tested under 4s. No timeout/physical executor cancellation/global singleflight claim; unit qualification owns wider replacement/rejection/timeout branches.',
  'Fresh anonymous profiles only. Screenshots show actual badges at desktop/narrow sizes and record clipping honestly; coordinator must inspect them. No clipboard/copy/native business actions. Firefox browser streams unavailable/null.',
]};
const sourcePath=path=>JSON.stringify(resolve(path).replaceAll('\\','/'));
const virtualBrowser=`export const browser={runtime:{id:'line-id-synthetic-extension',sendMessage(message){return window.lineIdExternalTransport(message)}},userScripts:{execute(injection){return window.lineIdExternalExecutor(injection)}}};`;
const entry=`
import overlay from ${sourcePath('src/modules/line-id-overlay/module.entry.ts')};
import numbering from ${sourcePath('src/modules/sublist-line-numbers/module.entry.ts')};
import { LifecycleScope } from ${sourcePath('src/core/lifecycle-scope.ts')};
import { resolveNetSuiteUiAdapter } from ${sourcePath('src/core/netsuite/ui-adapter.ts')};
import { getObserverBusDiagnostics,resetObserverBus } from ${sourcePath('src/core/observer/observer-bus.ts')};
import { PAGE_READ_MAIN_WORLD_SOURCE } from ${sourcePath('src/core/messaging/page-read-operations.ts')};
import { runPageReadOperationInBackground } from ${sourcePath('src/core/page-bridge/page-read-background.ts')};
const canonical=${JSON.stringify(fixtureUrl)};
const require=(value,message)=>{if(!value)throw new Error(message)};
const equal=(a,b,message)=>require(JSON.stringify(a)===JSON.stringify(b),message+': '+JSON.stringify({actual:a,expected:b}));
const settle=async()=>{for(let i=0;i<4;i++)await new Promise(resolve=>setTimeout(resolve,0));};
const rows=(doc=document)=>[...doc.querySelectorAll('tr.uir-machine-row')];
const badges=(doc=document)=>[...doc.querySelectorAll('.nsp-line-id-badge')];
const label=badge=>badge.shadowRoot?.querySelector('span')?.textContent;
let scopes=[],pending=[],messages=[],frameHealth=[],context,baseline,oldDocument,documentSerial=0,activeMessages=0,maxActiveMessages=0;
window.lineIdExternalTransport=message=>{
  const sender={id:'line-id-synthetic-extension',frameId:0,documentId:'synthetic-document-'+documentSerial,tab:{id:1,url:location.href},url:location.href};
  require(message.command==='getLineIds','Only getLineIds in fixture scope');require(message.pageUrl===location.href,'Actual request uses actual window URL');
  const trace={request:structuredClone(message),sender:structuredClone(sender),settled:false};messages.push(trace);
  activeMessages++;maxActiveMessages=Math.max(maxActiveMessages,activeMessages);
  // The exact message is forwarded unchanged to actual broker validation.
  return runPageReadOperationInBackground(message,sender).finally(()=>{activeMessages--;trace.settled=true});
};
window.lineIdExternalExecutor=injection=>{
  require(injection.world==='MAIN','Actual broker selects MAIN');equal(injection.target.tabId,1,'Synthetic sender tab');
  equal(injection.target.documentIds,['synthetic-document-'+documentSerial],'Actual document target');
  const code=injection.js[0].code,prefix='const __NSP_DIRECT_PAGE_READ__ = Object.freeze(';
  const start=code.indexOf(prefix);require(start>=0,'Missing actual generated envelope');
  const request=JSON.parse(code.slice(start+prefix.length).split(');')[0]);
  equal(request.command,'getLineIds','Generated command');equal(request.payload.sublists,['item'],'Generated payload');equal(request.pageUrl,location.href,'Generated URL');equal(request.source,PAGE_READ_MAIN_WORLD_SOURCE,'Actual source constant');
  // NEVER evaluate code: only an external browser execution envelope is supplied.
  return new Promise(resolve=>pending.push({request,resolve,created:performance.now(),sourceBytes:new TextEncoder().encode(code).length,settled:false}));
};
function respond(index,count,prefix='key-'){
  const item=pending[index];require(item&&!item.settled,'Unsettled executor '+index);require(performance.now()-item.created<3900,'Hold must settle before 4s typed timeout');item.settled=true;
  item.resolve([{documentId:'synthetic-document-'+documentSerial,frameId:0,result:{source:PAGE_READ_MAIN_WORLD_SOURCE,command:item.request.command,correlationId:item.request.correlationId,result:{ok:true,data:{item:Array.from({length:count},(_,i)=>prefix+i)}}}}]);
}
function row(index,doc=document){
  const node=doc.createElement('tr');node.className='uir-machine-row';const cell=doc.createElement('td');cell.className='fixture-native-cell';
  const input=doc.createElement('input');input.value='native-'+index;input.setAttribute('value',input.value);input.setAttribute('aria-label','Synthetic native row '+index);
  const peer=doc.createElement('span');peer.className='fixture-row-peer';peer.textContent='Peer '+index;cell.append(input,peer);node.append(cell);return node;
}
function createFixture(doc=document,count=20){
  const area=doc.getElementById('fixture-native');area.innerHTML='<div class="uir-machine-table-container"><table class="uir-machine-table" id="item_splits"><caption>Synthetic item sublist</caption><tbody><tr class="uir-machine-headerrow"><th scope="col" class="listheadertd">Native fixture item</th></tr></tbody></table></div>';
  for(let i=0;i<count;i++)area.querySelector('tbody').append(row(i,doc));
}
function nativeHTML(cell){const copy=cell.cloneNode(true);copy.querySelectorAll('.nsp-line-id-badge').forEach(node=>node.remove());return copy.outerHTML;}
function saveNative(doc){
  const originals=rows(doc).map(node=>({node,cell:node.querySelector('.fixture-native-cell'),input:node.querySelector('input'),peer:node.querySelector('.fixture-row-peer')}));
  originals[0].input.value='Edited native fixture value';originals[0].input.focus();
  return {doc,originals,html:originals.map(v=>nativeHTML(v.cell)),values:originals.map(v=>v.input.value),sentinel:doc.getElementById('fixture-peer').outerHTML};
}
function preserve(){
  if(!baseline)return;
  for(const [i,item] of baseline.originals.entries()){
    require(rows(baseline.doc)[i]===item.node,'Native row identity '+i);require(item.node.querySelector('.fixture-native-cell')===item.cell,'Native cell identity '+i);require(item.cell.querySelector('input')===item.input,'Native input identity '+i);require(item.cell.querySelector('.fixture-row-peer')===item.peer,'Native peer identity '+i);
    equal(nativeHTML(item.cell),baseline.html[i],'Native markup '+i);equal(item.input.value,baseline.values[i],'Native value '+i);
  }
  equal(baseline.doc.getElementById('fixture-peer').outerHTML,baseline.sentinel,'Unrelated sentinel');
}
function state(){
  const doc=context?.uiAdapter.contentDocument??document;
  return {url:location.href,title:document.title,rows:rows(doc).length,badges:badges(doc).map(label),numbers:[...doc.querySelectorAll('.pt-line-number-cell')].map(cell=>cell.firstChild?.textContent),dispatches:pending.length,activeMessages,maxActiveMessages,
    messages:messages.map(m=>({request:m.request,sender:m.sender,settled:m.settled})),executor:pending.map(p=>({correlationId:p.request.correlationId,sourceBytes:p.sourceBytes,settled:p.settled,heldMs:Math.round(performance.now()-p.created)})),observer:getObserverBusDiagnostics(),health:window.lineIdFixtureHealth,frameHealth,viewport:{width:innerWidth,height:innerHeight},nativeHTML:doc.getElementById('fixture-native')?.innerHTML,sentinel:doc.getElementById('fixture-peer')?.outerHTML,values:[...doc.querySelectorAll('input')].map(v=>v.value),focusPreserved:baseline?baseline.doc.activeElement===baseline.originals[0].input:null,oldBadges:oldDocument?badges(oldDocument).length:null,
    geometry:badges(doc).map(b=>{const r=b.getBoundingClientRect(),c=b.parentElement.getBoundingClientRect();return {label:label(b),x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,cell:{x:c.x,right:c.right,top:c.top,bottom:c.bottom},outsideViewport:r.x<0||r.right>innerWidth||r.y<0||r.bottom>innerHeight,outsideCell:r.x<c.x||r.right>c.right||r.y<c.top||r.bottom>c.bottom}})};
}
async function cleanup(){
  await overlay.onDisable?.({url:location.href});await numbering.onDisable();for(const scope of scopes.splice(0))await scope.dispose();
  for(let i=0;i<pending.length;i++)if(!pending[i].settled)respond(i,0);await settle();
  equal(activeMessages,0,'All messages settled');equal(badges().length,0,'Overlay cleanup');equal(document.querySelectorAll('.pt-line-number-cell,.pt-line-number-header').length,0,'Numbering cleanup');
  if(oldDocument)equal(badges(oldDocument).length,0,'Retired document cleanup');equal(getObserverBusDiagnostics().activeSubscriptions,0,'Subscriptions released');preserve();resetObserverBus();context=undefined;baseline=undefined;oldDocument=undefined;
}
async function initialize({numbered=false,count=20,frame=false}={}){
  await cleanup();history.replaceState(null,'',canonical);documentSerial++;pending=[];messages=[];frameHealth=[];activeMessages=0;maxActiveMessages=0;
  document.documentElement.className='uif2 uif13 uif10';document.body.dataset.pageTheme='refreshed';document.getElementById('fixture-native').innerHTML='';let doc=document;
  if(frame){
    document.documentElement.className='';delete document.body.dataset.pageTheme;const iframe=document.createElement('iframe');iframe.id='classicIframe';iframe.src=canonical;
    await new Promise((resolve,reject)=>{iframe.onload=resolve;iframe.onerror=()=>reject(new Error('Frame failed'));document.getElementById('fixture-native').append(iframe)});
    doc=iframe.contentDocument;equal(doc.location.href,canonical,'Actual frame HTTPS location');frameHealth.push(iframe.contentWindow.lineIdFixtureHealth);
  }
  createFixture(doc,count);baseline=saveNative(doc);const scope=new LifecycleScope();scopes.push(scope);context={url:location.href,scope,settings:{},uiAdapter:resolveNetSuiteUiAdapter(document)};
  require(context.uiAdapter.contentDocument===doc,'Actual adapter resolves intended document');
  if(numbered){await numbering.onPageLoad(context);await settle();}await overlay.onEnable?.(context);await settle();equal(pending.length,1,'Initial actual broker dispatch');preserve();return state();
}
async function current(index,count,prefix='key-'){respond(index,count,prefix);await settle();preserve();return state();}
async function growth(numbered){
  await initialize({numbered});const deliveries=[];
  for(let i=20;i<32;i++){const before=getObserverBusDiagnostics().deliveryBatches,node=row(i),cell=node.querySelector('.fixture-native-cell'),input=cell.querySelector('input'),peer=cell.querySelector('.fixture-row-peer');baseline.originals.push({node,cell,input,peer});baseline.html.push(nativeHTML(cell));baseline.values.push(input.value);document.querySelector('tbody').append(node);await settle();deliveries.push(getObserverBusDiagnostics().deliveryBatches-before);equal(pending.length,1,'One unsettled request at append '+i);require(deliveries.at(-1)>0,'Separate observer delivery '+i);preserve();}
  equal(badges().length,0,'No badge before reply');equal(activeMessages,1,'One unsettled typed promise');await current(0,20,'obsolete-');equal(badges().length,0,'Old reply never applies');equal(pending.length,2,'One latest replay');await current(1,32);
  equal(badges().map(label),Array.from({length:32},(_,i)=>'key key-'+i),'Current 32 keys');equal([...document.querySelectorAll('.pt-line-number-cell')].map(v=>v.firstChild?.textContent),numbered?Array.from({length:32},(_,i)=>String(i+1)):[],'Current numbering');require(document.activeElement===baseline.originals[0].input,'Native focus preserved');
  const before=getObserverBusDiagnostics(),originalBadges=badges();await settle();equal(pending.length,2,'No idle request');equal(getObserverBusDiagnostics(),before,'Observer quiescence');require(badges().every((b,i)=>b===originalBadges[i]),'Unchanged badges stable');equal(maxActiveMessages,1,'One unsettled promise');return {deliveries,state:state()};
}
async function dirtyClass(){
  await initialize({count:2});const originals=rows();originals[0].classList.add('native-selected');await settle();require(rows().every((r,i)=>r===originals[i]),'Same row matrix');equal(pending.length,1,'Class dirty coalesced');await current(0,2,'obsolete-');equal(badges().length,0,'Class dirty old reply rejected');equal(pending.length,2,'Class-only replay');await current(1,2,'current-');equal(badges().map(label),['key current-0','key current-1'],'Current class reply');return state();
}
async function rehome(){
  await initialize({count:2});await current(0,2);const originals=badges();rows()[0].classList.add('native-selected');await settle();await current(1,2);require(badges().every((b,i)=>b===originals[i]),'Preserve old badge when same key/cell');
  await numbering.onPageLoad(context);await settle();equal(pending.length,3,'Numbering insertion read');await current(2,2);require(badges().every(b=>b.parentElement.classList.contains('pt-line-number-cell')),'First cell badge placement');const numberedBadges=badges();
  await numbering.onDisable();await settle();require(numberedBadges.every(b=>!b.isConnected),'Withdrawn cells disconnect badges');equal(pending.length,4,'Withdrawal read');await current(3,2);require(badges().every(b=>b.parentElement.classList.contains('fixture-native-cell')),'Badge rehome');preserve();const stable=badges();await settle();equal(pending.length,4,'Rehome idle');require(badges().every((b,i)=>b===stable[i]),'Rehomed badges stable');return state();
}
async function retire(kind){
  await initialize({count:2,frame:kind==='frame'});const doc=context.uiAdapter.contentDocument;rows(doc)[0].classList.add('native-selected');await settle();equal(pending.length,1,'Dirty retirement held');
  if(kind==='disable')await overlay.onDisable(context);if(kind==='scope')await context.scope.dispose();if(kind==='url')history.replaceState(null,'',canonical.replace('id=1','id=2'));
  if(kind==='frame'){
    oldDocument=doc;const replacement=document.createElement('iframe');replacement.id='classicIframe';replacement.src=canonical;
    await new Promise((resolve,reject)=>{replacement.onload=resolve;replacement.onerror=()=>reject(new Error('Replacement frame failed'));document.getElementById('classicIframe').replaceWith(replacement)});
    frameHealth.push(replacement.contentWindow.lineIdFixtureHealth);createFixture(replacement.contentDocument,2);require(context.uiAdapter.contentDocument!==oldDocument,'Actual adapter sees retired frame document');
  }
  respond(0,2,'retired-');await settle();equal(pending.length,1,'No retired replay');equal(badges(doc).length,0,'No late old badges');equal(badges(context.uiAdapter.contentDocument).length,0,'No late current badges');if(kind!=='frame')preserve();const result=state();if(kind==='frame')baseline=undefined;return result;
}
window.lineIdFixture={state,initialize,growth,dirtyClass,rehome,retire,cleanup,settle,async visual(){await growth(true);return state()},async finalCleanup(){await cleanup();return state()}};
`;
const bootstrap=`
const health=window.lineIdFixtureHealth={installed:true,errors:[],console:[],policyViolations:[]};
const describe=value=>{try{return typeof value==='string'?value:value instanceof Error?String(value.stack||value):JSON.stringify(value)}catch{return '[unserializable]'}};
window.addEventListener('error',event=>health.errors.push(String(event.error?.stack||event.message)));
window.addEventListener('unhandledrejection',event=>health.errors.push(describe(event.reason)));
for(const level of ['warn','error']){const original=console[level];console[level]=function(...args){health.console.push({level,message:args.map(describe).join(' ')});return Reflect.apply(original,this,args)}}
document.addEventListener('securitypolicyviolation',event=>health.policyViolations.push({directive:event.effectiveDirective,blocked:event.blockedURI,source:event.sourceFile,line:event.lineNumber}));
`;
const html='<!doctype html><html lang="en" class="uif2 uif13 uif10"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Line ID coalescing — synthetic fixture</title><link rel="icon" href="/favicon.ico"><style>body{font:14px Arial;margin:16px;color:#312d2a;background:#fbf9f8}#fixture-peer{padding:8px;border:1px solid #739784;background:#eff8f2}.uir-machine-table{border-collapse:collapse}.fixture-native-cell{padding:4px;border-bottom:1px solid #ddd}.fixture-native-cell input{width:130px}.fixture-row-peer{margin-left:8px}iframe{width:95%;height:600px}</style><script src="/errors.js"></script></head><body data-page-theme="refreshed"><p>Anonymous source fixture. Synthetic keys; no NetSuite API execution.</p><aside id="fixture-peer" data-nsp-injected="unrelated-feature">Unrelated feature sentinel</aside><main id="fixture-native"></main><script src="/fixture.js"></script></body></html>';
const csp="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; frame-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'";
let harness,proxyServer,resources;
const writeReport=()=>writeFileSync(join(directory,'checks.json'),JSON.stringify(report,null,2)+'\n');writeReport();
function responseFor(url,method){const allowed=method==='GET'&&resources.has(url);report.interceptedRequests.push({url,method,allowed});if(!allowed)report.deniedRequests.push({source:'interception',url,method});return allowed?resources.get(url):{status:403,headers:{'content-type':'text/plain'},body:''};}
function existingDriver(){const explicit=options.get('--firefox-driver'),candidates=explicit?[resolve(explicit)]:(process.env.PATH||'').split(delimiter).map(path=>join(path,process.platform==='win32'?'geckodriver.exe':'geckodriver'));const found=candidates.find(path=>existsSync(path));if(!found)throw new Error('No local geckodriver; downloads forbidden');return found;}
async function startBrowser(){
  const proxy='127.0.0.1:'+proxyServer.address().port;
  if(browserName==='chrome'){
    const browser=await chromium.launch({channel:'chromium',headless:true,proxy:{server:'http://'+proxy,bypass:'<-loopback>'},args:['--disable-background-networking','--disable-component-update']});
    try{const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',reducedMotion:'reduce',ignoreHTTPSErrors:false});await context.route('**/*',async route=>{const response=responseFor(route.request().url(),route.request().method()),receipt=report.interceptedRequests.at(-1);try{await route.fulfill(response);receipt.fulfilled=true}catch(error){receipt.fulfilled=false;report.interceptionErrors.push(String(error));try{await route.abort()}catch(abortError){report.interceptionErrors.push(String(abortError))}}});await context.setOffline(true);report.networkMode='Offline context with authored route fulfillment and deny-all fallback proxy';const page=await context.newPage(),pageErrors=[],consoleErrors=[];
      page.on('pageerror',error=>pageErrors.push(String(error)));page.on('console',message=>{if(['warning','error'].includes(message.type()))consoleErrors.push({level:message.type(),message:message.text()})});report.browserVersion=browser.version();report.profile='Fresh anonymous Playwright context';report.acceptInsecureCerts=false;
      return {navigate:url=>page.goto(url),ready:()=>page.waitForFunction(()=>Boolean(window.lineIdFixture)),evaluate:(fn,arg)=>page.evaluate(fn,arg),viewport:(width,height)=>page.setViewportSize({width,height}),screenshot:name=>page.screenshot({path:join(directory,name),fullPage:false,caret:'initial'}),health:()=>({pageErrors:[...pageErrors],console:[...consoleErrors]}),close:()=>browser.close()};
    }catch(error){await browser.close();throw error;}
  }
  const settings=new firefox.Options().addArguments('-headless').enableBidi().setPreference('ui.prefersReducedMotion',1).setPreference('datareporting.healthreport.uploadEnabled',false).setPreference('toolkit.telemetry.enabled',false).setPreference('network.dns.disablePrefetch',true).setPreference('network.prefetch-next',false).setPreference('network.http.speculative-parallel-limit',0).setProxy({proxyType:'manual',httpProxy:proxy,sslProxy:proxy,noProxy:[]});
  const driver=await new Builder().forBrowser('firefox').setFirefoxOptions(settings).setFirefoxService(new firefox.ServiceBuilder(existingDriver())).build();let network;
  try{
    await driver.manage().setTimeouts({pageLoad:15000,script:15000});const capabilities=await driver.getCapabilities();report.acceptInsecureCerts=capabilities.get('acceptInsecureCerts');assert.equal(report.acceptInsecureCerts,false,'TLS error acceptance disabled');network=await Network(driver);
    await network.beforeRequestSent(event=>{const response=responseFor(event.request.url,event.request.method),receipt=report.interceptedRequests.at(-1),parameters=new ProvideResponseParameters(event.request.request).statusCode(response.status).body(new BytesValue(BytesValue.Type.STRING,response.body)).headers(Object.entries(response.headers).map(([name,value])=>new Header(name,new BytesValue(BytesValue.Type.STRING,value))));void network.provideResponse(parameters).then(()=>{receipt.fulfilled=true}).catch(error=>{receipt.fulfilled=false;report.interceptionErrors.push(String(error))})});
    await network.addIntercept(new AddInterceptParameters(InterceptPhase.BEFORE_REQUEST_SENT));report.browserVersion=String(capabilities.get('browserVersion'));report.profile='Fresh anonymous WebDriver temporary profile';
    return {navigate:url=>driver.get(url),ready:()=>driver.wait(()=>driver.executeScript('return Boolean(window.lineIdFixture)'),10000),evaluate:(fn,arg)=>driver.executeScript(fn,arg),viewport:(width,height)=>driver.manage().window().setRect({width,height}),screenshot:async name=>writeFileSync(join(directory,name),await driver.takeScreenshot(),'base64'),health:()=>({pageErrors:null,console:null,limitation:'Browser streams unavailable; document bootstrap checked'}),close:async()=>{const failures=[];try{await network.close()}catch(error){failures.push(String(error))}try{await driver.quit()}catch(error){failures.push(String(error))}if(failures.length)throw new Error(failures.join('; '))}};
  }catch(error){try{await network?.close()}finally{await driver.quit()}throw error;}
}
const state=()=>harness.evaluate(()=>window.lineIdFixture.state());
const call=(method,arg)=>harness.evaluate(({method,arg})=>window.lineIdFixture[method](arg),{method,arg});
function health(current){for(const documentHealth of [current.health,...current.frameHealth??[]]){assert.equal(documentHealth?.installed,true);for(const key of ['errors','console','policyViolations'])assert.deepEqual(documentHealth[key],[],key)}const browser=harness.health();if(browser.pageErrors!==null)assert.deepEqual(browser.pageErrors,[]);if(browser.console!==null)assert.deepEqual(browser.console,[]);assert.deepEqual(report.interceptionErrors,[]);return {document:current.health,frames:current.frameHealth,browser};}
async function check(name,callback){try{const evidence=await callback();report.checks.push({name,result:'passed',evidence,health:health(await state())});console.log('PASS '+browserName+': '+name)}catch(error){report.checks.push({name,result:'failed',error:String(error)});throw error}finally{writeReport()}}
async function capture(name){const before=await state();await harness.screenshot(name);const after=await state();report.screenshots.push(name);(report.screenshotDiagnostics??=[]).push({name,before,after});writeReport();assert.equal(after.nativeHTML,before.nativeHTML,'Screenshot exact native DOM');assert.deepEqual(after.values,before.values,'Screenshot exact values');assert.equal(after.sentinel,before.sentinel,'Screenshot exact sentinel');assert.equal(after.focusPreserved,before.focusPreserved,'Screenshot focus');assert.deepEqual(after.badges,before.badges,'Screenshot badges');}
try{
  const built=await build({configFile:false,logLevel:'error',define:{__NSP_NETSUITE_BUILD_PROFILE__:JSON.stringify('production')},plugins:[{name:'line-id-source-fixture-only',enforce:'pre',resolveId(id){if(id==='wxt/browser')return '\0line-id-external-browser';if(id==='line-id-fixture'||id.replaceAll('\\','/').endsWith('/line-id-fixture'))return '\0line-id-fixture'},load(id){if(id==='\0line-id-external-browser')return virtualBrowser;if(id==='\0line-id-fixture')return entry}}],build:{write:false,lib:{entry:'line-id-fixture',formats:['iife'],name:'LineIdFixture',fileName:()=> 'fixture.js'}}});
  const chunks=(Array.isArray(built)?built:[built]).flatMap(result=>result.output).filter(output=>output.type==='chunk');assert.equal(chunks.length,1,'Self-contained source bundle');const bundle=chunks[0].code;writeFileSync(join(directory,'fixture.js'),bundle);report.bundleSha256=createHash('sha256').update(bundle).digest('hex');
  resources=new Map([[fixtureUrl,{status:200,headers:{'content-type':'text/html; charset=utf-8','content-security-policy':csp},body:html}],[origin+'/errors.js',{status:200,headers:{'content-type':'text/javascript'},body:bootstrap}],[origin+'/fixture.js',{status:200,headers:{'content-type':'text/javascript'},body:bundle}],[origin+'/favicon.ico',{status:200,headers:{'content-type':'image/svg+xml'},body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M3 3h10v10H3z" fill="#555"/></svg>'}]]);
  const refusal=(method,target)=>{const receipt={source:'fallback-proxy',method,target,responseStatus:403,responseCompleted:false,forwarded:false,tunnelAccepted:false};report.deniedRequests.push(receipt);return receipt};
  proxyServer=createServer((request,response)=>{const receipt=refusal(request.method,request.url);response.once('finish',()=>{receipt.responseCompleted=true});response.once('error',error=>report.interceptionErrors.push('Proxy refusal: '+String(error)));response.writeHead(403);response.end()});proxyServer.on('connect',(request,socket)=>{const receipt=refusal('CONNECT',request.url);socket.once('error',error=>report.interceptionErrors.push('Proxy tunnel refusal: '+String(error)));socket.end('HTTP/1.1 403 Forbidden\r\n\r\n',()=>{receipt.responseCompleted=true})});await new Promise((done,reject)=>{proxyServer.once('error',reject);proxyServer.listen(0,'127.0.0.1',done)});
  harness=await startBrowser();await harness.viewport(1280,900);await harness.navigate(fixtureUrl);await harness.ready();
  await check('actual HTTPS URL and healthy bootstrap',async()=>{const current=await state();assert.equal(current.url,fixtureUrl);assert.match(current.title,/Line ID coalescing/);return current});
  for(const numbered of [true,false])await check('20 rows + 12 separate observer deliveries, numbering='+numbered,()=>call('growth',numbered));
  await check('class-only dirty same matrix rejects old reply',()=>call('dirtyClass'));await check('numbering first-cell insertion/withdrawal badge rehome and native identity',()=>call('rehome'));
  for(const kind of ['disable','scope','url','frame'])await check(kind+' retirement prevents replay/late DOM',()=>call('retire',kind));
  await check('desktop actual badges screenshot',async()=>{await call('visual');await capture('desktop-badges.png');return state()});
  await check('narrow actual badges screenshot with honest clipping geometry',async()=>{await harness.viewport(390,844);await call('settle');await capture('narrow-badges.png');const current=await state();report.narrowLayout={viewport:current.viewport,geometry:current.geometry,clipped:current.geometry.some(r=>r.outsideViewport||r.outsideCell),acceptance:'Recorded bounds only; no native/mobile compatibility claim'};return current});
  await check('final cleanup and health',async()=>{const current=await call('finalCleanup');assert.equal(current.activeMessages,0);assert.equal(current.observer.activeSubscriptions,0);assert.deepEqual(current.badges,[]);assert.deepEqual(current.numbers,[]);await capture('narrow-cleanup.png');return current});
  report.result='passed';
}catch(error){report.result='failed';report.errors.push(String(error.stack||error));process.exitCode=1;console.error(error)}
finally{
  if(harness){try{report.finalDocumentHealth=health(await call('finalCleanup'))}catch(error){report.errors.push('Final cleanup/health: '+String(error));report.result='failed';process.exitCode=1}}
  try{if(harness){await harness.close();report.browserClosed=true}}catch(error){report.errors.push('Browser close: '+String(error));report.result='failed';process.exitCode=1}
  try{if(proxyServer){await new Promise((done,reject)=>proxyServer.close(error=>error?reject(error):done()));report.proxyClosed=true}}catch(error){report.errors.push('Proxy close: '+String(error));report.result='failed';process.exitCode=1}
  try{report.transportValidation=validateLineIdFixtureTransport(report,fixtureUrl);report.finalNetworkCheckedAt=new Date().toISOString()}catch(error){report.errors.push('Final network check after shutdown: '+String(error));report.result='failed';process.exitCode=1}
  if(report.interceptionErrors.length){report.errors.push('Network interception errors');report.result='failed';process.exitCode=1}
  report.sourceAfter=sourceFingerprint(root);report.fixtureAfter=fingerprintPaths(root,inputs);if(report.sourceAfter!==report.sourceBefore||report.fixtureAfter!==report.fixtureBefore){report.errors.push('Source or tooling changed during run');report.result='failed';process.exitCode=1}report.finishedAt=new Date().toISOString();writeReport();
}

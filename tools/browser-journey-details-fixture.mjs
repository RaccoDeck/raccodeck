// Coordinator-executed anonymous actual-source contract fixture. Never attaches to live profiles.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const [browserName, ...args] = process.argv.slice(2), options = new Map();
for (let i = 0; i < args.length; i += 2) {
  if (!['--report-root', '--firefox-driver'].includes(args[i]) || !args[i + 1] || options.has(args[i])) throw new Error('Invalid arguments');
  options.set(args[i], args[i + 1]);
}
if (!['chrome', 'firefox'].includes(browserName) || !options.has('--report-root')) throw new Error('Usage: chrome|firefox --report-root .local/<fresh-run> [--firefox-driver <existing local driver>]');
const root = process.cwd(), directory = resolve(options.get('--report-root'));
const privateRelative = relative(resolve('.local'), directory);
if (!privateRelative || privateRelative.startsWith(`..${sep}`) || privateRelative === '..' || isAbsolute(privateRelative)) throw new Error('Reports require a fresh .local subdirectory');
if (existsSync(directory)) throw new Error('Existing reports are preserved; choose a fresh directory');
mkdirSync(dirname(directory), { recursive: true }); mkdirSync(directory);
const inputs = ['tools/browser-journey-details-fixture.mjs', 'tools/qualification-fingerprint.mjs'];
const report = {
  schemaVersion: 1, environment: 'anonymous-synthetic-renderer-contract', browser: browserName,
  startedAt: new Date().toISOString(), result: 'running', checks: [], screenshots: [], errors: [], deniedRequests: [],
  sourceBefore: sourceFingerprint(root), fixtureBefore: fingerprintPaths(root, inputs),
  limitations: [
    'Actual Journey report builder, renderer, cleanup, LifecycleScope and overlay manager on localhost; explicit controlled HTTPS transaction URL argument. Not native host, adapter, route continuity, installed-extension or authenticated account acceptance.',
    'No typed-operation receiver, host/classifier replacement or extension-runtime mock. No read/enrichment/write/clipboard/native link actions; allowTreeDeletion is false.',
    'Fresh anonymous profiles; loopback-only proxy/server and CSP deny external requests. Firefox requires an existing local geckodriver and never downloads one.',
    'Browser keyboard events use Playwright keyboard or WebDriver actions and propagate through the actual Window capture manager. Fixture peer claims are controlled test UI, not acceptance of another actual feature.',
    'Screenshots cover current closed/open UI at desktop and narrow sizes only. Narrow clipping is recorded as a layout limitation, never mobile compatibility acceptance. Coordinator must inspect images.',
    'Document errors, warnings and CSP violations checked. Chromium browser streams checked; Firefox browser streams unavailable/null.',
  ],
};
const sourcePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const entry = `
import { buildTransactionJourneyReport, mergeTransactionJourneySearchResult, renderTransactionJourneyMap, cleanupTransactionJourneyMap } from ${sourcePath('src/modules/transaction-journey-map/module.entry.ts')};
import { claimOverlay, OVERLAY_LAYER, OVERLAY_LANE } from ${sourcePath('src/core/ui-kit/overlay-layer-manager.ts')};
import { LifecycleScope } from ${sourcePath('src/core/lifecycle-scope.ts')};
const url='https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=910000042';
const host=()=>document.getElementById('nsp-transaction-journey-map');
const tab=()=>host()?.querySelector('.nsp-tjm-tab');
const rect=node=>node?.getBoundingClientRect().toJSON()??null;
const panel=()=>document.getElementById('nsp-transaction-journey-map-details');
const button=(root,label)=>[...(root?.querySelectorAll('button')??[])].find(node=>node.textContent.trim()===label);
const opener=()=>button(host(),'Details');
const status=()=>host()?.querySelector('.nsp-tjm-status');
const deepActive=(root=document)=>root.activeElement?.shadowRoot?deepActive(root.activeElement.shadowRoot):root.activeElement;
let scope,peer,peerScope,peerClosed=0,baseline;
function state(){const active=deepActive();return {
  nativeHTML:document.getElementById('fixture-native').innerHTML,
  nativeValues:[...document.querySelectorAll('#fixture-native input')].map(node=>node.value),
  sentinel:document.getElementById('fixture-peer').outerHTML,
  hostRect:rect(host()),tabRect:rect(tab()),tabFocused:active===tab(),drawerCloseFocused:active===host()?.querySelector('.nsp-tjm-btn-collapse'), links:[...(host()?.querySelectorAll('a[href]')??[])].map(node=>node.href),
  panel:Boolean(panel()),panelFocused:Boolean(panel()?.contains(active)),openerFocused:active===opener(),
  active:active?.id||active?.textContent?.trim().slice(0,80)||active?.tagName,
  statusHTML:status()?.innerHTML??null,baseline,
  owners:[...document.querySelectorAll('[data-nsp-overlay-owner]')].map(node=>({owner:node.getAttribute('data-nsp-overlay-owner'),slot:node.getAttribute('data-nsp-overlay-slot')})),
  peerConnected:Boolean(peer?.host.isConnected),peerHTML:peer?.host.outerHTML??null,peerValue:peer?.host.querySelector('input')?.value??null,peerClosed,health:window.journeyFixtureHealth,
  url:location.href,title:document.title,viewport:{width:innerWidth,height:innerHeight},
  panelRect:panel()?{x:panel().getBoundingClientRect().x,width:panel().getBoundingClientRect().width,right:panel().getBoundingClientRect().right}:null,
};}
window.journeyFixture={state,
  async initialize(collapsed=false){await peerScope?.dispose();peerScope=undefined;peer=undefined;peerClosed=0;await scope?.dispose();cleanupTransactionJourneyMap(document);
    scope=new LifecycleScope();scope.add(()=>cleanupTransactionJourneyMap(document));
    const built=buildTransactionJourneyReport(document,url,{settings:{allowTreeDeletion:false},now:'2026-10-21T12:00:00.000Z'});
    renderTransactionJourneyMap(document,built,{currentUrl:url,defaultCollapsed:collapsed,settings:{allowTreeDeletion:false}});
    baseline=status()?.innerHTML??null;return {state:state(),record:built.current,stages:built.stages.length,links:built.links.length,urlInput:url};
  },
  invoiceShipments(){
    document.querySelector('.uir-page-title').textContent='Invoice INV-731';
    const invoiceUrl=url.replace('salesord.nl?id=910000042','custinvc.nl?id=7001');
    const built=buildTransactionJourneyReport(document,invoiceUrl,{settings:{allowTreeDeletion:false}});
    const lines=[
      ['7101','salesorder','Sales Order SO-1042'],
      ['7102','salesorder','Sales Order SO-1086'],
      ['7201','itemfulfillment','Shipment IF-201','7101'],
      ['7202','itemfulfillment','Shipment IF-202','7101'],
      ['7203','itemfulfillment','Shipment IF-203','7102'],
    ];
    const relatedTransactions=lines.map(([recordId,recordType,text,parentSalesOrderId])=>({
      recordId,recordType,text,parentSalesOrderId,source:'N/query',
      relationship:parentSalesOrderId?'created-from-source':'created-from',
      url:new URL((parentSalesOrderId?'itemship.nl':'salesord.nl')+'?id='+recordId,invoiceUrl).href,
    }));
    const report=mergeTransactionJourneySearchResult(built,{
      current:{recordId:'7001',recordType:'invoice',relationship:'current',tranId:'INV-731'},
      relatedTransactions,warnings:[],
    });
    renderTransactionJourneyMap(document,report,{currentUrl:invoiceUrl,defaultCollapsed:false});
    const rows=[...host().querySelectorAll('[data-stage-id="fulfillment"] li')];
    return rows.map(row=>[...row.querySelectorAll('a')].map(anchor=>({
      text:anchor.textContent,path:new URL(anchor.href).pathname,id:new URL(anchor.href).searchParams.get('id'),
    })));
  },
  focus(which){const target=which==='tab'?tab():which==='open'?opener():which==='close'?button(panel(),'Close'):which==='native'?document.getElementById('native-input'):which==='peer'?peer?.host.querySelector('input'):host()?.querySelector('.nsp-tjm-btn-collapse');if(!target)throw new Error('Missing focus target '+which);target.focus();if(deepActive()!==target)throw new Error('Focus failed '+which);return state();},
  alterOpener(mode){const target=opener();if(mode==='disabled')target.disabled=true;else target.remove();return state();},
  newerStatus(){status().textContent='Controlled newer evidence status';return state();},
  async peerClaim(modal){peerClosed=0;peerScope=new LifecycleScope();const close=()=>{peerClosed++;peer.release();};
    peer=claimOverlay({document,owner:'journey-fixture-peer',slot:'controlled-test',layer:modal?OVERLAY_LAYER.modal:OVERLAY_LAYER.overlay,lane:OVERLAY_LANE.free,onRequestClose:close});
    const input=document.createElement('input');input.id='controlled-peer-input';input.value='Peer preserved';input.setAttribute('aria-label','Controlled test peer');peer.host.append(input);
    peerScope.add(()=>peer.release());
    if(!modal)peerScope.listen(document,'keydown',event=>{if(peer.consumeEscape(event)){event.preventDefault();close();}});
    input.focus();return state();
  },
  async dispose(){await scope?.dispose();scope=undefined;return state();},
  async clearPeer(){await peerScope?.dispose();peerScope=undefined;peer=undefined;return state();},
};
`;
const errorBootstrap = `
const health=window.journeyFixtureHealth={installed:true,errors:[],console:[],policyViolations:[]};
const describe=value=>{try{return typeof value==='string'?value:value instanceof Error?String(value.stack||value):JSON.stringify(value)}catch{return '[unserializable]'}};
window.addEventListener('error',event=>health.errors.push(String(event.error?.stack||event.message)));
window.addEventListener('unhandledrejection',event=>health.errors.push(describe(event.reason)));
for(const level of ['warn','error']){const original=console[level];console[level]=function(...args){health.console.push({level,message:args.map(describe).join(' ')});return Reflect.apply(original,this,args)}}
document.addEventListener('securitypolicyviolation',event=>health.policyViolations.push({directive:event.effectiveDirective,blocked:event.blockedURI,source:event.sourceFile,line:event.lineNumber}));
`;
let harness,server,baseUrl,nativeBaseline;
const writeReport=()=>writeFileSync(join(directory,'checks.json'),JSON.stringify(report,null,2)+'\n');
writeReport();
const state=()=>harness.evaluate(()=>window.journeyFixture.state());
const call=(method,arg)=>harness.evaluate(({method,arg})=>window.journeyFixture[method](arg),{method,arg});
function preserve(current){assert.equal(current.nativeHTML,nativeBaseline.nativeHTML,'Native DOM preserved');assert.deepEqual(current.nativeValues,nativeBaseline.nativeValues);assert.equal(current.sentinel,nativeBaseline.sentinel);}
function health(current){assert.equal(current.health?.installed,true);for(const key of ['errors','console','policyViolations'])assert.deepEqual(current.health[key],[],key);const browser=harness.health();if(browser.pageErrors!==null)assert.deepEqual(browser.pageErrors,[]);if(browser.console!==null)assert.deepEqual(browser.console,[]);return {document:current.health,browser};}
async function check(name,callback){try{const evidence=await callback(),current=await state();preserve(current);report.checks.push({name,result:'passed',evidence,health:health(current)});console.log('PASS '+browserName+': '+name);}catch(error){report.checks.push({name,result:'failed',error:String(error)});throw error;}finally{writeReport();}}
async function capture(name){const before=await state();await harness.screenshot(name);report.screenshots.push(name);const after=await state();(report.screenshotDiagnostics??=[]).push({name,before,after});writeReport();assert.equal(after.nativeHTML,before.nativeHTML,'Screenshot must not mutate native DOM');assert.deepEqual(after.nativeValues,before.nativeValues);assert.equal(after.sentinel,before.sentinel);}
async function initialize(){const result=await call('initialize');assert.equal(result.stages>0,true);assert.equal(result.record.recordId,'910000042');assert.equal(result.state.panel,false);assert.deepEqual(result.state.owners,[{owner:'transaction-journey-map',slot:'drawer'}]);return result;}
async function open(){await call('focus','open');await harness.key('Enter');const current=await state();assert.equal(current.panel,true);assert.equal(current.panelFocused,true);assert.equal(current.owners.filter(owner=>owner.owner==='transaction-journey-map'&&owner.slot==='details').length,1);return current;}
function closed(current,focus=true){assert.equal(current.panel,false);assert.equal(current.owners.filter(owner=>owner.owner==='transaction-journey-map'&&owner.slot==='details').length,0);assert.equal(current.statusHTML,current.baseline);if(focus)assert.equal(current.openerFocused,true);}
function existingDriver(){const explicit=options.get('--firefox-driver');const candidates=explicit?[resolve(explicit)]:(process.env.PATH||'').split(delimiter).map(path=>join(path,process.platform==='win32'?'geckodriver.exe':'geckodriver'));const found=candidates.find(path=>existsSync(path));if(!found)throw new Error('No local geckodriver; downloads forbidden');return found;}
async function startBrowser(){const proxy='127.0.0.1:'+server.address().port;
  if(browserName==='chrome'){
    const browser=await chromium.launch({channel:'chromium',headless:true,proxy:{server:'http://'+proxy,bypass:'<-loopback>'},args:['--disable-background-networking','--disable-component-update']});
    try{const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',reducedMotion:'reduce'});await context.route('**/*',route=>new URL(route.request().url()).origin===baseUrl?route.continue():route.abort('blockedbyclient'));
      const page=await context.newPage(),pageErrors=[],consoleErrors=[];page.on('pageerror',error=>pageErrors.push(String(error)));page.on('console',message=>{if(['warning','error'].includes(message.type()))consoleErrors.push({level:message.type(),message:message.text()})});
      report.browserVersion=browser.version();report.profile='Fresh anonymous Playwright context';return {navigate:url=>page.goto(url),ready:()=>page.waitForFunction(()=>Boolean(window.journeyFixture)),evaluate:(fn,arg)=>page.evaluate(fn,arg),key:key=>page.keyboard.press(key),viewport:(width,height)=>page.setViewportSize({width,height}),screenshot:name=>page.screenshot({path:join(directory,name),fullPage:false,caret:'initial'}),health:()=>({pageErrors:[...pageErrors],console:[...consoleErrors]}),close:()=>browser.close()};
    }catch(error){await browser.close();throw error;}
  }
  const settings=new firefox.Options().addArguments('-headless').setPreference('network.proxy.allow_hijacking_localhost',true).setPreference('ui.prefersReducedMotion',1).setPreference('datareporting.healthreport.uploadEnabled',false).setPreference('toolkit.telemetry.enabled',false).setPreference('app.update.auto',false).setPreference('extensions.update.enabled',false).setPreference('network.dns.disablePrefetch',true).setPreference('network.prefetch-next',false).setPreference('network.http.speculative-parallel-limit',0).setProxy({proxyType:'manual',httpProxy:proxy,sslProxy:proxy,noProxy:[]});
  const driver=await new Builder().forBrowser('firefox').setFirefoxOptions(settings).setFirefoxService(new firefox.ServiceBuilder(existingDriver())).build();
  try{report.browserVersion=String((await driver.getCapabilities()).get('browserVersion'));report.profile='Fresh anonymous WebDriver temporary profile';return {navigate:url=>driver.get(url),ready:()=>driver.wait(()=>driver.executeScript('return Boolean(window.journeyFixture)'),10000),evaluate:(fn,arg)=>driver.executeScript(fn,arg),key:key=>driver.actions().sendKeys(key==='Escape'?Key.ESCAPE:Key.ENTER).perform(),viewport:(width,height)=>driver.manage().window().setRect({width,height}),screenshot:async name=>writeFileSync(join(directory,name),await driver.takeScreenshot(),'base64'),health:()=>({pageErrors:null,console:null,limitation:'WebDriver browser streams unavailable; document bootstrap checked'}),close:()=>driver.quit()};}catch(error){await driver.quit();throw error;}
}
try{
  const built=await build({configFile:false,logLevel:'error',define:{__NSP_NETSUITE_BUILD_PROFILE__:JSON.stringify('production')},plugins:[{name:'journey-details-source-fixture',enforce:'pre',resolveId(id){const normalized=id.replaceAll('\\','/');if(id==='journey-fixture'||normalized.endsWith('/journey-fixture'))return '\0journey-fixture';},load(id){if(id==='\0journey-fixture')return entry;}}],build:{write:false,lib:{entry:'journey-fixture',formats:['iife'],name:'JourneyFixture',fileName:()=> 'fixture.js'}}});
  const chunks=(Array.isArray(built)?built:[built]).flatMap(result=>result.output).filter(output=>output.type==='chunk');assert.equal(chunks.length,1,'Expected self-contained actual-source bundle');const bundle=chunks[0].code;
  writeFileSync(join(directory,'fixture.js'),bundle);report.bundleSha256=createHash('sha256').update(bundle).digest('hex');
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Journey Details renderer contract — synthetic fixture</title><style>body{font:15px Arial;margin:20px;color:#312d2a;background:#fbf9f8}#fixture-native{padding:12px;border:1px solid #c9c2ba}#fixture-peer{padding:8px;border:1px solid #739784;background:#eff8f2}#fixture-native input{max-width:90%}</style><script src="/errors.js"></script></head><body><p>Anonymous source contract fixture — not NetSuite UAT</p><aside id="fixture-peer" data-nsp-injected="unrelated-feature">Other feature sentinel</aside><h1 class="uir-page-title">Controlled sales order</h1><main id="fixture-native"><label for="native-input">Native fixture memo</label> <input id="native-input" value="Preserve me"><p><a href="/app/accounting/transactions/custinvc.nl?id=7001">Controlled invoice link</a></p></main><script src="/fixture.js"></script></body></html>';
  server=createServer((req,res)=>{const target=new URL(req.url||'/',baseUrl||'http://127.0.0.1');if(baseUrl&&target.origin!==baseUrl){report.deniedRequests.push({method:req.method,origin:target.origin});res.writeHead(403);res.end();return;}if(req.method!=='GET'){res.writeHead(405);res.end();return;}if(target.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}if(['/fixture.js','/errors.js'].includes(target.pathname)){res.writeHead(200,{'content-type':'text/javascript'});res.end(target.pathname==='/fixture.js'?bundle:errorBootstrap);return;}if(target.pathname!=='/'){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'"});res.end(html);});
  server.on('connect',(req,socket)=>{report.deniedRequests.push({method:'CONNECT',target:req.url});socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');});await new Promise((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done);});baseUrl='http://127.0.0.1:'+server.address().port;report.origin=baseUrl;
  harness=await startBrowser();await harness.viewport(1280,900);await harness.navigate(baseUrl+'/');await harness.ready();nativeBaseline=await state();
  await check('identity and real report builder',async()=>{assert.equal(nativeBaseline.url,baseUrl+'/');assert.match(nativeBaseline.title,/Journey Details renderer contract/);return initialize();});
  for (const [label,width,height] of [['desktop',1280,900],['narrow',390,844]]) {
    await check(label+' edge tab and drawer keyboard navigation',async()=>{
      await harness.viewport(width,height);
      const initial=(await call('initialize',true)).state;
      assert.ok(initial.tabRect.width>0 && initial.tabRect.width<64);
      assert.ok(Math.abs(initial.tabRect.right-initial.viewport.width)<=1);
      await capture(label+'-edge-tab.png');
      await call('focus','tab');await harness.key('Enter');
      const drawer=await state();
      assert.equal(drawer.drawerCloseFocused,true);
      assert.deepEqual(drawer.owners,[{owner:'transaction-journey-map',slot:'drawer'}]);
      assert.ok(drawer.hostRect.x>=0 && Math.abs(drawer.hostRect.right-drawer.viewport.width)<=1);
      assert.ok(drawer.hostRect.bottom<=drawer.viewport.height+1);
      assert.ok(drawer.links.some(href=>new URL(href).searchParams.get('id')==='7001'),'Controlled invoice linked from drawer');
      await capture(label+'-drawer.png');
      await harness.key('Escape');const after=await state();assert.equal(after.tabFocused,true);
      assert.deepEqual(after.owners,[{owner:'transaction-journey-map',slot:'edge-tab'}]);
      return {initial,drawer,after};
    });
  }
  await harness.viewport(1280,900);
  await check('desktop closed and open screenshots',async()=>{await initialize();await capture('desktop-closed.png');const opened=await open();await capture('desktop-open.png');return opened;});
  await check('keyboard Close restores exact prior status and opener focus',async()=>{await call('focus','close');await harness.key('Enter');const current=await state();closed(current);return current;});
  await check('keyboard Escape restores exact prior status and opener focus',async()=>{await open();await harness.key('Escape');const current=await state();closed(current);return current;});
  await check('repeated open Escape has no owner residue',async()=>{const samples=[];for(let i=0;i<3;i++){await open();await harness.key('Escape');const current=await state();closed(current);samples.push(current);}return samples;});
  await check('later nonmodal peer consumes same event without closing Journey',async()=>{await open();await call('peerClaim',false);await harness.key('Escape');const first=await state();assert.equal(first.peerClosed,1);assert.equal(first.peerConnected,false);assert.equal(first.panel,true);await call('focus','close');await harness.key('Escape');const next=await state();closed(next);await call('clearPeer');return {first,next};});
  await check('modal peer barrier closes only modal on first Escape',async()=>{await open();await call('peerClaim',true);await harness.key('Escape');const first=await state();assert.equal(first.peerClosed,1);assert.equal(first.peerConnected,false);assert.equal(first.panel,true);await call('focus','close');await harness.key('Escape');const next=await state();closed(next);await call('clearPeer');return {first,next};});
  await check('cleanup preserves unrelated native input and peer focus DOM values',async()=>{await open();await call('focus','native');const native=await call('dispose');assert.equal(native.panel,false);assert.equal(native.active,'native-input');assert.equal(native.owners.length,0);await initialize();await open();const before=await call('peerClaim',false);const after=await call('dispose');assert.equal(after.panel,false);assert.equal(after.peerConnected,true);assert.equal(after.active,'controlled-peer-input');assert.equal(after.peerHTML,before.peerHTML);assert.equal(after.peerValue,before.peerValue);assert.deepEqual(after.owners,[{owner:'journey-fixture-peer',slot:'controlled-test'}]);await call('clearPeer');return {native,before,after};});
  await check('removed opener cannot steal focus',async()=>{await initialize();await open();await call('alterOpener','removed');await call('focus','native');await harness.key('Escape');const after=await state();closed(after,false);assert.equal(after.active,'native-input');return after;});
  await check('disabled opener cannot steal focus',async()=>{await initialize();await open();await call('alterOpener','disabled');await call('focus','native');await harness.key('Escape');const after=await state();closed(after,false);assert.equal(after.active,'native-input');return after;});
  await check('Close preserves newer status evidence',async()=>{await initialize();await open();const newer=await call('newerStatus');await call('focus','close');await harness.key('Enter');const after=await state();assert.equal(after.panel,false);assert.equal(after.statusHTML,newer.statusHTML);return after;});
  await check('narrow Details stays inside actual viewport and cleans up',async()=>{
    await harness.viewport(390,844);await initialize();await capture('narrow-closed.png');
    const opened=await open();await capture('narrow-open.png');
    report.narrowLayout={viewport:opened.viewport,panelRect:opened.panelRect,clipped:opened.panelRect.x<0||opened.panelRect.right>opened.viewport.width,acceptance:'Actual-source renderer bounds only; not native or mobile support'};
    assert.ok(opened.panelRect.x>=0,'Details left edge must remain inside the actual viewport');
    assert.ok(opened.panelRect.right<=opened.viewport.width,'Details right edge must remain inside the actual viewport');
    await harness.key('Escape');closed(await state());const cleaned=await call('dispose');
    assert.equal(cleaned.owners.length,0);assert.equal(cleaned.panel,false);return {opened,cleaned};
  });
  await check('invoice shipments link back to their individual source orders',async()=>{
    await harness.viewport(1280,1080);
    const rows=await call('invoiceShipments');
    assert.equal(rows.length,3);
    const expected=[['7201','IF-201','7101','SO-1042'],['7202','IF-202','7101','SO-1042'],['7203','IF-203','7102','SO-1086']];
    for(const [shipmentId,shipmentNumber,orderId,orderNumber] of expected){
      assert.deepEqual(rows.find(row=>row[0]?.id===shipmentId),[
        {text:'Shipment '+shipmentNumber,path:'/app/accounting/transactions/itemship.nl',id:shipmentId},
        {text:'Sales Order '+orderNumber,path:'/app/accounting/transactions/salesord.nl',id:orderId},
      ]);
    }
    await capture('invoice-shipments.png');
    return rows;
  });
  report.result='passed';
}catch(error){report.result='failed';report.errors.push(String(error.stack||error));process.exitCode=1;console.error(error);}
finally{
  try{await harness?.close();}catch(error){report.errors.push('Browser close: '+String(error));report.result='failed';process.exitCode=1;}
  try{if(server)await new Promise((done,reject)=>server.close(error=>error?reject(error):done()));}catch(error){report.errors.push('Server close: '+String(error));report.result='failed';process.exitCode=1;}
  report.sourceAfter=sourceFingerprint(root);report.fixtureAfter=fingerprintPaths(root,inputs);
  if(report.sourceAfter!==report.sourceBefore||report.fixtureAfter!==report.fixtureBefore){report.errors.push('Source or tooling changed during run');report.result='failed';process.exitCode=1;}
  report.finishedAt=new Date().toISOString();writeReport();
}

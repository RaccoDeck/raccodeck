// Real shortcut renderer/parser inside real Workbench; anonymous source fixture only.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder, By, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';

const engine = process.argv[2];
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox <fresh .local report root> --locale en|fr [--firefox-driver existingpath]');
assert.ok(process.argv[3] && !process.argv[3].startsWith('--'), 'Explicit fresh report root required');
const options = new Map();
for (let i = 4; i < process.argv.length; i += 2) {
  const key = process.argv[i], value = process.argv[i + 1];
  assert.ok(['--locale', '--firefox-driver'].includes(key) && value && !options.has(key), 'Invalid optional arguments');
  options.set(key, value);
}
const locale = options.get('--locale');
assert.ok(['en', 'fr'].includes(locale), 'Explicit --locale en|fr required');
assert.ok(engine === 'firefox' || !options.has('--firefox-driver'), 'Driver option is Firefox only');
const directory = resolve(process.argv[3], engine);
const privateRelative = relative(resolve('.local'), directory);
assert.ok(privateRelative && privateRelative !== '..' && !privateRelative.startsWith(`..${sep}`) && !isAbsolute(privateRelative), 'Reports must stay below .local');
assert.equal(existsSync(directory), false, 'Existing reports preserved; choose a fresh report root');
mkdirSync(dirname(directory), { recursive: true }); mkdirSync(directory);
const toolPaths = ['tools/browser-global-shortcuts-fixture.mjs', 'tools/qualification-fingerprint.mjs'];
const path = value => JSON.stringify(resolve(value).replaceAll('\\', '/'));
const catalog = JSON.parse(readFileSync(resolve(`public/_locales/${locale}/messages.json`), 'utf8'));
const expected = locale === 'fr'
  ? { success: 'Politique de raccourcis chargée.', warning: 'Politique de raccourcis chargée avec des erreurs de configuration.' }
  : { success: 'Shortcut policy loaded.', warning: 'Shortcut policy loaded with configuration errors.' };
const contextUrl = 'https://1234567.app.netsuite.com/app/center/card.nl';
const targetUrl = 'https://1234567.app.netsuite.com/app/a';
const accepted = { label: 'Fixture view', url: '/app/a?whence=fixture#discarded' };
const longLabel = 'UnbrokenLabel0123456789'.repeat(40);
const policies = {
  empty: { shortcuts: [] },
  valid: { shortcuts: [accepted] },
  mixed: { shortcuts: [accepted,
    { label: 'Unsafe HTTP', url: 'http://1234567.app.netsuite.com/app/a' },
    { label: 'Foreign host', url: 'https://elsewhere.invalid/app/a' },
    { label: 'Edit mode', url: '/app/a?e=T' },
  ] },
  longError: { shortcuts: [{ label: longLabel, url: 'http://1234567.app.netsuite.com/app/a' }] },
  malformed: '{',
};
const parseErrors = [
  'Unsafe HTTP: Shortcut URL must use HTTPS.',
  'Foreign host: Shortcut URL must stay on the current NetSuite host.',
  'Edit mode: Edit-mode shortcuts are not allowed.',
].join('\n');
const report = {
  engine, locale, startedAt: new Date().toISOString(), result: 'running', environment: 'anonymous-localhost-source-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()), fixtureFingerprint: fingerprintPaths(process.cwd(), toolPaths),
  contextUrl, checks: [], screenshots: [], errors: [],
  limitations: [
    'Actual Vite-built global-shortcuts-manager entry/parser inside actual Workbench, real metadata/i18n/scopes/theme/overlay. Direct presenter setup does not qualify launch authorization.',
    'Only getFeatureSettings is a deferred successful-read adapter for literal empty/valid/mixed/long-error/malformed-JSON configurations; actual getStoredShortcutsJson and parser remain. Production getFeatureSettings catches storage errors and defaults to {}; no storage-health or rejected-read propagation claim is made.',
    'Narrow loader delegates actual target entry, no authored replacement panel. Non-target runtime entries omitted while actual definitions/manifests remain.',
    'Runtime, storage writes, launch, authorization and target-entry audit adapters refuse/count. Other consumers retain actual audit exports. No successful provider/receiver/audit/navigation contract is invented.',
    'No Open/Copy clicks, clipboard calls or account navigation. Synthetic NetSuite-looking URL is context data only; browser stays on localhost with disposable unauthenticated profile.',
    'Not installed build, authenticated NetSuite, true storage reconciliation, live locale update, native API, IME or mobile evidence.',
    'Firefox needs existing explicit/PATH driver, never download. Browser streams unavailable there; early document health is checked.',
    'Cleanup checks owned DOM/claims, observer and adapter subscription counts; private listener enumeration and OS process inventory remain unqualified.',
  ],
};
const save = () => writeFileSync(join(directory, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
save();
const entry = `
import { presentWorkbench } from ${path('src/core/ui-kit/workbench.tsx')};
import { setTestLocale, getLocaleSnapshot, disposeLocaleRuntime } from ${path('src/ui/i18n.ts')};
import { getObserverBusDiagnostics } from ${path('src/core/observer/observer-bus.ts')};
let pending,scenario;
const policies=${JSON.stringify(policies)};
const root=()=>document.getElementById('nsp-command-center')?.shadowRoot;
const stage=()=>root()?.querySelector('.feature-stage');
const box=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth};};
window.fixtureCounters={launch:0,authorization:0,runtime:0,writes:0,audit:0,subscriptions:0,mounts:0,disposed:0,native:0,peer:0,panelButtons:0,readCalls:0};
const native=document.getElementById('native-reference'),peer=document.getElementById('peer-control');
document.getElementById('native-click').addEventListener('click',()=>window.fixtureCounters.native++);
peer.addEventListener('click',()=>window.fixtureCounters.peer++);
document.addEventListener('click',event=>{if(event.composedPath().some(node=>node instanceof Element&&node.tagName==='BUTTON'&&stage()?.contains(node)))window.fixtureCounters.panelButtons++;},true);
window.fixtureReadSettings=()=>{window.fixtureCounters.readCalls++;if(pending)throw Error('Unexpected concurrent fixture settings read');return new Promise(resolve=>{pending={resolve};});};
window.fixture={
  start(){setTestLocale(${JSON.stringify(locale)});},
  open(name,docked){if(pending)throw Error('Prior fixture read unresolved');scenario=name;presentWorkbench({initialFeatureId:'global-shortcuts-manager',docked,context:{url:${JSON.stringify(contextUrl)},frame:{isTopFrame:true}}});},
  settle(){if(!pending)throw Error('No fixture read is pending');const gate=pending;pending=undefined;const policy=policies[scenario];gate.resolve({'global-shortcuts-manager':{shortcutsJson:typeof policy==='string'?policy:JSON.stringify(policy)}});},
  frames(){return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));},
  disposeLocale(){disposeLocaleRuntime();},
  state(){const r=root(),s=stage(),w=r?.querySelector('.workbench'),footer=r?.querySelector('footer.status'),panel=s?.firstElementChild;
    return {locale:getLocaleSnapshot(),hostCount:document.querySelectorAll('#nsp-command-center').length,
      claims:[...document.querySelectorAll('[data-nsp-overlay-owner]')].map(e=>e.getAttribute('data-nsp-overlay-owner')),
      busy:w?.getAttribute('aria-busy'),docked:w?.classList.contains('is-docked')??false,
      openingFocused:!!r&&r.activeElement===r.querySelector('[data-nsp-workbench-search]'),
      pending:!!pending,scenario,status:{text:footer?.textContent?.trim()??null,tone:footer?.dataset.tone??null,role:footer?.getAttribute('role')??null,live:footer?.getAttribute('aria-live')??null},
      rows:[...s?.querySelectorAll('tbody tr')??[]].map(row=>({label:row.querySelector('th[scope="row"]')?.textContent?.trim(),url:row.querySelector('code')?.textContent,buttons:[...row.querySelectorAll('button')].map(e=>e.textContent)})),
      errors:[...s?.querySelectorAll('pre')??[]].map(e=>e.textContent),text:s?.textContent??'',tableCount:s?.querySelectorAll('table').length??0,
      counts:{...window.fixtureCounters},observer:getObserverBusDiagnostics(),
      native:{same:document.getElementById('native-reference')===native,value:native.value,html:native.outerHTML,peerSame:document.getElementById('peer-control')===peer},nativeFocused:document.activeElement===native,
      geometry:{workbench:box(w),stage:box(s),panel:box(panel),table:box(s?.querySelector('table')),footer:box(footer),errors:[...s?.querySelectorAll('pre')??[]].map(box)},
      viewport:{width:innerWidth,height:innerHeight},overflow:document.body.scrollWidth>innerWidth,location:location.href};
  }
};`;
const bootstrap = `
const health=window.fixtureHealth={installed:true,errors:[],console:[],policyViolations:[]};
const describe=x=>{try{return x instanceof Error?String(x.stack||x):typeof x==='string'?x:JSON.stringify(x)}catch{return '[unserializable]'}};
window.addEventListener('error',e=>health.errors.push(String(e.error?.stack||e.message||'Resource error')),true);
window.addEventListener('unhandledrejection',e=>health.errors.push(describe(e.reason)));
for(const level of ['warn','error']){const previous=console[level];console[level]=function(...args){health.console.push({level,message:args.map(describe).join(' ')});return Reflect.apply(previous,this,args)}}
document.addEventListener('securitypolicyviolation',e=>health.policyViolations.push({directive:e.effectiveDirective,blocked:e.blockedURI}));`;

let server, browser, evaluate, click, escape, resize, rawScreenshot, close;
let nativeBaseline, observerBaseline, nativeClicks = 0, peerClicks = 0;
let streams = () => ({ errors: null, console: null });
function existingDriver() {
  const explicit = options.get('--firefox-driver');
  const candidates = explicit ? [resolve(explicit)] : (process.env.PATH ?? '').split(delimiter).map(folder=>join(folder,process.platform==='win32'?'geckodriver.exe':'geckodriver'));
  const found = candidates.find(candidate=>existsSync(candidate));
  assert.ok(found,'Existing --firefox-driver or PATH geckodriver required; downloads forbidden'); return found;
}
const state = () => evaluate(() => window.fixture.state());
async function waitFor(fn) {
  const end = Date.now()+12000;
  while(Date.now()<end){if(await evaluate(fn))return;await new Promise(done=>setTimeout(done,40));}
  throw new Error('Expected shortcut source fixture state did not settle within 12 seconds');
}
async function health() {
  const h=await evaluate(()=>window.fixtureHealth);assert.equal(h?.installed,true);
  for(const key of ['errors','console','policyViolations'])assert.deepEqual(h[key],[],key);
  const browserStreams=streams();for(const value of Object.values(browserStreams))if(value!==null)assert.deepEqual(value,[]);
  const value=await state();
  for(const key of ['launch','authorization','runtime','writes','audit','panelButtons'])assert.equal(value.counts[key],0,key);
  assert.deepEqual(value.native,nativeBaseline);assert.equal(value.counts.native,nativeClicks);assert.equal(value.counts.peer,peerClicks);
  assert.equal(value.location,report.url,'Browser stays on the exact anonymous localhost fixture');
  return {document:h,browserStreams};
}
async function screenshot(name) {
  const before=await state();await rawScreenshot(name);const after=await state();
  for(const key of ['status','busy','pending','openingFocused','rows','errors','text','native','nativeFocused','counts'])assert.deepEqual(after[key],before[key],`Screenshot preserves ${key}`);
  report.screenshots.push({name,before,after});save();
}
async function check(name,action) {
  try{await action();report.checks.push({name,result:'passed',health:await health()});}
  catch(error){report.checks.push({name,result:'failed',error:String(error)});throw error;}
  finally{save();}
}
function geometry(value) {
  const b=value.geometry.workbench;
  assert.ok(b&&b.left>=0&&b.right<=value.viewport.width+1&&b.top>=0&&b.bottom<=value.viewport.height+1,'Shell fits viewport');
  assert.equal(value.overflow,false,'Native document has no horizontal overflow');
  for(const key of ['stage','panel','table','footer']){
    const item=value.geometry[key];if(!item)continue;
    assert.ok(item.width>0,`${key} has usable width`);
    assert.ok(item.scrollWidth<=item.clientWidth+1,`${key} has no horizontal overflow: ${JSON.stringify(item)}`);
    assert.ok(item.left>=b.left-1&&item.right<=b.right+1,`${key} remains inside shell`);
  }
  for(const item of value.geometry.errors)assert.ok(item.scrollWidth<=item.clientWidth+1,'Visible parser error text does not overflow');
  const footer=value.geometry.footer;assert.ok(footer&&footer.height>0&&footer.bottom<=b.bottom+1,'Terminal/loading status remains visible');
}

try {
  assert.equal(catalog.globalShortcutsManagerLoadedStatus?.message,expected.success);
  assert.equal(catalog.globalShortcutsManagerInvalidStatus?.message,expected.warning);
  assert.ok(catalog.globalShortcutsManagerCheckingStatus?.message);
  await build({configFile:false,logLevel:'warn',define:{__NSP_NETSUITE_BUILD_PROFILE__:JSON.stringify('production'),__RACCODECK_FEATURE_DEFAULTS__:JSON.stringify('off')},
    plugins:[{name:'global-shortcuts-explicit-source-fixture-adapters',enforce:'pre',
      resolveId(id,importer){
        const normalized=id.replaceAll('\\','/');
        if(id==='global-shortcuts-fixture'||normalized===resolve('global-shortcuts-fixture').replaceAll('\\','/'))return '\0shortcuts-entry';
        if(id==='wxt/browser')return '\0shortcuts-browser';
        if(normalized.endsWith('/content-orchestrator'))return '\0shortcuts-launch';
        if(normalized.endsWith('/feature-launch-service'))return '\0shortcuts-policy';
        if(normalized.endsWith('/feature-loader'))return '\0shortcuts-loader';
        if(normalized.endsWith('/storage/feature-toggles'))return '\0shortcuts-storage';
        if(normalized.endsWith('/storage/write-power-mode')&&importer?.replaceAll('\\','/').includes('/global-shortcuts-manager/'))return '\0shortcuts-audit';
        if(/module\.entry(?:\.ts)?$/.test(normalized)&&!normalized.includes('/global-shortcuts-manager/')&&!importer?.replaceAll('\\','/').includes('/global-shortcuts-manager/'))return '\0shortcuts-unused-entry';
      },
      load(id){
        if(id==='\0shortcuts-entry')return entry;
        if(id==='\0shortcuts-browser')return `const refuse=async()=>{window.fixtureCounters.writes++;throw Error('Fixture refuses storage writes')};export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},runtime:{sendMessage:async()=>{window.fixtureCounters.runtime++;throw Error('Fixture refuses runtime dispatch')}},storage:{local:{get:async()=>({}),set:refuse,remove:refuse},onChanged:{addListener(){},removeListener(){}}}};`;
        if(id==='\0shortcuts-launch')return `export const getLatestFeatureLaunchIntent=()=>({generation:0,pending:false});export const launchFeature=async()=>{window.fixtureCounters.launch++;return {ok:false,error:'Fixture refuses launch/activation'};};`;
        if(id==='\0shortcuts-policy')return `export const resolveFeatureLaunch=async()=>{window.fixtureCounters.authorization++;throw Error('Fixture supplies no launch authorization')};`;
        if(id==='\0shortcuts-storage')return `export const getFeatureSettings=()=>window.fixtureReadSettings();export const subscribeToFeatureStorage=()=>{window.fixtureCounters.subscriptions++;let active=true;return()=>{if(active){active=false;window.fixtureCounters.subscriptions--;}};};`;
        if(id==='\0shortcuts-audit')return `const refuse=async()=>{window.fixtureCounters.audit++;throw Error('Fixture refuses audit/delegation')};export const beginHighRiskAction=refuse,completeHighRiskAction=refuse,authorizeHighRiskDelegation=refuse;`;
        if(id==='\0shortcuts-unused-entry')return 'export default {};';
        if(id==='\0shortcuts-loader')return `import entry from ${path('src/modules/global-shortcuts-manager/module.entry.ts')};export async function loadFeatureEntry(feature){if(feature.id!=='global-shortcuts-manager')throw Error('Fixture refuses other feature panels');return {...entry,async renderPanel(container,context,helpers){window.fixtureCounters.mounts++;context.scope.add(()=>{window.fixtureCounters.disposed++;});return entry.renderPanel(container,context,helpers);}};}`;
      },
    }],build:{outDir:join(directory,'bundle'),emptyOutDir:false,lib:{entry:'global-shortcuts-fixture',formats:['iife'],name:'GlobalShortcutsFixture',fileName:()=> 'fixture.js'},rollupOptions:{output:{inlineDynamicImports:true}}},
  });
  const bundle=readFileSync(join(directory,'bundle/fixture.js'));
  const html=`<!doctype html><html lang="${locale}" data-theme="light"><head><meta charset="utf-8"><title>Anonymous global shortcuts source fixture</title><style>.nsp-shortcuts-fixture{margin:0;font:14px Arial;background:#f5f4f2}.nsp-shortcuts-fixture #native-strip{height:100px;box-sizing:border-box;padding:10px}.nsp-shortcuts-fixture #native-reference{width:150px}</style></head><body class="nsp-shortcuts-fixture"><div id="native-strip"><label>Synthetic reference<input id="native-reference" value="Native unchanged"></label><button id="native-click">Native reference click</button><button id="peer-control">Peer control</button></div><script src="/health.js"></script><script src="/fixture.js"></script></body></html>`;
  server=createServer((req,res)=>{
    if(req.method!=='GET'){res.writeHead(405);res.end();return;}
    if(req.url==='/fixture.js'||req.url==='/health.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(req.url==='/fixture.js'?bundle:bootstrap);return;}
    if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return;}
    if(req.url!=='/'){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; frame-src 'none'"});res.end(html);
  });
  await new Promise((ready,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',ready);});
  const url=`http://127.0.0.1:${server.address().port}/`;report.url=url;
  if(engine==='chrome'){
    browser=await chromium.launch({channel:'chromium',headless:true});close=()=>browser.close();
    const page=await browser.newPage({viewport:{width:1200,height:850}}),errors=[],consoleMessages=[];
    page.on('pageerror',error=>errors.push(String(error)));page.on('console',message=>{if(['warning','error'].includes(message.type()))consoleMessages.push(message.text());});
    streams=()=>({errors:[...errors],console:[...consoleMessages]});
    await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort('blockedbyclient'));
    report.version=browser.version();evaluate=(fn,arg)=>page.evaluate(fn,arg);
    click=(selector,shadow=true)=>page.locator(shadow?`#nsp-command-center ${selector}`:selector).click();escape=()=>page.keyboard.press('Escape');
    resize=(width,height)=>page.setViewportSize({width,height});rawScreenshot=name=>page.screenshot({path:join(directory,name),caret:'initial'});await page.goto(url);
  }else{
    browser=await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).setFirefoxService(new firefox.ServiceBuilder(existingDriver())).build();close=()=>browser.quit();
    report.version=String((await browser.getCapabilities()).get('browserVersion'));evaluate=(fn,arg)=>arg===undefined?browser.executeScript(fn):browser.executeScript(fn,arg);
    click=async(selector,shadow=true)=>{const element=shadow?await browser.executeScript('return document.getElementById("nsp-command-center").shadowRoot.querySelector(arguments[0])',selector):await browser.findElement(By.css(selector));await element.click();};
    escape=()=>browser.actions().sendKeys(Key.ESCAPE).perform();
    resize=async(width,height)=>{await browser.manage().window().setRect({width,height});const actual=await evaluate(()=>({width:innerWidth,height:innerHeight}));await browser.manage().window().setRect({width:width+width-actual.width,height:height+height-actual.height});};
    rawScreenshot=async name=>writeFileSync(join(directory,name),await browser.takeScreenshot(),'base64');await browser.get(url);await resize(1200,850);
  }
  await waitFor(()=>!!window.fixture);await evaluate(()=>window.fixture.start());
  nativeBaseline=(await state()).native;observerBaseline=(await state()).observer;assert.equal((await state()).locale.language,locale);
  for(const width of [1200,700])for(const docked of [false,true])for(const scenario of ['empty','valid','mixed','longError','malformed']){
    const mode=`${width}-${docked?'docked':'modal'}-${scenario}`;await resize(width,850);
    await check(`${mode}: pending real renderer retains localized loading status`,async()=>{
      await click('#native-reference',false);
      // Explicit setup only: no context.settings, so actual getStoredShortcutsJson awaits the narrow settings gate.
      await evaluate(({scenario,docked})=>window.fixture.open(scenario,docked),{scenario,docked});
      await waitFor(()=>window.fixture.state().pending&&window.fixture.state().openingFocused);
      const value=await state();assert.equal(value.busy,'true');assert.equal(value.status.text,catalog.globalShortcutsManagerCheckingStatus.message);
      assert.equal(value.status.tone,'neutral');assert.equal(value.status.role,'status');assert.equal(value.status.live,'polite');assert.deepEqual(value.rows,[]);
      assert.equal(value.viewport.width,width);assert.equal(value.docked,docked);geometry(value);await screenshot(`${mode}-loading.png`);
    });
    await check(`${mode}: settled read publishes exact terminal status/content`,async()=>{
      await evaluate(()=>window.fixture.settle());await waitFor(()=>window.fixture.state().busy==='false'&&!window.fixture.state().pending);
      const value=await state();assert.notEqual(value.status.text,catalog.globalShortcutsManagerCheckingStatus.message);
      const invalid=scenario==='mixed'||scenario==='longError'||scenario==='malformed';
      assert.equal(value.status.tone,invalid?'warning':'success');assert.equal(value.status.text,invalid?expected.warning:expected.success);
      if(scenario==='valid'||scenario==='mixed'){
        assert.deepEqual(value.rows,[{label:accepted.label,url:targetUrl,buttons:[catalog.globalShortcutsManagerOpenButton.message,catalog.globalShortcutsManagerCopyUrlButton.message]}]);assert.equal(value.tableCount,1);
      }else{assert.deepEqual(value.rows,[]);assert.equal(value.tableCount,0);}
      if(scenario==='mixed')assert.deepEqual(value.errors,[parseErrors]);
      else if(scenario==='longError')assert.deepEqual(value.errors,[`${longLabel}: Shortcut URL must use HTTPS.`]);
      else if(scenario==='malformed'){assert.equal(value.errors.length,1);assert.ok(value.errors[0].trim(),'Actual JSON decoder error remains visible; wording is browser-specific');}
      else assert.deepEqual(value.errors,[]);
      if(scenario==='empty'||scenario==='longError'||scenario==='malformed')assert.ok(value.text.includes(catalog.globalShortcutsManagerEmptyMessage.message));
      geometry(value);await screenshot(`${mode}-terminal.png`);
    });
    await check(`${mode}: close removes owned shell and preserves native controls`,async()=>{
      if(docked)await click('[data-nsp-workbench-close]');else await escape();
      await waitFor(()=>window.fixture.state().hostCount===0&&window.fixture.state().counts.subscriptions===0);await evaluate(()=>window.fixture.frames());
      const value=await state();assert.equal(value.claims.includes('command-center'),false);assert.equal(value.nativeFocused,true);assert.equal(value.pending,false);
      assert.equal(value.observer.activeRoots,observerBaseline.activeRoots);assert.equal(value.observer.activeSubscriptions,observerBaseline.activeSubscriptions);assert.equal(value.observer.callbackFailures,0);assert.equal(value.counts.mounts,value.counts.disposed);
      await screenshot(`${mode}-cleanup.png`);await click('#native-click',false);nativeClicks++;await click('#peer-control',false);peerClicks++;
    });
  }
  assert.equal((await state()).counts.readCalls,20,'Exactly one explicit deferred read per case');
  report.finalState=await state();report.finalHealth=await health();await evaluate(()=>window.fixture.disposeLocale());report.result='passed';
}catch(error){
  report.result='failed';report.errors.push(String(error?.stack??error));process.exitCode=1;
  try{if(rawScreenshot)await screenshot('failure.png');}catch(captureError){report.errors.push(`Failure capture: ${captureError}`);}
}finally{
  try{if(close){await close();if(engine==='chrome')assert.equal(browser.isConnected(),false);report.browserClosed=true;report.closureVerification=engine==='chrome'?'close resolved; isConnected false':'WebDriver quit DELETE-session acknowledged';}}
  catch(error){report.errors.push(`Browser closure: ${error}`);report.result='failed';process.exitCode=1;}
  try{if(server?.listening){await new Promise((done,reject)=>server.close(error=>error?reject(error):done()));report.serverClosed=!server.listening;}}
  catch(error){report.errors.push(`Server closure: ${error}`);report.result='failed';process.exitCode=1;}
  report.sourceFingerprintAfter=sourceFingerprint(process.cwd());report.fixtureFingerprintAfter=fingerprintPaths(process.cwd(),toolPaths);
  if(report.sourceFingerprintAfter!==report.sourceFingerprint||report.fixtureFingerprintAfter!==report.fixtureFingerprint){report.result='failed';report.errors.push('Source or tool changed during qualification');process.exitCode=1;}
  report.finishedAt=new Date().toISOString();save();
}

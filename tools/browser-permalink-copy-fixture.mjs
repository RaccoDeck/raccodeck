// Actual entry/React source on disposable localhost pages; clipboard transports are in-memory doubles.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const engine = process.argv[2];
const pairingProbe = process.argv.includes('--pairing-probe');
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox [report-directory]');
const directory = resolve(process.argv[3] ?? '.local/qualification/permalink-freshness-164', engine);
mkdirSync(directory, { recursive: true });
const modulePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
// Hand-derived payload and URL, independent of the production encoder/extractor.
let expectedUrl;
const expectedPermalink = (url, json) => url + (url.includes('?') ? '&' : '?') + 'rd_filter=' + Buffer.from(json).toString('base64url');
const report = {
  engine, environment: 'synthetic-browser-actual-source', sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(process.cwd(), ['tools/browser-permalink-copy-fixture.mjs']), checks: [], captures: [], unsupportedProfiles: [],
  limitations: [
    'Actual public entry.renderPanel, inline placement, adapters, React components and clipboard helper; synthetic localhost Results-shaped DOM with matching actual pathname/context URL.',
    'navigator.clipboard.writeText and document.execCommand are in-memory doubles. Real clipboard, permissions and user activation are not qualified.',
    'No rd_filter restore payload, native Run, filter restoration, account navigation, authenticated session or installed extension is exercised.',
    'Manual panel uses a fixture ShadowRoot and close counter, not the complete Workbench shell. Inline placement uses the real lease and anchor registry.',
    'Synthetic native event/property changes are fixture actions; no JET or live native Saved Search behavior is qualified. Module lease-context/anchor applicability gaps are reported separately from guard qualification.',
    'EN/FR failure feedback uses the packaged catalog through setTestLocale; browser locale selection and preference persistence are not qualified.',
  ],
};
const entry = `
import entry, {CONTAINER_ID,closeActiveToast} from ${modulePath('src/modules/saved-search-filter-permalinks/module.entry.ts')};
import {SHARE_FILTER_BUTTON_SHADOW_CSS} from ${modulePath('src/modules/saved-search-filter-permalinks/components/ShareFilterButton.tsx')};
import {LifecycleScope} from ${modulePath('src/core/lifecycle-scope.ts')};
import {setTestLocale} from ${modulePath('src/ui/i18n.ts')};
import {resolveNetSuiteUiAdapter} from ${modulePath('src/core/netsuite/ui-adapter.ts')};
import {resolveNetSuitePageContext} from ${modulePath('src/platform/netsuite/page-context.ts')};
import {netSuiteAnchorRegistry} from ${modulePath('src/platform/netsuite/anchor-registry.ts')};
let url,scope,inlineScope,surface,panelHost,panelRoot,status,memo,tags,mode,writes,fallbackCalls,fallbackSelections,copied,closes,pending,nativeEvents,expectedEvents,targetDoc,profile,nativeExpectation,frame,buttonRef,applicability;
window.fixtureErrors=[];window.forbiddenCalls=[];
window.addEventListener('error',e=>window.fixtureErrors.push(e.message));
window.addEventListener('unhandledrejection',e=>window.fixtureErrors.push(String(e.reason)));
window.fetch=async()=>{window.forbiddenCalls.push('fetch');throw new Error('Fixture refuses network');};
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{
 writes.push(value);
 if(mode==='native-success'){copied.push(value);return;}
 if(mode==='pending')return new Promise((resolve,reject)=>{pending={resolve:()=>{copied.push(value);resolve();},reject};});
 throw new Error('Synthetic clipboard rejection');
}}});
document.execCommand=command=>{
 if(command!=='copy'){window.forbiddenCalls.push('execCommand:'+command);throw new Error('Unsupported fixture command');}
 fallbackCalls++;
 const selected=document.activeElement;fallbackSelections.push({textarea:selected?.tagName==='TEXTAREA',value:selected?.value,start:selected?.selectionStart,end:selected?.selectionEnd});
 if(mode==='fallback-success'){copied.push(document.activeElement?.value);return true;}
 if(mode==='reject-throw')throw new Error('Synthetic fallback rejection');
 return false;
};
const settle=()=>new Promise(resolve=>setTimeout(resolve,60));
const button=()=>surface==='manual'?panelRoot?.querySelector('[data-testid="share-filter-button"]'):targetDoc?.getElementById(CONTAINER_ID)?.shadowRoot?.querySelector('[data-testid="share-filter-button"]');
const feedback=()=>{const root=surface==='manual'?panelRoot:targetDoc?.getElementById(CONTAINER_ID)?.shadowRoot;const node=root?.querySelector('[role="status"]');return {text:node?.textContent?.trim()||'',polite:node?.getAttribute('aria-live')==='polite',atomic:node?.getAttribute('aria-atomic')==='true'};};
const toastCount=()=>Array.from(document.querySelectorAll('[data-nsp-shadow-surface="saved-search-filter-permalinks"]')).filter(host=>host.shadowRoot?.querySelector('.nsp-filter-toast')).length;
const readTargetContentUrl=()=>{try{return targetDoc?.location?.href??null;}catch{return null;}};
const state=()=>({writes:[...writes],fallbackCalls,fallbackSelections:[...fallbackSelections],copied:[...copied],closes,toastCount:toastCount(),copiedUi:Boolean(button()?.classList.contains('is-copied')||button()?.textContent.includes('Copied!')),counter:Number(button()?.querySelector('.nsp-filter-badge')?.textContent||0),disabled:Boolean(button()?.disabled),busy:button()?.getAttribute('aria-busy')==='true',feedback:feedback(),buttonPresent:Boolean(button()?.isConnected),manualOpen:surface==='manual'&&Boolean(panelHost?.isConnected&&!panelHost.hidden),temporaryTextareas:document.querySelectorAll('textarea').length+ (targetDoc!==document?targetDoc.querySelectorAll('textarea').length:0)-1,nativePreserved:targetDoc?.getElementById('status')===status&&targetDoc?.getElementById('memo')===memo&&status.value===nativeExpectation.status&&memo.value===nativeExpectation.memo&&nativeEvents===expectedEvents,toastText:Array.from(document.querySelectorAll('[data-nsp-shadow-surface="saved-search-filter-permalinks"]')).map(host=>host.shadowRoot?.querySelector('.nsp-toast-msg')?.textContent||'').join(''),profile,hostUrl:location.href,contentUrl:readTargetContentUrl()});
async function stop(){entry.onDisable({url,scope});await scope?.dispose();await inlineScope?.dispose();inlineScope=undefined;panelHost?.remove();closeActiveToast();await settle();}
async function loadFrame(id='42'){
 const next=document.createElement('iframe');next.id='classicIframe';next.style.width='100%';next.style.height='340px';next.src='/app/common/search/savedsearchresults.nl?searchid='+id+'&fixture_frame=1';
 const loaded=new Promise(resolve=>next.addEventListener('load',resolve,{once:true}));frame?.remove();frame=next;document.body.append(next);await loaded;return next.contentDocument;
}
const nativeHtml='<main class="nsp-permalink-fixture"><h1>Synthetic Saved Search Results</h1><form id="searchfilters"><label>Status <input id="status" name="status" value="A"></label><label>Memo <textarea id="memo" name="memo">Synthetic memo</textarea></label><label>Tags <select id="tags" name="tags" multiple><option value="x">X</option><option value="y">Y</option></select></label><input type="hidden" name="searchid" value="42"></form><div class="uir-button-bar"><span>Results tools</span></div><table><caption>Synthetic visible rows</caption><thead><tr><th scope="col">Item</th><th scope="col">Quantity</th></tr></thead><tbody><tr><td>Synthetic widget</td><td>2</td></tr></tbody></table></main>';
function mountManual(context){
 panelHost=document.createElement('section');panelHost.className='nsp-permalink-fixture-panel';document.body.append(panelHost);panelRoot=panelHost.attachShadow({mode:'open'});
 const style=document.createElement('style');style.textContent=SHARE_FILTER_BUTTON_SHADOW_CSS;panelRoot.append(style);const container=document.createElement('div');panelRoot.append(container);
 return entry.renderPanel(container,context,{close:()=>{closes++;panelHost.hidden=true;panelHost.style.display='none';},setStatus:()=>{},setBusy:()=>{},openFeature:()=>{}});
}
window.fixture={
 async start(input){
  if(scope)await stop();surface=input.surface;profile=input.profile||'classic';mode=input.mode;writes=[];fallbackCalls=0;fallbackSelections=[];copied=[];closes=0;pending=undefined;nativeEvents=0;expectedEvents=0;frame=undefined;
  window.lastFixtureInitial={surface,profile,mode,phase:'initializing'};
  setTestLocale(input.locale||'en');document.documentElement.lang=input.locale||'en';
  const id=input.searchId||'42';const path=profile==='classic'?'/app/common/search/savedsearchresults.nl':'/next/search/'+id;history.replaceState(null,'',path+(input.noQuery?'':'?searchid='+id));url=location.href;
  document.body.removeAttribute('data-page-theme');document.body.replaceChildren();if(profile!=='classic')document.body.setAttribute('data-page-theme','next');
  const contentId=input.contentSearchId||id;targetDoc=profile==='embedded-classic'?await loadFrame(contentId):document;targetDoc.body.innerHTML=nativeHtml;targetDoc.querySelector('[name="searchid"]').value=contentId;
  // A real native Classic title is DOM evidence; localhost cannot infer a NetSuite hostname.
  if(profile!=='next')targetDoc.querySelector('h1').classList.add('uir-page-title');
  if(input.genericForm){const form=targetDoc.querySelector('form');form.id='main_form';const wrapper=targetDoc.createElement('div');wrapper.className='uir-filters-body';while(form.firstChild)wrapper.append(form.firstChild);form.append(wrapper);}
  status=targetDoc.getElementById('status');memo=targetDoc.getElementById('memo');tags=targetDoc.getElementById('tags');
  if(input.sparse){memo.value='';memo.defaultValue='';}nativeExpectation={status:status.value,memo:memo.value};
  for(const node of [status,memo,tags])for(const type of ['input','change'])node.addEventListener(type,()=>nativeEvents++);
  scope=new LifecycleScope();const adapter=resolveNetSuiteUiAdapter(document);if(adapter.contentDocument!==targetDoc)throw new Error('Real adapter did not resolve expected fixture document');const context={url,scope,uiAdapter:adapter};
  const leaseContext=resolveNetSuitePageContext(targetDoc,{hostUrl:url});const hostContext=resolveNetSuitePageContext(document,{hostUrl:url});const resolution=netSuiteAnchorRegistry.resolve('search.results',leaseContext,'toolbar');applicability={host:{mode:hostContext.shellMode,contentKind:hostContext.contentKind},moduleLease:{mode:leaseContext.shellMode,contentKind:leaseContext.contentKind},variant:'toolbar',resolution:{status:resolution.status,reason:resolution.reason,variant:resolution.variant},toolbarAllows:netSuiteAnchorRegistry.definitions().find(definition=>definition.id==='search.results')?.variants.find(variant=>variant.id==='toolbar')?.contentKinds};
  if(surface==='manual')await mountManual(context);else entry.onEnable(context);
  await settle();buttonRef=button();window.lastFixtureInitial={...state(),applicability,mode};return window.lastFixtureInitial;
 },
 async click(input={}){const target=button();if(!target)throw new Error('Real public entry did not mount its button');target.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));if(input.duplicate)target.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await settle();return state();},
 async clickRetained(){buttonRef?.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await settle();return state();},
 async retry(){mode='native-success';button().click();await settle();return state();},
 async resolve(){if(!pending)throw new Error('No pending clipboard promise');pending.resolve();pending=undefined;await settle();return state();},
 async reject(){if(!pending)throw new Error('No pending clipboard promise');pending.reject(new Error('Synthetic late clipboard rejection'));pending=undefined;await settle();return state();},
 async disposePending(){await stop();return state();},
 async detachPending(){if(surface==='manual')panelHost.remove();else targetDoc.querySelector('.uir-button-bar').remove();await settle();return state();},
 async change(values){status.focus();for(const [name,value]of Object.entries(values)){const node={status,memo,tags}[name];if(name==='tags')for(const option of tags.options)option.selected=value.includes(option.value);else{node.value=value;nativeExpectation[name]=value;}expectedEvents++;node.dispatchEvent(new targetDoc.defaultView.Event(name==='status'?'input':'change',{bubbles:true}));}await settle();return {...state(),sameButton:button()===buttonRef,nativeFocused:targetDoc.activeElement===status};},
 async reset(){targetDoc.querySelector('form').reset();nativeExpectation={status:'A',memo:''};await settle();return {...state(),sameButton:button()===buttonRef};},
 async cancelReset(){const form=targetDoc.querySelector('form');form.addEventListener('reset',event=>event.preventDefault(),{once:true});form.reset();await settle();return {...state(),sameButton:button()===buttonRef};},
 async navigate(id){history.replaceState(null,'',profile==='classic'?'/app/common/search/savedsearchresults.nl?searchid='+id:'/next/search/'+id+'?searchid='+id);await settle();return state();},
 async replaceFrame(){if(!frame)throw new Error('Only embedded profile has a frame');const oldDoc=targetDoc;const newDoc=await loadFrame();newDoc.body.innerHTML=nativeHtml;newDoc.querySelector('h1').classList.add('uir-page-title');await settle();return {documentReplaced:newDoc!==oldDoc,...state()};},
 async changeFrameSource(){if(!frame)throw new Error('Only embedded profile has a frame');frame.setAttribute('src',frame.getAttribute('src')+'#changed-source');await settle();return state();},
 async coexist(){inlineScope=new LifecycleScope();entry.onEnable({url,scope:inlineScope,uiAdapter:resolveNetSuiteUiAdapter(document)});await settle();return Boolean(targetDoc.getElementById(CONTAINER_ID)?.shadowRoot?.querySelector('[data-testid="share-filter-button"]'));},
 async disposeManual(){await scope.dispose();panelHost.remove();surface='inline';buttonRef=button();mode='native-success';await settle();return state();},
 async quiet(){const root=button()?.getRootNode();if(!root)return false;let count=0;const observer=new MutationObserver(records=>count+=records.length);observer.observe(root,{childList:true,subtree:true,characterData:true});await settle();observer.disconnect();return count===0;},
 state,
 async cleanup(){await stop();return {toastCount:toastCount(),buttonPresent:Boolean(button()?.isConnected),temporaryTextareas:state().temporaryTextareas,nativePreserved:state().nativePreserved};},
};
`;
await build({ configFile: false, logLevel: 'error', define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [{ name: 'permalink-copy-fixture', enforce: 'pre', resolveId(id) {
    if (id.replaceAll('\\', '/').endsWith('/permalink-copy-fixture') || id === 'permalink-copy-fixture') return '\0fixture';
    if (id === 'wxt/browser') return '\0browser';
  }, load(id) {
    if (id === '\0fixture') return entry;
    if (id === '\0browser') return 'export const browser={i18n:{getMessage:()=>"",getUILanguage:()=>"en"},runtime:{sendMessage:async()=>{throw new Error("No fixture transport")}},storage:{local:{get:async()=>({})},onChanged:{addListener:()=>{},removeListener:()=>{}}}};';
  } }],
  build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
    lib: { entry: 'permalink-copy-fixture', formats: ['iife'], name: 'PermalinkCopyFixture', fileName: () => 'fixture.js' } },
});
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
const server = createServer((request, response) => {
  response.writeHead(200, { 'content-type': request.url === '/fixture.js' ? 'text/javascript' : 'text/html' });
  if (request.url.includes('fixture_frame=1')) { response.end('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>'); return; }
  response.end(request.url === '/fixture.js' ? bundle : '<!doctype html><html><head><meta charset="utf-8"><style>.nsp-permalink-fixture {font:14px Arial;padding:16px;color:#161514;background:#fff}.nsp-permalink-fixture label {display:inline-flex;gap:8px;align-items:center;margin:12px}.nsp-permalink-fixture .uir-button-bar,.nsp-permalink-fixture-panel {padding:12px;border:1px solid #ddd;margin:12px 0}.nsp-permalink-fixture table {width:100%;border-collapse:collapse}.nsp-permalink-fixture td,.nsp-permalink-fixture th {border:1px solid #ddd;padding:8px;text-align:left}</style></head><body><script src="/fixture.js"></script></body></html>');
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
let close, evaluate, screenshot;
try {
  const url = `http://127.0.0.1:${server.address().port}/`;
  const classicUrl = url + 'app/common/search/savedsearchresults.nl?searchid=42';
  expectedUrl = expectedPermalink(classicUrl, '{"v":1,"searchId":"42","filters":{"status":"A","memo":"Synthetic memo"}}');
  if (engine === 'chrome') {
    const browser = await chromium.launch({ headless: true }); close = () => browser.close();
    report.browserVersion = browser.version();
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
    await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.goto(url); await page.waitForFunction(() => window.fixture);
    evaluate = (fn, argument) => page.evaluate(fn, argument);
    screenshot = path => page.screenshot({ path, fullPage: true });
  } else {
    const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();
    report.browserVersion = (await driver.getCapabilities()).get('browserVersion');
    close = () => driver.quit(); await driver.manage().window().setRect({ width: 1100, height: 760 }); await driver.get(url);
    evaluate = (fn, argument) => driver.executeScript('return (' + fn.toString() + ')(arguments[0]);', argument);
    screenshot = async path => writeFileSync(path, Buffer.from(await driver.takeScreenshot(), 'base64'));
    await driver.wait(async () => evaluate(() => Boolean(window.fixture)), 10000);
  }
  report.viewport = await evaluate(() => ({ width: innerWidth, height: innerHeight, devicePixelRatio }));
  const capture = async name => {
    // Toasts animate in over 200ms. Capture the settled visual state, with a bound.
    await evaluate(async () => {
      const elements = Array.from(document.querySelectorAll('*'));
      const shadowElements = elements.flatMap(host => host.shadowRoot ? Array.from(host.shadowRoot.querySelectorAll('*')) : []);
      const animations = [...document.getAnimations(), ...shadowElements.flatMap(element => element.getAnimations())];
      await Promise.race([
        Promise.all(animations.map(animation => animation.finished.catch(() => undefined))),
        new Promise(resolve => setTimeout(resolve, 1000)),
      ]);
    });
    await screenshot(join(directory, name + '.png')); report.captures.push(name + '.png');
  };
  const preserved = state => {
    assert.equal(state.nativePreserved, true); assert.equal(state.temporaryTextareas, 0);
    for (const selected of state.fallbackSelections) assert.deepEqual(selected, { textarea: true, value: expectedUrl, start: 0, end: expectedUrl.length });
  };
  const successful = (state, surface, fallbackCalls = 0, writeCount = 1) => {
    preserved(state); assert.equal(state.writes.length, writeCount); assert.ok(state.writes.every(value => value === expectedUrl));
    assert.deepEqual(state.copied, [expectedUrl]); assert.equal(state.fallbackCalls, fallbackCalls); assert.equal(state.toastCount, 1);
    assert.equal(state.closes, surface === 'manual' ? 1 : 0); assert.equal(state.manualOpen, false);
    if (surface === 'inline') assert.equal(state.copiedUi, true);
  };
  if (pairingProbe) {
    report.environment = 'diagnostic-initial-host-content-pairing-only'; report.pairingCases = [];
    for (const surface of ['manual', 'inline']) {
      const matching = await evaluate(input => window.fixture.start(input), { surface, profile: 'embedded-classic', mode: 'native-success' });
      if (!matching.buttonPresent && surface === 'inline') { report.unsupportedProfiles.push({ profile: 'embedded-classic', surface, reason: 'Existing module lease-context/anchor applicability gap; no entry or identity guard is mocked.', diagnostics: matching.applicability }); continue; }
      assert.equal(matching.buttonPresent, true, surface + ': actual embedded entry must mount for positive probe');
      expectedUrl = expectedPermalink(matching.hostUrl, '{"v":1,"searchId":"42","filters":{"status":"A","memo":"Synthetic memo"}}');
      const positive = await evaluate(() => window.fixture.click()); successful(positive, surface);
      await capture(surface + '-matching42-positive');
      const contradictory = await evaluate(input => window.fixture.start(input), { surface, profile: 'embedded-classic', mode: 'native-success', contentSearchId: '43' });
      assert.equal(new URL(contradictory.hostUrl).searchParams.get('searchid'), '42'); assert.equal(new URL(contradictory.contentUrl).searchParams.get('searchid'), '43');
      await evaluate(() => window.fixture.change({ status: 'B43', memo: 'Content43 memo' }));
      const mismatch = await evaluate(() => window.fixture.clickRetained());
      report.pairingCases.push({ surface, matching: positive, mismatch, decodedWrites: mismatch.writes.map(value => JSON.parse(Buffer.from(new URL(value).searchParams.get('rd_filter'), 'base64url').toString('utf8'))) });
      await capture(surface + '-host42-content43'); await evaluate(() => window.fixture.cleanup());
    }
    report.sourceAfter = sourceFingerprint(process.cwd()); assert.equal(report.sourceAfter, report.sourceFingerprint, 'Product source changed during diagnostic');
    for (const result of report.pairingCases) assert.equal(result.mismatch.writes.length, 0, result.surface + ': initial host42/content43 must not attempt clipboard');
    report.checks.push('Matching embedded42 literal payload positive; initially contradictory host42/content43 refuses available real entries');
  } else {
  for (const surface of ['manual', 'inline']) {
    for (const mode of ['reject-false', 'reject-throw']) {
      assert.equal((await evaluate(input => window.fixture.start(input), { surface, mode })).buttonPresent, true);
      const failed = await evaluate(() => window.fixture.click()); preserved(failed);
      assert.deepEqual(failed.writes, [expectedUrl]); assert.equal(failed.fallbackCalls, 1); assert.deepEqual(failed.copied, []);
      assert.equal(failed.copiedUi, false); assert.equal(failed.toastCount, 0); assert.equal(failed.closes, 0); assert.equal(failed.disabled, false);
      assert.deepEqual(failed.feedback, { text: 'Copy failed. Please try again.', polite: true, atomic: true });
      assert.equal(failed.manualOpen, surface === 'manual'); await capture(surface + '-' + mode);
      successful(await evaluate(() => window.fixture.retry()), surface, 1, 2); await capture(surface + '-' + mode + '-retry-success');
      report.checks.push(surface + '/' + mode + ': truthful failure, explicit retry success, native refs/values and textarea cleanup');
    }
    for (const mode of ['native-success', 'fallback-success']) {
      await evaluate(input => window.fixture.start(input), { surface, mode });
      successful(await evaluate(() => window.fixture.click()), surface, mode === 'fallback-success' ? 1 : 0);
      await capture(surface + '-' + mode); report.checks.push(surface + '/' + mode + ': exact copied URL and one manual close on success');
    }
    await evaluate(input => window.fixture.start(input), { surface, mode: 'pending' });
    const busy = await evaluate(() => window.fixture.click({ duplicate: true })); preserved(busy);
    assert.deepEqual(busy.writes, [expectedUrl]); assert.equal(busy.disabled, true); assert.equal(busy.busy, true); assert.equal(busy.copiedUi, false); assert.equal(busy.toastCount, 0);
    await capture(surface + '-pending'); successful(await evaluate(() => window.fixture.resolve()), surface);
    report.checks.push(surface + '/pending: duplicate gesture dispatches one clipboard write');
    await evaluate(input => window.fixture.start(input), { surface, mode: 'pending' }); await evaluate(() => window.fixture.click());
    await evaluate(() => window.fixture.disposePending());
    const retired = await evaluate(() => window.fixture.resolve()); preserved(retired);
    assert.equal(retired.toastCount, 0); assert.equal(retired.buttonPresent, false); assert.equal(retired.closes, 0); assert.equal(retired.fallbackCalls, 0); assert.deepEqual(retired.writes, [expectedUrl]);
    await capture(surface + '-retired-pending'); report.checks.push(surface + '/retired-pending: no late owned UI, toast or close');
    await evaluate(input => window.fixture.start(input), { surface, mode: 'pending' }); await evaluate(() => window.fixture.click());
    await evaluate(() => window.fixture.disposePending());
    const rejected = await evaluate(() => window.fixture.reject()); preserved(rejected);
    assert.equal(rejected.toastCount, 0); assert.equal(rejected.buttonPresent, false); assert.equal(rejected.closes, 0); assert.equal(rejected.fallbackCalls, 0); assert.deepEqual(rejected.copied, []);
    report.checks.push(surface + '/retired-rejected: no late fallback, textarea, UI, toast, close or rejection leak');
    await evaluate(input => window.fixture.start(input), { surface, mode: 'pending' }); await evaluate(() => window.fixture.click());
    await evaluate(() => window.fixture.detachPending());
    const detached = await evaluate(() => window.fixture.reject()); preserved(detached);
    assert.equal(detached.toastCount, 0); assert.equal(detached.buttonPresent, false); assert.equal(detached.closes, 0); assert.equal(detached.fallbackCalls, 0); assert.deepEqual(detached.copied, []);
    await capture(surface + '-detached-rejected'); report.checks.push(surface + '/detached-rejected: no scope disposal, no late fallback or UI');
    await evaluate(input => window.fixture.start(input), { surface, mode: 'reject-false', locale: 'fr' });
    const french = await evaluate(() => window.fixture.click()); preserved(french);
    assert.deepEqual(french.feedback, { text: 'Échec de la copie. Veuillez réessayer.', polite: true, atomic: true });
    assert.equal(french.copiedUi, false); assert.equal(french.toastCount, 0); assert.equal(french.closes, 0); assert.deepEqual(french.copied, []);
    await capture(surface + '-failure-fr'); report.checks.push(surface + '/fr-failure: literal packaged-catalog feedback and polite atomic status');
    assert.deepEqual(await evaluate(() => window.fixture.cleanup()), { toastCount: 0, buttonPresent: false, temporaryTextareas: 0, nativePreserved: true });
    assert.deepEqual(await evaluate(() => window.fixtureErrors), []); assert.deepEqual(await evaluate(() => window.forbiddenCalls), []);
  }
  const sparsePayload = '{"v":1,"searchId":"42","filters":{"status":"A"}}';
  const changedPayload = '{"v":1,"searchId":"42","filters":{"status":"B","memo":"Fresh memo"}}';
  const noAttempt = state => {
    preserved(state); assert.deepEqual(state.writes, []); assert.deepEqual(state.copied, []);
    assert.equal(state.fallbackCalls, 0); assert.equal(state.toastCount, 0); assert.equal(state.closes, 0);
  };
  for (const profile of ['classic', 'next', 'embedded-classic']) {
    for (const surface of ['manual', 'inline']) {
      const label = profile + '-' + surface;
      let initial = await evaluate(input => window.fixture.start(input), { profile, surface, mode: 'native-success', sparse: true, genericForm: true, noQuery: profile === 'next' });
      if (!initial.buttonPresent && surface === 'inline' && profile !== 'classic') {
        report.unsupportedProfiles.push({ profile, surface, reason: 'Existing module lease-context/anchor applicability gap; no positive inline qualification or guard bypass.', diagnostics: initial.applicability });
        continue;
      }
      assert.equal(initial.buttonPresent, true, label + ': real entry mounted'); assert.equal(initial.counter, 1, label + ': literal initial filter count');
      const openingUrl = initial.hostUrl;
      let changed = await evaluate(() => window.fixture.change({ status: 'B', memo: 'Fresh memo' }));
      preserved(changed); assert.equal(changed.counter, 2); assert.equal(changed.sameButton, true); assert.equal(changed.nativeFocused, true);
      const canceled = await evaluate(() => window.fixture.cancelReset()); preserved(canceled); assert.equal(canceled.counter, 2); assert.equal(canceled.sameButton, true);
      const multi = await evaluate(() => window.fixture.change({ tags: ['x', 'y'] })); preserved(multi); assert.equal(multi.counter, 3, 'Multi-select contributes one filter key');
      const cleared = await evaluate(() => window.fixture.change({ status: '', memo: '', tags: [] })); preserved(cleared); assert.equal(cleared.counter, 0); assert.equal(cleared.sameButton, true);
      const reset = await evaluate(() => window.fixture.reset()); preserved(reset); assert.equal(reset.counter, 1); assert.equal(reset.sameButton, true);
      assert.equal(await evaluate(() => window.fixture.quiet()), true);
      await evaluate(() => window.fixture.change({ status: 'B', memo: 'Fresh memo' }));
      expectedUrl = expectedPermalink(openingUrl, changedPayload); successful(await evaluate(() => window.fixture.click()), surface);
      await capture(label + '-fresh-native-values');
      report.checks.push(label + ': exact fresh B URL; generic form counters1→2→canceled-reset2→multi3(one key)→0→reset1; native refs/focus/button stable and quiet');

      initial = await evaluate(input => window.fixture.start(input), { profile, surface, mode: 'pending', sparse: true });
      expectedUrl = expectedPermalink(initial.hostUrl, sparsePayload);
      await evaluate(() => window.fixture.click({ duplicate: true }));
      changed = await evaluate(() => window.fixture.change({ status: 'B', memo: 'Fresh memo' }));
      preserved(changed); assert.equal(changed.counter, 2); assert.equal(changed.busy, true); assert.equal(changed.sameButton, true); assert.deepEqual(changed.writes, [expectedUrl]);
      const immutable = await evaluate(() => window.fixture.resolve()); successful(immutable, surface);
      assert.match(immutable.toastText, /1 (?:active )?filter/); assert.doesNotMatch(immutable.toastText, /2 (?:active )?filters/);
      await capture(label + '-immutable-pending'); report.checks.push(label + ': pending payload/count remain immutable while native counter updates');

      initial = await evaluate(input => window.fixture.start(input), { profile, surface, mode: 'native-success', sparse: true });
      await evaluate(() => window.fixture.navigate('43')); noAttempt(await evaluate(() => window.fixture.clickRetained()));
      await capture(label + '-stale42-refused');
      const fresh43 = await evaluate(input => window.fixture.start(input), { profile, surface, mode: 'native-success', sparse: true, searchId: '43' });
      expectedUrl = expectedPermalink(fresh43.hostUrl, '{"v":1,"searchId":"43","filters":{"status":"A"}}');
      successful(await evaluate(() => window.fixture.click()), surface); report.checks.push(label + ': retained42 UI refuses43; new43 owner copies exact43 literal payload');

      initial = await evaluate(input => window.fixture.start(input), { profile, surface, mode: 'pending', sparse: true });
      expectedUrl = expectedPermalink(initial.hostUrl, sparsePayload); await evaluate(() => window.fixture.click());
      await evaluate(() => window.fixture.navigate('43'));
      const stalePending = await evaluate(() => window.fixture.reject()); preserved(stalePending); assert.deepEqual(stalePending.writes, [expectedUrl]); assert.deepEqual(stalePending.copied, []);
      assert.equal(stalePending.fallbackCalls, 0); assert.equal(stalePending.toastCount, 0); assert.equal(stalePending.closes, 0);
      report.checks.push(label + ': pending42 rejection after43 has no fallback or late success');

      if (profile === 'embedded-classic') {
        const contradictory = await evaluate(input => window.fixture.start(input), { profile, surface, mode: 'native-success', sparse: true, contentSearchId: '43' });
        assert.equal(new URL(contradictory.hostUrl).searchParams.get('searchid'), '42');
        assert.equal(new URL(contradictory.contentUrl).searchParams.get('searchid'), '43');
        noAttempt(await evaluate(() => window.fixture.clickRetained()));
        await capture(label + '-initial-host42-content43-refused');
        report.checks.push(label + ': initially contradictory explicit host42/content43 refuses any clipboard/fallback/success; real adapter unchanged');
        initial = await evaluate(input => window.fixture.start(input), { profile, surface, mode: 'pending', sparse: true });
        expectedUrl = expectedPermalink(initial.hostUrl, sparsePayload); await evaluate(() => window.fixture.click());
        assert.equal((await evaluate(() => window.fixture.replaceFrame())).documentReplaced, true);
        const replaced = await evaluate(() => window.fixture.reject()); preserved(replaced); assert.equal(replaced.fallbackCalls, 0); assert.equal(replaced.toastCount, 0); assert.equal(replaced.closes, 0);
        await capture(label + '-frame-document-retired'); report.checks.push(label + ': real replaced iframe Document retires pending fallback and owned completion');
        initial = await evaluate(input => window.fixture.start(input), { profile, surface, mode: 'pending', sparse: true });
        expectedUrl = expectedPermalink(initial.hostUrl, sparsePayload); await evaluate(() => window.fixture.click());
        await evaluate(() => window.fixture.changeFrameSource());
        const sourceChanged = await evaluate(() => window.fixture.reject()); preserved(sourceChanged); assert.equal(sourceChanged.fallbackCalls, 0); assert.equal(sourceChanged.toastCount, 0); assert.equal(sourceChanged.closes, 0);
        report.checks.push(label + ': changed frame src while pending retires fallback/completion');
      }
      await evaluate(() => window.fixture.cleanup());
      assert.deepEqual(await evaluate(() => window.fixtureErrors), []);
    }
  }
  const coexist = await evaluate(input => window.fixture.start(input), { profile: 'classic', surface: 'manual', mode: 'native-success', sparse: true });
  assert.equal(await evaluate(() => window.fixture.coexist()), true);
  assert.equal((await evaluate(() => window.fixture.disposeManual())).buttonPresent, true);
  const coexistChanged = await evaluate(() => window.fixture.change({ status: 'B', memo: 'Fresh memo' })); preserved(coexistChanged); assert.equal(coexistChanged.counter, 2);
  expectedUrl = expectedPermalink(coexist.hostUrl, changedPayload); successful(await evaluate(() => window.fixture.click()), 'inline');
  await capture('classic-inline-after-manual-dispose'); await evaluate(() => window.fixture.cleanup());
  report.checks.push('classic/coexistence: panel scope disposal preserves inline listener, fresh counter and exact copy');
  }
  assert.deepEqual(await evaluate(() => window.fixtureErrors), []); assert.deepEqual(await evaluate(() => window.forbiddenCalls), []);
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during fixture');
  console.log(engine + ': ' + report.checks.length + ' public-entry copy scenarios passed.');
} catch (error) {
  report.failure = String(error);
  if (evaluate) {
    try { report.failureState = await evaluate(() => ({ initial: window.lastFixtureInitial ?? null, errors: window.fixtureErrors ?? [], forbiddenCalls: window.forbiddenCalls ?? [] })); }
    catch (diagnosticError) { report.failureDiagnosticsError = String(diagnosticError); }
  }
  throw error;
}
finally { report.sourceAfter = sourceFingerprint(process.cwd()); await close?.(); await new Promise(done => server.close(done)); writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }

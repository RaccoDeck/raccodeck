// Disposable synthetic HTTPS route; every request is intercepted, none reaches NetSuite.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { createFsmPortablePlugin } from './fsm-portable-plugin.mjs';
import { createPageWriteRawPlugin } from './page-write-raw-plugin.mjs';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const directory = resolve(process.argv[2] ?? '.local/qualification/dropdown-native');
mkdirSync(directory, { recursive: true });
const modulePath = path => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const origin = 'https://synthetic123.app.netsuite.com';
const url = origin + '/app/common/scripting/scriptlist.nl?fixture=dropdown';
const report = {
  engine: 'chromium', environment: 'browser-source-fixture',
  sourceFingerprint: sourceFingerprint(process.cwd()),
  fixtureFingerprint: fingerprintPaths(process.cwd(), ['tools/browser-dropdown-native-fixture.mjs']),
  checks: [], captures: [], requests: [], limitations: [
    'Actual module, client, broker and serialized public receiver; extension APIs and native controller are synthetic.',
    'Same fixture realm does not qualify Chrome isolated-world, permissions or installed extension transport.',
    'Native handler models are counterexamples and regression fixtures, not authenticated Classic/Redwood/Next behavior.',
    'All HTTPS requests are intercepted locally; no NetSuite connection, account session, business writes or user code.',
    'Firefox native browser behavior and live UAT remain unqualified.',
  ],
};
const browserModule = `
import {FEATURE_TOGGLES_STORAGE_KEY,FEATURE_SETTINGS_STORAGE_KEY} from ${modulePath('src/core/storage/feature-storage-keys.ts')};
const state={[FEATURE_TOGGLES_STORAGE_KEY]:{'bundle-dropdown-enhancer':true},[FEATURE_SETTINGS_STORAGE_KEY]:{}};
globalThis.fixturePreferences=state;globalThis.fixtureCalls=[];
export const browser={
 i18n:{getMessage:()=>'',getUILanguage:()=>document.documentElement.lang||'en'},
 runtime:{id:'synthetic-extension',getBrowserInfo:async()=>({name:'Chromium'}),
  sendMessage:async request=>{globalThis.fixtureCalls.push(request);return globalThis.fixtureDispatch(request);}},
 storage:{local:{get:async()=>structuredClone(state)}},
 userScripts:{execute:async injection=>{
  const result=await (0,eval)(injection.js[0].code);
  return [{frameId:0,documentId:'synthetic-document',result}];
 }},
};`;
const entry = `
import dropdown,{startBundleDropdownEnhancer,writeBundleCache} from ${modulePath('src/modules/bundle-dropdown-enhancer/module.entry.ts')};
import {runPageWriteOperationInBackground} from ${modulePath('src/core/page-bridge/page-write-background.ts')};
import {LifecycleScope} from ${modulePath('src/core/lifecycle-scope.ts')};
import {FEATURE_TOGGLES_STORAGE_KEY} from ${modulePath('src/core/storage/feature-storage-keys.ts')};
globalThis.fixtureDispatch=request=>{
 if(request.action==='NSP_REBUILD_NL_DROPDOWN')throw new Error('Legacy dropdown RPC remains');
 return runPageWriteOperationInBackground(request,{id:'synthetic-extension',frameId:0,documentId:'synthetic-document',tab:{id:7,url:location.href},url:location.href});
};
window.fixtureErrors=[];window.markupExecuted=0;
window.addEventListener('error',event=>window.fixtureErrors.push(event.message));
window.addEventListener('unhandledrejection',event=>window.fixtureErrors.push(String(event.reason)));
window.fetch=async()=>{throw new Error('Synthetic fixture refuses fetch');};
let scope,context,controller,cleanNative;
window.fixture={async reset(model='bubble'){
 await scope?.dispose();dropdown.onDisable?.(context);cleanNative?.();
 document.body.innerHTML='<h1>Synthetic bundle filter</h1><form><div class="ns-dropdown" data-name="bundlefilter"></div><label>Bundle <input name="inpt_bundlefilter" autocomplete="off"></label><input id="hddn_bundlefilter" type="hidden" value=""><button type="button" id="outside">Outside</button></form>';
 window.fixtureCalls.length=0;window.fixtureErrors.length=0;window.markupExecuted=0;
 const wrapper=document.querySelector('.ns-dropdown'),input=document.querySelector('[name=inpt_bundlefilter]'),hidden=document.getElementById('hddn_bundlefilter');
 const counts={open:0,close:0,getValue:0,rebuild:0,selectionCalls:0};
 const dd={name:'bundlefilter',inpt:input,hddn:hidden,bOpen:false,valueArray:['','200','100'],textArray:['All bundles','200','100'],divArray:[],
  getValue(){counts.getValue++;return hidden.value;},getIndexForValue(value){return this.valueArray.indexOf(value);},
  setValue(value){counts.selectionCalls++;hidden.value=value;input.value=this.textArray[this.getIndexForValue(value)]||'';},
  deleteAllOptions(){counts.rebuild++;this.valueArray=[];this.textArray=[];},
  addOption(text,value){this.textArray.push(text);this.valueArray.push(value);},
  initializeElements(){if(this.div){this.div.replaceChildren();this.divArray=[];this.buildRows();}},
  buildRows(){this.valueArray.forEach((value,index)=>{
   const row=document.createElement('div');row.dataset.fixtureValue=value;row.tabIndex=-1;
   // Deliberately HTML-like native sink: enriched names must never reach it.
   row.innerHTML=this.textArray[index];
   row.addEventListener('click',()=>{this.setValue(value);this.close();});
   this.div.append(row);this.divArray.push(row);
  });},
  open(){counts.open++;if(!this.div){this.div=document.createElement('div');this.div.className='dropdownDiv';this.div.style.cssText='position:absolute;left:16px;top:100px;width:300px;background:Canvas;color:CanvasText;border:1px solid GrayText;z-index:2';document.body.append(this.div);this.buildRows();}this.div.style.display='block';this.bOpen=true;},
  close(){counts.close++;if(this.div)this.div.style.display='none';this.bOpen=false;},
  onBlur(){if(model==='blur-timer')this.timer=setTimeout(()=>this.close(),20);},
 };
 controller=dd;window.fixtureForeignController=null;window.dropdowns={bundlefilter:dd};window.getDropdown=candidate=>candidate===input?dd:null;
 wrapper.dataset.options=JSON.stringify(dd.valueArray.map((value,index)=>({value,text:dd.textArray[index]})));
 const open=()=>dd.open(),blur=()=>dd.onBlur();input.addEventListener('click',open);input.addEventListener('blur',blur);
 const nativeCapture=event=>{if(dd.bOpen&&event.target!==input&&(['capture','window-capture'].includes(model)||!dd.div?.contains(event.target)))dd.close();};
 const nativeEventOwner=model==='window-capture'?window:document;
 const nativeUsesCapture=['capture','window-capture'].includes(model);
 nativeEventOwner.addEventListener('mousedown',nativeCapture,nativeUsesCapture);
 cleanNative=()=>{input.removeEventListener('click',open);input.removeEventListener('blur',blur);nativeEventOwner.removeEventListener('mousedown',nativeCapture,nativeUsesCapture);clearTimeout(dd.timer);};
 window.fixtureNativeBaseline={open:dd.open,close:dd.close,onBlur:dd.onBlur,functions:Object.keys(dd).filter(key=>typeof dd[key]==='function')};
 window.fixtureCounts=counts;
 fixturePreferences[FEATURE_TOGGLES_STORAGE_KEY]['bundle-dropdown-enhancer']=true;
 writeBundleCache({'100':'Alpha — R&D','200':'<img src=x onerror="window.markupExecuted++"> Équipe'},localStorage);
 scope=new LifecycleScope();context={url:location.href,scope};
 await startBundleDropdownEnhancer(context);return true;
},state(){return {open:controller.bOpen,selection:controller.hddn.value,search:!!document.querySelector('.nsp-dropdown-search-input'),
 literal:document.querySelector('.dropdownDiv')?.textContent.includes('<img src=x'),markupExecuted:window.markupExecuted,
 nativeText:Array.isArray(controller.textArray)?controller.textArray.slice():null,calls:fixtureCalls.map(request=>request.operation?.phase||request.action||request.type),
 intact:controller.open===fixtureNativeBaseline.open&&controller.close===fixtureNativeBaseline.close&&controller.onBlur===fixtureNativeBaseline.onBlur,
 extraFunctions:Object.keys(controller).filter(key=>typeof controller[key]==='function'&&!fixtureNativeBaseline.functions.includes(key)),
 owned:document.querySelectorAll('[data-nsp-bundle-controller],.nsp-dropdown-search-bar').length,nativeCalls:{...window.fixtureCounts},
 selectionCalls:fixtureCounts.selectionCalls,foreign:window.fixtureForeignController?{open:fixtureForeignController.bOpen,display:fixtureForeignController.div.style.display}:null,
 nonce:Object.hasOwn(controller,'__raccodeckBundleDropdownInstance'),errors:window.fixtureErrors.slice()};},
 async disable(){fixturePreferences[FEATURE_TOGGLES_STORAGE_KEY]['bundle-dropdown-enhancer']=false;await scope.dispose();dropdown.onDisable?.(context);},
 nativeOpen(){controller.open();},
 switchForeign(){controller.bOpen=false;const foreign={div:controller.div,bOpen:true};window.dropdowns.foreign=foreign;window.fixtureForeignController=foreign;},
 invalidateCatalogue(){window.fixtureOriginalCatalogue={values:controller.valueArray,texts:controller.textArray};controller.valueArray=null;controller.textArray=null;},
 restoreCatalogue(){controller.valueArray=window.fixtureOriginalCatalogue.values;controller.textArray=window.fixtureOriginalCatalogue.texts;},
 async reEnable(){fixturePreferences[FEATURE_TOGGLES_STORAGE_KEY]['bundle-dropdown-enhancer']=true;scope=new LifecycleScope();context={url:location.href,scope};await startBundleDropdownEnhancer(context);},
};`;
const pageWriteRawPlugin = createPageWriteRawPlugin();
const loadPageWriteRaw = pageWriteRawPlugin.load;
pageWriteRawPlugin.load = async function (id) {
  const loaded = await loadPageWriteRaw.call(this, id);
  if (loaded !== null) {
    const receiver = JSON.parse(loaded.slice('export default '.length, -1));
    report.pageWriteReceiver = { representation: 'build-only compact expression', bytes: Buffer.byteLength(receiver),
      sha256: createHash('sha256').update(receiver).digest('hex') };
  }
  return loaded;
};
await build({ configFile: false, logLevel: 'error',
  define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'), 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [createFsmPortablePlugin(), pageWriteRawPlugin, { name: 'synthetic-dropdown', enforce: 'pre', resolveId(id) {
    if (id.replaceAll('\\', '/').endsWith('dropdown-native-fixture')) return '\0dropdown-fixture';
    if (id === 'wxt/browser') return '\0synthetic-browser';
  }, load(id) { if (id === '\0dropdown-fixture') return entry; if (id === '\0synthetic-browser') return browserModule; } }],
  build: { outDir: join(directory, 'bundle'), emptyOutDir: false,
    lib: { entry: 'dropdown-native-fixture', formats: ['iife'], name: 'DropdownFixture', fileName: () => 'fixture.js' } },
});
const bundle = readFileSync(join(directory, 'bundle/fixture.js'));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  await page.route('**/*', async route => {
    const requestUrl = route.request().url();report.requests.push(requestUrl);
    if (requestUrl === url) await route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:16px;font:14px Arial;background:Canvas;color:CanvasText"><script src="/fixture.js"></script></body></html>' });
    else if (requestUrl === origin + '/fixture.js') await route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: bundle });
    else await route.abort();
  });
  await page.goto(url);await page.waitForFunction(() => window.fixture);
  for (const model of ['bubble', 'capture', 'window-capture', 'blur-timer']) {
    await page.evaluate(model => window.fixture.reset(model), model);
    await page.locator('[name=inpt_bundlefilter]').click();
    const search = page.locator('.nsp-dropdown-search-input');
    await search.waitFor({ state: 'visible' });
    await search.click();await search.pressSequentially('Alpha');
    await page.waitForTimeout(80);
    let state = await page.evaluate(() => window.fixture.state());
    assert.equal(state.open, true, model + ': search keeps the native controller open');
    assert.equal(await search.inputValue(), 'Alpha');
    await search.press('ArrowLeft');await search.press('ArrowLeft');await search.pressSequentially('x');
    assert.equal(await search.inputValue(), 'Alpxha', model + ': native caret survives');
    assert.equal(state.markupExecuted, 0);assert.equal(state.literal, true);assert.equal(state.intact, true);assert.deepEqual(state.extraFunctions, []);
    assert.ok(state.calls.every(call => !String(call).includes('NSP_REBUILD')), 'No legacy dropdown RPC');
    assert.ok(state.nativeText.every(text => !text.includes('<img')), 'Enriched labels are absent from native HTML sink');
    assert.deepEqual(state.errors, []);
    await page.screenshot({ path: join(directory, model + '-light.png') });report.captures.push(model + '-light.png');
    await page.emulateMedia({ colorScheme: 'dark' });await page.evaluate(() => { document.documentElement.style.colorScheme = 'dark'; });
    await page.setViewportSize({ width: 390, height: 720 });
    await page.screenshot({ path: join(directory, model + '-dark-narrow.png') });report.captures.push(model + '-dark-narrow.png');
    await page.evaluate(() => window.fixture.disable());await page.waitForTimeout(80);
    state = await page.evaluate(() => { window.fixture.nativeOpen();return window.fixture.state(); });
    assert.equal(state.search, false);assert.equal(state.intact, true);assert.deepEqual(state.extraFunctions, []);
    assert.equal(state.owned, 0);assert.deepEqual(state.errors, []);
    report.checks.push(model + ': trusted typing/caret, literal labels, original methods and disable cleanup');
    await page.setViewportSize({ width: 1100, height: 760 });await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => { document.documentElement.style.colorScheme = 'light'; });
  }
  const adversarialFailures=[];
  await page.evaluate(()=>window.fixture.reset('bubble'));await page.locator('[name=inpt_bundlefilter]').click();
  await page.locator('.nsp-dropdown-search-input').waitFor({state:'visible'});
  await page.evaluate(()=>window.fixture.switchForeign());await page.locator('.nsp-dropdown-search-input').press('Enter');
  await page.waitForTimeout(80);
  const foreignState=await page.evaluate(()=>window.fixture.state());
  if(foreignState.selectionCalls!==0||foreignState.foreign?.display!=='block')adversarialFailures.push({scenario:'keyboard after portal switch without DOM mutation',state:foreignState});
  else report.checks.push('Foreign portal switch: no late native selection or close');
  await page.evaluate(()=>window.fixture.reset('bubble'));await page.locator('[name=inpt_bundlefilter]').click();
  await page.locator('.nsp-dropdown-search-input').waitFor({state:'visible'});
  await page.evaluate(()=>{history.replaceState(null,'',location.href+'&navigation=1');dispatchEvent(new PopStateEvent('popstate'));});
  await page.waitForTimeout(80);await page.evaluate(()=>window.fixture.reEnable());await page.locator('[name=inpt_bundlefilter]').click();
  await page.waitForTimeout(120);
  const navigationState=await page.evaluate(()=>window.fixture.state());
  if(!navigationState.search||navigationState.owned===0)adversarialFailures.push({scenario:'same native controller after route cleanup and re-enable',state:navigationState});
  else report.checks.push('Navigation cleanup: same native controller can re-enable');
  await page.evaluate(()=>window.fixture.reset('bubble'));await page.locator('[name=inpt_bundlefilter]').click();
  await page.locator('.nsp-dropdown-search-input').waitFor({state:'visible'});
  await page.waitForTimeout(80);const beforeMissingCatalogue=await page.evaluate(()=>window.fixture.state());
  await page.evaluate(async()=>{window.fixture.invalidateCatalogue();await window.fixture.disable();});await page.waitForTimeout(80);
  const missingCatalogueState=await page.evaluate(()=>window.fixture.state());
  if(missingCatalogueState.nonce||missingCatalogueState.owned!==0||JSON.stringify(missingCatalogueState.nativeCalls)!==JSON.stringify(beforeMissingCatalogue.nativeCalls))adversarialFailures.push({scenario:'metadata release after native catalogue is unavailable',before:beforeMissingCatalogue,state:missingCatalogueState});
  else report.checks.push('Missing catalogue: metadata is released without native calls');
  if(!missingCatalogueState.nonce){
    await page.evaluate(async()=>{window.fixture.restoreCatalogue();await window.fixture.reEnable();});await page.locator('[name=inpt_bundlefilter]').click();await page.waitForTimeout(120);
    const restoredCatalogueState=await page.evaluate(()=>window.fixture.state());
    if(!restoredCatalogueState.search||!restoredCatalogueState.intact)adversarialFailures.push({scenario:'same native controller re-enables after catalogue restoration',state:restoredCatalogueState});
    else report.checks.push('Restored catalogue: same native controller re-enables');
  }
  report.adversarialFailures=adversarialFailures;
  assert.equal(sourceFingerprint(process.cwd()), report.sourceFingerprint, 'Source changed during fixture');
  assert.deepEqual(adversarialFailures,[], 'Adversarial dropdown scenarios failed');
  console.log('Chromium dropdown: ' + report.checks.length + ' native handler models passed.');
} catch (error) { report.failure = String(error);throw error; }
finally { await browser.close();writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }

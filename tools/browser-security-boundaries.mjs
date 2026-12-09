// Source-component regression: disposable Chromium, synthetic page and storage.
// No installed extension, authenticated account, native write or external network.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { sourceFingerprint } from './qualification-fingerprint.mjs';

const directory = resolve(`.local/qualification/security-boundaries-238-${Date.now()}`);
assert.equal(existsSync(directory), false, 'Preserve existing evidence; use a fresh fixture directory.');
mkdirSync(directory, {recursive:true});
const path = value => JSON.stringify(resolve(value).replaceAll('\\','/'));
const origin = 'https://td0000000.app.netsuite.com';
const pageUrl = `${origin}/app/common/scripting/scriptnotearchive.nl`;
const boundary = `
export const state={featureToggles:{'session-browser-studio':true},featureSettings:{fixture:{label:'Synthetic private preference'}},highRiskAuditLog:[]};
export const calls={messages:[],settingsReads:0,writes:0};
export const browser={runtime:{id:'fixture-extension',sendMessage:async message=>{calls.messages.push(message);return {ok:false,error:'Fixture refuses tab operations'};}},
storage:{local:{get:async keys=>{if(Array.isArray(keys)){if(keys.includes('featureSettings'))calls.settingsReads++;return Object.fromEntries(keys.map(k=>[k,state[k]]));}return typeof keys==='string'?{[keys]:state[keys]}:{...state};},
set:async value=>{calls.writes++;Object.assign(state,value);}},onChanged:{addListener(){},removeListener(){}}},
i18n:{getMessage:()=>'',getUILanguage:()=> 'en'},tabs:{},permissions:{}};`;
const entry = `
import studio from ${path('src/modules/session-browser-studio/module.entry.ts')};
import {LifecycleScope} from ${path('src/core/lifecycle-scope.ts')};
import {AuditStorageMutationExecutor} from ${path('src/core/storage/audit-storage-background.ts')};
import {installLocalAuditStorageMutationExecutor} from ${path('src/core/storage/audit-storage-client.ts')};
import {FeatureStorageMutationExecutor} from ${path('src/core/storage/feature-storage-background.ts')};
import {installLocalFeatureStorageMutationExecutor} from ${path('src/core/storage/feature-storage-client.ts')};
import {formatVisibleScriptNotesWithReport} from ${path('src/modules/script-notes-formatter/module.entry.ts')};
import {buildCsvTemplate,renderCsvTemplateModal} from ${path('src/modules/csv-template-generator/module.entry.ts')};
import {browser,calls} from 'wxt/browser';
const executor=new AuditStorageMutationExecutor(browser.storage.local);
installLocalAuditStorageMutationExecutor(mutation=>executor.execute(mutation));
const featureExecutor=new FeatureStorageMutationExecutor(browser.storage.local);
installLocalFeatureStorageMutationExecutor(mutation=>featureExecutor.execute(mutation));
window.fixture={calls,async start(){
const root=document.querySelector('#nsp-command-center').attachShadow({mode:'open'});
const panel=document.createElement('div');root.append(panel);
await studio.renderPanel(panel,{scope:new LifecycleScope(),url:location.href},{});
calls.settingsReads=0;calls.writes=0;calls.messages=[];window.fixture.panel=panel;
const source=JSON.stringify({detail:'<p><a href="java&#x09;script:alert(1)">Details</a><img src="/pixel"></p>'});
document.querySelector('td').textContent=source;
formatVisibleScriptNotesWithReport(document,location.href,location.href,'raw');
window.fixture.source=source;
},showCsv(){renderCsvTemplateModal(document,buildCsvTemplate([{id:'memo',label:'Memo',isSublist:false,sampleValue:'=1+1'}],{includeSampleData:true}));}};
window.fixture.start().then(()=>window.fixture.ready=true);`;
await build({configFile:false,logLevel:'warn',define:{__NSP_NETSUITE_BUILD_PROFILE__:JSON.stringify('production'),'process.env.NODE_ENV':JSON.stringify('production')},
  plugins:[{name:'security-fixture-boundaries',enforce:'pre',resolveId(id){
    if(id.endsWith('security-boundaries-fixture'))return '\0entry';
    if(id==='wxt/browser')return '\0browser';
    if(id.endsWith('/studio-portable'))return '\0unsupported-portable';
    if(id.endsWith('/ui-kit/workbench'))return '\0workbench';
  },load(id){if(id==='\0entry')return entry;if(id==='\0browser')return boundary;
    if(id==='\0workbench')return 'export const openWorkbench=()=>{throw new Error("Fixture does not launch the workbench");};';
    if(id==='\0unsupported-portable')return 'export const createPortableFsmHtml=()=>{throw new Error("Portable FSM is outside this fixture");};';
  }}],
  build:{outDir:join(directory,'bundle'),emptyOutDir:false,lib:{entry:'security-boundaries-fixture',formats:['iife'],name:'SecurityBoundaryFixture',fileName:()=> 'fixture.js'}}});
const bundle=readFileSync(join(directory,'bundle/fixture.js'),'utf8');
const browser=await chromium.launch({headless:true});
const report={sourceFingerprint:sourceFingerprint(process.cwd()),environment:'source-component-fixture',checks:[],limitations:['Synthetic storage and refusing runtime transport; no native/browser-tab operation or installed extension qualification.']};
try{
  const context=await browser.newContext({viewport:{width:1280,height:1000}});
  let externalRequests=0;
  await context.route('**/*',route=>{
    const url=route.request().url();
    if(url===pageUrl)return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html><head><meta charset="utf-8"><title>Security fixture</title><style>.nsp-fixture{font:14px Arial;padding:24px}.nsp-fixture table{margin-top:24px;width:100%}</style></head><body class="nsp-fixture"><span id="spn_cRR_d1">Example - Administrator</span><div id="nsp-command-center"></div><table><tr><td class="uir-list-row-cell"></td></tr></table><script src="/fixture.js"></script></body></html>'});
    if(url===`${origin}/fixture.js`)return route.fulfill({contentType:'text/javascript; charset=utf-8',body:bundle});
    externalRequests++;return route.abort();
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pageUrl);await page.waitForFunction(()=>window.fixture?.ready);
  await page.evaluate(()=>{for(const label of ['Refresh dashboard tabs','Recover login redirects','Export settings','Apply meeting mode']){
    const button=[...window.fixture.panel.querySelectorAll('button')].find(b=>b.textContent===label);
    button.click();button.dispatchEvent(new MouseEvent('click',{bubbles:true,composed:true}));
  }});
  assert.deepEqual(await page.evaluate(()=>window.fixture.calls),{messages:[],settingsReads:0,writes:0});
  report.checks.push('Synthetic click and dispatchEvent produce zero runtime/storage actions.');
  await page.getByRole('button',{name:'Refresh dashboard tabs',exact:true}).click();
  await page.waitForFunction(()=>window.fixture.calls.messages.length===1);
  await page.getByRole('button',{name:'Recover login redirects',exact:true}).click();
  await page.waitForFunction(()=>window.fixture.calls.messages.length===2);
  report.checks.push('Trusted browser clicks reach the refusing transport for both tab actions.');
  await page.getByRole('button',{name:'Export settings',exact:true}).click();
  await page.waitForFunction(()=>window.fixture.panel.querySelector('textarea').value.includes('Synthetic private preference'));
  assert.equal(await page.evaluate(()=>window.fixture.calls.settingsReads),1);
  report.checks.push('Trusted export reads synthetic private settings once.');
  assert.equal(await page.evaluate(()=>document.querySelector('[data-nsp-script-notes-raw] pre').textContent===window.fixture.source),true);
  assert.equal(await page.locator('[data-nsp-script-notes-raw] a, [data-nsp-script-notes-raw] img').count(),0);
  assert.equal(externalRequests,0);assert.deepEqual(errors,[]);
  report.checks.push('Raw note markup remains text with no resource load or executable element.');
  await page.screenshot({path:join(directory,'notes-session.png'),fullPage:true});
  await page.evaluate(()=>window.fixture.showCsv());
  await page.screenshot({path:join(directory,'csv-template.png'),fullPage:true});
  report.checks.push('Notes, Session Studio and CSV template screenshots captured for visual review.');
  report.result='pass';
}catch(error){report.result='fail';report.error=String(error);throw error;}
finally{writeFileSync(join(directory,'report.json'),JSON.stringify(report,null,2)+'\n');await browser.close();}
console.log(JSON.stringify({directory,...report}));

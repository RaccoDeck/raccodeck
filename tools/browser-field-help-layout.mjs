// Actual tabbed enhancer + same-origin iframe layout, not standalone mockup geometry.
// Disposable source-browser fixture. No authenticated page or native writes.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { sourceFingerprint, fingerprintPaths } from './qualification-fingerprint.mjs';

const engine = process.argv[2];
assert.ok(['chrome', 'firefox'].includes(engine), 'Use chrome|firefox');
const directory = resolve(process.argv[3]??'.local/qualification/field-help-tabbed-layout', engine);
mkdirSync(directory, {recursive:true});
const modulePath = value => JSON.stringify(resolve(value).replaceAll('\\', '/'));
const report = {engine, environment:'source-component-fixture', checks:[], geometries:[],
  sourceFingerprint:sourceFingerprint(process.cwd()),
  fixtureFingerprint:fingerprintPaths(process.cwd(), ['tools/browser-field-help-layout.mjs']),
  limitations:['Synthetic native modal/iframe markup, not an installed content script or authenticated account.',
    'URL qualification and native-control target adapters explicitly permit only this localhost fixture; production host security is not tested here.',
    'Page-context read transport reports unavailable; writes/audit/network forwarding are prohibited.',
    'Definition scenarios replay sanitized native shapes through two strict synthetic same-origin GET responses. They qualify client behavior only; authenticated permissions and account data remain outside this fixture.',
    'Real enhancer, layout guards, ResizeObserver, Shadow DOM and locale dictionaries run in each engine.',
    'Native-help fixtures remain below the existing 3,000-character page-shell heuristic. Longer captured help is currently rejected by that reader; this layout does not change or qualify it.',
    'Tab interactions are dispatched inside the owned fixture. Native keyboard routing, clipboard success and million-character values are not qualified.']};
const entry = `
import {attachAdvancedFieldHelpEnhancer,detachAdvancedFieldHelpEnhancer} from ${modulePath('src/modules/advanced-field-help-panel/module.entry.ts')};
import {LifecycleScope} from ${modulePath('src/core/lifecycle-scope.ts')};
import {initializeLocale,setLocalePreference} from ${modulePath('src/ui/i18n.ts')};
let scope;
window.fixtureErrors=[]; window.writeCalls=0;
window.fixtureRequests=[]; window.fixtureMode='';
window.addEventListener('error',e=>window.fixtureErrors.push(e.message));
window.addEventListener('unhandledrejection',e=>window.fixtureErrors.push(String(e.reason)));
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==='string'?input:input.url??String(input),location.href);
 const method=String(options.method??input.method??'GET').toUpperCase();
 const request={path:url.pathname+url.search,method,credentials:options.credentials,redirect:options.redirect};
 window.fixtureRequests.push(request);
 const refuse=message=>{window.fixtureErrors.push(message);throw new Error(message);};
 if(method!=='GET'){window.writeCalls++;return refuse('Fixture prohibits non-GET requests');}
 if(!['customrecord-definition','metadata-denied'].includes(window.fixtureMode))return refuse('No fixture network forwarding');
 if(url.origin!==location.origin||url.hash||url.username||url.password||options.credentials!=='same-origin'||options.redirect!=='error'){
  return refuse('Unexpected definition request boundary');
 }
 if(options.signal?.aborted)throw new DOMException('Fixture request aborted','AbortError');
 const expected=['/app/common/custom/custrecord.nl?id=205','/app/common/custom/custreccustfield.nl?id=91&rectype=205&xml=T'];
 if(request.path!==expected[window.fixtureRequests.length-1])return refuse('Unexpected definition request: '+request.path);
 if(window.fixtureRequests.length===1){
  const html='<table><tr><th>Field</th><th>ID</th><th>Type</th><th>List</th></tr>'
   +'<tr><td><a href="custreccustfield.nl?id=92&amp;rectype=205">Unrelated field</a></td><td>custrecord1570</td><td>List/Record</td><td>Other report</td></tr>'
   +'<tr><td><a href="custreccustfield.nl?id=91&amp;rectype=205&amp;e=T">Edit</a>'
   +'<a href="custreccustfield.nl?id=91&amp;rectype=205">Delivery classification</a></td><td>custrecord157</td><td>Multiple Select</td><td>CSR - Report</td></tr></table>';
  return new Response(html,{headers:{'content-type':'text/html; charset=utf-8'}});
 }
 if(window.fixtureMode==='metadata-denied')return new Response('Permission violation',{status:403,headers:{'content-type':'text/html; charset=utf-8'}});
 return new Response('<nsResponse><record id="91"><scriptid>custrecord157</scriptid><fieldtype>MULTISELECT</fieldtype>'
  +'<fldselectislist>F</fldselectislist><selectrecordtype>205</selectrecordtype><staticlistrecordtype>205</staticlistrecordtype>'
  +'<storevalue>T</storevalue></record></nsResponse>',
  {headers:{'content-type':'application/xml; charset=utf-8'}});
};
window.fixture={
 async start(mode='body-div') {
  detachAdvancedFieldHelpEnhancer(); await scope?.dispose(); scope=new LifecycleScope();
  document.querySelector('#popup')?.remove();
  document.querySelector('[data-fixture-value]')?.remove();
  const customRecord=['customrecord-definition','metadata-denied'].includes(mode);
  window.fixtureMode=mode;window.fixtureRequests=[];window.retainedDefinitionLink=undefined;
  window.fixtureFieldId=customRecord?'custrecord157':'memo';
  history.replaceState(null,'',customRecord?'/app/common/custom/custrecordentry.nl?rectype=205&id=42':'/app/accounting/transactions/salesord.nl?id=42');
  const fieldWrapper=document.querySelector('.uir-field-wrapper');fieldWrapper.removeAttribute('data-field-type');
  const fieldLabel=fieldWrapper.querySelector('span[id$="_fs_lbl"]');fieldLabel.id=window.fixtureFieldId+'_fs_lbl';
  fieldLabel.textContent=customRecord?'Delivery category':'Memo';
  const fieldValue=fieldWrapper.querySelector('span[id$="_val"]');fieldValue.id=window.fixtureFieldId+'_val';
  fieldWrapper.dataset.fieldName=window.fixtureFieldId;
  delete fieldValue.dataset.nspsType;
  document.querySelector('#help').setAttribute('data-field-help',window.fixtureFieldId);
  window.fixtureValue=mode==='long-value'?'Synthetic multiline note.\\n'.repeat(500).slice(0,12000)
    :mode==='short-lines'?'First line\\nSecond line\\nThird line':'Synthetic note';
  if(customRecord){
    fieldValue.dataset.nspsType='field_input';
    fieldValue.innerHTML='<span data-fieldtype="multiselect" data-mode="view">'
      +'<a href="/app/common/custom/custrecordentry.nl?rectype=205&amp;id=901">France Income Statement</a></span>';
  }else fieldValue.textContent=window.fixtureValue;
  if(mode==='long-value'||mode==='short-lines'){
    const input=document.createElement('textarea');input.name='memo';input.hidden=true;input.dataset.fixtureValue='1';
    input.value=window.fixtureValue;document.querySelector('.uir-field-wrapper').append(input);
  }
  if(mode==='options'){
    const select=document.createElement('select');select.name='memo';select.hidden=true;select.dataset.fixtureValue='1';
    for(let index=1;index<=40;index++){const option=document.createElement('option');option.value=String(index);option.textContent='Synthetic choice '+index;select.append(option);}
    const wrapper=document.querySelector('.uir-field-wrapper');wrapper.dataset.fieldType='select';wrapper.append(select);
  }
  await initializeLocale(); await setLocalePreference('en');
  const modal=document.createElement('div'); modal.id='popup'; modal.setAttribute('role','dialog');modal.dataset.widget='Modal';
  modal.setAttribute('style','position:fixed;left:24px;top:24px;width:420px;height:235px;background:white;');
  window.originalPopupStyle=modal.getAttribute('style');
  modal.innerHTML='<div class="native-shell"><div data-widget="WindowTitleBar" style="height:36px;box-sizing:border-box;padding:8px;background:#315f70;color:white;">Field Help</div><div data-widget="WindowBody" style="margin:20px;padding:20px;height:28px;"></div></div>';
  const frame=document.createElement('iframe');frame.id='fieldhelp_frame';frame.title='Native Field Help fixture';
  const body=modal.querySelector('[data-widget="WindowBody"]');
  if(mode==='no-frame') {body.textContent='Native help fixture. Field ID: memo. '+ 'Help paragraph. '.repeat(120);}
  else {frame.addEventListener('load',()=>document.querySelector('#help').click());frame.src='/fieldhelp.nl?f='+window.fixtureFieldId+'&fl='+encodeURIComponent(fieldLabel.textContent)+'&mode='+mode;body.append(frame);}
  document.body.append(modal);
  attachAdvancedFieldHelpEnhancer({url:location.href,scope});
  // Native event metadata is read, but no inline handler is executed.
  if(mode==='no-frame') document.querySelector('#help').dispatchEvent(new MouseEvent('click',{bubbles:true}));
 },
 language:value=>setLocalePreference(value),
 resize(width,height) {const modal=document.querySelector('#popup');modal.style.setProperty('width',width+'px','important');modal.style.setProperty('height',height+'px','important');},
 async stop(){detachAdvancedFieldHelpEnhancer();await scope?.dispose();},
 root(){const popup=document.querySelector('#popup');const doc=popup?.querySelector('iframe')?.contentDocument??document;
  return doc.querySelector('[data-nsp-advanced-field-help-native-block="1"]')?.shadowRoot;},
 relations(){const root=this.root();if(!root)return null;
  const status=root.querySelector('.nsp-afh__relation-loader');
  const link=root.querySelector('[data-testid="advanced-field-help-customization-link"]');
  const load=root.querySelector('[data-testid="advanced-field-help-customization-load"]');
  const box=node=>{if(!node)return null;const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};
  return {url:location.href,fieldId:window.fixtureFieldId,requests:window.fixtureRequests,writes:window.writeCalls,
   definitionStatus:status?.dataset.definitionStatus,metadataStatus:status?.dataset.metadataStatus,sourceStatus:status?.dataset.sourceStatus,
   storageStatus:status?.dataset.storageStatus,selectedValuesStatus:status?.dataset.selectedValuesStatus,
   statusText:status?.textContent,loadAvailable:Boolean(load&&!load.hidden),loadDisabled:load?.disabled,
   definition:link?{href:link.href,label:link.textContent,title:link.title,box:box(link)}:null,
   links:[...root.querySelectorAll('.nsp-afh__relation-link')].map(node=>({href:node.href,label:node.textContent})),
   sameLink:Boolean(link&&link===window.retainedDefinitionLink),focused:Boolean(link&&root.activeElement===link),
   body:box(root.querySelector('.nsp-afh__body'))};},
 tab(id){const tab=this.root()?.querySelector('[data-testid="advanced-field-help-tab-'+id+'"]');
  if(!tab || tab.hidden)throw new Error('Missing available tab: '+id);tab.click();},
 ui(){const root=this.root();if(!root)return null;
  const box=node=>{if(!node)return null;const r=node.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height};};
  const visible=node=>Boolean(node && !node.closest('[hidden]') && node.getClientRects().length);
  const body=root.querySelector('.nsp-afh__body'),technical=root.querySelector('.nsp-afh__field-list');
  const help=root.querySelector('.nsp-afh__help-dock'),banner=root.querySelector('.nsp-afh__banner');
  const valueRow=root.querySelector('.nsp-afh__current-value .nsp-afh__field-row');
  const nativeAction=root.querySelector('.nsp-afh__native-action');
  const nativeActionShell=nativeAction?.closest('.nsp-afh__native-action-shell');
  return {banner:box(banner),help:box(help),body:box(body),scrollTop:body.scrollTop,scrollHeight:body.scrollHeight,
   clientHeight:body.clientHeight,clientWidth:body.clientWidth,scrollWidth:body.scrollWidth,
   bannerText:banner.textContent,preview:root.querySelector('.nsp-afh__help-preview')?.textContent,
   helpText:root.querySelector('.nsp-afh__native-help')?.textContent,
   valueAlignment:valueRow?getComputedStyle(valueRow).alignItems:null,
   nativeAction:nativeAction?{label:nativeAction.textContent||nativeAction.value,icon:Boolean(nativeActionShell?.querySelector('svg')),
    docked:Boolean(nativeActionShell?.parentElement?.classList.contains('nsp-afh__actions')),
    border:getComputedStyle(nativeAction).borderTopWidth}:null,
   fullValue:root.querySelector('.nsp-afh__full-value')?.textContent??'',
   tabs:[...root.querySelectorAll('[role="tab"]')].filter(visible).map(tab=>({id:tab.dataset.testid,
    name:tab.getAttribute('aria-label')||tab.textContent.trim(),selected:tab.getAttribute('aria-selected'),tabIndex:tab.tabIndex})),
   panels:[...root.querySelectorAll('[role="tabpanel"]')].filter(visible).map(panel=>panel.dataset.testid),
   active:root.activeElement?.getAttribute('data-testid'),
   technical:{visible:visible(technical),inDisclosure:Boolean(technical?.closest('details')),box:box(technical)},
   verticalScrollers:[...root.querySelectorAll('*')].filter(node=>visible(node)&&node.scrollHeight>node.clientHeight+1&&/auto|scroll/.test(getComputedStyle(node).overflowY)).map(node=>node.className)};},
 state(){const popup=document.querySelector('#popup');const frame=popup?.querySelector('iframe');
  const doc=frame?.contentDocument??document; const host=doc.querySelector('[data-nsp-advanced-field-help-native-block="1"]');
  const rect=element=>{const r=element.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
  if(!host?.shadowRoot) return null;
  const target=host.parentElement;const content=host.shadowRoot.querySelector('.nsp-afh');const scroller=host.shadowRoot.querySelector('.nsp-afh__body');
  return {popup:rect(popup),frame:frame?rect(frame):null,target:rect(target),host:rect(host),content:rect(content),
   scrollHeight:scroller.scrollHeight,clientHeight:scroller.clientHeight,lang:host.lang,
   targetResize:getComputedStyle(target).resize,outerResize:getComputedStyle(popup).resize,
   viewport:{width:innerWidth,height:innerHeight}};}
};`;
await build({configFile:false,logLevel:'warn',define:{__NSP_NETSUITE_BUILD_PROFILE__:JSON.stringify('production')},
  plugins:[{name:'layout-fixture-boundaries',enforce:'pre',resolveId(id,importer){
    if(id.endsWith('field-help-layout-fixture'))return '\0entry';
    if(id==='wxt/browser')return '\0browser';
    if(id.endsWith('/ui-kit/workbench'))return '\0workbench';
    if(id.endsWith('/ui-language-preference'))return '\0locale';
    if(id.endsWith('/page-bridge/page-bridge'))return '\0read';
    if(id.endsWith('/page-bridge/page-write-runner'))return '\0write';
    if(id.endsWith('/storage/write-power-mode'))return '\0audit';
    if(id.endsWith('/netsuite/hosts') || (id==='./hosts' && ['custom-field-links.ts','custom-field-metadata.ts','feature-content-target.ts']
      .some(file=>importer?.replaceAll('\\','/').endsWith('/src/core/netsuite/'+file))))return '\0hosts';
    if(id.endsWith('/native-control-page'))return '\0target';
  },load(id){
    if(id==='\0entry')return entry;
    if(id==='\0browser')return `export const browser={i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}};`;
    if(id==='\0workbench')return 'export const openWorkbench=()=>{};';
    if(id==='\0locale')return `export const readUiLanguagePreference=async()=>({preference:'auto'});export const setUiLanguagePreference=async()=>{};export const subscribeToUiLanguagePreference=()=>()=>{};`;
    if(id==='\0read')return `export const runPageBridgeCommand=async()=>({ok:false,error:'Unavailable fixture transport'});export const runReadOnlySuiteQl=async()=>({ok:false,error:'Unavailable fixture SuiteQL transport'});`;
    if(id==='\0write')return `export const runRecordWriteOperation=async()=>{window.writeCalls++;throw new Error('Fixture prohibits writes');};`;
    if(id==='\0audit')return `export const beginHighRiskAction=async()=>{throw new Error('Fixture prohibits writes');};export const completeHighRiskAction=async()=>{};`;
    if(id==='\0hosts')return `export * from ${modulePath('src/core/netsuite/hosts.ts')};
      export function resolveSameOriginNetSuiteHttpsUrl(value,base=location.href){try{const url=new URL(value,base);return url.origin===location.origin&&url.hostname==='127.0.0.1'?url:undefined;}catch{return undefined;}}`;
    if(id==='\0target')return `export const watchNativeControlPage=(context,owner,refresh)=>{refresh({document,url:context.url});return ()=>{};};`;
  }}],build:{outDir:join(directory,'bundle'),emptyOutDir:false,
    lib:{entry:'field-help-layout-fixture',formats:['iife'],name:'FieldHelpLayout',fileName:()=> 'fixture.js'}}});
const bundle=readFileSync(join(directory,'bundle/fixture.js'));
const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.writeHead(200,{'content-type':'text/javascript'});res.end(bundle);return;}
  res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  if(req.url.startsWith('/fieldhelp.nl')){
    const params=new URL(req.url,'http://localhost').searchParams;
    const mode=params.get('mode'),fieldId=params.get('f')==='custrecord157'?'custrecord157':'memo';
    const text='Native help fixture. Field ID: '+fieldId+'. '+(fieldId==='custrecord157'?'Delivery category native guidance. ':'')
      +(mode==='short'?'Brief description.':'Help paragraph. '.repeat(120));
    res.end(`<!doctype html><html><head><title>Native field help fixture</title></head><body style="margin:8px"><div id="body_div"><button type="button">Customise</button>${text}</div>${mode==='body' ? '<p>Additional native sibling help that must remain included and be restored on disable.</p>':''}</body></html>`);return;
  }
  res.end(`<!doctype html><html><head><title>Local Field Help geometry</title><style>.nsp-fixture{font:14px Arial;background:#e5e4e2;margin:24px}.nsp-fixture .native-shell{height:80px;overflow:hidden}</style></head><body class="nsp-fixture">
    <div class="uir-field-wrapper"><span id="memo_fs_lbl">Memo</span><span id="memo_val">Synthetic note</span><a id="help" data-flh-available="true" data-field-help="memo">Field Help</a></div>
    <div id="unrelated" role="dialog" style="width:120px;height:50px;position:absolute;right:24px;bottom:24px;">Unrelated dialog</div>
    <script src="/fixture.js"></script></body></html>`);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
let evaluate, screenshot, viewport, close;
const waitFor=async fn=>{const end=Date.now()+12000;while(Date.now()<end){if(await evaluate(fn))return;await new Promise(done=>setTimeout(done,40));}throw new Error('Layout did not settle');};
const check=async(name,action)=>{await action();assert.deepEqual(await evaluate(()=>window.fixtureErrors),[]);report.checks.push(name);console.log(`PASS ${engine}: ${name}`);};
const fitted=state=>{
  assert.ok(state,'Enhancer mounted');
  const available=state.frame??{width:state.popup.width,height:state.popup.height-36};
  assert.ok(Math.abs(state.host.width-available.width)<2,JSON.stringify(state));
  assert.ok(Math.abs(state.host.height-available.height)<2,JSON.stringify(state));
  const origin=state.frame?{x:0,y:0}:{x:state.popup.x,y:state.popup.y+36};
  assert.ok(Math.abs(state.host.x-origin.x)<2 && Math.abs(state.host.y-origin.y)<2,JSON.stringify(state));
  assert.ok(Math.abs(state.content.width-state.host.width)<2);
  assert.ok(Math.abs(state.content.height-state.host.height)<2);
  assert.equal(state.targetResize,'none');assert.equal(state.outerResize,'both');
  assert.ok(state.popup.right<=state.viewport.width && state.popup.bottom<=state.viewport.height,JSON.stringify(state));
};
const tabbed=(ui,minContentHeight=80)=>{
  assert.ok(ui?.banner && ui.help && ui.body,'Combined identity/value and native help are mounted');
  assert.ok(ui.banner.bottom<=ui.help.top+1,'Native help follows identity/value');
  assert.ok(ui.help.bottom<=ui.body.top+1,'Native preview is outside the content scroller');
  assert.ok(ui.preview?.includes('Native help fixture'),'Captured native help remains visible');
  assert.doesNotMatch(ui.preview,/customi[sz]e/i,'The native action is not duplicated in the help preview');
  assert.doesNotMatch(ui.helpText,/customi[sz]e/i,'The native action is not duplicated in full help');
  assert.equal(ui.valueAlignment,'baseline','The Value label and value share one baseline');
  assert.deepEqual(ui.nativeAction,{label:'Customise',icon:true,docked:true,border:'0px'},'Customize is one quiet Redwood action with an SVG icon');
  assert.equal(ui.tabs.filter(tab=>tab.selected==='true').length,1);
  assert.equal(ui.tabs.filter(tab=>tab.tabIndex===0).length,1);
  assert.equal(ui.panels.length,1,'Only the active tab panel is visible');
  assert.ok(ui.clientHeight>minContentHeight,'Content has useful reading space: '+ui.clientHeight+'px');
  assert.ok(ui.scrollWidth<=ui.clientWidth+1,'No horizontal overflow in the main tab scroller');
};
const assertSelected=(ui,id)=>{
  assert.equal(ui.tabs.find(tab=>tab.selected==='true')?.id,'advanced-field-help-tab-'+id);
  assert.deepEqual(ui.panels,['advanced-field-help-panel-'+id]);
};
try{
  const url=`http://127.0.0.1:${server.address().port}/app/accounting/transactions/salesord.nl?id=42`;
  if(engine==='chrome'){
    const browser=await chromium.launch({channel:'chromium',headless:true});close=()=>browser.close();
    const page=await browser.newPage({viewport:{width:1100,height:900}});report.version=browser.version();
    evaluate=(fn,arg)=>page.evaluate(fn,arg);screenshot=name=>page.screenshot({path:join(directory,name)});
    viewport=(width,height)=>page.setViewportSize({width,height});await page.goto(url);
  }else{
    const driver=await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().addArguments('-headless')).build();close=()=>driver.quit();
    report.version=String((await driver.getCapabilities()).get('browserVersion'));
    evaluate=(fn,arg)=>driver.executeScript(fn,arg);screenshot=async name=>writeFileSync(join(directory,name),await driver.takeScreenshot(),'base64');
    viewport=(width,height)=>driver.manage().window().setRect({width,height:height+130});await viewport(1100,900);await driver.get(url);
  }
  await waitFor(()=>Boolean(window.fixture));
  for(const mode of ['body-div','body','short']){
    await check(`${mode}: actual modal/iframe enhancer fills content and restores native nodes`,async()=>{
      await evaluate(mode=>window.fixture.start(mode),mode);
      await waitFor(()=>Boolean(window.fixture.state()));
      // Geometry, not stylesheet presence, is the regression contract.
      await new Promise(done=>setTimeout(done,180));
      const initial=await evaluate(()=>window.fixture.state());fitted(initial);
      assert.ok(Math.abs(initial.popup.height-680)<2,'Desktop native popup starts at preferred 680px');
      const initialUi=await evaluate(()=>window.fixture.ui());tabbed(initialUi);assertSelected(initialUi,'overview');
      assert.ok(initialUi.technical.visible && !initialUi.technical.inDisclosure,'Technical details are directly visible, without a disclosure');
      assert.ok(initialUi.technical.box.top<initialUi.body.bottom,'Technical details start within initial Overview viewport');
      assert.equal(initialUi.tabs.find(tab=>tab.id.endsWith('-value')),undefined,'Short values need no dedicated reader');
      const englishNames=Object.fromEntries(initialUi.tabs.map(tab=>[tab.id,tab.name]));
      report.geometries.push({mode,phase:'initial',...initial});
      await screenshot(`${mode}-initial.png`);
      for(const size of [[900,740],[660,550]]){
        await evaluate(size=>window.fixture.resize(...size),size);
        await waitFor(()=>{const s=window.fixture.state();return s && Math.abs(s.host.height-s.frame.height)<2 && Math.abs(s.frame.bottom-s.popup.bottom)<2;});
        const resized=await evaluate(()=>window.fixture.state());fitted(resized);
        report.geometries.push({mode,phase:'resized',...resized});
      }
      await evaluate(()=>window.fixture.language('fr'));
      assert.equal((await evaluate(()=>window.fixture.state())).lang,'fr');
      const frenchUi=await evaluate(()=>window.fixture.ui());tabbed(frenchUi);assertSelected(frenchUi,'overview');
      for(const tabId of ['overview','help']){
        const id='advanced-field-help-tab-'+tabId, translated=frenchUi.tabs.find(tab=>tab.id===id);
        assert.ok(translated?.name && translated.name!==englishNames[id],tabId+' has an updated French accessible name');
      }
      assert.ok(frenchUi.technical.visible && !frenchUi.technical.inDisclosure);
      fitted(await evaluate(()=>window.fixture.state()));await screenshot(`${mode}-fr-resized.png`);
      await evaluate(()=>window.fixture.stop());
      assert.deepEqual(await evaluate(()=>{
        const popup=document.querySelector('#popup'),doc=popup.querySelector('iframe').contentDocument;
        return {restored:popup.getAttribute('style')===window.originalPopupStyle,
          blocks:doc.querySelectorAll('[data-nsp-advanced-field-help-native-block]').length,
          markers:doc.querySelectorAll('[data-nsp-advanced-field-help-native-container]').length,
          bridges:doc.querySelectorAll('[data-nsp-native-bridge="advanced-field-help-native-container"]').length,
          content:doc.body.textContent.includes('Native help fixture'),margin:doc.body.style.margin,writes:window.writeCalls,
          sibling:document.querySelector('#unrelated').style.width};
      }),{restored:true,blocks:0,markers:0,bridges:0,content:true,margin:'8px',writes:0,sibling:'120px'});
    });
  }
  await check('Native WindowBody without iframe fills the modal and restores original chrome',async()=>{
    await evaluate(()=>window.fixture.start('no-frame'));await waitFor(()=>Boolean(window.fixture.state()));
    await new Promise(done=>setTimeout(done,180));
    const state=await evaluate(()=>window.fixture.state());assert.equal(state.frame,null);fitted(state);
    report.geometries.push({mode:'no-frame',phase:'initial',...state});await screenshot('no-frame.png');
    await evaluate(()=>window.fixture.resize(660,550));
    await waitFor(()=>{const s=window.fixture.state();return s && Math.abs(s.host.height-s.popup.height+36)<2;});
    fitted(await evaluate(()=>window.fixture.state()));
    await evaluate(()=>window.fixture.stop());
    assert.deepEqual(await evaluate(()=>{const popup=document.querySelector('#popup'),body=popup.querySelector('[data-widget="WindowBody"]');
      return {restored:popup.getAttribute('style')===window.originalPopupStyle,content:body.textContent.includes('Native help fixture'),
        margin:body.style.margin,padding:body.style.padding,height:body.style.height,blocks:popup.querySelectorAll('[data-nsp-advanced-field-help-native-block]').length};
    }),{restored:true,content:true,margin:'20px',padding:'20px',height:'28px',blocks:0});
  });
  await check('Laptop viewport keeps resized content fitted and scrolling inside the popup',async()=>{
    await viewport(1000,640);await evaluate(()=>window.fixture.start());await waitFor(()=>Boolean(window.fixture.state()));
    await new Promise(done=>setTimeout(done,180));const state=await evaluate(()=>window.fixture.state());fitted(state);
    assert.ok(state.popup.height<680,'Constrained viewport caps preferred height');
    const overview=await evaluate(()=>window.fixture.ui());tabbed(overview);assertSelected(overview,'overview');
    report.geometries.push({mode:'body-div',phase:'laptop',...state});await screenshot('laptop.png');
    await evaluate(()=>window.fixture.root().querySelector('[data-testid="advanced-field-help-read-help"]').click());
    const help=await evaluate(()=>window.fixture.ui());tabbed(help);assertSelected(help,'help');
    assert.equal(help.active,'advanced-field-help-panel-help','Read full help moves focus to the reader without scrolling');
    assert.ok(help.helpText.length>help.preview.length,'Full native help is retained beyond the pinned preview');
    assert.ok(help.scrollHeight>help.clientHeight,'Explicit Help tab provides the long-help scrolling scenario');
    const scroll=await evaluate(()=>{
      const frame=document.querySelector('#popup iframe'),doc=frame.contentDocument;
      const host=doc.querySelector('[data-nsp-advanced-field-help-native-block="1"]');
      const body=host.shadowRoot.querySelector('.nsp-afh__body');body.scrollTop=body.scrollHeight;
      return {position:body.scrollTop,outer:window.scrollY,frame:frame.contentWindow.scrollY};
    });
    assert.ok(scroll.position>0);assert.equal(scroll.outer,0);assert.equal(scroll.frame,0);
    const scrolled=await evaluate(()=>window.fixture.ui());tabbed(scrolled);
    assert.deepEqual(scrolled.banner,help.banner,'Field identity/value stays pinned while help scrolls');
    assert.deepEqual(scrolled.help,help.help,'Native preview stays pinned while help scrolls');
    assert.deepEqual(scrolled.verticalScrollers,['nsp-afh__body'],'Only the shared tab body scrolls vertically');
    await screenshot('laptop-scrolled.png');
    await evaluate(()=>window.fixture.tab('overview'));
    assertSelected(await evaluate(()=>window.fixture.ui()),'overview');
    await evaluate(()=>window.fixture.tab('help'));
    assert.ok(Math.abs((await evaluate(()=>window.fixture.ui())).scrollTop-scroll.position)<2,'Help tab restores its scroll offset');
    await evaluate(()=>window.fixture.language('fr'));
    const french=await evaluate(()=>window.fixture.ui());tabbed(french);assertSelected(french,'help');
    assert.ok(Math.abs(french.scrollTop-scroll.position)<2,'Locale change preserves active reader offset');
    assert.equal(french.helpText,help.helpText,'Locale changes labels, never native help');
    await screenshot('laptop-help-fr.png');
    await evaluate(()=>{
      const root=window.fixture.root(),tab=root.querySelector('[data-testid="advanced-field-help-tab-help"]');
      tab.focus({preventScroll:true});
      tab.dispatchEvent(new tab.ownerDocument.defaultView.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
    });
    const keyboard=await evaluate(()=>window.fixture.ui());assertSelected(keyboard,'overview');
    assert.equal(keyboard.active,'advanced-field-help-tab-overview','Arrow navigation updates roving focus');
    await evaluate(()=>window.fixture.stop());
  });
  await check('Long current value uses a bounded preview and a complete lazy reading tab',async()=>{
    await viewport(1100,900);await evaluate(()=>window.fixture.start('long-value'));await waitFor(()=>Boolean(window.fixture.state()));
    await new Promise(done=>setTimeout(done,180));
    const initial=await evaluate(()=>window.fixture.ui());tabbed(initial);assertSelected(initial,'overview');
    const value=await evaluate(()=>window.fixtureValue);
    assert.equal(value.length,12000);
    assert.ok(initial.tabs.some(tab=>tab.id==='advanced-field-help-tab-value'),'Long value exposes an explicit reader');
    assert.ok(initial.bannerText.length<1000 && !initial.bannerText.includes(value),'Header contains an excerpt, not the full value');
    assert.equal(initial.fullValue,'','Large reader node is not populated before explicit opening');
    await evaluate(()=>window.fixture.root().querySelector('[data-testid="advanced-field-help-read-value"]').click());
    const reader=await evaluate(()=>window.fixture.ui());tabbed(reader);assertSelected(reader,'value');
    assert.equal(reader.active,'advanced-field-help-panel-value');
    assert.equal(reader.fullValue,value,'Complete available value including line breaks survives the preview');
    assert.ok(reader.scrollHeight>reader.clientHeight);
    await evaluate(()=>{const root=window.fixture.root();window.retainedValueNode=root.querySelector('.nsp-afh__full-value');root.querySelector('.nsp-afh__body').scrollTop=500;});
    const offset=(await evaluate(()=>window.fixture.ui())).scrollTop;
    assert.ok(offset>0);
    await evaluate(()=>window.fixture.tab('help'));await evaluate(()=>window.fixture.tab('value'));
    assert.ok(Math.abs((await evaluate(()=>window.fixture.ui())).scrollTop-offset)<2,'Value reader keeps its own offset');
    await evaluate(()=>window.fixture.language('fr'));
    const french=await evaluate(()=>window.fixture.ui());assertSelected(french,'value');
    assert.equal(french.fullValue,value);
    assert.ok(Math.abs(french.scrollTop-offset)<2);
    assert.equal(await evaluate(()=>window.retainedValueNode===window.fixture.root().querySelector('.nsp-afh__full-value')),true,'Tab/locale changes preserve the real reading node');
    await screenshot('long-value-fr.png');
    await evaluate(()=>window.fixture.stop());
  });
  await check('Options share the main scroller and retain their filter across tabs and translation',async()=>{
    await viewport(1000,640);await evaluate(()=>window.fixture.start('options'));await waitFor(()=>Boolean(window.fixture.state()));
    await new Promise(done=>setTimeout(done,180));await evaluate(()=>window.fixture.tab('options'));
    const initial=await evaluate(()=>window.fixture.ui());tabbed(initial);assertSelected(initial,'options');
    assert.ok(initial.scrollHeight>initial.clientHeight,'Long option list scrolls in the tab body');
    assert.deepEqual(initial.verticalScrollers,['nsp-afh__body'],'Options do not introduce a second vertical scroller');
    await evaluate(()=>{
      const root=window.fixture.root();window.retainedOptionsFilter=root.querySelector('.nsp-afh__options-search');
      window.retainedOptionsFilter.value='choice 3';
      window.retainedOptionsFilter.dispatchEvent(new window.retainedOptionsFilter.ownerDocument.defaultView.Event('input',{bubbles:true}));
    });
    const filtered=await evaluate(()=>window.fixture.root().querySelectorAll('.nsp-afh__options tbody tr').length);
    assert.equal(filtered,11,'Filter shows synthetic options 3 and 30–39');
    await evaluate(()=>window.fixture.tab('help'));await evaluate(()=>window.fixture.tab('options'));
    await evaluate(()=>window.fixture.language('fr'));
    assertSelected(await evaluate(()=>window.fixture.ui()),'options');
    assert.deepEqual(await evaluate(()=>{
      const filter=window.fixture.root().querySelector('.nsp-afh__options-search');
      return {same:filter===window.retainedOptionsFilter,value:filter.value,rows:window.fixture.root().querySelectorAll('.nsp-afh__options tbody tr').length,writes:window.writeCalls};
    }),{same:true,value:'choice 3',rows:11,writes:0});
    await screenshot('options-filter-fr.png');
    await evaluate(()=>window.fixture.stop());
  });
  await check('Very small viewport keeps help reachable and opens visually clipped short values',async()=>{
    await viewport(400,400);await evaluate(()=>window.fixture.start('short-lines'));await waitFor(()=>Boolean(window.fixture.state()));
    await new Promise(done=>setTimeout(done,180));
    const state=await evaluate(()=>window.fixture.state());
    report.geometries.push({mode:'short-lines',phase:'400x400-requested',...state});fitted(state);
    const initial=await evaluate(()=>window.fixture.ui());tabbed(initial,40);assertSelected(initial,'overview');
    assert.ok(state.popup.height<680,'Preferred height shrinks for the actual viewport');
    await evaluate(()=>window.fixture.root().querySelector('[data-testid="advanced-field-help-read-help"]').click());
    const reader=await evaluate(()=>window.fixture.ui());tabbed(reader,40);assertSelected(reader,'help');
    assert.ok(reader.scrollHeight>reader.clientHeight);
    assert.equal(reader.active,'advanced-field-help-panel-help');
    await screenshot('small-viewport-help.png');
    await evaluate(()=>window.fixture.tab('overview'));
    const value=await evaluate(()=>window.fixtureValue);
    assert.ok(value.length<140 && value.split('\n').length===3,'Fixture bypasses length and >3-lines triggers');
    const clipped=await evaluate(()=>{
      const root=window.fixture.root(),preview=root.querySelector('.nsp-afh__current-value .is-code');
      const read=root.querySelector('[data-testid="advanced-field-help-read-value"]');
      return {clipped:preview.scrollHeight>preview.clientHeight+1,readable:!read.hidden&&!read.disabled&&Boolean(read.getClientRects().length)};
    });
    assert.equal(clipped.clipped,true,'Compact frame genuinely clips the third value line');
    assert.equal(clipped.readable,true,'Rendered clipping alone exposes the complete-value reader');
    await evaluate(()=>window.fixture.root().querySelector('[data-testid="advanced-field-help-read-value"]').click());
    const valueReader=await evaluate(()=>window.fixture.ui());assertSelected(valueReader,'value');
    assert.equal(valueReader.fullValue,value);
    const lastLine=await evaluate(()=>{
      const root=window.fixture.root(),body=root.querySelector('.nsp-afh__body');
      body.scrollTop=body.scrollHeight;
      const value=root.querySelector('.nsp-afh__full-value').firstChild,range=value.ownerDocument.createRange();
      range.setStart(value,value.textContent.lastIndexOf('Third line'));range.setEnd(value,value.textContent.length);
      const textRect=range.getBoundingClientRect(),bodyRect=body.getBoundingClientRect();
      return {top:textRect.top,bottom:textRect.bottom,bodyTop:bodyRect.top,bodyBottom:bodyRect.bottom};
    });
    assert.ok(lastLine.top>=lastLine.bodyTop-1 && lastLine.bottom<=lastLine.bodyBottom+1,'Full-value final line is reachable inside the scroller');
    await screenshot('small-viewport-full-value.png');
    await evaluate(()=>window.fixture.stop());
  });
  for(const mode of ['customrecord-definition','metadata-denied']){
    await check(mode==='customrecord-definition'
      ? 'Custom-record Fields discovery resolves the evidenced source, Store Value and selected destination'
      : 'Denied metadata preserves the verified custom-record definition and explains unavailable details',async()=>{
      await viewport(1100,900);await evaluate(mode=>window.fixture.start(mode),mode);
      await waitFor(()=>Boolean(window.fixture.state()));
      await new Promise(done=>setTimeout(done,180));
      const initial=await evaluate(()=>window.fixture.state());fitted(initial);
      const initialUi=await evaluate(()=>window.fixture.ui());tabbed(initialUi);assertSelected(initialUi,'overview');
      assert.ok(initialUi.bannerText.includes('custrecord157'),'The actual enhancer captures the custom-record field identity');
      assert.ok(initialUi.preview.includes('Delivery category native guidance.'),'The captured native iframe help corresponds to the current field');
      const origin=new URL(url).origin;
      const definitionUrl=origin+'/app/common/custom/custreccustfield.nl?id=91&rectype=205';
      const typeUrl=origin+'/app/common/custom/custrecord.nl?id=205';
      await waitFor(()=>{const relation=window.fixture.relations();return relation&&!relation.loadDisabled&&relation.metadataStatus!=='not-read';});
      const expectedRequests=[
        '/app/common/custom/custrecord.nl?id=205',
        '/app/common/custom/custreccustfield.nl?id=91&rectype=205&xml=T',
      ].map(path=>({path,method:'GET',credentials:'same-origin',redirect:'error'}));
      const loaded=await evaluate(()=>window.fixture.relations());
      assert.equal(new URL(loaded.url).pathname+new URL(loaded.url).search,'/app/common/custom/custrecordentry.nl?rectype=205&id=42');
      assert.equal(loaded.fieldId,'custrecord157');
      assert.equal(loaded.loadAvailable,true);assert.equal(loaded.loadDisabled,false);
      assert.deepEqual(loaded.requests,expectedRequests,'Opening one inspector automatically issues only the type-page and exact definition-metadata GETs');
      assert.equal(loaded.definitionStatus,'resolved');
      assert.equal(loaded.metadataStatus,mode==='metadata-denied'?'unavailable':'recognized');
      assert.equal(loaded.sourceStatus,mode==='metadata-denied'?'not-read':'resolved');
      assert.equal(loaded.storageStatus,mode==='metadata-denied'?'not-read':'resolved');
      assert.equal(loaded.selectedValuesStatus,'resolved');
      assert.equal(loaded.definition?.href,definitionUrl,'The row internal ID is 91, not the script-ID suffix 157');
      assert.equal(loaded.definition?.label,'Delivery classification','The native name wins over the preceding Edit action');
      const selectedUrl=origin+'/app/common/custom/custrecordentry.nl?rectype=205&id=901';
      assert.ok(loaded.links.some(link=>link.href===definitionUrl));
      assert.ok(loaded.links.some(link=>link.href===typeUrl));
      assert.ok(loaded.links.some(link=>link.href===selectedUrl),'The exact native selected-value anchor is preserved');
      assert.equal(loaded.writes,0);
      if(mode==='metadata-denied')assert.match(loaded.statusText,/metadata could not be read/);
      else assert.equal(loaded.statusText,'');
      await evaluate(()=>{
        const root=window.fixture.root(),body=root.querySelector('.nsp-afh__body');
        const link=root.querySelector('[data-testid="advanced-field-help-customization-link"]');
        window.retainedDefinitionLink=link;
        body.scrollTop+=link.getBoundingClientRect().top-body.getBoundingClientRect().top-20;
        link.focus({preventScroll:true});
      });
      const focused=await evaluate(()=>window.fixture.relations());
      assert.equal(focused.sameLink,true);assert.equal(focused.focused,true);
      assert.ok(focused.definition.box.top>=focused.body.top-1&&focused.definition.box.bottom<=focused.body.bottom+1,'Definition link remains reachable inside the popup scroller');
      fitted(await evaluate(()=>window.fixture.state()));
      report.geometries.push({mode,phase:'definition-en',...await evaluate(()=>window.fixture.state())});
      await screenshot(mode+'-en.png');
      await evaluate(()=>window.fixture.language('fr'));
      const translated=await evaluate(()=>window.fixture.relations());
      assert.equal((await evaluate(()=>window.fixture.state())).lang,'fr');
      assert.equal(translated.sameLink,true,'Translation retains the exact anchor node');
      assert.equal(translated.focused,true,'Translation preserves focus on the native definition link');
      assert.equal(translated.definition.label,'Delivery classification','Native definition names are not translated');
      assert.equal(translated.definition.href,definitionUrl);
      assert.notEqual(translated.definition.title,loaded.definition.title,'The accessible action title is translated');
      if(mode==='metadata-denied')assert.notEqual(translated.statusText,loaded.statusText,'The outcome explanation is translated');
      else assert.equal(translated.statusText,'');
      assert.equal(translated.definitionStatus,loaded.definitionStatus);
      assert.equal(translated.metadataStatus,loaded.metadataStatus);
      assert.equal(translated.sourceStatus,loaded.sourceStatus);
      assert.ok(translated.links.some(link=>link.href===definitionUrl));
      assert.ok(translated.links.some(link=>link.href===typeUrl));
      assert.ok(translated.links.some(link=>link.href===selectedUrl));
      assert.deepEqual(translated.requests,expectedRequests,'Translation performs no extra reads');
      assert.equal(translated.writes,0);
      const translatedUi=await evaluate(()=>window.fixture.ui());tabbed(translatedUi);assertSelected(translatedUi,'overview');
      assert.equal(translatedUi.preview,initialUi.preview,'The captured native help preview is unchanged');
      assert.equal(translatedUi.helpText,initialUi.helpText,'The captured native help is unchanged');
      assert.ok(translated.definition.box.left>=translated.body.left-1&&translated.definition.box.right<=translated.body.right+1);
      assert.ok(translated.definition.box.top>=translated.body.top-1&&translated.definition.box.bottom<=translated.body.bottom+1);
      fitted(await evaluate(()=>window.fixture.state()));
      report.geometries.push({mode,phase:'definition-fr',...await evaluate(()=>window.fixture.state())});
      await screenshot(mode+'-fr.png');
      await evaluate(()=>window.fixture.stop());
      await evaluate(()=>document.querySelector('#help').click());
      await new Promise(done=>setTimeout(done,100));
      assert.deepEqual(await evaluate(()=>{
        const popup=document.querySelector('#popup'),doc=popup.querySelector('iframe').contentDocument;
        return {restored:popup.getAttribute('style')===window.originalPopupStyle,
          blocks:doc.querySelectorAll('[data-nsp-advanced-field-help-native-block]').length,
          markers:doc.querySelectorAll('[data-nsp-advanced-field-help-native-container]').length,
          bridges:doc.querySelectorAll('[data-nsp-native-bridge="advanced-field-help-native-container"]').length,
          nativeHelp:doc.body.textContent.includes('Native help fixture. Field ID: custrecord157.'),
          margin:doc.body.style.margin,writes:window.writeCalls,requests:window.fixtureRequests.length,
          sibling:document.querySelector('#unrelated').style.width};
      }),{restored:true,blocks:0,markers:0,bridges:0,nativeHelp:true,margin:'8px',writes:0,requests:2,sibling:'120px'});
    });
  }
  assert.equal(sourceFingerprint(process.cwd()),report.sourceFingerprint,'Sources changed during qualification');
  report.result='passed';
}catch(error){report.result='failed';report.error=String(error);process.exitCode=1;console.error(error);await screenshot?.('failure.png').catch(()=>{});}
finally{
  try{await evaluate?.(()=>window.fixture?.stop());}catch{}
  try{await close?.();}catch(error){report.cleanupError=String(error);report.result='failed';process.exitCode=1;}
  await new Promise(done=>server.close(done));writeFileSync(join(directory,'checks.json'),JSON.stringify(report,null,2)+'\n');
}

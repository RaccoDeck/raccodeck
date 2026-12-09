// @vitest-environment happy-dom
import {afterEach,describe,expect,it,vi} from 'vitest';
import {renderNextServiceConfigJsonPanel} from '../src/modules/nextservice-config-json/module.entry';
import {LifecycleScope} from '../src/core/lifecycle-scope';
import type {FeatureContext,FeaturePanelHelpers} from '../src/core/feature-contract';
import {resolveNetSuiteUiAdapter} from '../src/core/netsuite/ui-adapter';
import type {FsmConfigurationSnapshot} from '../src/core/page-bridge/fsm-configuration-contract';
import type {FsmAccountHostOptions} from '../src/modules/nextservice-config-json/studio-account-host';
import type {FsmRecovery} from '../src/modules/nextservice-config-json/studio-account-mutations';
import {FsmAccountMutations} from '../src/modules/nextservice-config-json/studio-account-mutations';
import * as pageWriteRunner from '../src/core/page-bridge/page-write-runner';
import {expectedFromSnapshot,fsmMutationPayloadHash,type FsmMutationProposal} from '../src/core/page-bridge/fsm-mutation-contract';
import {createHighRiskAuditEntryV2,isHighRiskAuditEntryV2} from '../src/core/storage/high-risk-audit';
import {setTestLocale} from '../src/ui/i18n';
const url='https://test123.app.netsuite.com/app/center/card.nl',identity={accountId:'TEST123',roleId:'3'};
const record=(id:string,inactive=false):FsmConfigurationSnapshot=>({id,name:'Same name',isInactive:inactive,externalId:'',version:null,context:identity,source:`{ "record": "${id}" }`});
const scopes:LifecycleScope[]=[];
const flush=async()=>{for(let i=0;i<6;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,5));};
afterEach(async()=>{for(const scope of scopes.splice(0))await scope.dispose();document.body.replaceChildren();});
async function mount(records=[record('1'),record('2',true)],overrides:Partial<FsmAccountHostOptions>={},target:Partial<FeatureContext>={}){
 const container=document.createElement('div');document.body.append(container);const scope=new LifecycleScope();scopes.push(scope);
 const storage:Record<string,unknown>={};
 const list=vi.fn(async()=>({ok:true as const,data:{items:records,status:records.length?'complete' as const:'empty' as const,nextCursor:null,context:identity}}));
 const read=vi.fn(async({id}:{id:string})=>({ok:true as const,data:{status:'complete' as const,context:identity,snapshot:records.find(item=>item.id===id)!}}));
 const helpers:FeaturePanelHelpers={close:vi.fn(),openFeature:vi.fn(),setBusy:vi.fn(),setExpanded:vi.fn(),setBeforeLeave:vi.fn(),setStatus:vi.fn()};
 const run=vi.fn(async()=>({ok:false as const,error:'Synthetic failure'}));
 const begin:NonNullable<FsmAccountHostOptions['beginHighRiskAction']>=async input=>createHighRiskAuditEntryV2({...input,id:'audit-1',status:'intent-recorded',result:input.result??'Fixture intent recorded'});
 const complete:NonNullable<FsmAccountHostOptions['completeHighRiskAction']>=async(intent,outcome)=>createHighRiskAuditEntryV2({id:intent.id,actionId:intent.actionId,featureId:intent.featureId,operation:intent.operation,pageUrl:intent.pageUrl,targetUrl:intent.targetUrl,target:intent.targetLabel,role:intent.role,riskLevel:intent.riskLevel,timestamp:intent.timestamp,status:'timeout',result:outcome.result,safeguards:outcome.safeguards??intent.safeguards});
 const options:FsmAccountHostOptions={listConfigurations:list,readConfiguration:read,runFsmOperation:run,beginHighRiskAction:vi.fn(begin),completeHighRiskAction:vi.fn(complete),readAudit:vi.fn(async()=>[]),download:vi.fn(),recoveryStorage:{get:async key=>key===null?{...storage}:({[key]:storage[key]}),set:async values=>{Object.assign(storage,values);},remove:async key=>{delete storage[key];}},...overrides};
 await renderNextServiceConfigJsonPanel(container,{url,scope,...target},helpers,options);return {container,scope,list,read,helpers,run,options};
}
const control=<T extends HTMLElement>(root:HTMLElement,id:string)=>root.querySelector<T>(`[data-testid="${id}"]`)!;
function choose(root:HTMLElement,id:string){const select=control<HTMLSelectElement>(root,'fsm-account-select');select.value=id;select.dispatchEvent(new Event('change'));}
function edit(root:HTMLElement,text:string){control<HTMLButtonElement>(root,'fsm-source-view').click();const source=control<HTMLTextAreaElement>(root,'nextservice-draft');source.value=text;source.dispatchEvent(new Event('input'));}
function recoveryFor(target:FsmConfigurationSnapshot,ordinal=1):FsmRecovery{
 const operationId=`10000000-0000-4000-8000-${String(ordinal).padStart(12,'0')}`,draft=`{ "recovered": ${ordinal} }`;
 const proposal:FsmMutationProposal={kind:'fsmConfigurationUpdateWithBackup',operationId,context:target.context,url,expected:expectedFromSnapshot(target),beforeSource:target.source,source:draft,backup:{name:'Backup',externalId:`raccodeck:fsm:v1:${target.id}:backup:${operationId}:source:${target.id}`}};
 const payloadHash=fsmMutationPayloadHash(proposal),intent=createHighRiskAuditEntryV2({id:`audit-${ordinal}`,actionId:proposal.kind,featureId:'nextservice-config-json',operation:proposal.kind,pageUrl:url,targetUrl:url,target:`customrecord_nx_configuration:${target.id}`,role:target.context.roleId,riskLevel:'write',status:'timeout',result:'Acknowledgement unavailable',safeguards:{backup:{state:'unknown',hash:'unknown'},dryRun:false,payload:{hash:payloadHash as `sha256:${string}`,marker:`fsm:${operationId}`}}});
 return {operation:{...proposal,audit:{intentId:intent.id,payloadHash}},intent,draft,originalSource:target.source};
}
const recoveryKey=(pending:FsmRecovery)=>`nsp.fsm.recovery.v1.${pending.operation.context.accountId}.${pending.operation.context.roleId}.${pending.operation.operationId}`;
function recoveryStore(pending:FsmRecovery[]){const entries:Record<string,unknown>=Object.fromEntries(pending.map(item=>[recoveryKey(item),item]));return {get:vi.fn(async(key:string|null)=>key===null?{...entries}:{[key]:entries[key]}),set:vi.fn(async(items:Record<string,unknown>)=>{Object.assign(entries,items);}),remove:vi.fn(async(key:string)=>{delete entries[key];})};}
const recovered=(pending:FsmRecovery)=>({ok:true as const,data:{kind:pending.operation.kind,operationId:pending.operation.operationId,recordId:pending.operation.expected.id,status:'recovered' as const,outcome:'updated' as const,backupId:'99',observed:[],message:'Exact recovery'}});

describe('FSM pre-audit clock and injection',()=>{
 it('passes the original typed audit callbacks into the actual mutation constructor',async()=>{
  type MutationOptions=ConstructorParameters<typeof FsmAccountMutations>[0];
  let injected:MutationOptions|undefined;
  const execute=FsmAccountMutations.prototype.execute;
  const spy=vi.spyOn(FsmAccountMutations.prototype,'execute').mockImplementation(function(this:FsmAccountMutations,proposal,revision){
   injected=Reflect.get(this,'options') as MutationOptions;
   return execute.call(this,proposal,revision);
  });
  try{
   const h=await mount();edit(h.container,'{"clock":true}');control<HTMLButtonElement>(h.container,'fsm-account-save').click();await flush();
   control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();
   expect(injected?.begin).toBe(h.options.beginHighRiskAction);expect(injected?.complete).toBe(h.options.completeHighRiskAction);
   expect(h.options.beginHighRiskAction).toHaveBeenCalledOnce();expect(h.run).toHaveBeenCalledOnce();
   expect(isHighRiskAuditEntryV2(await vi.mocked(h.options.beginHighRiskAction!).mock.results[0].value)).toBe(true);
  }finally{spy.mockRestore();}
 });
 it('starts the original absolute clock before synchronous audit progress rendering',async()=>{
  setTestLocale('en');const startedAt=Date.now();let clock=startedAt,renderConsumed=false;
  const now=vi.spyOn(Date,'now').mockImplementation(()=>clock);
  const run=vi.spyOn(pageWriteRunner,'runFsmMutationOperation').mockImplementation(async operation=>({ok:true,data:{kind:operation.kind,operationId:operation.operationId,recordId:operation.expected.id,status:'blocked',outcome:'unchanged',observed:[],message:'Declared UI clock seam; no native dispatch.'}}));
  let renderSpy:ReturnType<typeof vi.spyOn>|undefined;
  try{
   const h=await mount(undefined,{runFsmOperation:undefined});edit(h.container,'{"clock":true}');control<HTMLButtonElement>(h.container,'fsm-account-save').click();await flush();
   const progressText=control(h.container,'fsm-account-progress').querySelector('strong')!;
   const setter=Object.getOwnPropertyDescriptor(Node.prototype,'textContent')!.set!;
   renderSpy=vi.spyOn(progressText,'textContent','set').mockImplementation(function(this:Node,value:string|null){setter.call(this,value);if(value?.includes('Recording the audit intent')&&!renderConsumed){renderConsumed=true;clock=startedAt+30_001;}});
   control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();
   expect(renderConsumed).toBe(true);expect(run).toHaveBeenCalledOnce();expect(run.mock.calls[0][2]?.issuedAt).toBe(startedAt);
   expect(h.options.beginHighRiskAction).toHaveBeenCalledOnce();expect(h.run).not.toHaveBeenCalled();
  }finally{renderSpy?.mockRestore();run.mockRestore();now.mockRestore();}
 });
});

describe('FSM real host publication regressions',()=>{
 it.each(['preflight','create','host root'] as const)('invalidates %s after native root replacement without advancing mutations',async(wait)=>{
  type NativeFsmRun=NonNullable<FsmAccountHostOptions['runFsmOperation']>;
  type Query=NonNullable<FsmAccountHostOptions['runQuery']>;
  document.body.dataset.pageTheme='next';const frame=document.createElement('iframe');frame.id='classicIframe';document.body.append(frame);
  const content=frame.contentDocument!;Object.defineProperty(content,'location',{configurable:true,value:new URL('/app/common/custom/custrecordentry.nl?id=1',url)});content.body.className='uir-classic';content.body.innerHTML='<h1>Native content</h1>';
  const adapter=resolveNetSuiteUiAdapter(document);expect(adapter.contentDocument).toBe(content);
  let finishQuery!:(result:Awaited<ReturnType<Query>>)=>void,finishCreate!:(result:Awaited<ReturnType<NativeFsmRun>>)=>void,finishBundle!:(version:string|null)=>void;
  const query=vi.fn<Query>(()=>new Promise(resolve=>{finishQuery=resolve;}));
  const run=vi.fn<NativeFsmRun>(()=>new Promise(resolve=>{finishCreate=resolve;}));
  const h=await mount(undefined,{runQuery:query,runFsmOperation:run,fetchBundleVersion:wait==='host root'?()=>new Promise(resolve=>{finishBundle=resolve;}):async()=>'2024.2'},{uiAdapter:adapter});
  edit(h.container,wait==='preflight'?'{"field":"custbody_fixture"}':'{"reviewed":true}');
  control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();
  if(wait==='create'){
   const fields=control(h.container,'fsm-account-dialog').querySelectorAll('input');fields[3].value='held root';fields[3].dispatchEvent(new Event('input'));control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();
   expect(run).toHaveBeenCalledOnce();const begin=vi.mocked(h.options.beginHighRiskAction!);expect(isHighRiskAuditEntryV2(await begin.mock.results[0].value)).toBe(true);
  }else if(wait==='preflight')expect(query).toHaveBeenCalledOnce();
  const changedDocument=wait==='host root'?document:content,next=changedDocument.createElement('html');next.innerHTML='<head></head><body class="uir-classic"><h1>Replacement</h1></body>';
  if(wait==='host root')next.querySelector('body')!.append(frame,h.container);
  changedDocument.documentElement.remove();changedDocument.append(next);expect(h.container.isConnected).toBe(true);
  if(wait==='preflight')finishQuery({ok:true,data:{columns:['scriptid','name','fieldtype'],rows:[{scriptid:'custbody_fixture',name:'Fixture',fieldtype:'TEXT'}]}});
  else if(wait==='host root')finishBundle('2024.2');
  else {const op=run.mock.calls[0][0];finishCreate({ok:true,data:{kind:op.kind,operationId:op.operationId,recordId:op.expected.id,status:'success',outcome:'version-created',versionId:'3',observed:[],message:'Created before root changed'}});}
  await flush();await flush();expect(run).toHaveBeenCalledTimes(wait==='create'?1:0);expect(control(h.container,'fsm-account-dialog')).toBeNull();
  expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe(wait==='preflight'?'{"field":"custbody_fixture"}':'{"reviewed":true}');
 });
 it('revokes host downloads once on normal expiry and routes Studio export through the same owner',async()=>{
  const create=vi.spyOn(window.URL,'createObjectURL').mockReturnValue('blob:studio-owned'),revoke=vi.spyOn(window.URL,'revokeObjectURL').mockImplementation(()=>{}),click=vi.spyOn(window.HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  try{const h=await mount(undefined,{download:undefined});control<HTMLButtonElement>(h.container,'fsm-download-original').click();expect(create).toHaveBeenCalledOnce();expect(h.container.querySelector('a[download]')).toBeNull();expect(click).toHaveBeenCalledOnce();await new Promise(resolve=>setTimeout(resolve,1050));expect(revoke).toHaveBeenCalledOnce();await h.scope.dispose();expect(revoke).toHaveBeenCalledOnce();}
  finally{vi.restoreAllMocks();}
 });
 it('invalidates bundle review when the actual adapter documentElement is replaced under a connected workbench',async()=>{
  document.body.dataset.pageTheme='next';const frame=document.createElement('iframe');frame.id='classicIframe';document.body.append(frame);
  const content=frame.contentDocument!;Object.defineProperty(content,'location',{configurable:true,value:new URL('/app/common/custom/custrecordentry.nl?id=1',url)});content.body.className='uir-classic';content.body.innerHTML='<h1>Native fixture</h1>';
  const adapter=resolveNetSuiteUiAdapter(document);expect(adapter.contentDocument).toBe(content);
  let release!:(version:string|null)=>void;const h=await mount(undefined,{fetchBundleVersion:()=>new Promise(resolve=>{release=resolve;})},{uiAdapter:adapter});
  control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();
  const next=content.createElement('html');next.innerHTML='<head></head><body class="uir-classic"><h1>Replaced fixture</h1></body>';content.documentElement.remove();content.append(next);
  expect(h.container.isConnected).toBe(true);expect(adapter.contentDocument).toBe(content);release('2024.2');await flush();
  expect(control(h.container,'fsm-account-dialog')).toBeNull();expect(h.run).not.toHaveBeenCalled();
 });
 it.each(['throw','dispose'] as const)('owns host fallback download links/URLs/timers on %s',async(failure)=>{
  const create=vi.spyOn(window.URL,'createObjectURL').mockReturnValue('blob:host-owned'),revoke=vi.spyOn(window.URL,'revokeObjectURL').mockImplementation(()=>{});
  const click=vi.spyOn(window.HTMLAnchorElement.prototype,'click').mockImplementation(()=>{if(failure==='throw')throw Error('click denied');});
  const timeout=vi.spyOn(window,'setTimeout'),clear=vi.spyOn(window,'clearTimeout');
  try{
   const native=document.createElement('a');native.href='#native';document.body.append(native);
   const h=await mount(undefined,{download:undefined});edit(h.container,'{"download":true}');
   const guard=vi.mocked(h.helpers.setBeforeLeave!).mock.calls[0][0];if(!guard)throw Error('Expected production before-leave guard');const leaving=guard('close');await flush();control<HTMLButtonElement>(h.container,'fsm-account-dialog-export').click();await leaving;
   const ownedTimer=timeout.mock.calls.findIndex(call=>call[1]===1000);const timer=ownedTimer<0?undefined:timeout.mock.results[ownedTimer].value;
   expect(h.container.querySelector('a[download]')).toBeNull();expect(native.isConnected).toBe(true);expect(create).toHaveBeenCalledOnce();
   if(failure==='throw')expect(revoke).toHaveBeenCalledOnce();await h.scope.dispose();
   expect(revoke).toHaveBeenCalledTimes(1);if(failure==='dispose')expect(clear).toHaveBeenCalledWith(timer);expect(click).toHaveBeenCalledOnce();
  }finally{vi.restoreAllMocks();}
 });
 it.each(['route','replacement'] as const)('revalidates the real adapter content document after bundle lookup on %s',async(change)=>{
  document.body.dataset.pageTheme='next';const frame=document.createElement('iframe');frame.id='classicIframe';document.body.append(frame);
  const content=frame.contentDocument!;Object.defineProperty(content,'location',{configurable:true,value:new URL('/app/common/custom/custrecordentry.nl?id=1',url)});content.body.className='uir-classic';content.body.innerHTML='<h1>Native fixture</h1>';
  const adapter=resolveNetSuiteUiAdapter(document);expect(adapter.contentDocument).toBe(content);
  let release!:(version:string|null)=>void;const h=await mount(undefined,{fetchBundleVersion:()=>new Promise(resolve=>{release=resolve;})},{uiAdapter:adapter});
  control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();
  if(change==='route')Object.defineProperty(content,'location',{configurable:true,value:new URL('/app/center/card.nl',url)});else frame.replaceWith(document.createElement('iframe'));
  release('2024.2');await flush();expect(control(h.container,'fsm-account-dialog')).toBeNull();expect(h.run).not.toHaveBeenCalled();
 });
 it('preserves a newer draft and the created ID when source changes during native creation',async()=>{
  type NativeFsmRun=NonNullable<FsmAccountHostOptions['runFsmOperation']>;
  setTestLocale('en');localStorage.clear();let finish!:(result:Awaited<ReturnType<NativeFsmRun>>)=>void;
  const run=vi.fn<NativeFsmRun>((_operation)=>new Promise<Awaited<ReturnType<NativeFsmRun>>>(resolve=>{finish=resolve;}));const h=await mount(undefined,{runFsmOperation:run,fetchBundleVersion:async()=>'2024.2'});
  edit(h.container,'{"reviewed":true}');control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();
  const fields=control(h.container,'fsm-account-dialog').querySelectorAll('input');fields[3].value='created';fields[3].dispatchEvent(new Event('input'));control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();
  edit(h.container,'{"later":true}');const op:Parameters<NativeFsmRun>[0]=run.mock.calls[0][0];
  finish({ok:true,data:{kind:op.kind,operationId:op.operationId,recordId:op.expected.id,status:'success',outcome:'version-created',versionId:'3',observed:[],message:'created'}});await flush();await flush();
  expect(run).toHaveBeenCalledTimes(1);expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"later":true}');expect(control(h.container,'fsm-account-notice').textContent).toContain('#3');
 });
 it('reports linked-file failure after verified native publication as partial',async()=>{
  setTestLocale('en');localStorage.clear();const rows=[record('1')];
  const handle={getFile:async()=>({name:'local.json',lastModified:1,text:async()=>'{"local":true}'}),createWritable:async()=>{throw Error('permission denied');}};
  vi.stubGlobal('showOpenFilePicker',async()=>[handle]);
  try{
   const run=vi.fn(async(operation:any)=>{
    if(operation.kind==='fsmConfigurationCreateVersion')rows.push({...record('3',true),name:operation.version.name,externalId:operation.version.externalId,source:operation.source});
    else{rows[0]={...rows[0],isInactive:true};rows[1]={...rows[1],isInactive:false};}
    return{ok:true as const,data:{kind:operation.kind,operationId:operation.operationId,recordId:operation.expected.id,status:'success' as const,outcome:operation.kind==='fsmConfigurationCreateVersion'?'version-created' as const:'activated' as const,versionId:operation.kind==='fsmConfigurationCreateVersion'?'3':undefined,observed:[],message:'saved'}};
   });
   const h=await mount(rows,{runFsmOperation:run,fetchBundleVersion:async()=>'2024.2',completeHighRiskAction:vi.fn(async()=>({status:'success'} as any))});
   control<HTMLButtonElement>(h.container,'fsm-account-vscode-link').click();await flush();expect(control(h.container,'fsm-account-vscode-badge').textContent).toContain('local.json');
   control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();const fields=control(h.container,'fsm-account-dialog').querySelectorAll('input');fields[3].value='file fail';fields[3].dispatchEvent(new Event('input'));control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();await flush();
   expect(run).toHaveBeenCalledTimes(2);expect(control(h.container,'fsm-account-notice').textContent).toContain('incomplete');expect(control(h.container,'fsm-account-notice').textContent).toContain('#3');
  }finally{vi.unstubAllGlobals();}
 });
 it.each(['unreadable predecessor','failed activation'] as const)('preserves created identity and does not report success on %s',async(failure)=>{
  setTestLocale('en');localStorage.clear();const rows=[record('1')];let created=false;
  const run=vi.fn(async(operation:any)=>{
   if(operation.kind==='fsmConfigurationActivate')return {ok:false as const,error:'activation unavailable'};
   created=true;rows.push({...record('3',true),name:operation.version.name,externalId:operation.version.externalId,source:operation.source});
   return {ok:true as const,data:{kind:operation.kind,operationId:operation.operationId,recordId:operation.expected.id,status:'success' as const,outcome:'version-created' as const,versionId:'3',observed:[],message:'created'}};
  });
  const read=vi.fn(async({id}:{id:string})=>created&&id==='1'&&failure==='unreadable predecessor'?{ok:false as const,error:'read denied'}:{ok:true as const,data:{status:'complete' as const,context:identity,snapshot:rows.find(item=>item.id===id)!}});
  const h=await mount(rows,{runFsmOperation:run,readConfiguration:read,fetchBundleVersion:async()=>'2024.2',completeHighRiskAction:vi.fn(async()=>({status:'success'} as any))});
  edit(h.container,'{"edited":true}');control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();
  const inputs=control(h.container,'fsm-account-dialog').querySelectorAll('input');inputs[3].value='partial';inputs[3].dispatchEvent(new Event('input'));
  control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();await flush();
  expect(run.mock.calls.map(call=>call[0].kind)).toEqual(failure==='unreadable predecessor'?['fsmConfigurationCreateVersion']:['fsmConfigurationCreateVersion','fsmConfigurationActivate']);
  expect(control(h.container,'fsm-account-notice').textContent).toContain('incomplete');expect(control(h.container,'fsm-account-notice').textContent).toContain('#3');
  expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"edited":true}');
 });
 it('reflects strict unknown coverage in the real dialog and permits explicit preference change',async()=>{
  setTestLocale('en');localStorage.clear();const h=await mount(undefined,{fetchBundleVersion:async()=>'2024.2'});
  edit(h.container,'{"file":"/SuiteScripts/unverified.js"}');control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();
  const strict=control<HTMLInputElement>(h.container,'fsm-publish-strict'),confirm=control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm');
  expect(control(h.container,'fsm-publish-dependencies').textContent).toContain('Unverifiable');
  strict.checked=true;strict.dispatchEvent(new Event('change'));expect(confirm.disabled).toBe(true);
  strict.checked=false;strict.dispatchEvent(new Event('change'));expect(confirm.disabled).toBe(false);
  expect(JSON.parse(localStorage.getItem('nsp.fsm.publish.preferences.v1')!)).toMatchObject({strictValidation:false});expect(h.run).not.toHaveBeenCalled();
 });
 it.each(['dispose','role'] as const)('invalidates pending bundle lookup on %s',async(change)=>{
  const role=document.createElement('div');role.dataset.roleName='Manager';document.body.append(role);
  let release!:(version:string|null)=>void;const h=await mount(undefined,{fetchBundleVersion:()=>new Promise(resolve=>{release=resolve;})});
  control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();
  if(change==='dispose')await h.scope.dispose();else role.dataset.roleName='Administrator';release('2024.2');await flush();
  expect(control(h.container,'fsm-account-dialog')).toBeNull();expect(h.run).not.toHaveBeenCalled();
 });
 it('keeps an unreadable installed version unknown instead of fabricating1.0.0',async()=>{
  localStorage.clear();const h=await mount(undefined,{fetchBundleVersion:async()=>null});
  control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();
  expect(control(h.container,'fsm-account-dialog').querySelector('input')?.value).toBe('');
 });
 it('stops after a pending bundle lookup when the reviewed source changes',async()=>{
  let release!:(version:string|null)=>void;const h=await mount(undefined,{fetchBundleVersion:()=>new Promise(resolve=>{release=resolve;})});
  control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();
  edit(h.container,'{"newDraft":true}');release('2024.2');await flush();
  expect(control(h.container,'fsm-account-dialog')).toBeNull();expect(h.run).not.toHaveBeenCalled();
  expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"newDraft":true}');
 });
 it('activates with the real fresh revision after verified creation and reread',async()=>{
  const rows=[record('1')];
  const run=vi.fn(async(operation:any)=>{
   if(operation.kind==='fsmConfigurationCreateVersion')rows.push({...record('3',true),name:operation.version.name,externalId:operation.version.externalId,source:operation.source});
   else if(operation.kind==='fsmConfigurationActivate'){rows[0]={...rows[0],isInactive:true};rows[1]={...rows[1],isInactive:false};}
   return {ok:true as const,data:{kind:operation.kind,operationId:operation.operationId,recordId:operation.expected.id,status:'success' as const,outcome:operation.kind==='fsmConfigurationCreateVersion'?'version-created' as const:'activated' as const,versionId:operation.kind==='fsmConfigurationCreateVersion'?'3':undefined,observed:[],message:'fixture saved'}};
  });
  const h=await mount(rows,{runFsmOperation:run,fetchBundleVersion:async()=>'2024.2',completeHighRiskAction:vi.fn(async()=>({status:'success'} as any))});
  edit(h.container,'{"edited":true}');
  control<HTMLButtonElement>(h.container,'fsm-account-publish').click();await flush();const fields=control(h.container,'fsm-account-dialog').querySelectorAll('input');fields[3].value='fixture publication';fields[3].dispatchEvent(new Event('input'));
  control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();await flush();
  expect(run.mock.calls.map(call=>call[0].kind)).toEqual(['fsmConfigurationCreateVersion','fsmConfigurationActivate']);
 });
});
describe('FSM account host integration',()=>{
 it('shows visible busy feedback while audit and NetSuite are pending and preserves the draft on failure',async()=>{
  let auditDone!:(value:any)=>void,runDone!:(value:any)=>void;
  const h=await mount(undefined,{beginHighRiskAction:vi.fn(()=>new Promise<any>(resolve=>{auditDone=resolve;})),runFsmOperation:vi.fn(()=>new Promise<any>(resolve=>{runDone=resolve;}))});
  edit(h.container,'{"changed":true}');control<HTMLButtonElement>(h.container,'fsm-account-save').click();await flush();control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();
  const progress=control(h.container,'fsm-account-progress');expect(progress.hidden).toBe(false);expect(progress.textContent).toContain('audit');expect(progress.getAttribute('role')).toBe('status');expect(h.container.querySelector('.nsp-fsm-account')!.getAttribute('aria-busy')).toBe('true');expect(control<HTMLButtonElement>(h.container,'fsm-account-save').disabled).toBe(true);
  auditDone({id:'audit-1',status:'intent-recorded',safeguards:{}});await flush();expect(progress.textContent).toContain('NetSuite');expect(progress.textContent).toContain('backup');
  runDone({ok:false,error:'timeout'});await flush();expect(progress.hidden).toBe(true);expect(h.container.querySelector('.nsp-fsm-account')!.getAttribute('aria-busy')).toBe('false');expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"changed":true}');expect(control(h.container,'fsm-account-recover').hidden).toBe(false);
 });

 it('uses the host appearance even when the system prefers dark and keeps the loaded configuration selected',async()=>{
  vi.spyOn(window,'matchMedia').mockReturnValue({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()} as any);
  try{
   const h=await mount();
   expect(control(h.container,'fsm-theme')).toBeNull();
   expect(h.container.querySelector<HTMLElement>('.nsp-fsm-studio')!.dataset.theme).toBe('inherit');
   expect(control<HTMLSelectElement>(h.container,'fsm-account-select').value).toBe('1');
   choose(h.container,'2');control<HTMLButtonElement>(h.container,'fsm-account-open').click();await flush();
   expect(control<HTMLSelectElement>(h.container,'fsm-account-select').value).toBe('2');
   edit(h.container,'{"draft":1}');control<HTMLButtonElement>(h.container,'fsm-account-refresh').click();await flush();
   expect(control<HTMLSelectElement>(h.container,'fsm-account-select').value).toBe('2');
   expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"draft":1}');
  }finally{vi.restoreAllMocks();}
 });
 it('switches the complete Studio host locale without losing its draft',async()=>{
  const h=await mount();
  edit(h.container,'{"draft":1}');
  expect(control(h.container,'fsm-locale')).toBeNull();
  setTestLocale('fr');
  await flush();
  expect(control(h.container,'fsm-account-save').textContent).toContain('Enregistrer');
  expect(control<HTMLInputElement>(h.container,'fsm-account-search').closest('label')!.textContent).toContain('Rechercher');
  expect(control(h.container,'fsm-theme')).toBeNull();
  expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"draft":1}');
  setTestLocale('en');
  await flush();
 });
 it('loads the catalogue from unrelated pages and distinguishes duplicate names by ID',async()=>{document.title='Client';const h=await mount();expect(h.list).toHaveBeenCalled();expect(h.read).toHaveBeenCalledWith({id:'1',context:identity});expect(control(h.container,'fsm-account-target').textContent).toContain('#1');expect(control<HTMLSelectElement>(h.container,'fsm-account-select').options[1].textContent).toContain('#2');});
 it('selects the current inactive record when its technical identity is proven',async()=>{const rows=[record('1'),record('2',true)];const h=await mount(rows,{listConfigurations:vi.fn(async()=>({ok:true as const,data:{items:rows,status:'complete' as const,nextCursor:null,context:identity,currentRecordId:'2'}}))});expect(h.read).toHaveBeenCalledWith({id:'2',context:identity});});
 it('requires reviewed confirmation before dispatching a backup-protected save',async()=>{const h=await mount();edit(h.container,'{"changed":true}');control<HTMLButtonElement>(h.container,'fsm-account-save').click();await flush();expect(control(h.container,'fsm-account-exact-diff').textContent).toContain('changed');expect(h.run).not.toHaveBeenCalled();expect(document.activeElement?.getAttribute('data-testid')).toBe('fsm-account-dialog-cancel');control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();expect(h.run).toHaveBeenCalledWith(expect.objectContaining({kind:'fsmConfigurationUpdateWithBackup',beforeSource:record('1').source,source:'{"changed":true}'}));});
 it('offers cancel by default before switching a modified draft',async()=>{const h=await mount();edit(h.container,'{"draft":1}');choose(h.container,'2');control<HTMLButtonElement>(h.container,'fsm-account-open').click();await flush();control<HTMLButtonElement>(h.container,'fsm-account-dialog-cancel').click();await flush();expect(h.read).toHaveBeenCalledTimes(1);expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"draft":1}');});
 it('exports before switching and does not synchronize the native form',async()=>{document.body.innerHTML='<textarea id="custrecord_nx_json">native unchanged</textarea>';const h=await mount();edit(h.container,'{"draft":1}');choose(h.container,'2');control<HTMLButtonElement>(h.container,'fsm-account-open').click();await flush();control<HTMLButtonElement>(h.container,'fsm-account-dialog-export').click();await flush();expect(h.options.download).toHaveBeenCalledWith('Same name.json','{"draft":1}','application/json;charset=utf-8');expect(control(h.container,'fsm-account-target').textContent).toContain('#2');expect(document.querySelector<HTMLTextAreaElement>('#custrecord_nx_json')!.value).toBe('native unchanged');});
 it('provides a dirty close veto to the shell',async()=>{const h=await mount();edit(h.container,'{"draft":1}');const guard=(h.helpers.setBeforeLeave as any).mock.calls[0][0];const leaving=guard('close');await flush();control<HTMLButtonElement>(h.container,'fsm-account-dialog-cancel').click();expect(await leaving).toBe(false);});
 it('refreshes the catalogue without replacing the draft',async()=>{const h=await mount();edit(h.container,'{"draft":1}');control<HTMLButtonElement>(h.container,'fsm-account-refresh').click();await flush();expect(h.read).toHaveBeenCalledTimes(1);expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"draft":1}');});
 it('keeps malicious record labels inert',async()=>{const h=await mount([{...record('1'),name:'<img src=x onerror="globalThis.attacked=1"></script>'}]);expect(h.container.querySelector('img')).toBeNull();expect(h.container.textContent).toContain('<img');});
 it('keeps duplicate-key drafts editable but disables mutations',async()=>{const h=await mount();edit(h.container,'{"x":1,"x":2}');expect(control<HTMLButtonElement>(h.container,'fsm-account-save').disabled).toBe(true);expect(control<HTMLButtonElement>(h.container,'fsm-account-create').disabled).toBe(true);});
 it('distinguishes denied access and retains local editing',async()=>{const h=await mount([],{listConfigurations:vi.fn(async()=>({ok:true as const,data:{status:'denied' as const,items:[],nextCursor:null,context:identity}}))});expect(control(h.container,'fsm-account-status').textContent).toContain('denied');expect(control(h.container,'fsm-source-view')).not.toBeNull();});
 it('creates an inactive version through a separate reviewed command',async()=>{const h=await mount();control<HTMLButtonElement>(h.container,'fsm-account-create').click();await flush();expect(control(h.container,'fsm-account-dialog').textContent).toContain('Same name — v002');control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();expect(h.run).toHaveBeenCalledWith(expect.objectContaining({kind:'fsmConfigurationCreateVersion',version:{name:'Same name — v002',externalId:'raccodeck:fsm:v1:1:version:2:source:1'}}));});
 it('reviews the active instance and replacement before activation',async()=>{const h=await mount();choose(h.container,'2');control<HTMLButtonElement>(h.container,'fsm-account-open').click();await flush();control<HTMLButtonElement>(h.container,'fsm-account-activate').click();await flush();expect(control(h.container,'fsm-account-dialog').textContent).toContain('#1');expect(control(h.container,'fsm-account-dialog').textContent).toContain('#2');control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();expect(h.run).toHaveBeenCalledWith(expect.objectContaining({kind:'fsmConfigurationActivate',expected:expect.objectContaining({id:'2',isInactive:true}),expectedActive:[expect.objectContaining({id:'1',isInactive:false})]}));});
 it('detaches pasted documents until the user explicitly chooses a target',async()=>{const h=await mount();control<HTMLButtonElement>(h.container,'fsm-paste').click();control<HTMLTextAreaElement>(h.container,'fsm-paste-input').value='{ "local":true }';control<HTMLButtonElement>(h.container,'fsm-load-paste').click();await flush();expect(control(h.container,'fsm-account-target').textContent).toContain('Local document');expect(control<HTMLButtonElement>(h.container,'fsm-account-save').disabled).toBe(true);choose(h.container,'2');control<HTMLButtonElement>(h.container,'fsm-account-attach').click();await flush();expect(control(h.container,'fsm-account-target').textContent).toContain('#2');control<HTMLButtonElement>(h.container,'fsm-source-view').click();expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{ "local":true }');});
 it('reconciles a saved operation without attaching or resetting a detached local document',async()=>{
  const target=record('1'),pending=recoveryFor(target),rows=[target],storage=recoveryStore([pending]),acknowledge=vi.fn(async()=>{});
  const h=await mount(rows,{recoveryStorage:storage,runFsmOperation:vi.fn(async()=>recovered(pending)),acknowledgeRecovery:acknowledge});
  control<HTMLButtonElement>(h.container,'fsm-paste').click();control<HTMLTextAreaElement>(h.container,'fsm-paste-input').value='{ "local": true }';control<HTMLButtonElement>(h.container,'fsm-load-paste').click();await flush();control<HTMLButtonElement>(h.container,'fsm-account-dialog-discard').click();await flush();edit(h.container,'{ "local": "edited" }');
  rows[0]={...target,source:pending.draft};control<HTMLButtonElement>(h.container,'fsm-account-recover').click();await flush();
  expect(control(h.container,'fsm-account-target').textContent).toContain('Local document');expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{ "local": "edited" }');
  control<HTMLButtonElement>(h.container,'fsm-download-original').click();expect(h.options.download).toHaveBeenLastCalledWith('fsm-configuration-original.json','{ "local": true }','application/json;charset=utf-8');
  expect(control<HTMLButtonElement>(h.container,'fsm-undo').disabled).toBe(false);control<HTMLButtonElement>(h.container,'fsm-undo').click();expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{ "local": true }');expect(acknowledge).toHaveBeenCalledWith(pending.operation);expect(control(h.container,'fsm-account-recover').hidden).toBe(true);
 });
 it('reconciles another record without replacing the selected target or its draft baseline',async()=>{
  const target=record('1'),other=record('2',true),pending=recoveryFor(target),rows=[target,other];const h=await mount(rows,{recoveryStorage:recoveryStore([pending]),runFsmOperation:vi.fn(async()=>recovered(pending)),acknowledgeRecovery:vi.fn(async()=>{})});
  choose(h.container,'2');control<HTMLButtonElement>(h.container,'fsm-account-open').click();await flush();control<HTMLButtonElement>(h.container,'fsm-account-dialog-discard').click();await flush();edit(h.container,'{"otherDraft":true}');rows[0]={...target,source:pending.draft};
  control<HTMLButtonElement>(h.container,'fsm-account-recover').click();await flush();expect(control(h.container,'fsm-account-target').textContent).toContain('#2');expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"otherDraft":true}');control<HTMLButtonElement>(h.container,'fsm-download-original').click();expect(h.options.download).toHaveBeenLastCalledWith('Same name — original.json',other.source,'application/json;charset=utf-8');expect(control<HTMLButtonElement>(h.container,'fsm-undo').disabled).toBe(false);
 });
 it('preserves subsequent edit history when retrying a save whose baseline was already accepted',async()=>{
  const rows=[record('1')],complete=vi.fn().mockRejectedValueOnce(Error('audit unavailable')).mockResolvedValue({status:'success'}),run=vi.fn(async(operation:any)=>{rows[0]={...rows[0],source:operation.source};return {ok:true as const,data:{kind:operation.kind,operationId:operation.operationId,recordId:'1',status:'success' as const,outcome:'updated' as const,backupId:'99',observed:[],message:'saved'}};});
  const h=await mount(rows,{runFsmOperation:run,completeHighRiskAction:complete,acknowledgeRecovery:vi.fn(async()=>{})});edit(h.container,'{"saved":true}');control<HTMLButtonElement>(h.container,'fsm-account-save').click();await flush();control<HTMLButtonElement>(h.container,'fsm-account-dialog-confirm').click();await flush();edit(h.container,'{"saved":true,"later":1}');
  control<HTMLButtonElement>(h.container,'fsm-account-recover').click();await flush();expect(control<HTMLButtonElement>(h.container,'fsm-undo').disabled).toBe(false);expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"saved":true,"later":1}');control<HTMLButtonElement>(h.container,'fsm-undo').click();expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"saved":true}');
 });
 it('loads and gates recovery by current role without replacing the open draft',async()=>{
  const otherIdentity={...identity,roleId:'4'},a=recoveryFor(record('1')),b=recoveryFor({...record('2'),context:otherIdentity},2),storage=recoveryStore([a,b]);let activeIdentity=identity;
  const list=vi.fn(async()=>({ok:true as const,data:{items:[{...record('1'),context:activeIdentity}],status:'complete' as const,nextCursor:null,context:activeIdentity}}));
  const read=vi.fn(async({id}:{id:string})=>({ok:true as const,data:{status:'complete' as const,context:activeIdentity,snapshot:{...record(id),context:activeIdentity}}}));
  const h=await mount(undefined,{listConfigurations:list,readConfiguration:read,recoveryStorage:storage});edit(h.container,'{"local":1}');activeIdentity=otherIdentity;control<HTMLButtonElement>(h.container,'fsm-account-refresh').click();await flush();
  expect(Array.from(control<HTMLSelectElement>(h.container,'fsm-account-recovery-select').options).map(option=>option.value)).toEqual([b.operation.operationId]);expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"local":1}');expect(control(h.container,'fsm-account-target').textContent).toContain('Local document');expect(control<HTMLButtonElement>(h.container,'fsm-undo').disabled).toBe(false);
  activeIdentity={...identity,roleId:'5'};control<HTMLButtonElement>(h.container,'fsm-account-refresh').click();await flush();expect(control(h.container,'fsm-account-recover').hidden).toBe(true);expect(control<HTMLSelectElement>(h.container,'fsm-account-recovery-select').options).toHaveLength(0);expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"local":1}');expect(storage.remove).not.toHaveBeenCalled();
 });
 it('ignores an older recovery-store reply after a second role change',async()=>{
  const role4={...identity,roleId:'4'},role5={...identity,roleId:'5'},b=recoveryFor({...record('2'),context:role4},2),c=recoveryFor({...record('3'),context:role5},3);let activeIdentity=identity,release!:(records:Record<string,unknown>)=>void;
  const storage=recoveryStore([]);storage.get.mockImplementation(async()=>activeIdentity.roleId==='4'?await new Promise<Record<string,unknown>>(resolve=>{release=resolve;}):activeIdentity.roleId==='5'?{[recoveryKey(c)]:c}:{});
  const list=vi.fn(async()=>({ok:true as const,data:{items:[{...record('1'),context:activeIdentity}],status:'complete' as const,nextCursor:null,context:activeIdentity}}));const h=await mount(undefined,{listConfigurations:list,recoveryStorage:storage});edit(h.container,'{"untouched":true}');
  activeIdentity=role4;control<HTMLButtonElement>(h.container,'fsm-account-refresh').click();await flush();expect(release).toBeTypeOf('function');activeIdentity=role5;control<HTMLButtonElement>(h.container,'fsm-account-refresh').click();await flush();release({[recoveryKey(b)]:b});await flush();
  expect(Array.from(control<HTMLSelectElement>(h.container,'fsm-account-recovery-select').options).map(option=>option.value)).toEqual([c.operation.operationId]);expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"untouched":true}');
 });
 it('clears only the selected operation and keeps another pending draft available',async()=>{
  const rows=[record('1'),record('2',true)],a=recoveryFor(rows[0]),b=recoveryFor(rows[1],2),storage=recoveryStore([a,b]),acknowledge=vi.fn(async()=>{});
  const h=await mount(rows,{recoveryStorage:storage,runFsmOperation:vi.fn(async()=>recovered(b)),acknowledgeRecovery:acknowledge});
  const select=control<HTMLSelectElement>(h.container,'fsm-account-recovery-select');select.value=b.operation.operationId;select.dispatchEvent(new Event('change'));rows[1]={...rows[1],source:b.draft};edit(h.container,'{"local":true}');
  control<HTMLButtonElement>(h.container,'fsm-account-recover').click();await flush();expect(storage.remove).toHaveBeenCalledExactlyOnceWith(recoveryKey(b));expect(acknowledge).toHaveBeenCalledExactlyOnceWith(b.operation);expect(control(h.container,'fsm-account-recover').hidden).toBe(false);expect(Array.from(select.options).map(option=>option.value)).toEqual([a.operation.operationId]);expect(control<HTMLTextAreaElement>(h.container,'nextservice-draft').value).toBe('{"local":true}');expect(control(h.container,'fsm-account-target').textContent).toContain('Local document');
 });
 it('exposes the VS Code bridge in account actions and auto-detects bundle version during publish',async()=>{
  const mockFetchBundle=vi.fn().mockResolvedValue('2024.2.3');
  (window as any).showOpenFilePicker=vi.fn();
  try{
   const h=await mount(undefined,{fetchBundleVersion:mockFetchBundle});
   const vsCodeBtn=control<HTMLButtonElement>(h.container,'fsm-account-vscode-link');
   expect(vsCodeBtn).toBeTruthy();
   expect(vsCodeBtn.hidden).toBe(false);

   control<HTMLButtonElement>(h.container,'fsm-account-publish').click();
   await flush();
   expect(mockFetchBundle).toHaveBeenCalled();
   const dialog=control(h.container,'fsm-account-dialog');
   expect(dialog).toBeTruthy();
   const versionInput=dialog.querySelector('input') as HTMLInputElement;
   expect(versionInput?.value).toBe('2024.2.3');
   control<HTMLButtonElement>(h.container,'fsm-account-dialog-cancel').click();
  }finally{
   delete (window as any).showOpenFilePicker;
  }
 });
});

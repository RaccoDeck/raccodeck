// @vitest-environment happy-dom
import http from 'node:http';
import https from 'node:https';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { loadPageWriteReceivers } from './helpers/page-write-receiver-modes';
const seam = vi.hoisted(() => ({ durable: {} as Record<string, any>, send: vi.fn(), execute: vi.fn(), listeners: new Set<Function>() }));
vi.mock('wxt/browser', () => ({ browser: {
 runtime: { id: 'extension-id', sendMessage: seam.send, getURL: (p:string) => p },
 i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
 storage: { local: { get: async () => ({...seam.durable}), set: async (data:object) => {Object.assign(seam.durable,data);}, remove: async () => {} },
 onChanged: { addListener: (fn:Function) => seam.listeners.add(fn), removeListener: (fn:Function) => seam.listeners.delete(fn) } },
 userScripts: { execute: seam.execute }
} }));
import { renderAutomatedStringIdsPanel } from '../src/modules/automated-string-ids/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { setTestLocale } from '../src/ui/i18n';
const receivers = await loadPageWriteReceivers();
const url = 'https://12345.app.netsuite.com/app/center/card.nl';
let scope:LifecycleScope, uninstall:()=>void, gate:string, entered:boolean, release:(()=>void)|undefined;
let effects:any[], pending:Promise<any>[], replies:any[], status:ReturnType<typeof vi.fn>, container:HTMLElement, terminalFail:boolean, setterMode:string;
let beforeNative:((op:any)=>void)|undefined, alterResult:((result:any)=>any)|undefined;
async function hold(kind:string) { if(gate!==kind || entered)return; entered=true; await new Promise<void>(resolve=>{release=resolve;}); }
beforeEach(() => {
 vi.spyOn(http,'request').mockImplementation(()=>{throw Error('HTTP prohibited');});
 vi.spyOn(https,'request').mockImplementation(()=>{throw Error('HTTPS prohibited');});
 vi.spyOn(window,'fetch').mockImplementation(async()=>{throw Error('Fetch prohibited');});
 (window as any).happyDOM.setURL(url); document.body.innerHTML='<textarea id="unrelated">untouched</textarea><label for="name">Name</label><input id="name" name="name" value="Customer"><label for="scriptid">Script ID</label><input id="scriptid" name="scriptid"><span data-role-name="Administrator"></span>';
 setTestLocale('en'); scope=new LifecycleScope(); gate='none'; entered=false;release=undefined;effects=[];pending=[];replies=[];terminalFail=false;setterMode='normal';beforeNative=undefined;alterResult=undefined;
 seam.send.mockClear();seam.execute.mockClear();seam.listeners.clear();
 seam.durable={featureToggles:{'automated-string-ids':true},highRiskAuditLog:[]};
 const storage={get:async()=>({...seam.durable}),set:async(data:object)=>{Object.assign(seam.durable,data);},remove:async()=>{}};
 const executor=new AuditStorageMutationExecutor(storage as any);
 uninstall=installLocalAuditStorageMutationExecutor(async mutation=>{ await hold('audit'); if(terminalFail && seam.durable.highRiskAuditLog.length)throw Error('terminal audit denied'); return executor.execute(mutation); });
 const current={getValue:({fieldId}:any)=>(document.getElementById(fieldId) as HTMLInputElement)?.value??'',getText:()=>'',setValue:({fieldId,value}:any)=>{if(setterMode==='throw')throw Error('native denied');effects.push({fieldId,value});if(setterMode==='false')return false;if(setterMode==='empty')return;(document.getElementById(fieldId) as HTMLInputElement).value=value;}};
 (window as any).require=async(_names:any, callback:Function)=>{await hold('loader');callback({get:()=>current});};
 seam.send.mockImplementation((request:any)=>{const promise=runPageWriteOperationInBackground(request,{id:'extension-id',tab:{id:7,url:window.location.href},frameId:0,url:window.location.href}).then(result=>{replies.push(result);return result;});pending.push(promise);return promise;});
 container=document.createElement('div');document.body.append(container); status=vi.fn();
});
afterEach(async()=>{release?.();await Promise.allSettled(pending);await scope.dispose();uninstall();vi.restoreAllMocks();delete(window as any).require;document.body.replaceChildren();});
function install(mode:'original'|'compact') {
 seam.execute.mockImplementation(async({js}:any)=>{const envelope=/const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze\(([^\n]+)\);/.exec(js[0].code);expect(envelope).toBeTruthy();beforeNative?.(JSON.parse(envelope![1]).operation);const parts=js[0].code.split(receivers.original);expect(parts).toHaveLength(2);const result=await window.eval(parts[0]+receivers[mode]+parts[1]);return alterResult?alterResult([{frameId:0,result}]):[{frameId:0,result}];});
}
function mount(mode:'original'|'compact') {
 install(mode);renderAutomatedStringIdsPanel(container,{url,scope},{setBusy:vi.fn(),setStatus:status} as any);
 const button=container.querySelector('button');expect(button).toBeTruthy();button!.click();
}
describe.each(['original','compact'] as const)('actual String ID producer %s',mode=>{
 it('normal supported Apply updates only the current unsaved ID',async()=>{
  mount(mode);await vi.waitFor(()=>expect(status).toHaveBeenCalled());
  expect(effects).toEqual([{fieldId:'scriptid',value:'customer'}]);
  expect((document.getElementById('scriptid') as HTMLInputElement).value).toBe('customer');
  expect((document.getElementById('unrelated') as HTMLTextAreaElement).value).toBe('untouched');
  expect(seam.durable.highRiskAuditLog.some((entry:any)=>entry.status==='success' && entry.featureId==='automated-string-ids')).toBe(true);
 });
 for(const waiting of ['audit','loader'])it.each(['scope','panel','off','role','source','target','root','route'])('%s invalidation during '+waiting+' prevents the next setter',async invalidation=>{
  gate=waiting;mount(mode);await vi.waitFor(()=>expect(entered).toBe(true));
  const oldStatus=status.mock.calls.length;
  if(invalidation==='scope')await scope.dispose();
  if(invalidation==='panel')container.replaceChildren(document.createElement('p'));
  if(invalidation==='off'){seam.durable.featureToggles['automated-string-ids']=false;for(const fn of [...seam.listeners])fn({featureToggles:{newValue:seam.durable.featureToggles}},'local');}
  if(invalidation==='role')document.querySelector('[data-role-name]')!.setAttribute('data-role-name','Other role');
  if(invalidation==='source')(document.getElementById('name') as HTMLInputElement).value='Other name';
  if(invalidation==='target'){const old=document.getElementById('scriptid')!;old.replaceWith(old.cloneNode(true));}
  if(invalidation==='root'){const next=document.documentElement.cloneNode(true);document.documentElement.remove();document.append(next);}
  if(invalidation==='route')window.history.replaceState(null,'','/app/center/card.nl?new=T');
  release!();await vi.waitFor(()=>expect(seam.durable.highRiskAuditLog.some((entry:any)=>entry.status!=='intent-recorded')).toBe(true));
  await Promise.allSettled(pending);
  expect(effects).toEqual([]);
  if(invalidation==='scope'||invalidation==='panel')expect(status).toHaveBeenCalledTimes(oldStatus);
 });
 it('known workbench shadow DOM fixture supports a normal unsaved apply',async()=>{
  const host=document.createElement('div');host.id='nsp-command-center';document.body.append(host);host.attachShadow({mode:'open'}).append(container);
  mount(mode);await vi.waitFor(()=>expect(status).toHaveBeenCalled());
  expect(effects).toEqual([{fieldId:'scriptid',value:'customer'}]);
  expect(status.mock.calls.at(-1)?.[0]).toMatchObject({tone:'success'});
 });
 it('an unrelated shadow root is unavailable',async()=>{
  const host=document.createElement('div');host.id='foreign';document.body.append(host);host.attachShadow({mode:'open'}).append(container);
  mount(mode);await vi.waitFor(()=>expect(status).toHaveBeenCalled());
  expect(effects).toEqual([]);expect(seam.execute).not.toHaveBeenCalled();
 });
 it.each(['scope','off','host','host-parent','panel-parent','marker-parent','target-clone'])('known shadow %s change before first execute cannot renew ownership',async change=>{
  const host=document.createElement('div');host.id='nsp-command-center';document.body.append(host);const shadow=host.attachShadow({mode:'open'});shadow.append(container);
  beforeNative=op=>{
   if(op.phase!=='execute')return;beforeNative=undefined;
   if(change==='scope')void scope.dispose();
   if(change==='off'){seam.durable.featureToggles['automated-string-ids']=false;for(const fn of [...seam.listeners])fn({featureToggles:{}},'local');}
   if(change==='host'){const successor=document.createElement('div');successor.id=host.id;host.replaceWith(successor);}
   if(change==='host-parent'){const successor=document.createElement('section');document.body.append(successor);successor.append(host);}
   if(change==='panel-parent'||change==='marker-parent'){const marker=shadow.getElementById(op.leaseId)!;const successor=document.createElement('section');shadow.append(successor);successor.append(change==='marker-parent'?marker:marker.parentElement!);}
   if(change==='target-clone'){const old=document.getElementById('scriptid')!;old.replaceWith(old.cloneNode(true));}
  };
  mount(mode);await vi.waitFor(()=>expect(seam.durable.highRiskAuditLog.some((entry:any)=>entry.status!=='intent-recorded')).toBe(true));
  await Promise.allSettled(pending);expect(effects).toEqual([]);
 });
 it.each(['false','empty','throw'])('native %s outcome is reported as failure',async failure=>{
  setterMode=failure;mount(mode);await vi.waitFor(()=>expect(status).toHaveBeenCalled());
  expect(status.mock.calls.at(-1)?.[0]).toMatchObject({tone:'error'});
  expect(seam.durable.highRiskAuditLog.some((entry:any)=>entry.status==='success')).toBe(false);
 });
 it('an applied effect remains applied when final audit recording rejects',async()=>{
  terminalFail=true;mount(mode);await vi.waitFor(()=>expect(status).toHaveBeenCalled());
  expect(effects).toHaveLength(1);expect((document.getElementById('scriptid') as HTMLInputElement).value).toBe('customer');
  expect(status.mock.calls.at(-1)?.[0]).toMatchObject({tone:'warning',text:expect.stringMatching(/applied.*audit.*pending/i)});
  expect(seam.durable.highRiskAuditLog[0].status).toBe('intent-recorded');
 });
 it('capture frame mismatch cannot authorize an execute',async()=>{
  alterResult=items=>items[0]?.result?.data?.phase==='capture'?[{...items[0],frameId:999}]:items;
  mount(mode);await vi.waitFor(()=>expect(status).toHaveBeenCalled());
  expect(effects).toEqual([]);expect(seam.send.mock.calls.some(([r])=>r.operation.phase==='execute')).toBe(false);
 });
 it('existing nonempty IDs are never offered for overwrite',()=>{
  (document.getElementById('scriptid') as HTMLInputElement).value='manual_id';
  renderAutomatedStringIdsPanel(container,{url,scope},{setBusy:vi.fn(),setStatus:status} as any);
  expect(container.querySelector('button')).toBeNull();expect(seam.send).not.toHaveBeenCalled();
 });
 it('double click dispatches only one setter',async()=>{
  mount(mode);container.querySelector('button')!.click();await vi.waitFor(()=>expect(status).toHaveBeenCalled());
  expect(effects).toHaveLength(1);
 });
 it('old completion cannot update a newly rendered panel B',async()=>{
  gate='audit';mount(mode);await vi.waitFor(()=>expect(entered).toBe(true));const oldStatus=status;
  const newStatus=vi.fn(),newScope=new LifecycleScope();
  renderAutomatedStringIdsPanel(container,{url,scope:newScope},{setBusy:vi.fn(),setStatus:newStatus} as any);
  container.querySelector('button')!.click();await vi.waitFor(()=>expect(newStatus).toHaveBeenCalled());
  release!();await vi.waitFor(()=>expect(seam.durable.highRiskAuditLog.filter((entry:any)=>entry.status!=='intent-recorded')).toHaveLength(2));
  expect(effects).toHaveLength(1);expect(oldStatus).not.toHaveBeenCalled();expect(newStatus).toHaveBeenCalledTimes(1);
  await newScope.dispose();expect(seam.listeners.size).toBe(0);
 });
 it('actual foreign iframe owner stays unavailable before and after replacement',async()=>{
  const iframe=document.createElement('iframe');document.body.append(iframe);const inner=iframe.contentDocument!;
  const foreign=inner.createElement('div');inner.body.append(foreign);
  renderAutomatedStringIdsPanel(foreign,{url,scope},{setBusy:vi.fn(),setStatus:status} as any);
  const apply=foreign.querySelector('button')!;expect(apply.disabled).toBe(true);apply.click();
  expect(effects).toEqual([]);expect(seam.send).not.toHaveBeenCalled();
  const replacement=document.createElement('iframe');iframe.replaceWith(replacement);
  expect(effects).toEqual([]);
 });
 it('source revision changed and restored during a held loader stays revoked',async()=>{
  gate='loader';mount(mode);await vi.waitFor(()=>expect(entered).toBe(true));
  const source=document.getElementById('name') as HTMLInputElement;
  source.value='Other';source.dispatchEvent(new Event('input',{bubbles:true}));source.value='Customer';source.dispatchEvent(new Event('input',{bubbles:true}));
  release!();await vi.waitFor(()=>expect(seam.durable.highRiskAuditLog.some((entry:any)=>entry.status!=='intent-recorded')).toBe(true));
  expect(effects).toEqual([]);
 });
});

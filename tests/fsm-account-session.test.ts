import {describe,expect,it,vi} from 'vitest';
import {FsmAccountSession,proposeFsmVersion} from '../src/modules/nextservice-config-json/studio-account-session';
import type {FsmConfigurationContext,FsmConfigurationSummary,FsmConfigurationListOptions,FsmConfigurationListResult,FsmConfigurationReadOptions,FsmConfigurationReadResult,FsmConfigurationSnapshot} from '../src/core/page-bridge/fsm-configuration-contract';
import type {BridgeResult} from '../src/core/page-bridge/page-bridge';
const context:FsmConfigurationContext={accountId:'test123',roleId:'3'};
const item=(id:string,inactive=false):FsmConfigurationSummary=>({id,name:'Same name',isInactive:inactive,externalId:'',version:null});
const snapshot=(id:string):FsmConfigurationSnapshot=>({...item(id),context,source:`{ "id": "${id}" }`});
function harness(pages:FsmConfigurationListResult[]){
 const load=vi.fn(),beforeReplace=vi.fn(async()=>true);
 const list=vi.fn<(options:FsmConfigurationListOptions)=>Promise<BridgeResult<FsmConfigurationListResult>>>(async()=>({ok:true,data:pages.shift()!}));
 const read=vi.fn<(options:FsmConfigurationReadOptions)=>Promise<BridgeResult<FsmConfigurationReadResult>>>(async({id})=>({ok:true,data:{status:'complete',snapshot:snapshot(id),context}}));
 const session=new FsmAccountSession({list,read,onLoad:load,beforeReplace,isCurrent:()=>true});
 return {session,list,read,load,beforeReplace};
}
const page=(items:FsmConfigurationSummary[],extra:Partial<FsmConfigurationListResult>={}):FsmConfigurationListResult=>({items,context,status:items.length?'complete':'empty',nextCursor:null,...extra});
function deferredRead(){
 let resolve!:(result:BridgeResult<FsmConfigurationReadResult>)=>void,reject!:(error:Error)=>void;
 const promise=new Promise<BridgeResult<FsmConfigurationReadResult>>((yes,no)=>{resolve=yes;reject=no;});
 return {promise,resolve,reject};
}
describe('FSM account selection and draft ownership',()=>{
 it('prefers the verified current inactive record over the active record',async()=>{const h=harness([page([item('1'),item('2',true)],{currentRecordId:'2'})]);await h.session.refresh(true);expect(h.read).toHaveBeenCalledWith({id:'2',context});});
 it('only selects the unique active record after every page has arrived',async()=>{const h=harness([page([item('1',true)],{status:'incomplete',nextCursor:'1'}),page([item('2')])]);await h.session.refresh(true);expect(h.list).toHaveBeenCalledTimes(2);expect(h.read).toHaveBeenCalledWith({id:'2',context});});
 it.each([[],[item('1',true)],[item('1'),item('2')]].map(items=>[items]))('does not pick an arbitrary default %j',async items=>{const h=harness([page(items)]);await h.session.refresh(true);expect(h.read).not.toHaveBeenCalled();});
 it('does not auto-select from incomplete metadata',async()=>{const h=harness([page([item('1')],{status:'incomplete'})]);await h.session.refresh(true);expect(h.read).not.toHaveBeenCalled();expect(h.session.state.status).toBe('incomplete');});
 it('refreshes the catalogue without replacing a draft',async()=>{const h=harness([page([item('1')]),page([item('1'),item('2')])]);await h.session.refresh(true);h.load.mockClear();await h.session.refresh();expect(h.load).not.toHaveBeenCalled();expect(h.session.state.snapshot?.id).toBe('1');});
 it('cancels dirty switches without loading a new record',async()=>{const h=harness([page([item('1')])]);await h.session.refresh(true);h.beforeReplace.mockResolvedValue(false);h.read.mockClear();expect(await h.session.open('2')).toBe(false);expect(h.read).not.toHaveBeenCalled();expect(h.session.state.snapshot?.id).toBe('1');});
 it('ignores reversed selection responses and closure during loading',async()=>{
  const h=harness([page([item('1',true),item('2',true)])]);await h.session.refresh();
  let release!:(v:any)=>void;h.read.mockImplementationOnce(()=>new Promise(r=>{release=r;}));
  const old=h.session.open('1');await Promise.resolve();await h.session.open('2');
  release({ok:true,data:{status:'complete',snapshot:snapshot('1'),context}});await old;expect(h.session.state.snapshot?.id).toBe('2');
  h.read.mockImplementationOnce(()=>new Promise(r=>{release=r;}));const closing=h.session.open('1');await Promise.resolve();h.session.dispose();h.load.mockClear();release({ok:true,data:{status:'complete',snapshot:snapshot('1'),context}});await closing;expect(h.load).not.toHaveBeenCalled();
 });
 it('detaches a target if account or role changes, retaining the editor contents',async()=>{const h=harness([page([item('1')]),page([item('1')],{context:{...context,roleId:'4'}})]);await h.session.refresh(true);h.load.mockClear();await h.session.refresh();expect(h.session.state.snapshot).toBeNull();expect(h.load).not.toHaveBeenCalled();});
 it('does not let an older selection change the newer selection account context',async()=>{
  const h=harness([page([item('1',true),item('2',true)])]);await h.session.refresh();
  const oldReply=deferredRead();h.read.mockReturnValueOnce(oldReply.promise);
  const old=h.session.open('1');await Promise.resolve();await h.session.open('2');
  oldReply.resolve({ok:true,data:{status:'unavailable',snapshot:null,context:{...context,roleId:'4'}}});
  expect(await old).toBe(false);expect(h.session.state.context).toEqual(context);expect(h.session.state.snapshot?.id).toBe('2');
  expect(h.session.state.error).toBeNull();expect(h.session.state.busy).toBe(false);expect(h.load).toHaveBeenCalledExactlyOnceWith(snapshot('2').source,snapshot('2').source);
 });
 it.each(['denied','transport','exception'] as const)('ignores an old selection %s error after a newer selection succeeds',async failure=>{
  const h=harness([page([item('1',true),item('2',true)])]);await h.session.refresh();
  const oldReply=deferredRead();h.read.mockReturnValueOnce(oldReply.promise);
  const old=h.session.open('1');await Promise.resolve();await h.session.open('2');
  if(failure==='exception')oldReply.reject(new Error('late failure'));
  else oldReply.resolve(failure==='denied'?{ok:true,data:{status:'denied',snapshot:null,context}}:{ok:false,error:'late transport failure'});
  expect(await old).toBe(false);expect(h.session.state.error).toBeNull();expect(h.session.state.snapshot?.id).toBe('2');expect(h.session.state.busy).toBe(false);
 });
 it.each([{...context,roleId:'4'},{...context,accountId:'otheraccount'}])('does not merge a subsequent page from a changed context %j',async changedContext=>{
  const initial=Array.from({length:50},(_,index)=>page(Array.from({length:100},(_,row)=>item(String(index*100+row+1),true)),{status:'incomplete',nextCursor:String((index+1)*100)}));
  const h=harness([...initial,page([item('5001',true)],{context:changedContext})]);
  await h.session.refresh();expect(h.session.state.nextCursor).toBe('5000');await h.session.open('1');h.load.mockClear();
  await h.session.refresh(false,true);
  expect(h.list).toHaveBeenLastCalledWith({cursor:'5000',pageSize:100});expect(h.session.state.items).toEqual([]);
  expect(h.session.state.context).toEqual(changedContext);expect(h.session.state.snapshot).toBeNull();expect(h.session.state.status).toBe('incomplete');
  expect(h.session.state.nextCursor).toBeNull();expect(h.load).not.toHaveBeenCalled();
 });
 it('clears the selection busy state when a fresh catalogue cancels an in-flight read by changing role',async()=>{
  const changedContext={...context,roleId:'4'};const h=harness([page([item('1',true)]),page([item('2',true)],{context:changedContext})]);await h.session.refresh();
  const oldReply=deferredRead();h.read.mockReturnValueOnce(oldReply.promise);const old=h.session.open('1');await Promise.resolve();
  expect(h.session.state.busy).toBe(true);await h.session.refresh();
  oldReply.resolve({ok:true,data:{status:'complete',snapshot:snapshot('1'),context}});await old;
  expect(h.session.state.context).toEqual(changedContext);expect(h.session.state.snapshot).toBeNull();expect(h.session.state.busy).toBe(false);expect(h.load).not.toHaveBeenCalled();
 });
 it('does not let a stale comparison read exception overwrite the fresh context-change notice',async()=>{
  const changedContext={...context,roleId:'4'};const h=harness([page([item('1',true)]),page([item('2',true)],{context:changedContext})]);await h.session.refresh();
  const oldReply=deferredRead();h.read.mockReturnValueOnce(oldReply.promise);const old=h.session.read('1');await h.session.refresh();
  oldReply.reject(new Error('old comparison failed'));expect(await old).toBeNull();expect(h.session.state.error).toBe('context');expect(h.session.state.context).toEqual(changedContext);
 });
 it('keeps local source exact when explicitly attaching a target',async()=>{const h=harness([page([item('1')])]);await h.session.refresh();await h.session.attach('1','{ "big": 9007199254740993123 }');expect(h.load).toHaveBeenLastCalledWith('{ "big": 9007199254740993123 }',snapshot('1').source);});
 it('restores a backup into an explicitly chosen target',async()=>{const h=harness([page([item('1'),item('2',true)])]);await h.session.refresh();await h.session.restore('2','1');expect(h.load).toHaveBeenCalledWith(snapshot('2').source,snapshot('1').source);expect(h.session.state.snapshot?.id).toBe('1');});
 it.each(['empty','denied','unavailable','incomplete'] as const)('retains the distinct catalogue state %s',async status=>{const h=harness([page([],{status})]);await h.session.refresh();expect(h.session.state.status).toBe(status);});
});
describe('FSM version proposals',()=>{
 it('uses recognized family versions only, excluding backups and similarly named legacy records',()=>{
  const base=item('1');const version={...item('2',true),externalId:'raccodeck:fsm:v1:1:version:2:source:1',version:{kind:'version' as const,familyId:'1',sourceId:'1',version:2}};
  const nonce='46ca1e82-f732-4494-9238-19e18bf56a63';
  const backup={...item('3',true),externalId:`raccodeck:fsm:v1:1:backup:${nonce}:source:1`,version:{kind:'backup' as const,familyId:'1',sourceId:'1',nonce}};
  const proposal=proposeFsmVersion(base,[base,version,backup,{...item('4'),name:'Same name — v099'}]);
  expect(proposal.name).toBe('Same name — v003');expect(proposal.externalId).toBe('raccodeck:fsm:v1:1:version:3:source:1');
 });
 it('does not infer legacy families from names',()=>{const base={...item('7'),name:'Same name — v099'};expect(proposeFsmVersion(base,[base]).name).toBe('Same name — v099 — v002');});
});

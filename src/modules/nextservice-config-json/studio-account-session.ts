import type {BridgeResult} from '../../core/page-bridge/page-bridge';
import {
 buildFsmVersionExternalId,fsmConfigurationFamilyId,sameFsmConfigurationContext,
 type FsmConfigurationContext,type FsmConfigurationSummary,type FsmConfigurationSnapshot,
 type FsmConfigurationListOptions,type FsmConfigurationListResult,type FsmConfigurationReadOptions,type FsmConfigurationReadResult,
} from '../../core/page-bridge/fsm-configuration-contract';

export interface FsmAccountState {
 items:FsmConfigurationSummary[]; context:FsmConfigurationContext|null; snapshot:FsmConfigurationSnapshot|null;
 status:FsmConfigurationListResult['status']|'loading'; busy:boolean; error:Exclude<FsmConfigurationReadResult['status'],'complete'>|'context'|null;
 nextCursor:string|null;
}
interface AccountOptions {
 list:(options:FsmConfigurationListOptions)=>Promise<BridgeResult<FsmConfigurationListResult>>;
 read:(options:FsmConfigurationReadOptions)=>Promise<BridgeResult<FsmConfigurationReadResult>>;
 onLoad:(source:string,original:string)=>void;
 beforeReplace:()=>Promise<boolean>;
 isCurrent:()=>boolean;
}

/** Host-only ownership of account selection. The portable document engine has no account APIs. */
export class FsmAccountSession {
 readonly state:FsmAccountState={items:[],context:null,snapshot:null,status:'loading',busy:false,error:null,nextCursor:null};
 private catalogueRun=0; private selectionRun=0; private disposed=false;
 private listeners=new Set<()=>void>();
 constructor(private readonly options:AccountOptions){}
 subscribe(listener:()=>void){this.listeners.add(listener);listener();return()=>{this.listeners.delete(listener);};}
 private current(){return !this.disposed&&this.options.isCurrent();}
 private emit(){if(this.current())for(const listener of this.listeners)listener();}
 detach(){this.selectionRun++;this.state.snapshot=null;this.state.busy=false;this.emit();}
 dispose(){this.disposed=true;this.catalogueRun++;this.selectionRun++;this.listeners.clear();}
 private adoptContext(context:FsmConfigurationContext|null){
  if(this.state.context&&(!context||!sameFsmConfigurationContext(this.state.context,context))){
   this.selectionRun++;this.state.snapshot=null;this.state.busy=false;this.state.error='context';
  }
  this.state.context=context;
 }
 async refresh(autoSelect=false,more=false):Promise<void>{
  const run=++this.catalogueRun;
  this.state.status='loading';this.emit();
  let items=more?[...this.state.items]:[],cursor=more?this.state.nextCursor:undefined;
  let context:FsmConfigurationContext|null=more?this.state.context:null,currentRecordId:string|undefined;
  const cursors=new Set<string>();let result:FsmConfigurationListResult|undefined;
  try{
   for(let page=0;page<50;page++){
    const response=await this.options.list({...(cursor?{cursor}:{}),pageSize:100});
    if(!this.current()||run!==this.catalogueRun)return;
    if(!response.ok){this.state.status='unavailable';this.emit();return;}
    result=response.data;
    if(context&&result.context&&!sameFsmConfigurationContext(context,result.context)){
     this.adoptContext(result.context);this.state.items=[];this.state.nextCursor=null;this.state.status='incomplete';this.emit();return;
    }
    context=result.context;currentRecordId??=result.currentRecordId;
    if(result.status==='denied'||result.status==='unavailable'){items=[];break;}
    const ids=new Set(items.map(item=>item.id));
    if(result.items.some(item=>ids.has(item.id))){result={...result,status:'incomplete',nextCursor:null};break;}
    items.push(...result.items);
    if(!result.nextCursor)break;
    if(cursors.has(result.nextCursor)){result={...result,status:'incomplete',nextCursor:null};break;}
    cursors.add(result.nextCursor);cursor=result.nextCursor;
   }
  }catch{if(this.current()&&run===this.catalogueRun){this.state.status='unavailable';this.emit();}return;}
  if(!result||!this.current()||run!==this.catalogueRun)return;
  this.adoptContext(context);this.state.items=items;this.state.status=result.status==='empty'&&items.length?'complete':result.status;this.state.nextCursor=result.nextCursor;this.emit();
  if(autoSelect&&!this.state.snapshot&&context){
   const active=items.filter(item=>!item.isInactive);
   const id=currentRecordId??(result.status==='complete'&&active.length===1?active[0].id:undefined);
   if(id)await this.open(id);
  }
 }
 async read(id:string,stillCurrent:()=>boolean=()=>true):Promise<FsmConfigurationSnapshot|null>{
  const context=this.state.context;if(!context||!this.current())return null;
  try{
   const result=await this.options.read({id,context});
   if(!this.current()||!stillCurrent()||!this.state.context||!sameFsmConfigurationContext(context,this.state.context))return null;
   if(result.ok&&result.data.context&&!sameFsmConfigurationContext(context,result.data.context)){
    this.adoptContext(result.data.context);this.state.status='incomplete';this.emit();return null;
   }
   if(!result.ok||result.data.status!=='complete'||!result.data.snapshot){this.state.error=result.ok?(result.data.status==='complete'?'incomplete':result.data.status):'unavailable';return null;}
   if(!this.state.context||!sameFsmConfigurationContext(this.state.context,result.data.snapshot.context)||result.data.snapshot.id!==id)return null;
   return result.data.snapshot;
  }catch{if(this.current()&&stillCurrent()&&this.state.context&&sameFsmConfigurationContext(context,this.state.context))this.state.error='unavailable';return null;}
 }
 async open(id:string):Promise<boolean>{return this.replace(id);}
 async attach(id:string,source:string):Promise<boolean>{return this.replace(id,source,true);}
 private async replace(id:string,source?:string,attach=false):Promise<boolean>{
  const run=++this.selectionRun;
  if(!attach&&!await this.options.beforeReplace())return false;
  if(!this.current()||run!==this.selectionRun)return false;
  this.state.busy=true;this.state.error=null;this.emit();
  try{
   const snapshot=await this.read(id,()=>run===this.selectionRun);
   if(!snapshot||!this.current()||run!==this.selectionRun)return false;
   this.state.snapshot=snapshot;this.options.onLoad(source??snapshot.source,snapshot.source);return true;
  }finally{if(this.current()&&run===this.selectionRun){this.state.busy=false;this.emit();}}
 }
 async restore(backupId:string,targetId:string):Promise<boolean>{
  const run=++this.selectionRun;if(!await this.options.beforeReplace())return false;
  if(!this.current()||run!==this.selectionRun)return false;
  this.state.busy=true;this.emit();
  try{
   const backup=await this.read(backupId,()=>run===this.selectionRun);if(!backup||!this.current()||run!==this.selectionRun)return false;
   const target=await this.read(targetId,()=>run===this.selectionRun);if(!target||!this.current()||run!==this.selectionRun)return false;
   this.state.snapshot=target;this.options.onLoad(backup.source,target.source);return true;
  }finally{if(this.current()&&run===this.selectionRun){this.state.busy=false;this.emit();}}
 }
 acceptSnapshot(snapshot:FsmConfigurationSnapshot){
  if(!this.current()||!this.state.context||!sameFsmConfigurationContext(this.state.context,snapshot.context))return;
  this.state.snapshot=snapshot;const index=this.state.items.findIndex(item=>item.id===snapshot.id);
  if(index<0)this.state.items.push(snapshot);else this.state.items[index]=snapshot;this.emit();
 }
}

export function proposeFsmVersion(base:FsmConfigurationSummary,items:readonly FsmConfigurationSummary[]){
 const familyId=fsmConfigurationFamilyId(base);
 const next=Math.max(1,...items.flatMap(item=>item.version?.kind==='version'&&item.version.familyId===familyId?[item.version.version]:[]))+1;
 if(!Number.isSafeInteger(next))throw new Error('FSM version counter exhausted.');
 const root=items.find(item=>item.id===familyId);
 const baseName=root?.name??(base.version?.kind==='version'?base.name.replace(/ — v\d+$/,''):base.name);
 const suffix=` — v${String(next).padStart(3,'0')}`;
 return {name:baseName.slice(0,300-suffix.length)+suffix,externalId:buildFsmVersionExternalId({kind:'version',familyId,version:next,sourceId:base.id})};
}

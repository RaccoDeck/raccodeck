import type {BridgeResult} from '../../core/page-bridge/page-bridge';
import {expectedFromSnapshot,fsmMutationPayloadHash,validateFsmMutationOperation,type FsmMutationOperation,type FsmMutationProposal,type FsmMutationResult} from '../../core/page-bridge/fsm-mutation-contract';
import type {FsmConfigurationSnapshot} from '../../core/page-bridge/fsm-configuration-contract';
import {PAGE_WRITE_MAX_PAYLOAD_BYTES} from '../../core/messaging/page-write-operations';
import type {beginHighRiskAction,completeHighRiskAction,HighRiskAuditEntryV2} from '../../core/storage/write-power-mode';
import type {FsmStudioState} from './studio';
import {parseFsmDocument} from './studio-document';
import {isHighRiskAuditEntryV2} from '../../core/storage/high-risk-audit';

export interface FsmRecovery {operation:FsmMutationOperation;intent:HighRiskAuditEntryV2;draft:string;originalSource:string;}
export interface FsmActionResult {ok:boolean;code:'saved'|'review'|'busy'|'limits'|'audit'|'auditFinal'|'recoveryStorage'|'unknown'|'mismatch'|'collision'|'blocked'|'partial';result?:FsmMutationResult;}
export type FsmMutationProgress='audit'|'draft'|'submit'|'recover'|'reread'|'finalize';
interface MutationOptions {
 onProgress?:(phase:FsmMutationProgress|null)=>void;
 begin:typeof beginHighRiskAction;complete:typeof completeHighRiskAction;
 readAudit?:()=>Promise<readonly unknown[]>;
 run:(operation:FsmMutationOperation)=>Promise<BridgeResult<FsmMutationResult>>;
 read:(id:string)=>Promise<FsmConfigurationSnapshot|null>;
 getState:()=>FsmStudioState;isCurrent:()=>boolean;
 persist:(recovery:FsmRecovery)=>Promise<void>;clear:(recovery:FsmRecovery)=>Promise<void>;
 onSaved:(snapshot:FsmConfigurationSnapshot,recovery:FsmRecovery)=>void;
}
/** Reviews live in the UI; the dispatch boundary rechecks revision and records intent durably. */
export class FsmAccountMutations {
 busy=false;recovery:FsmRecovery|null=null;
 constructor(private readonly options:MutationOptions){}
 private reviewed(proposal:FsmMutationProposal,revision:number){
  const draft=this.options.getState();
  return this.options.isCurrent()&&draft.revision===revision&&draft.valid
   &&parseFsmDocument(draft.source).valid
   &&(proposal.kind==='fsmConfigurationActivate'?!draft.dirty:proposal.source===draft.source)
   &&(proposal.kind!=='fsmConfigurationUpdateWithBackup'||proposal.beforeSource===draft.originalSource);
 }
 async execute(proposal:FsmMutationProposal,revision:number):Promise<FsmActionResult>{
  if(this.busy||this.recovery)return {ok:false,code:'busy'};
  if('native' in proposal)return {ok:false,code:'review'};
  if(!this.reviewed(proposal,revision))return {ok:false,code:'review'};
  const payloadHash=fsmMutationPayloadHash(proposal);
  const sample={...proposal,audit:{intentId:'fsm-preflight',payloadHash}} as FsmMutationOperation;
  if(!validateFsmMutationOperation(sample)||new TextEncoder().encode(JSON.stringify(sample)).byteLength>PAGE_WRITE_MAX_PAYLOAD_BYTES)return {ok:false,code:'limits'};
  this.busy=true;
  try{
   this.options.onProgress?.('audit');
   let intent:HighRiskAuditEntryV2;
   try{
    intent=await this.options.begin({actionId:proposal.kind,featureId:'nextservice-config-json',operation:proposal.kind,
     pageUrl:proposal.url,targetUrl:proposal.url,target:`customrecord_nx_configuration:${proposal.expected.id}`,role:proposal.context.roleId,riskLevel:'write',
     safeguards:{backup:{state:'not-created',hash:'not-applicable'},dryRun:false,payload:{hash:payloadHash as `sha256:${string}`,marker:`fsm:${proposal.operationId}`}}});
   }catch{return {ok:false,code:'audit'};}
   if(!this.reviewed(proposal,revision)){
    await this.options.complete(intent,{status:'cancelled',result:'FSM review or editor context changed before dispatch.'}).catch(()=>undefined);
    return {ok:false,code:'review'};
   }
   const operation={...proposal,audit:{intentId:intent.id,payloadHash}} as FsmMutationOperation;
   const state=this.options.getState();
   const recovery:FsmRecovery={operation,intent,draft:state.source,originalSource:state.originalSource};
   this.options.onProgress?.('draft');
   try{await this.options.persist(recovery);}catch{
    await this.options.complete(intent,{status:'blocked',result:'FSM recovery draft could not be stored; no write dispatched.'}).catch(()=>undefined);
    return {ok:false,code:'recoveryStorage'};
   }
   if(!this.reviewed(proposal,revision)){
    await this.options.clear(recovery).catch(()=>undefined);
    await this.options.complete(intent,{status:'cancelled',result:'FSM context changed before dispatch.'}).catch(()=>undefined);
    return {ok:false,code:'review'};
   }
   this.recovery=recovery;
   return await this.dispatch(recovery,false);
  }finally{this.busy=false;this.options.onProgress?.(null);}
 }
 async recover():Promise<FsmActionResult>{
  if(this.busy||!this.recovery)return {ok:false,code:'busy'};
  if(!this.options.isCurrent())return {ok:false,code:'blocked'};
  this.busy=true;try{return await this.dispatch(this.recovery,true);}finally{this.busy=false;this.options.onProgress?.(null);}
 }
 private async dispatch(recovery:FsmRecovery,recoverOnly:boolean):Promise<FsmActionResult>{
  // A persisted proposal carries no authority to reuse an earlier native root.
  const {native:_oldLifetime,...semantic}=recovery.operation;
  recovery.operation=semantic;
  const operation={...semantic,...(recoverOnly?{recoverOnly:true}:{})};
  this.options.onProgress?.(recoverOnly?'recover':'submit');
  let response:BridgeResult<FsmMutationResult>;
  try{response=await this.options.run(operation);}catch{response={ok:false,error:'FSM acknowledgement unavailable.'};}
  if(!response.ok){
   await this.finishAudit(recovery,'timeout','FSM acknowledgement unavailable; recovery required.');
   return {ok:false,code:'unknown'};
  }
  const result=response.data;
  if(result.status!=='success'&&result.status!=='recovered'){
   const auditStatus=result.status==='blocked'||result.status==='collision'?'blocked':'delegated-unobservable';
   const finalized=await this.finishAudit(recovery,auditStatus,`FSM ${result.status}; ${result.outcome}.`);
   if(finalized&&((result.status==='blocked'||result.status==='collision')&&result.outcome==='unchanged'||result.status==='collision'&&result.outcome==='version-created'))await this.clearRecovery();
   return {ok:false,code:result.status==='collision'?'collision':result.status==='blocked'?'blocked':result.status==='partial'?'partial':'unknown',result};
  }
  if(result.outcome==='unchanged'||result.outcome==='compensated'){
   const finalized=await this.finishAudit(recovery,'blocked',`FSM recovery verified ${result.outcome}.`);if(finalized)await this.clearRecovery();
   return {ok:false,code:'blocked',result};
  }
  if(!this.options.isCurrent())return {ok:false,code:'unknown',result};
  this.options.onProgress?.('reread');
  const id=operation.kind==='fsmConfigurationCreateVersion'?result.versionId:operation.expected.id;
  const snapshot=id?await this.options.read(id):null;
  const expected=operation.kind==='fsmConfigurationUpdateWithBackup'
   ? {...operation.expected,sourceHash:expectedFromSnapshot({...operation.expected,source:operation.source}).sourceHash}
   :operation.kind==='fsmConfigurationCreateVersion'
    ?{...operation.expected,id,name:operation.version.name,externalId:operation.version.externalId,isInactive:true,sourceHash:expectedFromSnapshot({...operation.expected,source:operation.source}).sourceHash}
    :{...operation.expected,isInactive:false};
  const actual=snapshot?expectedFromSnapshot(snapshot):null;
  if(!this.options.isCurrent()||!snapshot||!actual||snapshot.context.accountId!==operation.context.accountId||snapshot.context.roleId!==operation.context.roleId
   ||(['id','name','externalId','isInactive','sourceHash'] as const).some(key=>actual[key]!==expected[key])
   ||(operation.kind!=='fsmConfigurationActivate'&&snapshot.source!==operation.source)){
   await this.finishAudit(recovery,'delegated-unobservable','FSM exact reread unavailable or divergent; draft retained.');
   return {ok:false,code:'mismatch',result};
  }
  this.options.onSaved(snapshot,recovery);
  this.options.onProgress?.('finalize');
  const auditComplete=await this.finishAudit(recovery,'success',`FSM ${result.outcome} and exact reread verified.`,Boolean(result.backupId));
  if(auditComplete){await this.clearRecovery();return {ok:true,code:'saved',result};}
  return {ok:true,code:'auditFinal',result};
 }
 private async finishAudit(recovery:FsmRecovery,status:'success'|'blocked'|'timeout'|'delegated-unobservable',result:string,backup=false){
  // Recovery can follow an already-terminal timeout. Its original durable intent
  // remains available to the background verifier; do not rewrite terminal audit history.
  try{
   if(recovery.intent.status!=='intent-recorded'&&recovery.intent.status!=='delegation-authorized')return true;
   recovery.intent=await this.options.complete(recovery.intent,{status,result,safeguards:{...recovery.intent.safeguards,backup:backup?{state:'created',hash:recovery.operation.expected.sourceHash as `sha256:${string}`}:{state:'unknown',hash:'unknown'}}});
   await this.options.persist(recovery);return true;
  }catch{
   // A terminal audit may have reached durable storage even when its reply was
   // lost. Reconcile that exact intent rather than resending a stale transition.
   try{
    const matches=(await this.options.readAudit?.()??[]).filter(isHighRiskAuditEntryV2).filter(entry=>entry.id===recovery.intent.id);
    const stored=matches.length===1?matches[0]:undefined,prior=recovery.intent;
    const keys=['account','actionId','environment','featureId','operation','pageUrl','profile','riskLevel','role','targetLabel','targetUrl','timestamp'] as const;
    if(!stored||stored.status==='intent-recorded'||stored.status==='delegation-authorized'||keys.some(key=>stored[key]!==prior[key])
     ||stored.safeguards.payload.hash!==recovery.operation.audit.payloadHash||stored.safeguards.payload.marker!==`fsm:${recovery.operation.operationId}`)return false;
    recovery.intent=stored;await this.options.persist(recovery);return true;
   }catch{return false;}
  }
 }
 private async clearRecovery(){try{if(this.recovery)await this.options.clear(this.recovery);this.recovery=null;}catch{/* Keep recovery visible until durable cleanup succeeds. */}}
}

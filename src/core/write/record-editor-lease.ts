import { browser } from 'wxt/browser';
import type { RecordWriteOperation } from '../page-bridge/page-write-runner';
import { sha256JsonAuditHash } from '../security/hash';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { evaluateFeatureExclusion, FEATURE_EXCLUSION_POLICY_SETTING_KEY, parseFeatureExclusionPolicyJson, ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID } from '../storage/feature-exclusions';
import { isHighRiskAuditEntryV2, sanitizeHighRiskAuditUrl } from '../storage/high-risk-audit';
import { stringIdRoleSignature } from './automated-string-id-lease';
export interface RecordEditorScopedWrite {
 kind:'recordEditorScopedWrite'; phase:'capture'|'execute'|'release'; leaseId:string; intentId:string; issuedAt:number; expiresAt:number;
 url:string; role:string; ownerHostId:''|'nsp-command-center'; actionId:string; auditOperation:string; target:string; marker:string; payloadHash:string;
 operations:RecordWriteOperation[]; index:number; markerFieldId:string;
}
const object=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const isRecordEditorScopedWrite=(v:unknown):v is RecordEditorScopedWrite=>object(v)&&v.kind==='recordEditorScopedWrite';
export const recordEditorCurrent=(v:RecordEditorScopedWrite)=>Date.now()>=v.issuedAt&&Date.now()<v.expiresAt;
export function recordEditorPayload(operations:readonly RecordWriteOperation[]){return operations.map(o=>o.kind==='recordDelete'?{kind:o.kind,recordId:o.recordId,recordType:o.recordType}:{afterValue:o.afterValue,beforeValue:o.beforeValue,fieldId:o.fieldId,kind:o.kind,line:o.kind==='sublistField'?o.line:undefined,recordId:o.recordId,recordType:o.recordType,sublistId:o.kind==='sublistField'?o.sublistId:undefined});}
export function validateRecordEditorScopedWrite(v:unknown,validate:(v:unknown)=>boolean):v is RecordEditorScopedWrite{
 if(!object(v)||Object.keys(v).sort().join(',')!==['kind','phase','leaseId','intentId','issuedAt','expiresAt','url','role','ownerHostId','actionId','auditOperation','target','marker','payloadHash','operations','index','markerFieldId'].sort().join(',')
 ||v.kind!=='recordEditorScopedWrite'||!['capture','execute','release'].includes(v.phase)||!/^nsp_re_[a-f0-9]{32}$/.test(v.leaseId)||!/^hra2:[a-zA-Z0-9_:-]{1,255}$/.test(v.intentId)
 ||!Number.isSafeInteger(v.issuedAt)||!Number.isSafeInteger(v.expiresAt)||v.expiresAt<=v.issuedAt||v.expiresAt-v.issuedAt>30000||typeof v.url!=='string'||!matchesNetSuiteMatchPatterns(v.url)
 ||typeof v.role!=='string'||v.role.length>256||!['','nsp-command-center'].includes(v.ownerHostId)||!['apply-body-field','apply-sublist-field','apply-record-template','apply-sublist-batch','apply-record-object-json','delete-disposable-record'].includes(v.actionId)
 ||typeof v.auditOperation!=='string'||typeof v.target!=='string'||v.target.length>512||typeof v.marker!=='string'||v.marker.length>256||typeof v.markerFieldId!=='string'
 ||!Array.isArray(v.operations)||v.operations.length<1||v.operations.length>250||!Number.isSafeInteger(v.index)||v.index<0||v.index>=v.operations.length)return false;
 const first=v.operations[0];if(!v.operations.every((o:any)=>object(o)&&['bodyField','sublistField','recordDelete'].includes(o.kind)&&validate(o)&&o.url===v.url&&o.recordId===first.recordId&&o.recordType===first.recordType))return false;
 if(v.operations.some((o:any)=>o.kind==='recordDelete')&&(v.operations.length!==1||v.actionId!=='delete-disposable-record'||!/^NSP-UAT-\d{8}-\d{4}-[a-z0-9-]+$/i.test(v.marker)||!/^\w{1,100}$/.test(v.markerFieldId)))return false;
 const family:Record<string,string>={'apply-body-field':'bodyField','apply-sublist-field':'sublistField','apply-record-template':'recordTemplateApply','apply-sublist-batch':'recordSublistBatchApply','apply-record-object-json':'recordTemplateApply','delete-disposable-record':'recordDelete'};
 if(v.auditOperation!==family[v.actionId]||v.actionId==='apply-body-field'&&(v.operations.length!==1||first.kind!=='bodyField')||v.actionId==='apply-sublist-field'&&(v.operations.length!==1||first.kind!=='sublistField')||v.actionId==='apply-sublist-batch'&&v.operations.some((o:any)=>o.kind!=='sublistField')||['apply-record-template','apply-record-object-json'].includes(v.actionId)&&v.operations.some((o:any)=>o.kind!=='bodyField'))return false;
 return v.payloadHash===sha256JsonAuditHash(recordEditorPayload(v.operations));
}
const leases=new Map<string,()=>boolean>();
export function recordEditorLeaseError(op:RecordEditorScopedWrite){return op.phase==='release'||recordEditorCurrent(op)&&leases.get(op.leaseId)?.()?undefined:'The reviewed Editor lifetime is no longer current.';}
export function registerRecordEditorLease(root:HTMLElement,signal:AbortSignal,current:()=>boolean,url:string){
 const doc=document.documentElement,parent=root.parentNode,tree=root.getRootNode(),host=tree instanceof ShadowRoot?tree.host:null,hostParent=host?.parentNode,role=stringIdRoleSignature();
 if(root.ownerDocument!==document||!parent||!browser.storage.onChanged?.addListener||tree!==document&&(!(tree instanceof ShadowRoot)||tree.mode!=='open'||host?.id!=='nsp-command-center'||document.getElementById(host.id)!==host))return;
 let frame:Element|null;try{frame=window.frameElement;}catch{return;}
 const leaseId='nsp_re_'+crypto.randomUUID().replace(/-/g,''),marker=document.createElement('span'),issuedAt=Date.now();let revoked=false;
 marker.id=leaseId;marker.hidden=true;marker.setAttribute('data-nsp-editor',leaseId);marker.setAttribute('data-nsp-editor-role',role);
 const valid=()=>{try{return !revoked&&!signal.aborted&&current()&&root.isConnected&&root.parentNode===parent&&parent.isConnected&&document.documentElement===doc&&location.href===url&&root.getRootNode()===tree&&stringIdRoleSignature()===role&&window.frameElement===frame&&(!frame||frame.isConnected&&'contentDocument'in frame&&frame.contentDocument===document)&&(!host||host.isConnected&&host.parentNode===hostParent&&document.getElementById('nsp-command-center')===host&&host.shadowRoot===tree);}catch{return false;}};
 if(!valid())return;
 const revoke=()=>{if(revoked)return;revoked=true;leases.delete(leaseId);marker.remove();observer.disconnect();signal.removeEventListener('abort',revoke);browser.storage.onChanged.removeListener(storage);window.removeEventListener('popstate',check);root.removeEventListener('input',check);root.removeEventListener('change',check);};
 const check=()=>{if(!valid())revoke();};const storage=(changes:Record<string,unknown>,area:string)=>{if(area==='local'&&('featureToggles'in changes||'featureSettings'in changes))revoke();};const observer=new MutationObserver(check);
 root.append(marker);observer.observe(document,{subtree:true,childList:true,attributes:true});if(tree!==document)observer.observe(tree,{subtree:true,childList:true,attributes:true});signal.addEventListener('abort',revoke,{once:true});browser.storage.onChanged.addListener(storage);window.addEventListener('popstate',check);root.addEventListener('input',check);root.addEventListener('change',check);
 leases.set(leaseId,()=>{check();return valid()&&marker.parentNode===root&&(tree as Document|ShadowRoot).getElementById(leaseId)===marker;});
 return {leaseId,issuedAt,expiresAt:issuedAt+30000,ownerHostId:host?'nsp-command-center' as const:'' as const,revoke};
}
export async function recordEditorAuthorizationError(op:RecordEditorScopedWrite){
 if(!recordEditorCurrent(op))return 'Editor lifetime expired.';if(op.phase==='release')return;
 try{const state=await browser.storage.local.get(['featureToggles','featureSettings','highRiskAuditLog']);
 if(!recordEditorCurrent(op)||!object(state.featureToggles)||state.featureToggles['record-editor-power-mode']!==true)return 'Record Editor is disabled or expired.';
 const audit=Array.isArray(state.highRiskAuditLog)?state.highRiskAuditLog.find(e=>isHighRiskAuditEntryV2(e)&&e.id===op.intentId):undefined;
 if(!isHighRiskAuditEntryV2(audit)||audit.status!=='intent-recorded'||audit.featureId!=='record-editor-power-mode'||audit.actionId!==op.actionId||audit.operation!==op.auditOperation||audit.targetLabel!==op.target||audit.role!==(op.role||'unknown')||audit.pageUrl!==sanitizeHighRiskAuditUrl(op.url)||audit.targetUrl!==sanitizeHighRiskAuditUrl(op.url)||audit.safeguards.payload.hash!==op.payloadHash||audit.safeguards.payload.marker!==op.marker||audit.safeguards.dryRun!==false||audit.riskLevel!==(op.actionId==='delete-disposable-record'?'destructive':'write')||Date.parse(audit.timestamp)<op.issuedAt-1000||Date.parse(audit.timestamp)>Date.now()+1000)return 'Matching recent Editor audit intent is unavailable.';
 if(state.featureToggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID]===true){const settings=state.featureSettings,raw=object(settings)&&object(settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID])?settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID][FEATURE_EXCLUSION_POLICY_SETTING_KEY]:undefined;
 if(raw!==undefined&&typeof raw!=='string')return 'Editor exclusion policy invalid.';const parsed=parseFeatureExclusionPolicyJson(raw);if(parsed.errors.length||(typeof raw==='string'&&raw.trim()&&JSON.parse(raw).rules.length!==parsed.policy.rules.length))return 'Editor exclusion policy invalid.';
 if(evaluateFeatureExclusion('record-editor-power-mode',parsed.policy,{...getNetSuiteUrlContext(op.url),role:op.role}).excluded)return 'Editor is excluded.';
 }return;
 }catch{return 'Editor authorization unavailable.';}
}

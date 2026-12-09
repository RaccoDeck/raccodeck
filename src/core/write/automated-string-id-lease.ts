import { browser } from 'wxt/browser';
import { sha256JsonAuditHash, sha256Hex16 } from '../security/hash';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { buildFeatureExclusionContext, evaluateFeatureExclusion, FEATURE_EXCLUSION_POLICY_SETTING_KEY, parseFeatureExclusionPolicyJson, ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID } from '../storage/feature-exclusions';
import { isHighRiskAuditEntryV2, sanitizeHighRiskAuditUrl } from '../storage/high-risk-audit';
export interface AutomatedStringIdOperation {
 kind:'automatedStringIdApply'; phase:'capture'|'execute'|'release'; leaseId:string; intentId:string;
 issuedAt:number; expiresAt:number; url:string; fieldId:string; nameId:string; nameValue:string; beforeValue:string; value:string; valueHash:string; payloadHash:string; role:string; ownerHostId:''|'nsp-command-center';
}
export interface AutomatedStringIdResult { kind:'automatedStringIdApply'; phase:'capture'|'execute'|'release'; leaseId:string; fieldId:string; value:string; applied:boolean; auditPending?:boolean; }
export interface AutomatedStringIdOwner { root:HTMLElement; signal:AbortSignal; isCurrent():boolean; }
const object=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z_][a-zA-Z0-9_-]{0,255}$/.test(v);
export const isAutomatedStringIdOperation=(v:unknown):v is AutomatedStringIdOperation=>object(v)&&v.kind==='automatedStringIdApply';
export const automatedStringIdPayloadHash=(fieldId:string,beforeValue:string,value:string)=>sha256JsonAuditHash({afterValue:value,beforeValue,fieldId});
export const automatedStringIdCurrent=(op:AutomatedStringIdOperation)=>Date.now()>=op.issuedAt&&Date.now()<op.expiresAt;
export function validateAutomatedStringIdOperation(v:unknown):v is AutomatedStringIdOperation {
 if(!object(v)||Object.keys(v).sort().join(',')!==['kind','phase','leaseId','intentId','issuedAt','expiresAt','url','fieldId','nameId','nameValue','beforeValue','value','valueHash','payloadHash','role','ownerHostId'].sort().join(',')
 ||v.kind!=='automatedStringIdApply'||!['capture','execute','release'].includes(v.phase)||!/^nsp_sid_[a-f0-9]{32}$/.test(v.leaseId)
 ||typeof v.intentId!=='string'||!/^hra2:[a-zA-Z0-9_:-]{1,255}$/.test(v.intentId)||!Number.isSafeInteger(v.issuedAt)||!Number.isSafeInteger(v.expiresAt)||v.expiresAt<=v.issuedAt||v.expiresAt-v.issuedAt>6000
 ||!id(v.fieldId)||!id(v.nameId)||v.fieldId===v.nameId||typeof v.nameValue!=='string'||!v.nameValue.trim()||v.nameValue.length>10000
 ||typeof v.beforeValue!=='string'||v.beforeValue.trim()!==''||typeof v.value!=='string'||!/[a-z0-9]/.test(v.value)||!/^[a-z0-9_]{1,60}$/.test(v.value)
 ||typeof v.role!=='string'||v.role.length>256||!['','nsp-command-center'].includes(v.ownerHostId)||typeof v.url!=='string'||!matchesNetSuiteMatchPatterns(v.url))return false;
 return v.valueHash===sha256Hex16(v.fieldId+'\n'+v.value+'\n'+v.value)&&v.payloadHash===automatedStringIdPayloadHash(v.fieldId,v.beforeValue,v.value);
}
export function validateAutomatedStringIdResult(op:AutomatedStringIdOperation,v:unknown):v is AutomatedStringIdResult {
 return object(v)&&Object.keys(v).sort().join(',')==='applied,fieldId,kind,leaseId,phase,value'&&v.kind===op.kind&&v.phase===op.phase&&v.leaseId===op.leaseId&&v.fieldId===op.fieldId&&v.value===(op.phase==='execute'?op.value:op.beforeValue)&&v.applied===(op.phase==='execute');
}
export function stringIdControl(fieldId:string):HTMLInputElement|undefined {
 if(!id(fieldId))return;const nodes=document.querySelectorAll('[id="'+fieldId+'"]');
 const node=nodes[0];return nodes.length===1&&node instanceof HTMLInputElement&&node.type!=='hidden'&&!node.disabled&&!node.readOnly?node:undefined;
}
export function stringIdRoleSignature():string {
 return ['[data-role-name]','[data-ns-role]','[aria-label*="role" i]','[title*="role" i]','#spn_cRR_d1'].map(selector=>{const node=document.querySelector(selector);return node?[node.textContent,node.getAttribute('data-role-name'),node.getAttribute('data-ns-role'),node.getAttribute('aria-label'),node.getAttribute('title')].join('\n'):'';}).join('\n');
}
const leases=new Map<string,()=>boolean>();
export function registerAutomatedStringIdLease(owner:AutomatedStringIdOwner,nameId:string,fieldId:string,nameValue:string,beforeValue:string,url:string) {
 const name=stringIdControl(nameId),target=stringIdControl(fieldId),root=document.documentElement,parent=owner.root.parentNode,role=stringIdRoleSignature();
 const tree=owner.root.getRootNode(),host=tree instanceof ShadowRoot?tree.host:null,hostParent=host?.parentNode;
 if(tree!==document&&(!(tree instanceof ShadowRoot)||tree.mode!=='open'||host?.id!=='nsp-command-center'||document.getElementById(host.id)!==host))return;
 const ownerHostId=host?'nsp-command-center' as const:'' as const;
 let frame:Element|null;try{frame=window.frameElement;}catch{return;}
 if(!name||!target||owner.root.ownerDocument!==document||!parent||!browser.storage.onChanged?.addListener)return;
 const leaseId='nsp_sid_'+crypto.randomUUID().replace(/-/g,''),marker=document.createElement('span');
 marker.id=leaseId;marker.hidden=true;marker.setAttribute('data-nsp-sid',leaseId);marker.setAttribute('data-nsp-sid-role',role);
 const issuedAt=Date.now();let revoked=false;
 const current=(checkValue=true)=>{try{return !revoked&&!owner.signal.aborted&&owner.isCurrent()&&owner.root.isConnected&&owner.root.parentNode===parent&&parent.isConnected&&document.documentElement===root&&root.isConnected&&location.href===url
 &&owner.root.getRootNode()===tree&&(!host||host.isConnected&&document.getElementById(ownerHostId)===host&&host.shadowRoot===tree&&host.parentNode===hostParent)
 &&window.frameElement===frame&&(!frame||frame.isConnected&&'contentDocument'in frame&&frame.contentDocument===document)
 &&stringIdControl(nameId)===name&&stringIdControl(fieldId)===target&&name.value===nameValue&&(!checkValue||target.value===beforeValue)&&stringIdRoleSignature()===role;}catch{return false;}};
 if(!current())return;
 const revoke=()=>{if(revoked)return;revoked=true;leases.delete(leaseId);marker.remove();observer.disconnect();owner.signal.removeEventListener('abort',revoke);browser.storage.onChanged.removeListener(storageChanged);window.removeEventListener('popstate',check);window.removeEventListener('hashchange',check);name.removeEventListener('input',check);target.removeEventListener('input',check);};
 const check=()=>{if(!current(false))revoke();};
 const storageChanged=(changes:Record<string,unknown>,area:string)=>{if(area==='local'&&('featureToggles'in changes||'featureSettings'in changes))revoke();};
 const observer=new MutationObserver(check);
 owner.root.append(marker);observer.observe(document,{subtree:true,childList:true,attributes:true});if(tree!==document)observer.observe(tree,{subtree:true,childList:true,attributes:true});owner.signal.addEventListener('abort',revoke,{once:true});browser.storage.onChanged.addListener(storageChanged);window.addEventListener('popstate',check);window.addEventListener('hashchange',check);name.addEventListener('input',check);target.addEventListener('input',check);
 const owned=()=>{check();return current()&&marker.parentNode===owner.root&&(tree as Document|ShadowRoot).getElementById(leaseId)===marker;};leases.set(leaseId,owned);
 return {leaseId,issuedAt,expiresAt:issuedAt+6000,ownerHostId,current:owned,revoke};
}
export function automatedStringIdLeaseError(op:AutomatedStringIdOperation):string|undefined {return op.phase==='release'||automatedStringIdCurrent(op)&&leases.get(op.leaseId)?.()?undefined:'The reviewed String ID panel or fields are no longer current.';}
export async function automatedStringIdAuthorizationError(op:AutomatedStringIdOperation):Promise<string|undefined>{
 if(!validateAutomatedStringIdOperation(op)||!automatedStringIdCurrent(op))return 'String ID request is invalid or expired.';
 if(op.phase==='release')return;
 try{
 const state=await browser.storage.local.get(['featureToggles','featureSettings','highRiskAuditLog']);
 if(!automatedStringIdCurrent(op)||!object(state.featureToggles)||state.featureToggles['automated-string-ids']!==true)return 'Automated String IDs is disabled or expired.';
 const audit=Array.isArray(state.highRiskAuditLog)?state.highRiskAuditLog.find(entry=>isHighRiskAuditEntryV2(entry)&&entry.id===op.intentId):undefined;
 if(!isHighRiskAuditEntryV2(audit)||audit.status!=='intent-recorded'||audit.featureId!=='automated-string-ids'||audit.actionId!=='apply-proposed-id'||audit.operation!=='fieldHelpSetValue'||audit.targetLabel!==op.fieldId
 ||audit.pageUrl!==sanitizeHighRiskAuditUrl(op.url)||audit.targetUrl!==sanitizeHighRiskAuditUrl(op.url)||audit.safeguards.payload.hash!==op.payloadHash||audit.safeguards.payload.marker!=='field:'+op.fieldId||audit.role!==(op.role||'unknown')
 ||Date.parse(audit.timestamp)<op.issuedAt-1000||Date.parse(audit.timestamp)>Date.now()+1000)return 'Matching recent String ID audit intent is unavailable.';
 if(state.featureToggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID]===true){
 const settings=state.featureSettings;const raw=object(settings)&&object(settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID])?settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID][FEATURE_EXCLUSION_POLICY_SETTING_KEY]:undefined;
 if(raw!==undefined&&typeof raw!=='string')return 'String ID exclusion policy is invalid.';
 const parsed=parseFeatureExclusionPolicyJson(raw);if(parsed.errors.length||(typeof raw==='string'&&raw.trim()&&JSON.parse(raw).rules.length!==parsed.policy.rules.length))return 'String ID exclusion policy is invalid.';
 for(const rule of parsed.policy.rules)if(evaluateFeatureExclusion('automated-string-ids',{rules:[{...rule,roles:undefined}]},getNetSuiteUrlContext(op.url)).excluded)return 'String ID is excluded or its role exclusion cannot be verified.';
 }
 return;
 }catch{return 'String ID authorization is unavailable.';}
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
const state=vi.hoisted(()=>({value:{} as Record<string,any>}));
vi.mock('wxt/browser',()=>({browser:{storage:{local:{get:async()=>state.value}}}}));
import { automatedStringIdAuthorizationError, automatedStringIdPayloadHash, validateAutomatedStringIdOperation, validateAutomatedStringIdResult, type AutomatedStringIdOperation } from '../src/core/write/automated-string-id-lease';
import { sha256Hex16 } from '../src/core/security/hash';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { validateWriteOperation, validatePageWriteOperationResult } from '../src/core/messaging/page-write-operations';
let operation:AutomatedStringIdOperation;
beforeEach(()=>{
 const issuedAt=Date.now();
 operation={kind:'automatedStringIdApply',phase:'execute',leaseId:'nsp_sid_'+'a'.repeat(32),intentId:'hra2:string-id-contract',issuedAt,expiresAt:issuedAt+6000,url:'https://12345.app.netsuite.com/app/center/card.nl',fieldId:'scriptid',nameId:'name',nameValue:'Customer',beforeValue:'',value:'customer',valueHash:sha256Hex16('scriptid\ncustomer\ncustomer'),payloadHash:automatedStringIdPayloadHash('scriptid','','customer'),role:'Administrator',ownerHostId:''};
 const audit=createHighRiskAuditEntryV2({id:operation.intentId,featureId:'automated-string-ids',actionId:'apply-proposed-id',operation:'fieldHelpSetValue',pageUrl:operation.url,targetUrl:operation.url,target:'scriptid',role:operation.role,riskLevel:'write',status:'intent-recorded',result:'Intent recorded',
 safeguards:{backup:{hash:'not-applicable',state:'not-created'},dryRun:false,payload:{hash:operation.payloadHash as `sha256:${string}`,marker:'field:scriptid'}}});
 state.value={featureToggles:{'automated-string-ids':true},highRiskAuditLog:[audit]};
});
describe('dedicated String ID typed domain',()=>{
 it('accepts the real producer category without claiming the Field Help feature',async()=>{
  expect(validateWriteOperation(operation)).toBe(true);expect(await automatedStringIdAuthorizationError(operation)).toBeUndefined();
  expect(state.value.highRiskAuditLog[0]).toMatchObject({featureId:'automated-string-ids',actionId:'apply-proposed-id',operation:'fieldHelpSetValue'});
 });
 it.each(['phase','extra','long','future','value','valueHash','payloadHash','before','same-field','selector','host'])('rejects malformed %s',async caseName=>{
  const op:any={...operation};
  if(caseName==='phase')op.phase='run';
  if(caseName==='extra')op.code='alert(1)';
  if(caseName==='long')op.expiresAt++;
  if(caseName==='future'){op.issuedAt+=10000;op.expiresAt+=10000;}
  if(caseName==='value')op.value='bad-script()';
  if(caseName==='valueHash')op.valueHash='0'.repeat(16);
  if(caseName==='payloadHash')op.payloadHash='sha256:'+'0'.repeat(64);
  if(caseName==='before')op.beforeValue='manual';
  if(caseName==='same-field')op.nameId=op.fieldId;
  if(caseName==='selector')op.fieldId='[name=other]';
  if(caseName==='host')op.ownerHostId='arbitrary';
  if(caseName!=='future')expect(validateWriteOperation(op)).toBe(false);
  expect(await automatedStringIdAuthorizationError(op)).toBeTruthy();
 });
 it.each(['feature','action','category','target','hash','role','terminal','missing','off','old','malformed-exclusion'])('refuses wrong real authority %s',async caseName=>{
  const audit=state.value.highRiskAuditLog[0];
  if(caseName==='feature')audit.featureId='advanced-field-help-panel';
  if(caseName==='action')audit.actionId='set-live-value';
  if(caseName==='category')audit.operation='bodyField';
  if(caseName==='target')audit.targetLabel='other';
  if(caseName==='hash')audit.safeguards.payload.hash='sha256:'+'0'.repeat(64);
  if(caseName==='role')audit.role='Other';
  if(caseName==='terminal')audit.status='success';
  if(caseName==='missing')state.value.highRiskAuditLog=[];
  if(caseName==='off')state.value.featureToggles['automated-string-ids']=false;
  if(caseName==='old')audit.timestamp=new Date(operation.issuedAt-2000).toISOString();
  if(caseName==='malformed-exclusion'){state.value.featureToggles['role-account-feature-exclusions']=true;state.value.featureSettings={'role-account-feature-exclusions':{policyJson:'{broken'}};}
  expect(await automatedStringIdAuthorizationError(operation)).toBeTruthy();
 });
 it.each(['leaseId','fieldId','phase','value','applied','extra'])('rejects mismatched result %s',field=>{
  const result:any={kind:operation.kind,phase:'execute',leaseId:operation.leaseId,fieldId:operation.fieldId,value:operation.value,applied:true};
  expect(validateAutomatedStringIdResult(operation,result)).toBe(true);
  if(field==='extra')result.code='unknown';else result[field]=field==='applied'?false:'wrong';
  expect(validatePageWriteOperationResult(operation,result)).toBe(false);
 });
});

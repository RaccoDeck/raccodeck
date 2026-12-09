import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ runtime: { id: 'preset-service', sendMessage: vi.fn() }, storage: { local: { get: vi.fn(), set: vi.fn() } }, getBrowserInfo: vi.fn(async()=>({name:'Chrome'})) }));
vi.mock('wxt/browser',()=>({browser:mock}));
import { createFeatureActivationService } from '../src/core/feature-activation-service';
import { FeatureStorageMutationExecutor, runFeatureStorageMutationInBackground } from '../src/core/storage/feature-storage-background';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import { runFeaturePresetTransaction } from '../src/core/storage/feature-storage-client';
import { createBrowserPermissionBroker } from '../src/core/permissions/browser-permission-broker';
import { createBrowserPermissionReservationCoordinator } from '../src/core/permissions/browser-permission-reservations';
import type { FeatureActivationDefinition } from '../src/core/feature-activation-policy';
const definitions: FeatureActivationDefinition[] = [{id:'launcher',riskLevel:'read',requiredFeatureIds:[],defaultEnabled:false},{id:'writer',riskLevel:'write',requiredFeatureIds:['launcher'],defaultEnabled:false,optionalPermissions:['contextMenus']}];
let state:Record<string,any>;
let executor:FeatureStorageMutationExecutor;
let calls:string[];
let granted:boolean;
const nativePermissions={contains:vi.fn(async()=>granted),remove:vi.fn(async()=>{granted=false;return true;}),request:vi.fn(()=>{calls.push('request');granted=true;return Promise.resolve(true);})};
const broker=createBrowserPermissionBroker(nativePermissions,{getInstallTimePermissions:()=>[]});
let sessionState:Record<string,unknown>={};
const reservations=createBrowserPermissionReservationCoordinator({
 get:async()=>structuredClone(sessionState),set:async(values)=>{Object.assign(sessionState,structuredClone(values));},
 remove:async(keys)=>{for(const key of Array.isArray(keys)?keys:[keys])delete sessionState[key];}
});
beforeEach(()=>{state={featureToggleMigrationVersion:FEATURE_TOGGLE_MIGRATION_VERSION};sessionState={};calls=[];granted=true;vi.clearAllMocks();mock.storage.local.get.mockImplementation(async(keys:string|string[])=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(k=>Object.hasOwn(state,k)).map(k=>[k,structuredClone(state[k])])));mock.storage.local.set.mockImplementation(async(values:object)=>{calls.push('write');Object.assign(state,structuredClone(values));});executor=new FeatureStorageMutationExecutor(mock.storage.local,definitions,async()=>granted,[]);mock.runtime.sendMessage.mockImplementation((request:any)=>runFeatureStorageMutationInBackground(request,{id:mock.runtime.id},executor));});
function service(){return createFeatureActivationService({definitions,permissionBroker:broker,permissionReservations:reservations,readToggles:async()=>({...state.featureToggles})});}
describe('preset service using real message/executor',()=>{
 it('previews without prompts or writes, cancels consent without claiming applied',async()=>{const s=service();const p=await s.previewFeaturePreset({writer:true});expect(p.slots.map(x=>x.featureId)).toContain('launcher');expect(calls).toEqual([]);const result=await s.applyFeaturePresetFromUserGesture(p,{confirmActivation:()=>false});expect(result.status).toBe('cancelled');expect(calls).toEqual([]);expect(state.featureToggles).toBeUndefined();});
 it('starts permission preflight synchronously then commits real dependencies',async()=>{const s=service();const p=await s.previewFeaturePreset({writer:true});const pending=s.applyFeaturePresetFromUserGesture(p,{confirmActivation:()=>true});expect(calls).toEqual(['request']);const result=await pending;expect(result).toMatchObject({status:'applied',acknowledged:true,verification:'verified'});expect(state.featureToggles).toEqual({launcher:true,writer:true});});
 it('uses strict preset transport instead of an empty success fallback',async()=>{mock.runtime.sendMessage.mockResolvedValueOnce({});await expect(runFeaturePresetTransaction({type:'feature.preset-preview',updates:{writer:true}})).rejects.toThrow();});
 it('cancels an asynchronous risk callback before requesting a grant', async()=>{
  const s=service(); const p=await s.previewFeaturePreset({writer:true});
  expect(await s.applyFeaturePresetFromUserGesture(p,{confirmActivation:(()=>Promise.resolve(true)) as never})).toMatchObject({status:'cancelled',acknowledged:false});
  expect(calls).toEqual([]);
 });
 it('reports grant denial as cancelled without writing dependencies', async()=>{
  const s=service(); const p=await s.previewFeaturePreset({writer:true});
  nativePermissions.request.mockResolvedValueOnce(false);
  expect(await s.applyFeaturePresetFromUserGesture(p,{confirmActivation:()=>true})).toMatchObject({status:'cancelled',acknowledged:false});
  expect(mock.storage.local.set).not.toHaveBeenCalled();
 });
 it('does not silently apply a preview after unrelated settings change', async()=>{
  const s=service(); const p=await s.previewFeaturePreset({writer:true}); state.featureSettings={future:{value:'newer'}};
  await expect(s.applyFeaturePresetFromUserGesture(p,{confirmActivation:()=>true})).rejects.toThrow();
  expect(state.featureToggles).toBeUndefined(); expect(state.featureSettings).toEqual({future:{value:'newer'}});
 });
 it('keeps a lost committed reply uncertain without fabricating state or replaying it', async()=>{
  const s=service(); const p=await s.previewFeaturePreset({writer:true});
  mock.runtime.sendMessage.mockImplementationOnce(async(request:any)=>{await runFeatureStorageMutationInBackground(request,{id:mock.runtime.id},executor);throw new Error('lost reply');});
  expect(await s.applyFeaturePresetFromUserGesture(p,{confirmActivation:()=>true})).toMatchObject({status:'uncertain',verification:'unknown',acknowledged:false});
  expect(state.featureToggles).toEqual({launcher:true,writer:true});expect(nativePermissions.remove).not.toHaveBeenCalled();
 });
 it('preserves acknowledged write metadata when its verification read fails', async()=>{
  const s=service(); const p=await s.previewFeaturePreset({writer:true});
  mock.storage.local.set.mockImplementationOnce(async(values:object)=>{Object.assign(state,structuredClone(values));mock.storage.local.get.mockRejectedValueOnce(new Error('post read failed'));});
  expect(await s.applyFeaturePresetFromUserGesture(p,{confirmActivation:()=>true})).toEqual({kind:'commit',status:'applied',verification:'unknown',acknowledged:true});
 });
 it('returns unchanged only from a real authoritative raw no-op', async()=>{
  state.featureToggles={launcher:false,writer:false};const s=service();const p=await s.previewFeaturePreset({launcher:false});
  expect(await s.applyFeaturePresetFromUserGesture(p)).toMatchObject({status:'unchanged',acknowledged:false,verification:'verified'});
  expect(mock.storage.local.set).not.toHaveBeenCalled();
 });
 it('restores absent slots through a fresh service gesture without replacing settings', async()=>{
  const s=service();const p=await s.previewFeaturePreset({writer:true});const applied=await s.applyFeaturePresetFromUserGesture(p,{confirmActivation:()=>true});
  state.featureSettings={future:{value:'preserved'}};const undo=await s.previewFeaturePresetRestore(applied.receiptToken!);
  expect(await s.applyFeaturePresetFromUserGesture(undo)).toMatchObject({status:'applied',verification:'verified'});
  expect(state.featureToggles).toEqual({});expect(state.featureSettings).toEqual({future:{value:'preserved'}});
 });
 it('compensates a granted stale apply only after a strict authoritative owner read',async()=>{
  granted=false;const s=service();const p=await s.previewFeaturePreset({writer:true});state.featureSettings={future:{value:'newer'}};
  await expect(s.applyFeaturePresetFromUserGesture(p,{confirmActivation:()=>true})).rejects.toThrow();
  expect(nativePermissions.remove).toHaveBeenCalledWith({permissions:['contextMenus']});expect(granted).toBe(false);expect(mock.storage.local.set).not.toHaveBeenCalled();
 });
 it('keeps a grant when cleanup cannot verify authoritative owners',async()=>{
  granted=false;const s=service();const p=await s.previewFeaturePreset({writer:true});state.featureSettings={future:{value:'newer'}};
  const nativeGet=mock.storage.local.get.getMockImplementation()!;
  mock.storage.local.get.mockImplementation(async(keys:any)=>{if(keys==='featureToggles')throw new Error('owner read unavailable');return nativeGet(keys);});
  await expect(s.applyFeaturePresetFromUserGesture(p,{confirmActivation:()=>true})).rejects.toThrow();expect(nativePermissions.remove).not.toHaveBeenCalled();expect(granted).toBe(true);
 });
});

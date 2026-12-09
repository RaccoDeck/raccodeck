import {describe,expect,it} from 'vitest';
import entry from '../src/modules/nextservice-config-json/module.entry';
import {nextServiceConfigJsonManifest} from '../src/modules/nextservice-config-json/module.manifest';
// Host, mutation, recovery and receiver regressions are in fsm-account-* and fsm-mutation-*.
// The superseded visible-record bodyField writer is removed; every production save creates a backup.
describe('FSM feature compatibility',()=>{
 it('retains activation identity and default-off write classification',()=>{
  expect(nextServiceConfigJsonManifest).toMatchObject({id:'nextservice-config-json',defaultEnabled:false,riskLevel:'write',type:'manual',requiredFeatureIds:['command-palette']});
 });
 it('loads account capabilities only on explicit panel opening',()=>{
  expect(entry.onPageLoad).toBeUndefined();expect(entry.onEnable).toBeUndefined();expect(entry.renderPanel).toBeTypeOf('function');
 });
 it('declares the account APIs and preserves experimental qualification boundaries',()=>{
  expect(nextServiceConfigJsonManifest.netSuiteApis).toEqual(expect.arrayContaining(['N/search','N/record','N/runtime','N/currentRecord','N/query']));
  expect(nextServiceConfigJsonManifest.uiSupport).toEqual({classic:'supported',redwood:'needs-uat',next:'needs-uat'});
 });
});

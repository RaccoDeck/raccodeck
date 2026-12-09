// @vitest-environment happy-dom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,it,expect,vi} from 'vitest';
const fixture=vi.hoisted(()=>({state:{} as Record<string,unknown>,listeners:new Set<(changes:Record<string,{newValue?:unknown}>,area:string)=>void>()}));
vi.mock('wxt/browser',()=>({browser:{i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'},runtime:{getBrowserInfo:async()=>({name:'Chrome'}),getManifest:()=>({permissions:['storage'],optional_permissions:[]}),getURL:(path:string)=>`chrome-extension://fixture/${path}`,sendMessage:vi.fn(async()=>{throw Error('Unexpected operation in documentary test.');})},permissions:{contains:async()=>false},storage:{local:{get:async()=>structuredClone(fixture.state),set:async(values:Record<string,unknown>)=>{Object.assign(fixture.state,structuredClone(values));}},onChanged:{addListener:(listener:(changes:Record<string,{newValue?:unknown}>,area:string)=>void)=>fixture.listeners.add(listener),removeListener:(listener:(changes:Record<string,{newValue?:unknown}>,area:string)=>void)=>fixture.listeners.delete(listener)}}}}));
import {OptionsApp} from '../src/ui/components/OptionsApp';
import {featureRegistry} from '../src/core/feature-registry';
import {buildFeatureGuide} from '../src/core/feature-guides';
import {FeatureStorageMutationExecutor} from '../src/core/storage/feature-storage-background';
import {installLocalFeatureStorageMutationExecutor} from '../src/core/storage/feature-storage-client';
import {FEATURE_TOGGLE_MIGRATION_VERSION} from '../src/core/storage/feature-storage-keys';
import {disposeLocaleRuntime,initializeLocale} from '../src/ui/i18n';
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
let mounted:Root|undefined,disposeStorage:(()=>void)|undefined;
afterEach(async()=>{if(mounted)await act(async()=>mounted!.unmount());mounted=undefined;disposeStorage?.();disposeLocaleRuntime();document.body.replaceChildren();expect(fixture.listeners.size).toBe(0);});
it.each(['en','fr'] as const)('counts documentary guides in the real %s Options app without inferring tested launchers',async language=>{
 disposeLocaleRuntime();for(const key of Object.keys(fixture.state))delete fixture.state[key];
 Object.assign(fixture.state,{uiLanguagePreference:language,featureToggleMigrationVersion:FEATURE_TOGGLE_MIGRATION_VERSION,featureToggles:Object.fromEntries(featureRegistry.map(feature=>[feature.id,false])),featureSettings:{}});
 const executor=new FeatureStorageMutationExecutor({get:async()=>structuredClone(fixture.state),set:async(values)=>{Object.assign(fixture.state,structuredClone(values));}});disposeStorage=installLocalFeatureStorageMutationExecutor(mutation=>executor.execute(mutation));
 await initializeLocale();window.history.replaceState(null,'','/options.html#overview');const container=document.createElement('div');document.body.append(container);mounted=createRoot(container);
 await act(async()=>{mounted!.render(<OptionsApp/>);await new Promise(resolve=>window.setTimeout(resolve,0));});
 const detailed=featureRegistry.filter(feature=>['gold','silver'].includes(buildFeatureGuide(feature,language).maturity??'')).length;
 const legacy=featureRegistry.filter(feature=>!feature.experimental&&feature.surface==='launcher').length;expect(detailed).not.toBe(legacy);
 const metrics=container.querySelectorAll('.nsp-metrics .nsp-metric strong');expect(metrics).toHaveLength(4);expect(Number(metrics[3].textContent)).toBe(detailed);
 expect(fixture.state.featureToggles).toEqual(Object.fromEntries(featureRegistry.map(feature=>[feature.id,false])));
});

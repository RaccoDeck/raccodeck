// @vitest-environment happy-dom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {LifecycleScope} from '../src/core/lifecycle-scope';
import {resetObserverBus} from '../src/core/observer/observer-bus';
import {resolveNetSuiteUiAdapter} from '../src/core/netsuite/ui-adapter';
import {runRecordWriteOperation} from '../src/core/page-bridge/page-write-runner';
import {attachAdvancedFieldHelpEnhancer,detachAdvancedFieldHelpEnhancer} from '../src/modules/advanced-field-help-panel/module.entry';
vi.mock('wxt/browser',()=>({browser:{i18n:{getMessage:()=>'',getUILanguage:()=> 'en-US'}}}));
vi.mock('../src/core/storage/ui-language-preference',()=>({readUiLanguagePreference:async()=>({preference:'auto'}),subscribeToUiLanguagePreference:()=>()=>undefined}));
vi.mock('../src/core/page-bridge/page-bridge',()=>({runPageBridgeCommand:vi.fn(async()=>({ok:false,error:'Synthetic read transport unavailable'}))}));
vi.mock('../src/core/page-bridge/page-write-runner',()=>({runRecordWriteOperation:vi.fn()}));
const URL='https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T',BLOCK='[data-nsp-advanced-field-help-native-block="1"]';
let scope:LifecycleScope;
function fixture({frame=false,nested=false}={}){
 const popup=document.createElement('div');popup.className='uir-field-help-popup';popup.setAttribute('role','dialog');popup.innerHTML='<div data-widget="WindowTitleBar">Field Help</div><div data-widget="WindowBody"></div>';document.body.append(popup);
 let body=popup.querySelector<HTMLElement>('[data-widget="WindowBody"]')!;
 if(frame){const iframe=document.createElement('iframe');iframe.id='fieldhelp_frame';body.append(iframe);body=iframe.contentDocument!.createElement('div');body.id='body_div';iframe.contentDocument!.body.append(body);}
 const markup='<button type="button" id="native-customise" class="native-original" aria-label="Customise original" style="color: purple">Customise</button><span id="native-tail">Tail</span>';
 body.innerHTML=(nested?'<section><div id="native-parent">'+markup+'</div></section>':markup)+'<p>Field ID: memo</p><p>Native anonymous help.</p>';
 const button=body.querySelector<HTMLButtonElement>('#native-customise')!,parent=button.parentNode!,next=button.nextSibling,originalMarkup=button.outerHTML,nodes=Array.from(body.childNodes),click=vi.fn();button.addEventListener('click',click);
 return{popup,body,button,parent,next,originalMarkup,nodes,click};
}
async function enhance(){attachAdvancedFieldHelpEnhancer({url:location.href,scope,uiAdapter:resolveNetSuiteUiAdapter(document)});document.querySelector<HTMLButtonElement>('[data-help-field="memo"]')!.click();await vi.advanceTimersByTimeAsync(100);}
beforeEach(()=>{vi.useFakeTimers();(window as unknown as {happyDOM:{setURL(url:string):void}}).happyDOM.setURL(URL);scope=new LifecycleScope();document.body.innerHTML='<div class="uir-field-wrapper"><label id="memo_fs_lbl" for="memo">Memo</label><input id="memo" value="before"><button type="button" data-help-field="memo">Help</button></div>';vi.mocked(runRecordWriteOperation).mockClear();vi.stubGlobal('fetch',vi.fn().mockRejectedValue(Error('Unavailable fixture network')));});
afterEach(async()=>{await scope.dispose();detachAdvancedFieldHelpEnhancer();resetObserverBus();expect(runRecordWriteOperation).not.toHaveBeenCalled();vi.clearAllTimers();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();document.body.replaceChildren();});
describe('Field Help native control restoration',()=>{
 it.each([false,true])('restores the same top-level control, order, attributes and listener (iframe=%s)',async frame=>{
  const f=fixture({frame});await enhance();expect(f.body.querySelector(BLOCK)?.shadowRoot?.querySelector('.nsp-afh__native-action')).toBe(f.button);
  detachAdvancedFieldHelpEnhancer();expect(Array.from(f.body.childNodes)).toEqual(f.nodes);expect(f.button.parentNode).toBe(f.parent);expect(f.button.nextSibling).toBe(f.next);expect(f.button.outerHTML).toBe(f.originalMarkup);f.button.click();expect(f.click).toHaveBeenCalledOnce();
 });
 it('restores a nested native action to its original parent and position',async()=>{
  const f=fixture({nested:true});await enhance();expect(f.body.querySelector(BLOCK)).not.toBeNull();detachAdvancedFieldHelpEnhancer();expect(Array.from(f.body.childNodes)).toEqual(f.nodes);expect(f.body.querySelector('#native-customise')).toBe(f.button);expect(f.button.parentNode).toBe(f.parent);expect(f.button.nextSibling).toBe(f.next);expect(f.button.outerHTML).toBe(f.originalMarkup);f.button.click();expect(f.click).toHaveBeenCalledOnce();
 });
 it('restores original content and action when the feature scope aborts',async()=>{
  const f=fixture({nested:true});await enhance();await scope.dispose();expect(f.body.querySelector(BLOCK)).toBeNull();expect(f.body.querySelector('#native-customise')).toBe(f.button);expect(f.button.outerHTML).toBe(f.originalMarkup);expect(f.button.parentNode).toBe(f.parent);expect(f.button.nextSibling).toBe(f.next);
 });
 it('preserves native identity and exactly one listener across enhancement cycles',async()=>{
  const f=fixture();for(let cycle=0;cycle<2;cycle++){await enhance();expect(f.body.querySelector(BLOCK)).not.toBeNull();detachAdvancedFieldHelpEnhancer();expect(f.body.querySelector('#native-customise')).toBe(f.button);expect(f.button.outerHTML).toBe(f.originalMarkup);f.button.click();expect(f.click).toHaveBeenCalledTimes(cycle+1);}
 });
 it('preserves fresh native replacement content instead of resurrecting an old snapshot',async()=>{
  const f=fixture();await enhance();const fresh=document.createElement('button');fresh.id='fresh-native';fresh.textContent='Native refreshed action';const click=vi.fn();fresh.addEventListener('click',click);const text=document.createTextNode('Fresh native payload');f.body.replaceChildren(fresh,text);const markup=f.body.innerHTML;
  detachAdvancedFieldHelpEnhancer();expect(Array.from(f.body.childNodes)).toEqual([fresh,text]);expect(f.body.innerHTML).toBe(markup);expect(f.body.querySelector('#native-customise')).toBeNull();fresh.click();expect(click).toHaveBeenCalledOnce();
 });
 it('preserves a native sibling added beside the owned replacement',async()=>{
  const f=fixture();await enhance();const fresh=document.createElement('p');fresh.textContent='Native added footer';f.body.append(fresh);detachAdvancedFieldHelpEnhancer();expect(Array.from(f.body.childNodes)).toEqual([...f.nodes,fresh]);expect(f.body.querySelector('#native-customise')).toBe(f.button);
 });
 it('preserves native class edits while removing only the class added by Field Help',async()=>{
  const f=fixture();await enhance();f.button.classList.add('native-updated');detachAdvancedFieldHelpEnhancer();expect(f.body.querySelector('#native-customise')).toBe(f.button);expect(f.button.classList.contains('native-original')).toBe(true);expect(f.button.classList.contains('native-updated')).toBe(true);expect(f.button.classList.contains('nsp-afh__native-action')).toBe(false);
 });
 it('does not steal an action moved by another native owner while enhanced',async()=>{
  const f=fixture();await enhance();const other=document.createElement('section');other.id='new-native-owner';document.body.append(other);other.append(f.button);const markup=f.button.outerHTML;detachAdvancedFieldHelpEnhancer();expect(f.button.parentNode).toBe(other);expect(f.button.outerHTML).toBe(markup);expect(f.body.querySelector('#native-customise')).toBeNull();
 });
 it('does not resurrect a native action explicitly removed while enhanced',async()=>{
  const f=fixture();await enhance();f.button.remove();detachAdvancedFieldHelpEnhancer();expect(f.button.parentNode).toBeNull();expect(f.body.querySelector('#native-customise')).toBeNull();
 });
 it('preserves an original payload node adopted into another detached document',async()=>{
  const f=fixture();await enhance();const payload=f.nodes.at(-1)!;const foreign=document.implementation.createHTMLDocument('Other native owner');const holder=foreign.createElement('section');holder.append(foreign.adoptNode(payload));detachAdvancedFieldHelpEnhancer();expect(payload.ownerDocument).toBe(foreign);expect(payload.parentNode).toBe(holder);expect(Array.from(f.body.childNodes)).not.toContain(payload);
 });
});

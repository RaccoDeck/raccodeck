// @vitest-environment happy-dom
import {afterEach,describe,it,expect} from 'vitest';
import {mountFsmStudio,type FsmStudioController} from '../src/modules/nextservice-config-json/studio';
let studio:FsmStudioController,root:HTMLDivElement;
afterEach(()=>{studio?.dispose();document.body.replaceChildren();});
const control=<T extends HTMLElement=HTMLButtonElement>(id:string)=>root.querySelector<T>('[data-testid="'+id+'"]')!;
function click(id:string){expect(control(id)).toBeTruthy();control(id).click();}
function fill(id:string,value:string,event='input'){const input=control<HTMLInputElement>(id);input.value=value;input.dispatchEvent(new Event(event,{bubbles:true}));}
function mount(source:string){root=document.createElement('div');document.body.append(root);studio=mountFsmStudio(root,{source});[...root.querySelectorAll<HTMLButtonElement>('.nsp-fsm-sidebar button')].find(b=>b.textContent==='filters')!.click();}
function edit(index=0){(root.querySelectorAll('[data-filter-edit]')[index] as HTMLButtonElement).click();}
function filters(){return JSON.parse(studio.getSource()).filters;}
describe('Saved Search-style FSM criteria',()=>{
 it('renders meaningful criteria, dynamic expressions and distinct SQL without editing the source',()=>{
  const source=JSON.stringify({filters:[['isinactive','is','F'],'and',["formulatext:{name}||':'",'contains',"${ options.search || '' }"]]});mount(source);
  expect(control('fsm-filters')).toBeTruthy();expect(root.textContent).toContain('No (F)');expect(root.textContent).toContain('Formula (Text)');expect(root.textContent).toContain('FSM expression');expect(studio.getSource()).toBe(source);expect(root.querySelector<HTMLElement>('.nsp-fsm-inspector')!.hidden).toBe(true);
  edit(1);expect(control<HTMLTextAreaElement>('fsm-filter-formula').value).toBe("{name}||':'");expect(control<HTMLTextAreaElement>('fsm-filter-value').value).toBe("${ options.search || '' }");
 });
 it('preserves non-ASCII escapes, SQL, long numbers and one undo step on operator edit',()=>{
  const source='{"filters":["formulatext:{name}\\u0020","anyof",[9007199254740993,"\\u0041"]],"unknown":1e400}';mount(source);edit();fill('fsm-filter-operator','noneof','change');click('fsm-filter-apply');expect(studio.getSource()).toBe(source.replace('"anyof"','"noneof"'));click('fsm-undo');expect(studio.getSource()).toBe(source);click('fsm-redo');expect(studio.getSource()).toContain('noneof');
 });
 it('edits string checkbox values without coercing F/T to booleans',()=>{mount('{"filters":["isinactive","is","F"]}');edit();fill('fsm-filter-checkbox','T','change');click('fsm-filter-apply');expect(filters()[2]).toBe('T');});
 it('adds a group through explicit form application and rejects an empty field',()=>{mount('{"filters":[]}');click('fsm-filters-add-group');click('fsm-filter-apply');expect(filters()).toEqual([]);fill('fsm-filter-field','internalid');fill('fsm-filter-operator','anyof','change');fill('fsm-filter-value-kind','json','change');fill('fsm-filter-values-json','[[9007199254740993,"2"]]');click('fsm-filter-apply');expect(studio.getSource()).toContain('9007199254740993');expect(filters()[0][0][0]).toBe('internalid');expect(root.textContent).toContain('Group');});
 it('requires explicit deletion and keeps undo across views',()=>{const source='{"filters":[["name","is","a"],"or",["name","is","b"]]}';mount(source);const remove=()=>[...root.querySelectorAll<HTMLButtonElement>('.nsp-fsm-filter-actions button')].find(b=>b.textContent==='Delete')!.click();remove();expect(studio.getSource()).toBe(source);click('fsm-filter-delete-cancel');remove();click('fsm-filter-delete-confirm');expect(filters()).toEqual([['name','is','b']]);click('fsm-source-view');click('fsm-undo');expect(studio.getSource()).toBe(source);});
 it('retains unsaved form input and focus across EN/FR locale changes',()=>{mount('{"filters":[["name","is","x"],"or",["name","is","y"]]}');edit();fill('fsm-filter-value','draft text');control('fsm-filter-value').focus();studio.refreshLocale('fr');expect(control<HTMLTextAreaElement>('fsm-filter-value').value).toBe('draft text');expect(document.activeElement).toBe(control('fsm-filter-value'));expect(root.textContent).toContain('Appliquer le critère');click('fsm-filter-apply');expect(filters()[0][2]).toBe('draft text');});
 it('keeps opaque nested search values typed and malicious content inert',()=>{const payload='<img src=x onerror=alert(1)></script>';mount(JSON.stringify({filters:['internalid','anyof',{record:'asset',filters:['name','is',payload],map:'id'}]}));edit();expect(control<HTMLSelectElement>('fsm-filter-value-kind').value).toBe('json');click('fsm-filter-apply');expect(filters()[2].filters[2]).toBe(payload);expect(root.querySelector('img,script')).toBeNull();});
 it('falls back for ambiguous structures and allows raw/visual round trips',()=>{mount('{"filters":[["name","is","a"],["name","is","b"]]}');expect(control('fsm-filters')).toBeNull();expect(root.textContent).toContain('not recognized');studio.load('{"filters":["name","is","a"]}');[...root.querySelectorAll<HTMLButtonElement>('.nsp-fsm-sidebar button')].find(b=>b.textContent==='filters')!.click();click('fsm-filters-raw');expect(control('fsm-filters')).toBeNull();expect(root.querySelector<HTMLElement>('.nsp-fsm-inspector')!.hidden).toBe(false);click('fsm-filters-visual');expect(control('fsm-filters')).toBeTruthy();});
});

describe('FSM criteria recovery guards',()=>{
 it('preserves null as JSON even when Apply is clicked without changes',()=>{const source='{"filters":["name","is",null]}';mount(source);edit();expect(control<HTMLSelectElement>('fsm-filter-value-kind').value).toBe('json');click('fsm-filter-apply');expect(studio.getSource()).toBe(source);});
 it('invalidates a deletion confirmation after undo changes the selected row',()=>{mount('{"filters":[["name","is","a"],"or",["name","is","b"]]}');const actions=()=>[...root.querySelectorAll<HTMLButtonElement>('.nsp-fsm-filter-actions button')];actions().find(b=>b.textContent==='Move down')!.click();actions().find(b=>b.textContent==='Delete')!.click();expect(control('fsm-filter-delete-confirm')).toBeTruthy();click('fsm-undo');expect(control('fsm-filter-delete-confirm')).toBeNull();expect(filters()[0][2]).toBe('a');});
 it('rejects missing required values while preserving the draft',()=>{const source='{"filters":["name","is","x"]}';mount(source);edit();fill('fsm-filter-value-kind','json','change');fill('fsm-filter-values-json','[]');click('fsm-filter-apply');expect(studio.getSource()).toBe(source);expect(control('fsm-filter-editor')).toBeTruthy();});

});

describe('FSM visible expression controls',()=>{
 it('changes AND/OR and NOT through the table without rewriting values',()=>{mount('{"filters":[["name","is","a"],"and",["name","is","b"]]}');const join=root.querySelector<HTMLSelectElement>('.nsp-fsm-filter-table select')!;join.value='or';join.dispatchEvent(new Event('change'));expect(filters()[1]).toBe('or');const not=root.querySelector<HTMLInputElement>('.nsp-fsm-filter-table input[type=checkbox]')!;not.checked=true;not.dispatchEvent(new Event('change'));expect(filters()).toEqual(['not',['name','is','a'],'or',['name','is','b']]);click('fsm-undo');expect(filters()[1]).toBe('or');});
 it('shows a nested group closing parenthesis before its following connector',()=>{mount('{"filters":[[["name","is","a"],"and",["name","is","b"]],"or",["isinactive","is","F"]]}');const closed=root.querySelector('.nsp-fsm-filter-close')!.closest('tr')!;expect(closed.querySelector<HTMLSelectElement>('select')!.value).toBe('or');expect(control<HTMLInputElement>('fsm-filters-expressions').disabled).toBe(true);});
});

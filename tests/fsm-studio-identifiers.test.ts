// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { mountFsmStudio } from '../src/modules/nextservice-config-json/studio';

const cleanups: (() => void)[] = [];
afterEach(() => { for (const dispose of cleanups.splice(0)) dispose(); document.body.replaceChildren(); });
function mount(source: string) {
 const root=document.createElement('div');document.body.append(root);
 const studio=mountFsmStudio(root,{source});cleanups.push(()=>studio.dispose());
 return {root,studio};
}
function click(root:HTMLElement,id:string){const button=root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);expect(button).toBeTruthy();button!.click();}
function section(root:HTMLElement,name:string){const button=[...root.querySelectorAll<HTMLButtonElement>('.nsp-fsm-sidebar button')].find(button=>button.textContent===name);expect(button).toBeTruthy();button!.click();}
function identifier(root:HTMLElement){const input=root.querySelector<HTMLInputElement>('[data-testid="fsm-identifier"]');expect(input).toBeTruthy();return input!;}
function add(root:HTMLElement,name:string,value='{}'){
 click(root,'fsm-add-property');const panel=root.querySelector('[data-fsm-add-panel]')!;
 (panel.querySelector('input') as HTMLInputElement).value=name;(panel.querySelector('textarea') as HTMLTextAreaElement).value=value;
 click(root,'fsm-confirm-add');
}

describe('FSM identifier controls',()=>{
 it('shows the current identifier outside collapsed controls and distinguishes it from the display label',()=>{
  const {root,studio}=mount('{"work":{"label":"Work report"}}');section(root,'work');
  const input=identifier(root);expect(input.value).toBe('work');expect(input.closest('details:not([open])')).toBeNull();
  expect(input.closest('label')?.textContent??input.parentElement?.textContent).toContain('Identifier');
  expect(root.textContent).toContain('Changing it does not change the display label.');
  studio.refreshLocale('fr');expect(identifier(root).value).toBe('work');expect(root.textContent).toContain('Le modifier ne change pas le libellé affiché.');
 });
 it('selects a successfully added child and focuses its identifier',()=>{
  const {root,studio}=mount('{"custom":{}}');section(root,'custom');
  add(root,'new_field','{"label":"Friendly name","large":9007199254740993,"escaped":"\\u0041"}');
  expect(identifier(root).value).toBe('new_field');expect(document.activeElement).toBe(identifier(root));
  expect(studio.getSource()).toContain('9007199254740993');expect(studio.getSource()).toContain('"\\u0041"');
  expect(JSON.parse(studio.getSource()).custom.new_field.label).toBe('Friendly name');
 });
 it('keeps the parent and open form when Add collides with an existing identifier',()=>{
  const source='{"custom":{"exists":{}}}',{root,studio}=mount(source);section(root,'custom');add(root,'exists');
  expect(studio.getSource()).toBe(source);expect(identifier(root).value).toBe('custom');
  expect(root.querySelector('[data-fsm-add-panel]')).toBeTruthy();expect((root.querySelector('[data-testid="fsm-undo"]') as HTMLButtonElement).disabled).toBe(true);
 });
 it.each(['','   ','\t\n'])('rejects a blank identifier %j for Add and Rename without changing source or history',name=>{
  const source='{"custom":{}}',{root,studio}=mount(source);section(root,'custom');add(root,name);
  expect(studio.getSource()).toBe(source);expect(identifier(root).value).toBe('custom');
  expect(root.textContent).toContain('Enter an identifier containing at least one non-space character.');
  identifier(root).value=name;click(root,'fsm-rename-identifier');expect(studio.getSource()).toBe(source);
  expect((root.querySelector('[data-testid="fsm-undo"]') as HTMLButtonElement).disabled).toBe(true);
 });
 it('keeps an imported empty key valid and allows giving it an identifier',()=>{
  const {root,studio}=mount('{"":{"label":"Existing unnamed node"}}');section(root,'');
  expect(studio.getState().valid).toBe(true);expect(identifier(root).value).toBe('');identifier(root).value='named';click(root,'fsm-rename-identifier');
  expect(JSON.parse(studio.getSource())).toEqual({named:{label:'Existing unnamed node'}});
 });
 it('renames a tab and known literal references in one undo step without altering its label or formula',()=>{
  const source=JSON.stringify({'routes/mobile':{event:{article:{task:{resources:[{resources:['work']}]}}},work:{label:'Work report',enable:'work',element:{}},follow:{enable:['work','${flag ? "work" : "other"}']}},large:0},null,2).replace('"large": 0','"large": 9007199254740993');
  const {root,studio}=mount(source);section(root,'routes/mobile');
  ([...root.querySelectorAll<HTMLButtonElement>('.nsp-fsm-main button')].find(button=>button.textContent==='Work report')!).click();
  identifier(root).value='renamed';click(root,'fsm-rename-identifier');const changed=studio.getSource(),parsed=JSON.parse(changed);
  expect(identifier(root).value).toBe('renamed');expect(parsed['routes/mobile'].renamed.label).toBe('Work report');
  expect(parsed['routes/mobile'].renamed.enable).toBe('renamed');expect(parsed['routes/mobile'].follow.enable).toEqual(['renamed','${flag ? "work" : "other"}']);
  expect(parsed['routes/mobile'].event.article.task.resources[0].resources).toEqual(['renamed']);expect(changed).toContain('9007199254740993');
  click(root,'fsm-undo');expect(studio.getSource()).toBe(source);click(root,'fsm-redo');expect(studio.getSource()).toBe(changed);
 });
 it('keeps the selection and source when Rename collides with a sibling',()=>{
  const source='{"custom":{},"exists":{}}',{root,studio}=mount(source);section(root,'custom');identifier(root).value='exists';click(root,'fsm-rename-identifier');
  expect(studio.getSource()).toBe(source);expect(root.querySelector('.nsp-fsm-inspector .nsp-fsm-path')?.textContent).toContain('custom');
  expect((root.querySelector('[data-testid="fsm-undo"]') as HTMLButtonElement).disabled).toBe(true);
 });
});

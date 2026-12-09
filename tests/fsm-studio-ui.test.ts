// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mountFsmStudio } from '../src/modules/nextservice-config-json/studio';

const source = '{\n  "routes/mobile": {"work": {"label": "Work", "element": {"notes": {"type": "textarea", "required": true}}}},\n  "unknown": {"keep": "${doNotExecute()}"}\n}';
const click = (root: HTMLElement, id: string) => (root.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement).click();
describe('FSM Studio shared editor', () => {
 it('exports exact original source and retains invalid source for recovery without enabling Apply', () => {
  const root=document.createElement('div');document.body.append(root);const download=vi.fn(),apply=vi.fn();
  const studio=mountFsmStudio(root,{source,download,apply});
  click(root,'fsm-download-original');expect(download.mock.calls[0][1]).toBe(source);
  click(root,'fsm-source-view');const input=root.querySelector('[data-testid="nextservice-draft"]') as HTMLTextAreaElement;
  input.value='{';input.dispatchEvent(new Event('input',{bubbles:true}));
  expect(studio.getSource()).toBe('{');expect(input.isConnected).toBe(true);
  expect((root.querySelector('[data-testid="nextservice-apply"]') as HTMLButtonElement).disabled).toBe(true);
  click(root,'fsm-undo');expect(studio.getSource()).toBe(source);studio.dispose();expect(root.children.length).toBe(0);
 });
 it('requires review of the exact revision before calling the optional host update',async()=>{
  const root=document.createElement('div');document.body.append(root);const apply=vi.fn(async()=>({ok:true,message:'Saved'}));
  const studio=mountFsmStudio(root,{source:'{}',apply});click(root,'fsm-source-view');
  const input=root.querySelector('[data-testid="nextservice-draft"]') as HTMLTextAreaElement;
  input.value='{"a":1}';input.dispatchEvent(new Event('input',{bubbles:true}));
  expect((root.querySelector('[data-testid="nextservice-apply"]') as HTMLButtonElement).disabled).toBe(true);
  click(root,'fsm-changes-view');click(root,'fsm-review');click(root,'nextservice-apply');await Promise.resolve();await Promise.resolve();
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({source:'{"a":1}',originalSource:'{}'}));studio.dispose();
 });
 it('dissociates imported source from the captured NetSuite target',()=>{
  const root=document.createElement('div');const apply=vi.fn();const studio=mountFsmStudio(root,{source,apply});
  studio.load('{"local":true}');click(root,'fsm-changes-view');
  expect((root.querySelector('[data-testid="nextservice-apply"]') as HTMLButtonElement).disabled).toBe(true);
  expect(root.querySelector('[data-testid="fsm-bind-target"]')).toBeTruthy();studio.dispose();
 });
 it('renders imported markup only as text and exposes all top-level namespaces',()=>{
  const root=document.createElement('div');const studio=mountFsmStudio(root,{source:'{"x":{"label":"<img src=x onerror=alert(1)>"},"billing":{},"routes/mobile":{}}'});
  expect(root.querySelector('img')).toBeNull();expect(root.textContent).toContain('billing');expect(root.textContent).toContain('x');studio.dispose();
 });
 it('invalidates review on any source edit and preserves source focus through locale changes',()=>{
  const root=document.createElement('div');document.body.append(root);const apply=vi.fn();const studio=mountFsmStudio(root,{source:'{}',apply});click(root,'fsm-source-view');
  const input=root.querySelector('[data-testid="nextservice-draft"]') as HTMLTextAreaElement;input.value='{"a":1}';input.dispatchEvent(new Event('input'));click(root,'fsm-changes-view');click(root,'fsm-review');
  expect((root.querySelector('[data-testid="nextservice-apply"]') as HTMLButtonElement).disabled).toBe(false);click(root,'fsm-source-view');input.value='{"a":2}';input.dispatchEvent(new Event('input'));input.focus();input.setSelectionRange(4,4);studio.refreshLocale('fr');
  expect(document.activeElement).toBe(input);expect(input.selectionStart).toBe(4);expect(root.textContent).toContain('Télécharger JSON');expect((root.querySelector('[data-testid="nextservice-apply"]') as HTMLButtonElement).disabled).toBe(true);click(root,'fsm-undo');expect(studio.getSource()).toBe('{"a":1}');studio.dispose();
 });
 it('keeps sample context visible and diagnoses duplicate keys without dropping either value',()=>{
  const root=document.createElement('div');const studio=mountFsmStudio(root,{source:'{}'});expect(root.querySelector('[data-testid="fsm-sample"]')).toBeTruthy();click(root,'fsm-source-view');const input=root.querySelector('[data-testid="nextservice-draft"]') as HTMLTextAreaElement;
  input.value='{"a":1,"a":2}';input.dispatchEvent(new Event('input'));expect(studio.getSource()).toBe(input.value);expect(root.querySelector('[data-diagnostics]')?.textContent).toMatch(/duplicate/i);studio.dispose();
 });
 it('supports exact change review after repairing an invalid original document',()=>{
  const root=document.createElement('div');const studio=mountFsmStudio(root,{source:'{"broken":'});const raw=root.querySelector('[data-testid="nextservice-draft"]') as HTMLTextAreaElement;raw.value='{"broken":false}';raw.dispatchEvent(new Event('input'));click(root,'fsm-changes-view');expect(root.querySelector('[data-testid="fsm-exact-diff"]')?.textContent).toContain('{"broken":');expect(root.textContent).toContain('requires a valid original');studio.dispose();
 });
 it('serializes Apply clicks, disables editing while pending and ignores a disposed result',async()=>{
  let resolve!:(value:{ok:boolean,message:string})=>void;const apply=vi.fn(()=>new Promise<{ok:boolean,message:string}>(r=>{resolve=r;}));const root=document.createElement('div');const studio=mountFsmStudio(root,{source:'{}',apply});click(root,'fsm-source-view');const input=root.querySelector('[data-testid="nextservice-draft"]') as HTMLTextAreaElement;input.value='{"a":1}';input.dispatchEvent(new Event('input'));click(root,'fsm-changes-view');click(root,'fsm-review');click(root,'nextservice-apply');click(root,'nextservice-apply');expect(apply).toHaveBeenCalledTimes(1);click(root,'fsm-source-view');expect(input.disabled).toBe(true);studio.dispose();resolve({ok:true,message:'Saved'});await Promise.resolve();await Promise.resolve();expect(root.children.length).toBe(0);expect(studio.getSource()).toBe('{"a":1}');
 });
 it('retains an unapplied lazy property draft and its Shadow DOM focus and selection across locale changes',()=>{
  const host=document.createElement('div');document.body.append(host);const shadow=host.attachShadow({mode:'open'}),root=document.createElement('div');shadow.append(root);
  const original='{"custom":{"label":"Original"}}',studio=mountFsmStudio(root,{source:original});
  ([...root.querySelectorAll('.nsp-fsm-sidebar button')].find(button=>button.textContent==='custom') as HTMLButtonElement).click();
  const detail=[...root.querySelectorAll<HTMLDetailsElement>('.nsp-fsm-inspector details')].find(item=>item.querySelector('summary')?.textContent?.startsWith('label ·'))!;
  detail.open=true;detail.dispatchEvent(new Event('toggle'));
  const draft=detail.querySelector('input')!;draft.value='Unapplied property draft';draft.focus();draft.setSelectionRange(2,10,'backward');
  expect(shadow.activeElement).toBe(draft);expect((root.querySelector('[data-testid="fsm-undo"]') as HTMLButtonElement).disabled).toBe(true);
  studio.refreshLocale('fr');
  const restored=[...root.querySelectorAll<HTMLInputElement>('.nsp-fsm-inspector input')].find(input=>input.value==='Unapplied property draft');
  expect(restored).toBeTruthy();expect(shadow.activeElement).toBe(restored);expect(restored?.selectionStart).toBe(2);expect(restored?.selectionEnd).toBe(10);expect(restored?.selectionDirection).toBe('backward');
  expect(studio.getSource()).toBe(original);expect((root.querySelector('[data-testid="fsm-undo"]') as HTMLButtonElement).disabled).toBe(true);expect(root.textContent).toContain('Télécharger JSON');studio.dispose();host.remove();
 });
 it('retains nested visual logic drafts, invalid local literals and open add forms without creating history',()=>{
  const root=document.createElement('div');document.body.append(root);const original='{"custom":{"enable":"${ true }"}}',studio=mountFsmStudio(root,{source:original});
  ([...root.querySelectorAll('.nsp-fsm-sidebar button')].find(button=>button.textContent==='custom') as HTMLButtonElement).click();
  const detail=[...root.querySelectorAll<HTMLDetailsElement>('.nsp-fsm-inspector details')].find(item=>item.querySelector('summary')?.textContent?.startsWith('enable ·'))!;detail.open=true;detail.dispatchEvent(new Event('toggle'));
  const logic=detail.querySelector('details')!;logic.open=true;logic.dispatchEvent(new Event('toggle'));
  const kind=logic.querySelector('.nsp-fsm-logic select') as HTMLSelectElement;kind.value='group';kind.dispatchEvent(new Event('change'));
  ([...logic.querySelectorAll('button')].find(button=>button.textContent==='Add condition') as HTMLButtonElement).click();
  const invalid=logic.querySelector('.nsp-fsm-logic input') as HTMLInputElement;invalid.value='pending invalid boolean';invalid.dispatchEvent(new Event('change'));invalid.focus();invalid.setSelectionRange(1,8);
  click(root,'fsm-add-property');const panel=root.querySelector('.nsp-fsm-inspector .nsp-fsm-modal')!;(panel.querySelector('input') as HTMLInputElement).value='pending_field';(panel.querySelector('textarea') as HTMLTextAreaElement).value='{"pending":';invalid.focus();invalid.setSelectionRange(1,8);
  studio.refreshLocale('fr');
  const restoredLogic=root.querySelector('[data-testid="fsm-expression-source"]')?.closest('details')!;
  expect(restoredLogic.querySelectorAll('.nsp-fsm-logic').length).toBe(4);
  const restored=restoredLogic.querySelector('input') as HTMLInputElement;expect(restored.value).toBe('pending invalid boolean');expect(restored.validationMessage).not.toBe('');expect(document.activeElement).toBe(restored);expect(restored.selectionStart).toBe(1);expect(restored.selectionEnd).toBe(8);
  expect((restoredLogic.querySelector('[data-testid="fsm-save-logic"]') as HTMLButtonElement).disabled).toBe(true);
  const restoredPanel=root.querySelector('.nsp-fsm-inspector .nsp-fsm-modal')!;expect((restoredPanel.querySelector('input') as HTMLInputElement).value).toBe('pending_field');expect((restoredPanel.querySelector('textarea') as HTMLTextAreaElement).value).toBe('{"pending":');
  expect(studio.getSource()).toBe(original);expect((root.querySelector('[data-testid="fsm-undo"]') as HTMLButtonElement).disabled).toBe(true);studio.dispose();
 });
 it('preserves the exact unapplied formula source while translating its visual editor',()=>{
  const root=document.createElement('div');document.body.append(root);const original='{"custom":{"enable":"${ true }"}}',studio=mountFsmStudio(root,{source:original});
  ([...root.querySelectorAll('.nsp-fsm-sidebar button')].find(button=>button.textContent==='custom') as HTMLButtonElement).click();
  const detail=[...root.querySelectorAll<HTMLDetailsElement>('.nsp-fsm-inspector details')].find(item=>item.querySelector('summary')?.textContent?.startsWith('enable ·'))!;detail.open=true;detail.dispatchEvent(new Event('toggle'));
  const logic=detail.querySelector('details')!;logic.open=true;logic.dispatchEvent(new Event('toggle'));
  const sourceDraft=root.querySelector('[data-testid="fsm-expression-source"]') as HTMLTextAreaElement,pending="${  event.flag ?  'a' : 'b'  }";
  sourceDraft.value=pending;sourceDraft.dispatchEvent(new Event('input'));studio.refreshLocale('fr');
  expect((root.querySelector('[data-testid="fsm-expression-source"]') as HTMLTextAreaElement).value).toBe(pending);expect(studio.getSource()).toBe(original);studio.dispose();
 });
 it('retains a materialized property draft after its details are closed during a locale change',()=>{
  const root=document.createElement('div');document.body.append(root);const original='{"custom":{"label":"Original"}}',studio=mountFsmStudio(root,{source:original});
  ([...root.querySelectorAll('.nsp-fsm-sidebar button')].find(button=>button.textContent==='custom') as HTMLButtonElement).click();
  const findDetail=()=>[...root.querySelectorAll<HTMLDetailsElement>('.nsp-fsm-inspector details')].find(item=>item.querySelector('summary')?.textContent?.startsWith('label ·'))!;
  const detail=findDetail();detail.open=true;detail.dispatchEvent(new Event('toggle'));detail.querySelector('input')!.value='Hidden unapplied draft';detail.open=false;detail.dispatchEvent(new Event('toggle'));
  studio.refreshLocale('fr');const restored=findDetail();expect(restored.open).toBe(false);restored.open=true;restored.dispatchEvent(new Event('toggle'));
  expect(restored.querySelector('input')?.value).toBe('Hidden unapplied draft');expect(studio.getSource()).toBe(original);expect((root.querySelector('[data-testid="fsm-undo"]') as HTMLButtonElement).disabled).toBe(true);studio.dispose();
 });
});

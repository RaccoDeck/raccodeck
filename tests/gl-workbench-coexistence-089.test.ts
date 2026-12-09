// @vitest-environment happy-dom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {LifecycleScope} from '../src/core/lifecycle-scope';
import {claimOverlay, OVERLAY_LAYER, type OverlayLease} from '../src/core/ui-kit/overlay-layer-manager';
import {getDeepActiveElement} from '../src/core/dom/keyboard';
import {openGlDrawer, unmountGlTriggerButton} from '../src/modules/gl-impact-quick-view/module.entry';

const url='https://123.app.netsuite.com/app/accounting/transactions/journal.nl?id=999';
const scopes: LifecycleScope[]=[];
const leases: OverlayLease[]=[];
beforeEach(()=>{
  (window as any).happyDOM.setURL(url);
  document.body.innerHTML='<section id="native"><input id="memo" value="Saved native memo"></section>';
});
afterEach(async()=>{
  unmountGlTriggerButton(document);
  for(const scope of scopes.splice(0))await scope.dispose();
  for(const lease of leases.splice(0))lease.release();
  vi.restoreAllMocks();document.body.innerHTML='';
});
function workbench(){
  const close=vi.fn();const lease=claimOverlay({document,owner:'command-center',slot:'workbench',layer:OVERLAY_LAYER.modal,onRequestClose:close});leases.push(lease);
  const shadow=lease.host.attachShadow({mode:'open'});
  const button=document.createElement('button');button.textContent='View GL';
  const draft=document.createElement('input');draft.value='Unsaved Workbench draft';
  shadow.append(button,draft);button.focus();
  return{lease,button,draft,close};
}
function drawer(){const scope=new LifecycleScope();scopes.push(scope);return openGlDrawer('999',document,undefined,document,url,{url,scope});}
describe('GL launched from the Workbench modal stack',()=>{
  it.each(['close','escape'] as const)('keeps the Workbench draft and restores its current button on %s',path=>{
    const native=document.getElementById('native')!.outerHTML;
    const host=workbench();const gl=drawer();
    expect(gl.parentElement?.getAttribute('data-nsp-overlay-layer')).toBe('modal');
    expect(gl.getAttribute('role')).toBe('dialog');expect(gl.getAttribute('aria-modal')).toBe('true');
    expect(host.lease.host.hasAttribute('inert')).toBe(true);
    const close=gl.querySelector<HTMLButtonElement>('.nsp-gl-close-btn')!;close.focus();
    if(path==='close')close.click();
    else close.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,composed:true,cancelable:true}));
    expect(gl.isConnected).toBe(false);expect(host.lease.host.isConnected).toBe(true);
    expect(host.lease.host.hasAttribute('inert')).toBe(false);expect(host.lease.host.hasAttribute('aria-hidden')).toBe(false);
    expect(host.close).not.toHaveBeenCalled();expect(host.draft.value).toBe('Unsaved Workbench draft');
    expect(getDeepActiveElement(document)).toBe(host.button);
    expect(document.getElementById('native')!.outerHTML).toBe(native);
  });
  it('preserves the standalone panel contract when focus is on the native page',()=>{
    const native=document.getElementById('memo') as HTMLInputElement;native.focus();const gl=drawer();
    expect(gl.parentElement?.getAttribute('data-nsp-overlay-layer')).toBe('panel');
    expect(gl.hasAttribute('aria-modal')).toBe(false);
    gl.querySelector<HTMLButtonElement>('.nsp-gl-close-btn')!.focus();
    gl.querySelector<HTMLButtonElement>('.nsp-gl-close-btn')!.click();
    expect(document.activeElement).toBe(native);expect(native.value).toBe('Saved native memo');
  });
});

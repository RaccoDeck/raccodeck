// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { claimOverlay, disposeOverlayRuntime, OVERLAY_LAYER, type OverlayLayer, type OverlayLease } from '../src/core/ui-kit/overlay-layer-manager';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';

const leases: OverlayLease[] = [];
const marker = 'data-nsp-overlay-native-label';
function fixture() {
  document.head.innerHTML = `<style>
    .uir-label-span { display: flex; }
    .uir-field-wrapper .uir-label-span .uir-label-text { display: block; position: static; z-index: 1002; }
  </style>`;
  document.body.innerHTML = `<form id="main_form"><div class="uir-field-wrapper"><span class="uir-label-span"><div class="uir-label-text"><a href="#help">Discount Item</a><div class="uir-label-help-icon" style="position:absolute"></div></div></span><input value="native"></div></form>`;
  return document.querySelector<HTMLElement>('.uir-label-text')!;
}
function claim(owner: string, layer: OverlayLayer = OVERLAY_LAYER.modal) {
  const lease = claimOverlay({ document, owner, slot: 'test', layer });
  leases.push(lease); return lease;
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
afterEach(() => { vi.restoreAllMocks(); for (const lease of leases.splice(0)) lease.release(); document.body.replaceChildren(); document.head.replaceChildren(); });

describe('native flex labels behind owned modals', () => {
  it('contains the observed native flex-item layer only while a modal is open and restores exact markup', () => {
    const label = fixture(), before = document.getElementById('main_form')!.outerHTML;
    expect(getComputedStyle(label).zIndex).toBe('1002');
    const menu = claim('contextual-actions-toolbar');
    expect(getComputedStyle(label).zIndex).toBe('auto');
    expect(label.hasAttribute(marker)).toBe(true);
    expect(menu.host.style.zIndex).toBe('30');
    expect(label.querySelector('a')!.getAttribute('href')).toBe('#help');
    expect(document.querySelector('input')!.value).toBe('native');
    menu.release();
    expect(document.getElementById('main_form')!.outerHTML).toBe(before);
    expect(getComputedStyle(label).zIndex).toBe('1002');
    expect(document.querySelector('[data-nsp-native-bridge="overlay-native-label"]')).toBeNull();
  });

  it('retains the normalization across toolbar / Workbench ordering and duplicate leases', () => {
    const label = fixture();
    const menu = claim('contextual-actions-toolbar'), workbench = claim('command-center'), duplicate = claim('command-center');
    menu.release(); workbench.release();
    expect(getComputedStyle(label).zIndex).toBe('auto');
    duplicate.release();
    expect(getComputedStyle(label).zIndex).toBe('1002');
  });

  it('leaves ordinary panels, positioned labels, non-flex labels and native dialogs untouched', () => {
    const label = fixture();
    const panel = claim('inline-panel', OVERLAY_LAYER.panel);
    expect(getComputedStyle(label).zIndex).toBe('1002'); panel.release();
    const form = document.getElementById('main_form')!;
    for (const role of ['dialog', 'menu', 'listbox']) {
      const wrapper = document.createElement('div'); wrapper.setAttribute('role', role);
      wrapper.innerHTML = '<div class="uir-field-wrapper"><span class="uir-label-span"><div class="uir-label-text">Native popup label</div></span></div>';
      form.append(wrapper);
    }
    const positioned = label.cloneNode(true) as HTMLElement;
    positioned.style.position = 'relative'; label.parentElement!.append(positioned);
    const nonFlex = label.parentElement!.cloneNode(true) as HTMLElement;
    nonFlex.style.display = 'block'; label.parentElement!.parentElement!.append(nonFlex);
    claim('command-center');
    expect(getComputedStyle(label).zIndex).toBe('auto');
    expect(positioned.hasAttribute(marker)).toBe(false);
    expect(nonFlex.querySelector(`[${marker}]`)).toBeNull();
    expect(form.querySelectorAll('[role] [data-nsp-overlay-native-label]')).toHaveLength(0);
  });

  it('tracks new native labels but preserves a later native inline layer and its priority', async () => {
    const label = fixture(); claim('command-center');
    label.style.setProperty('z-index', '1005', 'important');
    const next = document.createElement('div'); next.className = 'uir-label-text'; next.textContent = 'Currency';
    label.parentElement!.append(next);
    await flush(); await flush();
    expect(label.style.getPropertyValue('z-index')).toBe('1005');
    expect(label.style.getPropertyPriority('z-index')).toBe('important');
    expect(label.hasAttribute(marker)).toBe(false);
    expect(getComputedStyle(next).zIndex).toBe('auto');
    for (const lease of leases) lease.release();
    expect(label.style.getPropertyValue('z-index')).toBe('1005');
    expect(next.hasAttribute('style')).toBe(false);
  });

  it('releases a label that now contains a native popup without changing the popup', async () => {
    const label = fixture(); claim('command-center');
    const popup = document.createElement('div'); popup.setAttribute('role', 'dialog');
    popup.style.cssText = 'position:fixed;z-index:1500'; label.append(popup);
    const before = popup.outerHTML;
    await flush(); await flush();
    expect(getComputedStyle(label).zIndex).toBe('1002');
    expect(popup.outerHTML).toBe(before);
    popup.remove(); await flush(); await flush();
    expect(getComputedStyle(label).zIndex).toBe('auto');
  });

  it('cedes a replaced ownership marker and preserves unrelated inline writes on close', async () => {
    const label = fixture(), menu = claim('contextual-actions-toolbar');
    label.style.setProperty('color', 'red');
    label.setAttribute(marker, 'native');
    await flush(); await flush();
    expect(getComputedStyle(label).zIndex).toBe('1002');
    expect(label.getAttribute(marker)).toBe('native');
    menu.release();
    expect(label.style.color).toBe('red');
    expect(label.style.zIndex).toBe('');
    expect(label.getAttribute(marker)).toBe('native');
  });

  it('restores a label when its ancestor becomes an owned surface', async () => {
    const label = fixture(); claim('command-center');
    label.parentElement!.setAttribute('data-nsp-injected', 'other-module');
    await flush(); await flush();
    expect(getComputedStyle(label).zIndex).toBe('1002');
    expect(label.hasAttribute(marker)).toBe(false);
  });

  it('restores acquired labels if a later qualification fails and allows a fresh session', () => {
    const label = fixture(), next = label.cloneNode(true) as HTMLElement;
    label.parentElement!.append(next);
    const before = document.getElementById('main_form')!.outerHTML;
    const baseline = getObserverBusDiagnostics().activeSubscriptions;
    const nativeGetStyle = window.getComputedStyle.bind(window);
    const fault = vi.spyOn(window, 'getComputedStyle').mockImplementation(element => {
      if (element === next) throw new Error('Synthetic style read failure');
      return nativeGetStyle(element);
    });
    expect(() => claim('command-center')).toThrow('Synthetic style read failure');
    expect(document.getElementById('main_form')!.outerHTML).toBe(before);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline);
    expect(document.querySelector('[data-nsp-native-bridge="overlay-native-label"]')).toBeNull();
    fault.mockRestore();
    const fresh = claim('command-center');
    expect(getComputedStyle(label).zIndex).toBe('auto'); fresh.release();
    expect(document.getElementById('main_form')!.outerHTML).toBe(before);
  });

  it('disposes all native leases if a later observer qualification fails', async () => {
    const label = fixture(), before = document.getElementById('main_form')!.outerHTML;
    const baseline = getObserverBusDiagnostics().activeSubscriptions;
    claim('command-center');
    const nativeGetStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(element => {
      if (element === label) throw new Error('Synthetic style read failure');
      return nativeGetStyle(element);
    });
    document.body.append(document.createElement('div'));
    await flush(); await flush();
    expect(document.getElementById('main_form')!.outerHTML).toBe(before);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline);
  });

  it('restores native priority on document invalidation and leaves no recurring owner', async () => {
    const frame = document.createElement('iframe'); document.body.append(frame);
    const doc = frame.contentDocument!;
    doc.body.innerHTML = '<form id="main_form"><div class="uir-field-wrapper"><span class="uir-label-span" style="display:flex"><div class="uir-label-text" style="position:static;z-index:1002!important">Field</div></span></div></form>';
    const label = doc.querySelector<HTMLElement>('.uir-label-text')!;
    const baseline = getObserverBusDiagnostics().activeSubscriptions;
    const lease = claimOverlay({ document: doc, owner: 'command-center', slot: 'frame', layer: OVERLAY_LAYER.modal });
    expect(label.style.zIndex).toBe('auto');
    disposeOverlayRuntime(doc); lease.release();
    await flush();
    expect(label.style.zIndex).toBe('1002');
    expect(label.style.getPropertyPriority('z-index')).toBe('important');
    expect(label.style.position).toBe('static');
    expect(label.hasAttribute(marker)).toBe(false);
    expect(label.textContent).toBe('Field');
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline);
  });
});

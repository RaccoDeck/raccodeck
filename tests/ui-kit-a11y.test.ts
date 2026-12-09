// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { createDataTable } from '../src/core/ui-kit/data-table';
import { prefersReducedMotion } from '../src/core/ui-kit/motion';
import { createStatusRegion } from '../src/core/ui-kit/status-region';
import { createNativeStyleBridge } from '../src/core/ui-kit/native-style-bridge';
import { createShadowSurface } from '../src/core/ui-kit/shadow-surface';
import { disposeOverlayRuntime } from '../src/core/ui-kit/overlay-layer-manager';

describe('ui-kit accessibility helpers', () => {
  it('creates scoped table headers and optional captions', () => {
    const { body, table } = createDataTable(['Field ID', 'Label', ''], {
      caption: 'Visible fields',
    });

    expect(table.querySelector('caption')?.textContent).toBe('Visible fields');
    expect([...table.querySelectorAll('th')].map((header) => header.scope)).toEqual(['col', 'col', 'col']);
    expect(table.querySelector('th[aria-label="Actions"]')).not.toBeNull();
    expect(table.querySelector('tbody')).toBe(body);
  });

  it('creates polite status regions with busy state support', () => {
    const status = createStatusRegion({ initialText: 'Ready' });

    expect(status.element.getAttribute('role')).toBe('status');
    expect(status.element.getAttribute('aria-live')).toBe('polite');
    expect(status.element.getAttribute('aria-atomic')).toBe('true');
    expect(status.element.getAttribute('aria-busy')).toBe('false');

    status.setText('Loading', { busy: true });
    expect(status.element.textContent).toBe('Loading');
    expect(status.element.getAttribute('aria-busy')).toBe('true');

    status.setBusy(false);
    expect(status.element.getAttribute('aria-busy')).toBe('false');
  });

  it('detects reduced motion preference without throwing when matchMedia is unavailable', () => {
    expect(prefersReducedMotion({} as Window)).toBe(false);
    expect(prefersReducedMotion({ matchMedia: () => ({ matches: true }) } as unknown as Window)).toBe(true);
  });

  it('isolates document-scoped UI in a shadow root and cleans up its overlay', () => {
    let closeRequests = 0;
    const surface = createShadowSurface({
      document,
      owner: 'test-shadow-surface',
      slot: 'primary',
      css: '.panel { color: red; }',
      variables: { '--nsp-accent': '#f00' },
      onRequestClose: () => { closeRequests += 1; },
    });

    expect(surface.host.ownerDocument).toBe(document);
    expect(surface.root.querySelector('style')?.textContent).toContain('.panel');
    expect(surface.host.style.getPropertyValue('--nsp-accent')).toBe('#f00');
    surface.host.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'Escape' }));
    expect(closeRequests).toBe(1);
    surface.destroy();
    expect(surface.host.isConnected).toBe(false);
    disposeOverlayRuntime(document);
  });

  it('restores marked native targets and rejects unscoped bridge CSS', () => {
    const target = document.createElement('div');
    target.setAttribute('style', 'color: blue');
    document.body.append(target);
    const bridge = createNativeStyleBridge({
      document,
      moduleId: 'test-native-bridge',
      css: '[data-nsp-test-native-bridge] { color: red; }',
    });

    bridge.mark(target);
    bridge.setInlineStyle(target, 'display', 'none');
    expect(target.hasAttribute(bridge.marker)).toBe(true);
    bridge.destroy();
    expect(target.hasAttribute(bridge.marker)).toBe(false);
    expect(target.getAttribute('style')).toBe('color: blue');
    expect(document.querySelector('[data-nsp-native-bridge="test-native-bridge"]')).toBeNull();
    expect(() => createNativeStyleBridge({
      document,
      moduleId: 'test-native-bridge',
      css: '.unscoped { color: red; }',
    })).toThrow('must be anchored');

    const responsiveBridge = createNativeStyleBridge({
      document,
      moduleId: 'test-native-bridge-media',
      css: '@media (max-width: 600px) { [data-nsp-test-native-bridge-media] { display: block; } }',
    });
    responsiveBridge.destroy();
    expect(() => createNativeStyleBridge({
      document,
      moduleId: 'test-native-bridge-media',
      css: '@media (max-width: 600px) { .unscoped { display: block; } }',
    })).toThrow('must be anchored');
  });

  it('restores only its own inline properties without erasing another module state', () => {
    const target = document.createElement('div');
    target.setAttribute('style', 'color: blue');
    document.body.append(target);
    const bridge = createNativeStyleBridge({
      document,
      moduleId: 'test-native-bridge-coexistence',
      css: '[data-nsp-test-native-bridge-coexistence] { color: red; }',
    });

    bridge.setInlineStyle(target, 'display', 'none');
    target.style.setProperty('opacity', '.5');
    bridge.destroy();

    expect(target.style.getPropertyValue('color')).toBe('blue');
    expect(target.style.getPropertyValue('display')).toBe('');
    expect(target.style.getPropertyValue('opacity')).toBe('.5');
  });
});

describe('native bridge guarded ownership 111', () => {
  it.each([null, 'native'] as const)('restores actual legacy mark baseline %s after a setter applies then throws', baseline => {
    const bridge = createNativeStyleBridge({ document, moduleId: 'mark-fault-134', css: '[data-nsp-mark-fault-134] { color: inherit; }' });
    const target = document.createElement('div'); if (baseline !== null) target.setAttribute(bridge.marker, baseline);
    const set = target.setAttribute.bind(target); let fault = false;
    const setter = vi.spyOn(target, 'setAttribute').mockImplementation((name, value) => {
      set(name, value); if (name === bridge.marker && value === '' && !fault) { fault = true; throw new Error('after mutation'); }
    });
    expect(() => bridge.mark(target)).toThrow('after mutation'); bridge.destroy();
    expect(target.getAttribute(bridge.marker)).toBe(baseline); setter.mockRestore();
  });

  it('observes restored legacy marker after its restore setter applies then throws and attempts sibling cleanup', () => {
    const bridge = createNativeStyleBridge({ document, moduleId: 'mark-restore-134', css: '[data-nsp-mark-restore-134] { color: inherit; }' });
    const target = document.createElement('div'), sibling = document.createElement('div'); target.setAttribute(bridge.marker, 'native');
    bridge.mark(target); bridge.mark(sibling);
    const set = target.setAttribute.bind(target);
    const setter = vi.spyOn(target, 'setAttribute').mockImplementation((name, value) => {
      set(name, value); if (name === bridge.marker && value === 'native') throw new Error('restore after mutation');
    });
    expect(() => bridge.destroy()).toThrow(); expect(target.getAttribute(bridge.marker)).toBe('native');
    expect(sibling.hasAttribute(bridge.marker)).toBe(false); expect(document.querySelector('style[data-nsp-native-bridge="mark-restore-134"]')).toBeNull();
    setter.mockRestore(); bridge.destroy(); expect(target.getAttribute(bridge.marker)).toBe('native');
  });
  it('shares independent priority-aware properties and marker refs across actual bridges', () => {
    const create = () => createNativeStyleBridge({ document, moduleId: 'leases-132', css: '[data-nsp-leases-132] { color: inherit; }' });
    const target = document.createElement('div'); target.style.setProperty('z-index', '3', 'important');
    const a = create(), b = create(), ma = a.acquireMarker(target)!, mb = b.acquireMarker(target)!;
    const paint = a.acquireInlineProperty(target, '--paint', { value: 'red', owner: Symbol() })!;
    const za = a.acquireInlineProperty(target, 'z-index', { value: '10', priority: 'important', owner: Symbol(), merge: 'max-z' })!;
    const zb = b.acquireInlineProperty(target, 'z-index', { value: '20', priority: 'important', owner: Symbol(), merge: 'max-z' })!;
    expect(target.style.zIndex).toBe('20'); zb.release(); expect(target.style.zIndex).toBe('10');
    za.release(); expect(target.style.zIndex).toBe('3'); expect(target.style.getPropertyPriority('z-index')).toBe('important');
    ma.release(); expect(target.hasAttribute(a.marker)).toBe(true); mb.release(); expect(target.hasAttribute(a.marker)).toBe(false);
    expect(target.style.getPropertyValue('--paint')).toBe('red'); paint.release(); a.destroy(); b.destroy();
  });
  it('cedes a foreign priority permanently and refuses an unknown initial empty marker', () => {
    const a = createNativeStyleBridge({ document, moduleId: 'cession-132', css: '[data-nsp-cession-132] { color: inherit; }' });
    const target = document.createElement('div'); target.setAttribute(a.marker, ''); expect(a.acquireMarker(target)).toBeUndefined(); target.removeAttribute(a.marker);
    const lease = a.acquireInlineProperty(target, 'color', { value: 'red', owner: Symbol() })!;
    target.style.setProperty('color', 'red', 'important'); expect(lease.update('blue')).toBe(false);
    target.style.setProperty('color', 'red'); expect(lease.update('green')).toBe(false); lease.release();
    expect(target.style.color).toBe('red'); expect(a.acquireInlineProperty(target, 'color', { value: 'blue', owner: Symbol() })).toBeUndefined(); a.destroy();
  });
  it('attempts all leased cleanup after a native fault and remains terminal', () => {
    const a = createNativeStyleBridge({ document, moduleId: 'fault-132', css: '[data-nsp-fault-132] { color: inherit; }' });
    const target = document.createElement('div'), other = document.createElement('div');
    const first = a.acquireInlineProperty(target, 'color', { value: 'red', owner: Symbol() })!, next = a.acquireInlineProperty(other, 'left', { value: '1px', owner: Symbol() })!;
    const remove = target.style.removeProperty.bind(target.style); target.style.removeProperty = () => { throw new Error('retired'); };
    expect(() => a.destroy()).toThrow(); expect(first.released).toBe(true); expect(next.released).toBe(true); expect(other.style.left).toBe('');
    expect(() => a.destroy()).not.toThrow(); expect(next.update('2px')).toBe(false); target.style.removeProperty = remove;
  });
  it('keeps legacy reassertion while guarded writes permanently relinquish foreign value and priority', () => {
    const target = document.createElement('div'); document.body.append(target);
    const bridge = createNativeStyleBridge({ document, moduleId: 'ownership-111', css: '[data-nsp-ownership-111] { color: inherit; }' });
    expect(bridge.tryMark(target)).toBe(true);
    expect(bridge.trySetInlineStyle(target, '--surface', 'red')).toBe(true);
    target.style.setProperty('--surface', 'blue', 'important');
    expect(bridge.trySetInlineStyle(target, '--surface', 'green')).toBe(false);
    expect(target.style.getPropertyValue('--surface')).toBe('blue'); expect(target.style.getPropertyPriority('--surface')).toBe('important');
    target.style.setProperty('--surface', 'red'); expect(bridge.trySetInlineStyle(target, '--surface', 'green')).toBe(false);
    bridge.setInlineStyle(target, 'left', '1px'); target.style.left = '2px'; bridge.setInlineStyle(target, 'left', '3px'); expect(target.style.left).toBe('3px');
    bridge.release(target); expect(target.style.getPropertyValue('--surface')).toBe('red'); expect(target.style.left).toBe(''); expect(target.hasAttribute(bridge.marker)).toBe(false);
    bridge.release(target); bridge.destroy(); bridge.destroy();
  });
  it('preserves later foreign markers and unrelated inline changes through guarded release', () => {
    const target = document.createElement('div'); target.setAttribute('style', 'color: blue');
    const bridge = createNativeStyleBridge({ document, moduleId: 'release-111', css: '[data-nsp-release-111] { color: inherit; }' });
    bridge.tryMark(target); bridge.trySetInlineStyle(target, '--surface', 'red');
    target.setAttribute(bridge.marker, 'foreign'); target.style.opacity = '.5';
    expect(bridge.tryMark(target)).toBe(false); bridge.release(target);
    expect(target.getAttribute(bridge.marker)).toBe('foreign'); expect(target.style.opacity).toBe('.5'); expect(target.style.color).toBe('blue'); expect(target.style.getPropertyValue('--surface')).toBe('');
    bridge.destroy();
  });
});

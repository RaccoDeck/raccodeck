// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from './fixtures/script-log-controls.html?raw';
import { acquireScriptLogControls } from '../src/core/netsuite/script-log-controls';

describe('Script log control lease ownership', () => {
  beforeEach(() => { document.body.innerHTML = fixture; });
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([
    { viewport: 700, left: 30, renderedWidth: 940, localWidth: 940, expected: '670px' },
    { viewport: 420, left: 30, renderedWidth: 940, localWidth: 940, expected: '390px' },
    { viewport: 700, left: 96, renderedWidth: 940, localWidth: 940, expected: '604px' },
    { viewport: 700, left: 30, renderedWidth: 1175, localWidth: 940, expected: '536px' },
  ])('caps the owned host at $viewport px with rendered scale and offset $left', ({ viewport, left, renderedWidth, localWidth, expected }) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: viewport });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-nsp-script-log-controls]')
        ? { left, width: renderedWidth } as DOMRect
        : { left: 0, width: 0 } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-nsp-script-log-controls]') ? localWidth : 0;
    });
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    const lease = acquireScriptLogControls(document, 'status')!;
    expect(frames).toHaveLength(1);
    frames.shift()?.(0);
    expect(lease.container.parentElement?.style.maxWidth).toBe(expected);
    lease.dispose();
  });

  it('caps controls at a clipping ancestor client edge, not only the viewport', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 420 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('[data-nsp-script-log-controls]')) return { left: 30, width: 940 } as DOMRect;
      if (this.id === 'scriptnote_main_form') return { left: 30, width: 400 } as DOMRect;
      return { left: 0, width: 0 } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.matches('[data-nsp-script-log-controls]')) return 940;
      if (this.id === 'scriptnote_main_form') return 400;
      return 0;
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.id === 'scriptnote_main_form' ? 374 : 0; });
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => ({ transform: 'none', overflowX: element.id === 'scriptnote_main_form' ? 'auto' : 'visible' }) as CSSStyleDeclaration);
    const frames: FrameRequestCallback[]=[];vi.spyOn(window,'requestAnimationFrame').mockImplementation(callback=>{frames.push(callback);return frames.length;});
    const lease=acquireScriptLogControls(document,'status')!;frames.shift()?.(0);
    expect(lease.container.parentElement?.style.maxWidth).toBe('374px');lease.dispose();
  });

  it('recalculates after a non-bubbling internal scroll and cleans up its capture listener', () => {
    let left = -70;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-nsp-script-log-controls]') ? { left, width: 940 } as DOMRect : { left: 0, width: 0 } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-nsp-script-log-controls]') ? 940 : 0;
    });
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { frames.push(callback); return frames.length; });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 700 });
    const scroller = document.createElement('div');
    const form = document.getElementById('scriptnote_main_form')!;
    form.parentElement!.append(scroller);
    scroller.append(form);
    const lease = acquireScriptLogControls(document, 'status')!;
    frames.shift()?.(0);
    expect(lease.container.parentElement?.style.maxWidth).toBe('770px');
    left = 30;
    scroller.dispatchEvent(new Event('scroll'));
    expect(frames).toHaveLength(1);
    frames.shift()?.(0);
    expect(lease.container.parentElement?.style.maxWidth).toBe('670px');
    lease.dispose();
    scroller.dispatchEvent(new Event('scroll'));
    expect(frames).toHaveLength(0);
  });

  it.each(['matrix(-1, 0, 0, -1, 0, 0)', 'matrix(-1, 0, 0, 1, 0, 0)'])('refuses an axis-inverted ancestor transform %s', (transform) => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-nsp-script-log-controls]') ? { left: 30, width: 940 } as DOMRect : { left: 0, width: 0 } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-nsp-script-log-controls]') ? 940 : 0;
    });
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => ({
      transform: element.id === 'scriptnote_main_form' ? transform : 'none',
    }) as CSSStyleDeclaration);
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { frames.push(callback); return frames.length; });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 700 });
    const lease = acquireScriptLogControls(document, 'status')!;
    frames.shift()?.(0);
    expect(lease.container.parentElement?.style.maxWidth).toBe('100%');
    lease.dispose();
  });

  it('cancels a pending layout frame when its final owner disposes', () => {
    let pending: FrameRequestCallback | undefined;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      pending = callback;
      return 42;
    });
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    const lease = acquireScriptLogControls(document, 'status')!;
    lease.dispose();
    expect(cancel).toHaveBeenCalledWith(42);
    pending?.(0);
    expect(document.querySelector('[data-nsp-script-log-controls]')).toBeNull();
  });

  it('keeps a new same-owner slot and peers alive when an older lease disposes', () => {
    const stale = acquireScriptLogControls(document, 'status')!;
    const peer = acquireScriptLogControls(document, 'live')!;
    const current = acquireScriptLogControls(document, 'status')!;
    stale.dispose();
    stale.dispose();
    expect(stale.isCurrent()).toBe(false);
    expect(current.isCurrent()).toBe(true);
    expect(peer.isCurrent()).toBe(true);
    expect(stale.container.isConnected).toBe(false);
    expect([...current.container.parentElement!.children]).toEqual([current.container, peer.container]);
    current.dispose();
    expect(peer.isCurrent()).toBe(true);
    peer.dispose();
    expect(document.querySelector('[data-nsp-script-log-controls]')).toBeNull();
  });

  it.each(['bar', 'form', 'refresh'] as const)('invalidates leases on %s replacement, preserving new owners against stale cleanup', (part) => {
    const oldStatus = acquireScriptLogControls(document, 'status')!;
    const oldLive = acquireScriptLogControls(document, 'live')!;
    const selector = { bar: '.uir-list-control-bar', form: '#scriptnote_main_form', refresh: '#refreshscriptnote' }[part];
    const old = document.querySelector(selector)!;
    const template = document.createElement('template');
    template.innerHTML = old.outerHTML;
    const replacement = template.content.firstElementChild!;
    replacement.querySelectorAll('[data-nsp-script-log-controls]').forEach((element) => element.remove());
    old.replaceWith(replacement);
    expect(oldStatus.isCurrent()).toBe(false);
    expect(oldLive.isCurrent()).toBe(false);
    const nextLive = acquireScriptLogControls(document, 'live')!;
    const nextShortcut = acquireScriptLogControls(document, 'shortcut')!;
    oldStatus.dispose();
    oldLive.dispose();
    expect(nextLive.isCurrent()).toBe(true);
    expect(nextShortcut.isCurrent()).toBe(true);
    expect(document.querySelectorAll('[data-nsp-script-log-controls]')).toHaveLength(1);
    nextLive.dispose();
    expect(nextShortcut.isCurrent()).toBe(true);
    nextShortcut.dispose();
    expect(document.querySelector('[data-nsp-script-log-controls]')).toBeNull();
  });

  it('does not claim a foreign form, even with its own visible Refresh', () => {
    const foreign = document.createElement('form');
    foreign.id = 'foreign';
    document.body.append(foreign);
    foreign.append(document.getElementById('refreshscriptnote')!);
    expect(acquireScriptLogControls(document, 'status')).toBeNull();
  });

  it('invalidates hidden native targets without adding replacement UI', () => {
    const old = acquireScriptLogControls(document, 'status')!;
    document.getElementById('scriptnote_layer')!.hidden = true;
    expect(old.isCurrent()).toBe(false);
    expect(acquireScriptLogControls(document, 'live')).toBeNull();
    expect(document.querySelector('[data-nsp-script-log-controls]')).toBeNull();
    old.dispose();
  });
});

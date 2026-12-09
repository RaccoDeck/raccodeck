// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { installTableHeaderTracking } from '../src/core/ui-kit/table-header-tracking';
import { applyOverlayLayer, OVERLAY_LAYER } from '../src/core/ui-kit/overlay-layer-manager';

const scopes: LifecycleScope[] = [];
let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
let observers: TestResizeObserver[];

class TestResizeObserver {
  readonly targets = new Set<Element>();
  disconnected = false;
  constructor(readonly callback: ResizeObserverCallback) { observers.push(this); }
  observe(target: Element): void { this.targets.add(target); }
  unobserve(target: Element): void { this.targets.delete(target); }
  disconnect(): void { this.disconnected = true; this.targets.clear(); }
  notify(): void { this.callback([], this as unknown as ResizeObserver); }
}

function flushFrames(): void {
  const pending = [...frames.values()]; frames.clear();
  pending.forEach((callback) => callback(0));
}

function rect(top: number, height: number, width = 800): DOMRect {
  return { x: 0, y: top, top, bottom: top + height, left: 0, right: width, height, width, toJSON: () => ({}) };
}

function fixture() {
  const viewport = document.createElement('div'); document.body.append(viewport);
  const geometry = { top: 100, height: 400, width: 800 };
  vi.spyOn(viewport, 'getBoundingClientRect').mockImplementation(() => rect(geometry.top, geometry.height, geometry.width));
  const scope = new LifecycleScope(); scopes.push(scope);
  const controller = installTableHeaderTracking(viewport, scope);
  const addTable = (top = 180, height = 1000, headerHeight = 48) => {
    const wrapper = document.createElement('div'); wrapper.style.overflow = 'auto';
    const table = document.createElement('table'); const head = table.createTHead();
    const th = document.createElement('th'); th.scope = 'col'; th.setAttribute('aria-sort', 'none');
    const button = document.createElement('button'); button.textContent = 'Time'; th.append(button); head.insertRow().append(th);
    table.createTBody().insertRow().insertCell().textContent = 'Synthetic value';
    wrapper.append(table); viewport.append(wrapper);
    const dimensions = { top, height, headerHeight, hidden: false };
    const offset = () => Number(/translateY\(([-\d.]+)px\)/.exec(head.style.transform)?.[1] ?? 0);
    vi.spyOn(table, 'getBoundingClientRect').mockImplementation(() => rect(dimensions.top - viewport.scrollTop, dimensions.hidden ? 0 : dimensions.height));
    vi.spyOn(head, 'getBoundingClientRect').mockImplementation(() => rect(dimensions.top - viewport.scrollTop + offset(), dimensions.hidden ? 0 : dimensions.headerHeight));
    return { table, head, th, button, wrapper, dimensions, offset };
  };
  const scroll = (top: number) => { viewport.scrollTop = top; viewport.dispatchEvent(new Event('scroll')); flushFrames(); };
  return { viewport, geometry, scope, controller, addTable, scroll };
}

beforeEach(() => {
  frames = new Map(); nextFrame = 0; observers = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { const id = ++nextFrame; frames.set(id, callback); return id; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { frames.delete(id); });
  vi.stubGlobal('ResizeObserver', TestResizeObserver);
});

afterEach(async () => {
  await Promise.all(scopes.splice(0).map((scope) => scope.dispose()));
  document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('owned table header tracking', () => {
  it('pins the real header to the viewport, clamps it to its table end, and returns it to normal flow', () => {
    const f = fixture(); const t = f.addTable();
    f.controller.setTables([t.table]);
    expect(t.offset()).toBe(0);
    f.scroll(200); expect(t.offset()).toBe(120);
    expect(t.head.getBoundingClientRect().top).toBe(100);
    f.scroll(1060); expect(t.offset()).toBe(952);
    expect(t.head.getBoundingClientRect().bottom).toBe(t.table.getBoundingClientRect().bottom);
    f.scroll(1200); expect(t.head.getBoundingClientRect().bottom).toBeLessThan(100);
    f.scroll(0); expect(t.head.style.transform).toBe('');
  });

  it('accounts for viewport borders and changes in wrapped header height without cumulative drift', () => {
    const f = fixture(); const t = f.addTable();
    Object.defineProperty(f.viewport, 'clientTop', { value: 2 });
    f.controller.setTables([t.table]); f.scroll(200);
    expect(t.offset()).toBe(122);
    for (let index = 0; index < 8; index++) f.controller.refresh();
    expect(t.offset()).toBe(122);
    t.dimensions.headerHeight = 72; f.scroll(1060);
    expect(t.offset()).toBe(928);
  });

  it('uses separate bounds for several tables without changing horizontal scroll or DOM controls', () => {
    const f = fixture(); const first = f.addTable(180, 300); const second = f.addTable(550, 800);
    first.wrapper.scrollLeft = 70; second.wrapper.scrollLeft = 140;
    const clicked = vi.fn(); second.button.addEventListener('click', clicked);
    f.controller.setTables([first.table, second.table]); f.scroll(500);
    expect(first.head.getBoundingClientRect().bottom).toBe(-20);
    expect(second.head.getBoundingClientRect().top).toBe(100);
    second.button.focus(); second.button.click();
    expect(clicked).toHaveBeenCalledOnce(); expect(document.activeElement).toBe(second.button);
    expect(second.table.querySelectorAll('thead')).toHaveLength(1);
    expect(second.th.getAttribute('aria-sort')).toBe('none');
    expect(first.wrapper.scrollLeft).toBe(70); expect(second.wrapper.scrollLeft).toBe(140);
    expect(f.viewport.scrollTop).toBe(500);
  });

  it('batches scroll and resize into a single frame and refreshes synchronously after redraw', () => {
    const f = fixture(); const t = f.addTable(); f.controller.setTables([t.table]);
    f.viewport.scrollTop = 200;
    f.viewport.dispatchEvent(new Event('scroll')); f.viewport.dispatchEvent(new Event('scroll'));
    observers[0].notify(); window.dispatchEvent(new Event('resize'));
    expect(frames.size).toBe(1); expect(t.offset()).toBe(0);
    f.controller.refresh(); expect(frames.size).toBe(0); expect(t.offset()).toBe(120);
    f.geometry.top = 120; observers[0].notify(); flushFrames();
    expect(t.offset()).toBe(140); expect(frames.size).toBe(0);
  });

  it('reads all table geometry before painting any displacement', () => {
    const f = fixture(); const first = f.addTable(); const second = f.addTable(250);
    f.controller.setTables([first.table, second.table]);
    const calls: string[] = [];
    for (const [name, t] of [['first', first], ['second', second]] as const) {
      vi.mocked(t.head.getBoundingClientRect).mockImplementation(() => {
        calls.push('read-' + name);
        return rect(t.dimensions.top - f.viewport.scrollTop + t.offset(), t.dimensions.headerHeight);
      });
      const paint = t.head.style.setProperty.bind(t.head.style);
      vi.spyOn(t.head.style, 'setProperty').mockImplementation((property, value, priority) => {
        if (property === 'transform') calls.push('write-' + name);
        paint(property, value, priority);
      });
    }
    f.scroll(200);
    expect(calls).toEqual(['read-first', 'read-second', 'write-first', 'write-second']);
  });

  it('deduplicates explicit registrations and observes only the viewport and registered tables/headers', () => {
    const f = fixture(); const t = f.addTable(); const ignored = f.addTable();
    f.controller.setTables([t.table, t.table]);
    expect(observers).toHaveLength(1);
    expect(observers[0].targets).toEqual(new Set([f.viewport, t.table, t.head]));
    expect(ignored.head.style.position).toBe('');
    f.controller.setTables([]);
    expect(observers[0].targets).toEqual(new Set([f.viewport]));
    expect(t.head.style.position).toBe(''); expect(t.head.hasAttribute('data-nsp-overlay-layer')).toBe(false);
  });

  it('ignores tables outside its viewport or without a header', () => {
    const f = fixture(); const outside = f.addTable(); document.body.append(outside.table);
    const headless = document.createElement('table'); f.viewport.append(headless);
    const foreign = document.implementation.createHTMLDocument().createElement('table'); foreign.createTHead();
    f.controller.setTables([outside.table, headless, foreign]); f.scroll(200);
    expect(outside.head.style.transform).toBe('');
    expect(observers[0].targets).toEqual(new Set([f.viewport]));
  });

  it('restores removed or replaced headers and registers new headers only explicitly', () => {
    const f = fixture(); const t = f.addTable(); f.controller.setTables([t.table]); f.scroll(200);
    const replacement = document.createElement('thead'); replacement.insertRow().insertCell().textContent = 'Replacement';
    t.table.tHead = replacement; f.controller.refresh();
    expect(t.head.style.transform).toBe(''); expect(replacement.style.position).toBe('');
    f.controller.setTables([t.table]);
    expect(replacement.dataset.nspOverlayLayer).toBe('sticky');
    t.table.remove(); f.controller.refresh();
    expect(replacement.style.position).toBe(''); expect(observers[0].targets).toEqual(new Set([f.viewport]));
  });

  it('clears displacement when an accordion or viewport is hidden and reapplies it when revealed', () => {
    const f = fixture(); const t = f.addTable(); f.controller.setTables([t.table]); f.scroll(200);
    t.dimensions.hidden = true; observers[0].notify(); flushFrames(); expect(t.offset()).toBe(0);
    t.dimensions.hidden = false; observers[0].notify(); flushFrames(); expect(t.offset()).toBe(120);
    f.geometry.height = 0; f.controller.refresh(); expect(t.offset()).toBe(0);
    f.geometry.height = 400; f.controller.refresh(); expect(t.offset()).toBe(120);
  });

  it('restores inline styles and releases only its own layer ownership', async () => {
    const f = fixture(); const t = f.addTable();
    t.head.style.setProperty('position', 'static', 'important');
    t.head.style.setProperty('transform', 'translateX(3px)', 'important');
    const releaseSibling = applyOverlayLayer(t.head, OVERLAY_LAYER.inline);
    f.controller.setTables([t.table]); f.scroll(200);
    expect(t.head.style.transform).toContain('translateY(120px)');
    expect(t.head.style.transform).toContain('translateX(3px)');
    expect(t.head.dataset.nspOverlayLayer).toBe('sticky');
    await f.scope.dispose();
    expect(t.head.style.position).toBe('static'); expect(t.head.style.getPropertyPriority('position')).toBe('important');
    expect(t.head.style.transform).toBe('translateX(3px)'); expect(t.head.style.getPropertyPriority('transform')).toBe('important');
    expect(t.head.dataset.nspOverlayLayer).toBe('inline');
    releaseSibling(); expect(t.head.hasAttribute('data-nsp-overlay-layer')).toBe(false);
  });

  it('restores immediately on abort even when another scope disposer has not completed', async () => {
    const f = fixture(); const t = f.addTable(); f.controller.setTables([t.table]); f.scroll(200);
    let resolve!: () => void; f.scope.add(() => new Promise<void>((done) => { resolve = done; }));
    f.viewport.dispatchEvent(new Event('scroll')); const staleFrame = [...frames.values()][0];
    const disposal = f.scope.dispose();
    expect(t.head.style.transform).toBe(''); expect(t.head.style.position).toBe('');
    expect(frames.size).toBe(0); expect(observers[0].disconnected).toBe(true);
    f.viewport.dispatchEvent(new Event('scroll')); observers[0].notify(); staleFrame(0);
    f.controller.setTables([t.table]); f.controller.refresh();
    expect(frames.size).toBe(0); expect(t.head.style.transform).toBe('');
    resolve(); await disposal;
  });

  it('does not attach resources to an already aborted scope', async () => {
    const f = fixture(); await f.scope.dispose(); const t = f.addTable();
    const count = observers.length; const controller = installTableHeaderTracking(f.viewport, f.scope);
    controller.setTables([t.table]); controller.refresh();
    expect(observers).toHaveLength(count); expect(t.head.style.position).toBe(''); expect(frames.size).toBe(0);
  });

  it('retains scroll and explicit refresh if ResizeObserver is unavailable', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const f = fixture(); const t = f.addTable(); f.controller.setTables([t.table]); f.scroll(200);
    expect(t.offset()).toBe(120); expect(observers).toHaveLength(0);
    f.geometry.top = 120; window.dispatchEvent(new Event('resize')); flushFrames(); expect(t.offset()).toBe(140);
  });
});

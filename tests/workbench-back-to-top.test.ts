// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { installWorkbenchBackToTop } from '../src/core/ui-kit/workbench-back-to-top';

const observers: { callback: ResizeObserverCallback; disconnect: ReturnType<typeof vi.fn> }[] = [];
const scopes: LifecycleScope[] = [];

function geometry(element: HTMLElement, dimensions: {
  left: number; top: number; width: number; height: number;
  clientWidth?: number; clientHeight?: number; clientLeft?: number; clientTop?: number;
}): void {
  const { left, top, width, height } = dimensions;
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    left, right: left + width, top, bottom: top + height, width, height, x: left, y: top,
    toJSON() { return {}; },
  });
  for (const [name, value] of Object.entries({
    clientWidth: dimensions.clientWidth ?? width,
    clientHeight: dimensions.clientHeight ?? height,
    clientLeft: dimensions.clientLeft ?? 0,
    clientTop: dimensions.clientTop ?? 0,
  })) Object.defineProperty(element, name, { configurable: true, value });
}

function fixture(scope = new LifecycleScope()) {
  scopes.push(scope);
  const container = document.createElement('main');
  const focusTarget = document.createElement('h2');
  focusTarget.textContent = 'Synthetic feature';
  focusTarget.tabIndex = -1;
  const stage = document.createElement('div');
  container.append(focusTarget, stage);
  document.body.append(container);
  geometry(container, { left: 100, top: 50, width: 600, height: 500 });
  geometry(stage, { left: 112, top: 100, width: 576, height: 438, clientWidth: 559, clientHeight: 421 });
  const scroll = vi.spyOn(stage, 'scrollTo').mockImplementation((value: ScrollToOptions | number) => {
    if (typeof value === 'number') return;
    stage.scrollTop = value.top ?? stage.scrollTop;
    stage.scrollLeft = value.left ?? stage.scrollLeft;
  });
  const focus = vi.spyOn(focusTarget, 'focus');
  const controller = installWorkbenchBackToTop({ container, stage, focusTarget, scope, label: 'Back to top' });
  const button = container.querySelector<HTMLButtonElement>('[data-nsp-workbench-back-top]');
  return { container, stage, focusTarget, scope, scroll, focus, controller, button };
}

function scrollStage(stage: HTMLElement, top: number): void {
  stage.scrollTop = top;
  stage.dispatchEvent(new Event('scroll'));
}

describe('Workbench stage return-to-top', () => {
  beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal('ResizeObserver', class {
      disconnect = vi.fn();
      constructor(callback: ResizeObserverCallback) { observers.push({ callback, disconnect: this.disconnect }); }
      observe() {}
      unobserve() {}
    });
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
  });

  afterEach(async () => {
    for (const scope of scopes.splice(0)) await scope.dispose();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses a named decorative SVG control, hidden and disabled until strictly after 160px', () => {
    const { stage, button } = fixture();
    expect(button?.getAttribute('aria-label')).toBe('Back to top');
    expect(button?.title).toBe('Back to top');
    expect(button?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(button?.textContent).toBe('');
    expect(button?.hidden).toBe(true);
    expect(button?.disabled).toBe(true);
    expect(button?.tabIndex).toBe(-1);
    scrollStage(stage, 160);
    expect(button?.hidden).toBe(true);
    scrollStage(stage, 161);
    expect(button?.hidden).toBe(false);
    expect(button?.disabled).toBe(false);
    expect(button?.tabIndex).toBe(0);
    scrollStage(stage, 0);
    expect(button?.hidden).toBe(true);
    expect(button?.disabled).toBe(true);
  });

  it('positions 16px from the stage client edges, outside vertical and horizontal scrollbars', () => {
    const { stage, button } = fixture();
    scrollStage(stage, 200);
    expect(button?.style.right).toBe('45px');
    expect(button?.style.bottom).toBe('45px');
    geometry(stage, { left: 112, top: 100, width: 576, height: 438, clientWidth: 559, clientLeft: 17 });
    window.dispatchEvent(new Event('resize'));
    expect(button?.style.right).toBe('28px');
    expect(button?.style.bottom).toBe('28px');
    expect(Number(button?.style.zIndex)).toBeLessThanOrEqual(99);
  });

  it('repositions after the stage or shell resize without reading or scrolling NetSuite', () => {
    const { stage, button } = fixture();
    const pageScroll = vi.spyOn(window, 'scrollTo');
    scrollStage(stage, 200);
    geometry(stage, { left: 112, top: 100, width: 576, height: 438 });
    observers[0].callback([], {} as ResizeObserver);
    expect(button?.style.right).toBe('28px');
    expect(button?.style.bottom).toBe('28px');
    expect(pageScroll).not.toHaveBeenCalled();
  });

  it('ignores nested table and parent scroll events', () => {
    const { container, stage, button } = fixture();
    const nested = document.createElement('div');
    stage.append(nested);
    stage.scrollTop = 200;
    nested.dispatchEvent(new Event('scroll', { bubbles: true }));
    container.dispatchEvent(new Event('scroll'));
    expect(button?.hidden).toBe(true);
    stage.dispatchEvent(new Event('scroll'));
    expect(button?.hidden).toBe(false);
  });

  it('returns only its stage to the top, preserving horizontal position and focusing the title without ancestor scroll', () => {
    const { container, stage, button, focus, scroll } = fixture();
    const pageScroll = vi.spyOn(window, 'scrollTo');
    container.scrollTop = 24;
    stage.scrollLeft = 75;
    scrollStage(stage, 220);
    button?.click();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(scroll).toHaveBeenCalledWith({ top: 0, left: 75, behavior: 'smooth' });
    expect(container.scrollTop).toBe(24);
    expect(stage.scrollLeft).toBe(75);
    expect(pageScroll).not.toHaveBeenCalled();
    expect(button?.disabled).toBe(true);
  });

  it('uses unanimated scrolling when reduced motion is requested', () => {
    vi.mocked(window.matchMedia).mockReturnValue({ matches: true } as MediaQueryList);
    const { stage, button, scroll } = fixture();
    scrollStage(stage, 220);
    button?.click();
    expect(scroll).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'auto' });
  });

  it('does not strand focus on a hidden control when the user scrolls back above the threshold', () => {
    const { stage, button, focusTarget, focus } = fixture();
    scrollStage(stage, 220);
    button?.focus();
    scrollStage(stage, 140);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(focusTarget);
    expect(button?.hidden).toBe(true);
  });

  it('localizes the existing button without recreating it or changing inputs or scroll', () => {
    const { container, stage, button, controller } = fixture();
    const input = document.createElement('input');
    stage.append(input);
    input.value = 'Keep my filter';
    input.focus();
    scrollStage(stage, 220);
    controller.setLabel('Retour en haut');
    expect(container.querySelector('[data-nsp-workbench-back-top]')).toBe(button);
    expect(button?.getAttribute('aria-label')).toBe('Retour en haut');
    expect(button?.title).toBe('Retour en haut');
    expect(input.value).toBe('Keep my filter');
    expect(document.activeElement).toBe(input);
    expect(stage.scrollTop).toBe(220);
  });

  it('cleans up synchronously on abort even when another scope disposable is still pending', async () => {
    const { stage, button, scope, controller, scroll } = fixture();
    let finish!: () => void;
    scope.add(() => new Promise<void>((resolve) => { finish = resolve; }));
    const pending = scope.dispose();
    expect(button?.isConnected).toBe(false);
    expect(button?.disabled).toBe(true);
    expect(observers[0].disconnect).toHaveBeenCalledTimes(1);
    scrollStage(stage, 220);
    button?.dispatchEvent(new Event('click'));
    controller.setLabel('Late update');
    expect(scroll).not.toHaveBeenCalled();
    expect(button?.getAttribute('aria-label')).toBe('Back to top');
    controller.dispose();
    expect(observers[0].disconnect).toHaveBeenCalledTimes(1);
    finish();
    await pending;
  });

  it('removes only its own control and listeners while a sibling remains active', () => {
    const first = fixture();
    const second = fixture();
    first.controller.dispose();
    scrollStage(first.stage, 220);
    scrollStage(second.stage, 220);
    first.button?.dispatchEvent(new Event('click'));
    expect(first.scroll).not.toHaveBeenCalled();
    expect(second.button?.hidden).toBe(false);
    expect(observers[0].disconnect).toHaveBeenCalledOnce();
    expect(observers[1].disconnect).not.toHaveBeenCalled();
  });

  it('does not create a control for an already aborted scope', async () => {
    const scope = new LifecycleScope();
    await scope.dispose();
    const { button, controller } = fixture(scope);
    expect(button).toBeNull();
    expect(observers).toHaveLength(0);
    controller.setLabel('Late label');
    controller.dispose();
  });

  it('works without ResizeObserver and removes its window resize fallback', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const removeListener = vi.spyOn(window, 'removeEventListener');
    const { stage, button, controller } = fixture();
    scrollStage(stage, 220);
    expect(button?.hidden).toBe(false);
    controller.dispose();
    expect(removeListener).toHaveBeenCalledWith('resize', expect.any(Function));
  });
});

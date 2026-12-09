// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { redwoodPrimitiveCss, createRedwoodButton } from '../src/core/ui-kit/redwood-primitives';
import { Plus, ChevronDown } from '../src/ui/icons';
import { ShowcasePage } from '../src/ui/components/ShowcasePage';
import { createSuiteQlVisualizerView, entry } from '../src/modules/suiteql-query-visualizer/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
vi.mock('wxt/browser', () => ({ browser: { runtime: { getURL: (path: string) => path }, i18n: { getMessage: () => '' } } }));
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); document.head.querySelectorAll('[data-foundations-test]').forEach(x => x.remove()); Reflect.deleteProperty(navigator, 'clipboard'); });
describe('foundation contracts', () => {
  it('renders genuine plus/chevron SVG instead of check/download', async () => {
    const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
    try { await act(async () => root.render(<><Plus/><ChevronDown/></>)); expect([...container.querySelectorAll('svg')].map(x => x.dataset.nspIcon)).toEqual(['plus','chevron-down']); expect(container.querySelectorAll('svg path')).toHaveLength(2); }
    finally { await act(async () => root.unmount()); }
  });
  it('projects actual dark surfaces and lets explicit light remain light', () => {
    const style = document.createElement('style'); style.dataset.foundationsTest = '1'; style.textContent = redwoodPrimitiveCss; document.head.append(style);
    const scope = document.createElement('div'); scope.className = 'nsp-rds-scope'; scope.dataset.theme = 'dark'; const field = document.createElement('input');
    field.style.cssText = 'background:var(--nsp-rds-field-surface);color:var(--nsp-rds-text-primary)'; const button = createRedwoodButton(document,{label:'Copy',variant:'primary'}); scope.append(field,button); document.body.append(scope);
    expect(getComputedStyle(scope).getPropertyValue('--nsp-rds-field-surface').trim()).toBe('#22221f'); expect(getComputedStyle(scope).colorScheme).toBe('dark');
    expect(getComputedStyle(field).backgroundColor).toBe('#22221f');
    scope.dataset.theme = 'light'; expect(getComputedStyle(scope).getPropertyValue('--nsp-rds-field-surface').trim()).toBe('#ffffff'); expect(getComputedStyle(scope).colorScheme).toBe('light');
  });
  it('keeps Showcase navigation keys inside editing controls', async () => {
    const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
    try { await act(async () => root.render(<ShowcasePage/>)); const input = container.querySelector('input')!; input.value = 'Keep my search'; input.focus();
      const event = new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}); await act(async () => input.dispatchEvent(event)); expect(event.defaultPrevented).toBe(false); expect(container.querySelector('.nsp-showcase-nav .is-active')?.textContent).toContain('Mission'); expect(input.value).toBe('Keep my search'); }
    finally { await act(async () => root.unmount()); }
  });
  it('clears clipboard busy at actual timeout and never claims success for changed query', async () => {
    const view = createSuiteQlVisualizerView(document); document.body.append(view); const button = [...view.querySelectorAll('button')].find(x => x.textContent?.includes('Copy SuiteScript'))!, input = view.querySelector('textarea')!;
    let resolve!: () => void; Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise<void>(yes=>{resolve=yes;})}});
    vi.useFakeTimers(); button.click(); expect(button.disabled).toBe(true); input.value='SELECT id FROM customer'; input.dispatchEvent(new Event('input',{bubbles:true})); await vi.advanceTimersByTimeAsync(5001); expect(button.disabled).toBe(false); resolve(); await Promise.resolve(); expect(view.textContent).not.toContain('Copied'); expect(input.value).toBe('SELECT id FROM customer');
  });
  it.each(['resolve','reject','absent'] as const)('announces actual clipboard %s without replacing its SVG or input', async outcome => {
    const view = createSuiteQlVisualizerView(document); document.body.append(view);
    const input = view.querySelector('textarea')!, query = input.value;
    const button = [...view.querySelectorAll('button')].find(x => x.textContent?.includes('Copy SuiteScript'))!;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:outcome === 'absent' ? undefined : {writeText:vi.fn(() => outcome === 'resolve' ? Promise.resolve() : Promise.reject(new Error('native failure'))) }});
    button.click(); await new Promise(resolve => setTimeout(resolve,0));
    expect(view.querySelector('[role="status"]')?.textContent).toBe(outcome === 'resolve' ? 'Copied to Clipboard!' : 'Clipboard copy was not confirmed.');
    expect(button.disabled).toBe(false); expect(button.getAttribute('aria-busy')).toBe('false'); expect(button.querySelector('svg[data-nsp-icon="code"]')).not.toBeNull(); expect(input.value).toBe(query);
  });
  it('aborts a held reply with the actual panel scope and preserves the reopened panel', async () => {
    const scopeA = new LifecycleScope(), scopeB = new LifecycleScope(); let resolve!: () => void;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:vi.fn(() => new Promise<void>(yes => {resolve=yes;}))}});
    const a = createSuiteQlVisualizerView(document,{url:location.href,scope:scopeA}); document.body.append(a);
    const buttonA = [...a.querySelectorAll('button')].find(x => x.textContent?.includes('Copy SuiteScript'))!; buttonA.click();
    await scopeA.dispose(); a.remove(); const b = createSuiteQlVisualizerView(document,{url:location.href,scope:scopeB}); document.body.append(b);
    const inputB = b.querySelector('textarea')!; inputB.value='SELECT id FROM item'; inputB.dispatchEvent(new Event('input')); resolve(); await Promise.resolve(); await Promise.resolve();
    expect(a.querySelector('[role="status"]')?.textContent).toBe(''); expect(b.querySelector('[role="status"]')?.textContent).toBe(''); expect(inputB.value).toBe('SELECT id FROM item'); expect([...b.querySelectorAll('button')].find(x => x.textContent?.includes('Copy SuiteScript'))!.disabled).toBe(false); await scopeB.dispose();
  });
  it('uses the real iframe document clipboard and drops disconnected panel success', async () => {
    const frame = document.createElement('iframe'); document.body.append(frame); const doc = frame.contentDocument!;
    let resolve!: () => void; const ownerCopy = vi.fn(() => new Promise<void>(yes => {resolve=yes;})), wrongCopy = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:wrongCopy}}); Object.defineProperty(doc.defaultView!.navigator,'clipboard',{configurable:true,value:{writeText:ownerCopy}});
    const view = createSuiteQlVisualizerView(doc); doc.body.append(view); [...view.querySelectorAll('button')].find(x => x.textContent?.includes('Copy SuiteScript'))!.click();
    expect(ownerCopy).toHaveBeenCalledOnce(); expect(wrongCopy).not.toHaveBeenCalled(); view.remove(); resolve(); await Promise.resolve(); await Promise.resolve(); expect(view.querySelector('[role="status"]')?.textContent).toBe('');
  });
  it('suppresses confirmed feedback for a changed input even without an input event', async () => {
    let resolve!: () => void; Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:() => new Promise<void>(yes => {resolve=yes;})}});
    const view = createSuiteQlVisualizerView(document); document.body.append(view); const input = view.querySelector('textarea')!;
    [...view.querySelectorAll('button')].find(x => x.textContent?.includes('Copy SuiteScript'))!.click();
    input.value='SELECT id FROM customer'; input.focus(); input.setSelectionRange(9,9); resolve(); await new Promise(yes => setTimeout(yes,0));
    expect(view.querySelector('[role="status"]')?.textContent).toBe(''); expect(input.value).toBe('SELECT id FROM customer'); expect(document.activeElement).toBe(input); expect(input.selectionStart).toBe(9);
  });
  it('disables only the exact owning scope while a second panel copy remains current', async () => {
    const scopeA = new LifecycleScope(), scopeB = new LifecycleScope(); const resolvers: Array<() => void> = [];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:() => new Promise<void>(yes => {resolvers.push(yes);})}});
    const a = createSuiteQlVisualizerView(document,{url:location.href,scope:scopeA}), b = createSuiteQlVisualizerView(document,{url:location.href,scope:scopeB}); document.body.append(a,b);
    for (const view of [a,b]) [...view.querySelectorAll('button')].find(x => x.textContent?.includes('Copy SuiteScript'))!.click();
    await entry.onDisable?.({url:location.href,scope:scopeA}); resolvers.forEach(yes => yes()); await new Promise(yes => setTimeout(yes,0));
    expect(a.querySelector('[role="status"]')?.textContent).toBe(''); expect(b.querySelector('[role="status"]')?.textContent).toBe('Copied to Clipboard!'); await scopeA.dispose(); await scopeB.dispose();
  });
  it('gives an explicit inner light scope precedence over its dark outer scope', () => {
    const style = document.createElement('style'); style.dataset.foundationsTest = '1'; style.textContent = redwoodPrimitiveCss; document.head.append(style);
    const outer = document.createElement('div'), inner = document.createElement('div'); outer.className = inner.className = 'nsp-rds-scope'; outer.dataset.theme='dark'; inner.dataset.theme='light'; outer.append(inner); document.body.append(outer);
    expect(getComputedStyle(outer).getPropertyValue('--nsp-rds-field-surface').trim()).toBe('#22221f'); expect(getComputedStyle(inner).getPropertyValue('--nsp-rds-field-surface').trim()).toBe('#ffffff'); expect(getComputedStyle(inner).colorScheme).toBe('light');
    // Browser proof of inherited custom-property computation/Shadow/media is a separate root gate.
  });
});

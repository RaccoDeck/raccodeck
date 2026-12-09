// @vitest-environment happy-dom
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScriptItemRow } from '../src/modules/active-scripts-hud/components/ScriptItemRow';
import type { ScriptItem } from '../src/modules/active-scripts-hud/services/script-introspection';

const item: ScriptItem = { id: 'synthetic-A', scriptId: 'customscript_A', name: 'Synthetic A', status: 'Released', type: 'client' };
const roots: Root[] = [];
function mount(onCopy?: (text: string) => void | boolean | Promise<boolean>, doc = document) {
  const container = doc.createElement('div'); doc.body.append(container);
  const root = createRoot(container); roots.push(root);
  flushSync(() => root.render(<ScriptItemRow item={item} onCopy={onCopy} />));
  return { container, root, button: container.querySelector<HTMLButtonElement>('[data-testid="copy-script-id-btn"]')! };
}
afterEach(() => { roots.splice(0).forEach(root => root.unmount()); document.body.replaceChildren(); vi.restoreAllMocks(); });
describe('script row clipboard confirmation', () => {
  it('waits for a confirmed callback and preserves the captured actual script ID', async () => {
    let resolve!: (value: boolean) => void;
    const copy = vi.fn(() => new Promise<boolean>(r => { resolve = r; }));
    const { container, button } = mount(copy); button.click();
    expect(copy).toHaveBeenCalledWith('customscript_A'); expect(container.textContent).not.toContain('Copied');
    await vi.waitFor(() => expect(button.disabled).toBe(true)); resolve(true);
    await vi.waitFor(() => expect(container.textContent).toContain('Copied'));
  });
  it('a void callback or rejection never confirms copy', async () => {
    const view = mount(() => {}); view.button.click(); await Promise.resolve();
    expect(view.container.textContent).not.toContain('Copied');
    flushSync(() => view.root.render(<ScriptItemRow item={item} onCopy={() => Promise.reject(new Error('Denied'))} />));
    view.button.click(); await Promise.resolve(); await Promise.resolve(); expect(view.container.textContent).not.toContain('Copied');
  });
  it('a pending result cannot confirm a replacement item', async () => {
    let resolve!: (value: boolean) => void;
    const view = mount(() => new Promise<boolean>(r => { resolve = r; })); view.button.click();
    const replacement = { ...item, id: 'synthetic-B', scriptId: 'customscript_B' };
    flushSync(() => view.root.render(<ScriptItemRow item={replacement} onCopy={() => true} />));
    resolve(true); await Promise.resolve(); expect(view.container.textContent).not.toContain('Copied');
    expect(view.container.textContent).toContain('customscript_B');
  });
  it('a disposed row cancels its owned feedback timeout', async () => {
    const timeout = vi.spyOn(window, 'setTimeout');
    const clear = vi.spyOn(window, 'clearTimeout');
    const view = mount(() => true); view.button.click();
    await vi.waitFor(() => expect(view.container.textContent).toContain('Copied'));
    const index = timeout.mock.calls.findLastIndex(call => call[1] === 2000);
    expect(index).toBeGreaterThanOrEqual(0);
    const timer = timeout.mock.results[index].value;
    view.root.unmount(); roots.splice(roots.indexOf(view.root), 1);
    expect(clear).toHaveBeenCalledWith(timer);
  });
  it('uses the opening iframe clipboard and waits for native success', async () => {
    document.body.innerHTML = '<iframe></iframe>';
    const doc = document.querySelector('iframe')!.contentDocument!;
    const native = vi.spyOn(doc.defaultView!.navigator.clipboard, 'writeText').mockResolvedValue();
    const parent = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Wrong document'));
    const view = mount(undefined, doc); view.button.click();
    await vi.waitFor(() => expect(view.container.textContent).toContain('Copied'));
    expect(native).toHaveBeenCalledWith('customscript_A'); expect(parent).not.toHaveBeenCalled();
  });
});

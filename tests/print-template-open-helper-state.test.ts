// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import entry from '../src/modules/print-template-open-helper/module.entry';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
const context = () => ({ url: location.href });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const button = () => document.getElementById('nsp-print-template-open-helper') as HTMLButtonElement;
describe('print template native control state', () => {
  it.each([false, true])('removes its unchanged empty widget and preserves an externally changed one (%s)', async changed => {
    window.history.replaceState(null, '', '/app/common/custom/custform.nl');
    document.body.innerHTML = '<div class="uir-field-wrapper" data-field-name="advformlayout"><input name="advformlayout" value="44"></div>';
    await entry.onEnable?.(context());
    const widget = document.querySelector<HTMLElement>('.uir-field-widget')!;
    if (changed) widget.dataset.nativeOwner = 'page';
    await entry.onDisable?.(context());
    expect(widget.isConnected).toBe(changed); expect(button()).toBeNull();
  });
  afterEach(async () => { await entry.onDisable?.(context()); resetObserverBus(); vi.restoreAllMocks(); document.body.innerHTML = ''; });
  it('reconciles empty selected empty and revalidates URL plus replacement control on click', async () => {
    window.history.replaceState(null, '', '/app/common/custom/custform.nl?tt=SalesOrd');
    document.body.innerHTML = '<div class="uir-field-wrapper" data-field-name="advformlayout"><input name="advformlayout" value=""></div>';
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await entry.onEnable?.(context()); expect(button().disabled).toBe(true);
    let input = document.querySelector<HTMLInputElement>('input')!;
    input.value = '44'; input.dispatchEvent(new Event('change', { bubbles: true })); expect(button().disabled).toBe(false);
    input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); expect(button().disabled).toBe(true);
    input.outerHTML = '<input name="advformlayout" value="55">'; await settle(); expect(button().disabled).toBe(false);
    input = document.querySelector<HTMLInputElement>('input')!;
    button().click(); expect(open).toHaveBeenCalledWith(expect.stringContaining('id=55'), '_blank', 'noopener');
    open.mockClear(); window.history.replaceState(null, '', '/app/common/entity/cust.nl?id=12'); button().click(); expect(open).not.toHaveBeenCalled();
  });
  it('never opens from a replaced iframe even while its old button remains connected to its document', async () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const doc = frame.contentDocument!; doc.body.className = 'uir-classic';
    doc.body.innerHTML = '<div class="uir-field-wrapper" data-field-name="advformlayout"><input name="advformlayout" value="44"></div>';
    const adapter = resolveNetSuiteUiAdapter(document); expect(adapter.contentDocument).toBe(doc);
    const open = vi.spyOn(doc.defaultView!, 'open').mockReturnValue(null);
    await entry.onEnable?.({ url: 'https://123.app.netsuite.com/app/common/custom/custform.nl', uiAdapter: adapter });
    const old = doc.getElementById('nsp-print-template-open-helper') as HTMLButtonElement;
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; frame.replaceWith(replacement);
    old.click(); expect(open).not.toHaveBeenCalled();
  });
  it('old scope disposal preserves the new button and detached old buttons cannot open a target', async () => {
    window.history.replaceState(null, '', '/app/common/custom/custform.nl');
    document.body.innerHTML = '<div class="uir-field-wrapper" data-field-name="advformlayout"><input name="advformlayout" value="44"></div>';
    const first = new LifecycleScope(); const current = new LifecycleScope();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await entry.onEnable?.({ ...context(), scope: first }); const old = button();
    await entry.onPageLoad?.({ ...context(), scope: current }); await first.dispose();
    expect(button()).not.toBeNull(); expect(button()).not.toBe(old); old.click(); expect(open).not.toHaveBeenCalled();
    await current.dispose(); expect(button()).toBeNull();
  });
});

// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import entry, { hasSessionTimeoutNoticeTarget } from '../src/modules/session-timeout-notice/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
const context = () => ({ url: location.href });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const visible = () => !document.getElementById('nsp-session-timeout-notice')?.hidden;
describe('session notice native visibility', () => {
  afterEach(async () => { await entry.onDisable?.(context()); resetObserverBus(); document.body.innerHTML = ''; });
  it('tracks hidden, class and style changes on native targets and ancestors', async () => {
    document.body.innerHTML = '<style>.native-hidden {display:none}</style><div id="ancestor" hidden><div id="timeoutpopup">Native notice</div></div>';
    await entry.onEnable?.(context());
    expect(hasSessionTimeoutNoticeTarget(document)).toBe(false); expect(visible()).toBe(false);
    const ancestor = document.getElementById('ancestor')!; ancestor.hidden = false; await settle(); expect(visible()).toBe(true);
    ancestor.classList.add('native-hidden'); await settle(); expect(visible()).toBe(false);
    ancestor.classList.remove('native-hidden'); await settle(); expect(visible()).toBe(true);
    document.getElementById('timeoutpopup')!.style.visibility = 'hidden'; await settle(); expect(visible()).toBe(false);
    document.getElementById('timeoutpopup')!.style.visibility = ''; await settle(); expect(visible()).toBe(true);
    await settle(); const batches = getObserverBusDiagnostics().deliveryBatches;
    await settle(); expect(getObserverBusDiagnostics().deliveryBatches).toBe(batches);
  });
  it('disposes its real observer and surface through the owning lifecycle scope', async () => {
    const first = new LifecycleScope(); const current = new LifecycleScope();
    let nativeMutations = 0;
    const stopOther = subscribeDomMutations('other-notice-fixture', () => { nativeMutations += 1; }, document.documentElement, { attributeFilter: ['hidden'] });
    document.body.innerHTML = '<div id="timeoutpopup">Native notice</div>';
    await entry.onEnable?.({ ...context(), scope: first }); await entry.onPageLoad?.({ ...context(), scope: current });
    await first.dispose(); expect(document.getElementById('nsp-session-timeout-notice')).not.toBeNull();
    await current.dispose(); expect(document.getElementById('nsp-session-timeout-notice')).toBeNull();
    const prior = nativeMutations;
    document.getElementById('timeoutpopup')!.hidden = true; await settle(); expect(document.getElementById('nsp-session-timeout-notice')).toBeNull();
    expect(nativeMutations).toBeGreaterThan(prior);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1); stopOther();
  });
});

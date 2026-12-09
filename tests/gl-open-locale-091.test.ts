// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entry } from '../src/modules/gl-impact-live-simulator/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { disposeLocaleRuntime, setTestLocale, t } from '../src/ui/i18n';

let scope: LifecycleScope;
beforeEach(() => {
  (window as any).happyDOM.setURL('https://123.app.netsuite.com/app/accounting/transactions/journal.nl?id=42');
  document.body.innerHTML = '<section id="native"><input id="memo" value="Native memo"><span id="entity_display">Native entity</span></section>';
  scope = new LifecycleScope(); setTestLocale('en');
});
afterEach(async () => { await scope.dispose(); disposeLocaleRuntime(); document.body.replaceChildren(); vi.restoreAllMocks(); });
describe('already-open Live GL locale presentation', () => {
  it('refreshes owned labels without recapturing native inputs or replacing focused buttons', async () => {
    const container = document.createElement('div'); document.body.append(container);
    const status = vi.fn();
    entry.renderPanel!(container, { url: location.href, scope }, { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: status });
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('button')];
    const panel = container.querySelector('.nsp-gl-sim-panel');
    const native = document.getElementById('native')!.outerHTML;
    buttons[0].focus();
    // A later native value is not a new capture merely because the UI language changes.
    (document.getElementById('memo') as HTMLInputElement).value = 'New native value, not recaptured';
    for (const locale of ['fr', 'en'] as const) {
      setTestLocale(locale);
      expect(container.querySelector('.nsp-gl-sim-title')!.textContent).toBe(t('glLiveSimPanelTitle', 'Live GL Impact Simulation'));
      expect(buttons[0].textContent).toBe(t('glLiveSimRefresh', 'Refresh'));
      expect(buttons[1].textContent).toBe(t('glCopyIncompleteTsv', 'Copy incomplete TSV'));
      expect(container.querySelector('.nsp-gl-sim-panel')).toBe(panel);
      expect([...container.querySelectorAll('button')]).toEqual(buttons);
      expect(document.activeElement).toBe(buttons[0]);
      expect(container.textContent).not.toContain('New native value, not recaptured');
      expect(document.getElementById('native')!.outerHTML).toBe(native);
    }
    await scope.dispose(); const calls = status.mock.calls.length; setTestLocale('fr');
    expect(status).toHaveBeenCalledTimes(calls); expect(panel?.isConnected).toBe(false);
  });
});

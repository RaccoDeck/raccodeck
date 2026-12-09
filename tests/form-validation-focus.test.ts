// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope, type FeatureContext } from '../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';
import { resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
import entry, { extractFieldNamesFromMessage, findValidationField, focusValidationField } from '../src/archive/form-validation-focus/module.entry';
import { formValidationFocusManifest as manifest } from '../src/archive/form-validation-focus/module.manifest';
const URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T';
let scope: LifecycleScope;
function context(): FeatureContext { return { url: URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document, resolveNetSuitePageContext(document, { hostUrl: URL })) }; }
function field(): HTMLElement { return document.getElementById('memo')!; }
describe('validation focus native boundaries', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL);
    document.documentElement.innerHTML = readFileSync('tests/fixtures/form-validation-focus.html', 'utf8');
    scope = new LifecycleScope(); resetObserverBus();
  });
  afterEach(async () => { await scope.dispose(); resetObserverBus(); vi.restoreAllMocks(); vi.useRealTimers(); });
  it('is experimental, opt-in and declares native focus risk, not read-only', () => {
    expect(manifest).toMatchObject({ defaultEnabled: false, experimental: true, riskLevel: 'write',
      uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' } });
  });
  it.each(['classic', 'redwood'])('uses the real adapter for exact %s field labels and rejects ambiguous text/selectors', (theme) => {
    document.body.dataset.pageTheme = theme;
    expect(findValidationField(context(), 'Memo')).toBe(field());
    expect(findValidationField(context(), 'Mem')).toBeUndefined();
    expect(findValidationField(context(), '"]')).toBeUndefined();
    document.body.insertAdjacentHTML('beforeend', '<label for="memo2">Memo</label><input id="memo2">');
    expect(findValidationField(context(), 'Memo')).toBeUndefined();
  });
  it('extracts EN/FR messages without interpreting native data as a selector', () => {
    expect(extractFieldNamesFromMessage('Please enter value(s) for: Memo, Entity')).toEqual(['Memo', 'Entity']);
    expect(extractFieldNamesFromMessage('Champ obligatoire manquant : Date')).toEqual(['Date']);
    expect(extractFieldNamesFromMessage('Unrelated')).toEqual([]);
  });
  it('does not patch alert or activate native tabs; owns cleanup of invalid-event focus', async () => {
    const alert = window.alert; const click = vi.spyOn(document.getElementById('custom_tabtxt')!, 'click');
    field().style.outline = '1px dotted red';
    const originalOutline = field().style.outline;
    await entry.onEnable?.(context());
    expect(window.alert).toBe(alert);
    field().dispatchEvent(new Event('invalid'));
    expect(document.activeElement).toBe(field()); expect(click).not.toHaveBeenCalled();
    await scope.dispose();
    expect(field().style.outline).toBe(originalOutline); expect(window.alert).toBe(alert);
    const focus = vi.spyOn(field(), 'focus'); field().dispatchEvent(new Event('invalid'));
    expect(focus).not.toHaveBeenCalled();
  });
  it('will not focus a hidden, stale, disabled or replaced native field', () => {
    field().parentElement!.hidden = true;
    expect(focusValidationField(field(), context(), scope)).toBe(false);
    field().parentElement!.hidden = false; field().setAttribute('disabled', '');
    expect(focusValidationField(field(), context(), scope)).toBe(false);
    field().removeAttribute('disabled'); const old = field(); old.remove();
    expect(focusValidationField(old, context(), scope)).toBe(false);
  });
  it('respects reduced motion and retains a concurrent outline change at cleanup', async () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const scroll = vi.spyOn(field(), 'scrollIntoView');
    expect(focusValidationField(field(), context(), scope)).toBe(true);
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' }));
    field().style.outline = '3px dotted blue'; const peerOutline = field().style.outline; await scope.dispose();
    expect(field().style.outline).toBe(peerOutline);
  });
  it('observes recognized banners without disposing another observer consumer', async () => {
    const peer = vi.fn(); const stop = subscribeDomMutations('peer', peer, document);
    await entry.onEnable?.(context());
    document.body.insertAdjacentHTML('beforeend', '<div class="uir-message-error">Please enter a value for Memo</div>');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).toBe(field());
    await scope.dispose();
    document.body.append(document.createElement('p')); await new Promise((resolve) => setTimeout(resolve, 20));
    expect(peer).toHaveBeenCalled(); stop();
  });
});

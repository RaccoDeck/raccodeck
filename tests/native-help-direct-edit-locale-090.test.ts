// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { beginHighRiskAction, completeHighRiskAction } from '../src/core/storage/write-power-mode';
import { detachAdvancedFieldHelpEnhancer, renderAdvancedFieldHelpRedwoodPopup } from '../src/modules/advanced-field-help-panel/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }), setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
// Only unavailable reads: no fabricated successful receiver, setter grant or write qualification.
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: vi.fn(), completeHighRiskAction: vi.fn() }));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));

const VIEW_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const scopes = new Set<LifecycleScope>();

function mount() {
  const wrapper = document.createElement('div'); wrapper.className = 'uir-field-wrapper';
  const label = document.createElement('label'); label.id = 'memo_fs_lbl'; label.htmlFor = 'memo'; label.textContent = 'Memo';
  const native = document.createElement('input'); native.id = 'memo'; native.name = 'memo'; native.value = 'Native value';
  const marker = document.createElement('button'); marker.type = 'button'; marker.dataset.helpField = 'memo'; marker.textContent = 'Help';
  wrapper.append(label, native, marker); document.body.append(wrapper);
  const scope = new LifecycleScope(); scopes.add(scope);
  const host = renderAdvancedFieldHelpRedwoodPopup(document, {
    id: 'memo', label: 'Memo', fieldKind: 'input', value: native.value,
    labelElement: label, valueElement: native, uiMode: 'classic',
  }, marker, { url: VIEW_URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document) }, {
    helpText: 'Native anonymous memo help.', fieldIdText: 'memo', title: 'Field Help',
  });
  document.body.append(host);
  const root = host.shadowRoot!;
  const actions = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-actions"]')!;
  expect(actions).toBeTruthy(); expect(actions.hidden).toBe(false); actions.click();
  const area = root.querySelector<HTMLElement>('.nsp-afh__direct-edit-area')!; expect(area).toBeTruthy();
  const title = area.querySelector<HTMLElement>('label > span > span:first-child')!;
  const badge = area.querySelector<HTMLElement>('.nsp-afh__view-mode-badge')!;
  const input = area.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-view-edit-input"]')!;
  const submit = area.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-view-edit-submit"]')!;
  return { root, area, title, badge, input, submit, native, wrapper, scope };
}

beforeEach(async () => {
  detachAdvancedFieldHelpEnhancer(); resetObserverBus(); disposeLocaleRuntime(); document.body.replaceChildren();
  document.documentElement.lang = 'en';
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(VIEW_URL);
  vi.mocked(runPageBridgeCommand).mockReset().mockResolvedValue({ ok: false, error: 'Unavailable fixture read transport' });
  vi.mocked(runRecordWriteOperation).mockReset(); vi.mocked(beginHighRiskAction).mockReset(); vi.mocked(completeHighRiskAction).mockReset();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unavailable fixture network')));
  await initializeLocale();
});

afterEach(async () => {
  try {
    expect(runRecordWriteOperation).not.toHaveBeenCalled(); expect(beginHighRiskAction).not.toHaveBeenCalled(); expect(completeHighRiskAction).not.toHaveBeenCalled();
    for (const [command] of vi.mocked(runPageBridgeCommand).mock.calls) expect(command).toBe('fieldHelpSnapshot');
  } finally {
    for (const scope of scopes) await scope.dispose(); scopes.clear();
    detachAdvancedFieldHelpEnhancer(); resetObserverBus(); disposeLocaleRuntime();
    vi.restoreAllMocks(); vi.unstubAllGlobals(); document.documentElement.innerHTML = '<head></head><body></body>';
  }
});

describe('real View direct-edit labels follow existing locale keys', () => {
  it('uses the French Set value title on first render', async () => {
    await setLocalePreference('fr'); const { title } = mount(); expect(title.textContent).toBe('Définir la valeur');
  });

  it('uses the French View mode badge on first render', async () => {
    await setLocalePreference('fr'); const { badge } = mount(); expect(badge.textContent).toBe('Mode consultation');
  });

  it('updates the real Set button from English to French without clicking it', async () => {
    const { submit } = mount(); expect(submit.textContent).toBe('Set');
    await setLocalePreference('fr'); expect(submit.textContent).toBe('Définir');
  });

  it('changes all three captions in both directions while preserving control identity and user/native state', async () => {
    const f = mount(); await Promise.resolve(); await Promise.resolve();
    const nativeNodes = Array.from(f.wrapper.childNodes), nativeMarkup = f.wrapper.innerHTML;
    f.input.value = 'User draft'; f.input.dispatchEvent(new Event('input', { bubbles: true }));
    f.input.focus(); f.input.setSelectionRange(2, 6);
    const disabled = f.submit.disabled, busy = f.submit.getAttribute('aria-busy');
    await setLocalePreference('fr');
    expect([f.title.textContent, f.badge.textContent, f.submit.textContent]).toEqual(['Définir la valeur', 'Mode consultation', 'Définir']);
    expect(f.root.querySelector('[data-testid="advanced-field-help-view-edit-input"]')).toBe(f.input);
    expect(f.root.querySelector('[data-testid="advanced-field-help-view-edit-submit"]')).toBe(f.submit);
    expect(f.input.value).toBe('User draft'); expect(f.root.activeElement).toBe(f.input);
    expect([f.input.selectionStart, f.input.selectionEnd]).toEqual([2, 6]);
    expect(f.submit.disabled).toBe(disabled); expect(f.submit.getAttribute('aria-busy')).toBe(busy);
    expect(Array.from(f.wrapper.childNodes)).toEqual(nativeNodes); expect(f.wrapper.innerHTML).toBe(nativeMarkup); expect(f.native.value).toBe('Native value');
    await setLocalePreference('en');
    expect([f.title.textContent, f.badge.textContent, f.submit.textContent]).toEqual(['Set value', 'View Mode', 'Set']);
    expect(f.input.value).toBe('User draft'); expect(f.root.activeElement).toBe(f.input);
    expect(f.submit.disabled).toBe(disabled); expect(f.submit.getAttribute('aria-busy')).toBe(busy);
  });

  it('unsubscribes locale updates at popup disposal without a native operation', async () => {
    const f = mount(); await setLocalePreference('fr');
    expect([f.title.textContent, f.badge.textContent, f.submit.textContent]).toEqual(['Définir la valeur', 'Mode consultation', 'Définir']);
    await f.scope.dispose(); await setLocalePreference('en');
    expect([f.title.textContent, f.badge.textContent, f.submit.textContent]).toEqual(['Définir la valeur', 'Mode consultation', 'Définir']);
  });
});

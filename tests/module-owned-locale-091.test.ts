// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { runRecordWriteOperation, type SuiteRunnerOperation, type SuiteRunnerResult } from '../src/core/page-bridge/page-write-runner';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/write-power-mode';
import { setFeatureSetting } from '../src/core/storage/feature-toggles';
import { cleanupColorTheme, mountColorThemeHeaderSwitcher } from '../src/modules/color-theme/module.entry';
import type { CustomColorTheme } from '../src/modules/color-theme/theme-registry';
import { buildSuiteRunnerResultExport, renderSuiteRunnerGatedPanel } from '../src/modules/suite-runner-gated/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

const boundary = vi.hoisted(() => ({ tabs: vi.fn(), settings: vi.fn(), backend: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: {
  i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
  runtime: { getURL: (path: string) => `chrome-extension://authored-local-fixture${path}` },
  tabs: { create: boundary.tabs },
} }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }), setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/storage/feature-toggles', async importOriginal => ({
  ...await importOriginal<typeof import('../src/core/storage/feature-toggles')>(),
  setFeatureSetting: boundary.settings, getFeatureToggles: vi.fn(async () => ({})), isFeatureEnabled: vi.fn(() => false),
}));
vi.mock('../src/core/page-bridge/page-write-runner', async importOriginal => ({
  ...await importOriginal<typeof import('../src/core/page-bridge/page-write-runner')>(), runRecordWriteOperation: boundary.backend,
}));

const URL = 'https://1234567.app.netsuite.com/app/crm/support/case.nl?id=42';
const scopes = new Set<LifecycleScope>();
const customName = 'Authored palette {name} / 網';
const custom: CustomColorTheme = {
  id: 'custom-authored-091', name: customName, baseThemeId: 'graphite', tokens: { accent: '#abcdef' },
  createdAt: '2026-10-03T00:00:00.000Z', updatedAt: '2026-10-03T00:00:00.000Z',
};
async function flush() { for (let index = 0; index < 14; index++) await Promise.resolve(); }

function themeRoot(themePalette = 'graphite', themeMode = 'dark') {
  document.body.innerHTML = '<div data-widget="ApplicationHeader"><button data-widget="MenuButton" aria-label="Create New">Native menu</button></div>';
  const settings = { themePalette, themeMode, summaryPlacement: 'floating', actionBarPlacement: 'static' };
  const original = JSON.stringify(settings), authored = JSON.stringify(custom);
  expect(mountColorThemeHeaderSwitcher({ url: URL, settings, frame: { isTopFrame: true } }, [custom])).toBe(true);
  const host = document.querySelector<HTMLElement>('[data-nsp-color-theme-switcher="1"]')!;
  host.shadowRoot!.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')!.click();
  return { host, root: host.shadowRoot!, settings, original, authored };
}

async function runner(preview: string, abortBeforeLaunch = false) {
  const container = document.createElement('div'); document.body.append(container);
  const scope = new LifecycleScope(); scopes.add(scope);
  let result: SuiteRunnerResult | undefined;
  let finishIntent!: () => void;
  const run = vi.fn(async (operation: Parameters<typeof runRecordWriteOperation>[0]) => {
    // Existing public consumer seam, exact authored response. This callback never
    // invokes a native receiver, evaluates source or supplies native permissions.
    expect(scope.signal.aborted).toBe(false); expect(operation.kind).toBe('suiteRunner');
    const request = operation as SuiteRunnerOperation;
    expect(request.url).toBe(URL); expect(request.executionType).toBe('suiteql');
    expect(request.source).toBe('SELECT id, scriptid FROM script FETCH FIRST 10 ROWS ONLY');
    result = { kind: 'suiteRunner', codeHash: request.codeHash, executionType: request.executionType,
      detectedApis: ['N/query'], elapsedMs: 1, mutationDetected: false, columns: [], rows: [], resultPreview: preview };
    return { ok: true as const, data: result };
  });
  renderSuiteRunnerGatedPanel(container, { url: URL, scope }, {
    suiteRunnerEnabled: true, auditEntries: [], onRunOperation: run,
    onBeginAuditEntry: async input => {
      expect(input.featureId).toBe('suite-runner-gated'); expect(input.operation).toBe('suiteqlExecute');
      if (abortBeforeLaunch) await new Promise<void>(resolve => { finishIntent = resolve; });
      return createHighRiskAuditEntryV2({ ...input, result: 'Authored local UI intent', status: 'intent-recorded' });
    },
    onCompleteAuditEntry: async () => undefined,
  });
  container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click(); await flush();
  if (abortBeforeLaunch) { await scope.dispose(); finishIntent(); await flush(); }
  return { container, scope, run, result };
}

beforeEach(async () => {
  cleanupColorTheme(); disposeLocaleRuntime(); document.documentElement.innerHTML = '<head></head><body></body>';
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL);
  boundary.tabs.mockReset().mockResolvedValue({ id: 1 });
  boundary.settings.mockReset().mockRejectedValue(new Error('Authored local preference transport unavailable'));
  boundary.backend.mockReset().mockImplementation(() => { throw new Error('Real backend forbidden in consumer locale tests'); });
  await initializeLocale();
});

afterEach(async () => {
  try { expect(boundary.backend).not.toHaveBeenCalled(); }
  finally {
    cleanupColorTheme(); for (const scope of scopes) await scope.dispose(); scopes.clear(); disposeLocaleRuntime();
    vi.restoreAllMocks(); vi.unstubAllGlobals(); document.documentElement.innerHTML = '<head></head><body></body>';
  }
});

describe('Color Theme real owned switcher locale', () => {
  it('renders French headings, captions, group names and trigger while preserving authored theme names/settings', async () => {
    await setLocalePreference('fr'); const f = themeRoot(custom.id);
    expect(Array.from(f.root.querySelectorAll('.nsp-color-theme-switcher-menu-title'), node => node.textContent)).toEqual(['Fonctionnalité', 'Apparence', 'Résumé', 'Boutons', 'Palette']);
    expect(f.root.querySelector('.nsp-color-theme-switcher-feature')?.textContent).toBe('Thème de couleur activé');
    expect(f.root.querySelector('.nsp-color-theme-switcher-studio')?.textContent).toBe('Créer un thème personnalisé');
    expect(f.root.querySelector('.nsp-color-theme-switcher-mode-row')?.getAttribute('aria-label')).toBe('Apparence du thème');
    expect(f.root.querySelector('.nsp-color-theme-switcher-summary-row')?.getAttribute('aria-label')).toBe('Position du résumé');
    expect(f.root.querySelector('.nsp-color-theme-switcher-action-row')?.getAttribute('aria-label')).toBe('Position de la barre de boutons inférieure');
    expect(f.root.querySelector('.nsp-color-theme-switcher-palette-list')?.getAttribute('aria-label')).toBe('Palettes sombres');
    expect(f.root.querySelector('.nsp-color-theme-switcher-trigger')?.getAttribute('aria-label')).toBe(`Thème de couleur : ${customName}`);
    expect(f.root.textContent).toContain(`${customName} (personnalisé)`); expect(f.root.textContent).toContain('Graphite');
    expect(JSON.stringify(f.settings)).toBe(f.original); expect(JSON.stringify(custom)).toBe(f.authored); expect(setFeatureSetting).not.toHaveBeenCalled();
  });

  it('localizes both mode and placement choices without changing values or pressed states', async () => {
    await setLocalePreference('fr'); const f = themeRoot();
    expect(Array.from(f.root.querySelectorAll('.nsp-color-theme-switcher-mode'), node => node.textContent)).toEqual(['Sombre', 'Clair']);
    expect(Array.from(f.root.querySelectorAll('.nsp-color-theme-switcher-summary'), node => node.textContent)).toEqual(['Statique', 'Flottant']);
    expect(Array.from(f.root.querySelectorAll('.nsp-color-theme-switcher-action'), node => node.textContent)).toEqual(['Statiques', 'Flottants']);
    expect(f.root.querySelector('.nsp-color-theme-switcher-mode')?.getAttribute('aria-pressed')).toBe('true');
    expect(JSON.stringify(f.settings)).toBe(f.original); expect(setFeatureSetting).not.toHaveBeenCalled();
  });

  it('updates an already-open menu in place, retaining focus and all live control states', async () => {
    const f = themeRoot(); const nodes = Array.from(f.root.querySelectorAll('button'));
    const focused = f.root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-summary')!; focused.focus();
    const states = nodes.map(node => [node.disabled, node.getAttribute('aria-busy'), node.getAttribute('aria-pressed')]);
    await setLocalePreference('fr');
    expect(f.root.querySelector('.nsp-color-theme-switcher-menu-title')?.textContent).toBe('Fonctionnalité');
    expect(Array.from(f.root.querySelectorAll('button'))).toEqual(nodes); expect(f.root.activeElement).toBe(focused);
    expect(nodes.map(node => [node.disabled, node.getAttribute('aria-busy'), node.getAttribute('aria-pressed')])).toEqual(states);
    expect(f.root.querySelector('.nsp-color-theme-switcher-menu')?.hasAttribute('hidden')).toBe(false);
    await setLocalePreference('en'); expect(f.root.querySelector('.nsp-color-theme-switcher-menu-title')?.textContent).toBe('Feature');
    expect(Array.from(f.root.querySelectorAll('button'))).toEqual(nodes); expect(f.root.activeElement).toBe(focused); expect(setFeatureSetting).not.toHaveBeenCalled();
  });

  it('refreshes ready and already-selected owned status with the current language without writing preferences', async () => {
    const f = themeRoot(); await setLocalePreference('fr');
    expect(f.root.querySelector('.nsp-color-theme-switcher-status')?.textContent).toBe('Les contrôles du thème sont prêts.');
    f.root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-mode')!.click();
    expect(f.root.querySelector('.nsp-color-theme-switcher-status')?.textContent).toBe('Sombre est déjà sélectionné.');
    await setLocalePreference('en'); expect(f.root.querySelector('.nsp-color-theme-switcher-status')?.textContent).toBe('Dark is already selected.');
    expect(setFeatureSetting).not.toHaveBeenCalled();
  });

  it('keeps actual pending studio controls disabled/busy while refreshing owned status and trigger in place', async () => {
    let finish!: (value: { id: number }) => void;
    boundary.tabs.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const f = themeRoot(); f.root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-studio')!.click();
    await vi.waitFor(() => expect(boundary.tabs).toHaveBeenCalledOnce());
    const studio = f.root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-studio')!, trigger = f.root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')!;
    studio.focus(); await setLocalePreference('fr');
    expect(f.root.querySelector('.nsp-color-theme-switcher-studio')).toBe(studio); expect(studio.disabled).toBe(true); expect(studio.getAttribute('aria-busy')).toBe('true');
    expect(f.root.querySelector('.nsp-color-theme-switcher-trigger')).toBe(trigger); expect(trigger.getAttribute('aria-label')).toBe('Application du thème de couleur');
    expect(f.root.querySelector('.nsp-color-theme-switcher-status')?.textContent).toBe('Ouverture de l’atelier de thèmes...');
    expect(boundary.tabs).toHaveBeenCalledWith({ url: 'chrome-extension://authored-local-fixture/options.html#modules' });
    finish({ id: 1 }); await flush();
    expect(f.root.querySelector('.nsp-color-theme-switcher-status')?.textContent).toBe('Atelier de thèmes ouvert.');
    expect(setFeatureSetting).not.toHaveBeenCalled();
  });

  it('localizes an honest rejected settings status and keeps the exact dispatch key/value', async () => {
    await setLocalePreference('fr'); const f = themeRoot();
    f.root.querySelectorAll<HTMLButtonElement>('.nsp-color-theme-switcher-summary')[0].click();
    await vi.waitFor(() => expect(setFeatureSetting).toHaveBeenCalledExactlyOnceWith('color-theme', 'summaryPlacement', 'static'));
    await flush(); expect(f.root.querySelector('.nsp-color-theme-switcher-status')?.textContent).toBe('Impossible d’appliquer Statique.');
    expect(JSON.stringify(f.settings)).toBe(f.original);
  });

  it('removes locale subscriptions with the actual switcher cleanup', async () => {
    const f = themeRoot(); await setLocalePreference('fr'); const title = f.root.querySelector<HTMLElement>('.nsp-color-theme-switcher-menu-title')!;
    expect(title.textContent).toBe('Fonctionnalité'); cleanupColorTheme(); await setLocalePreference('en');
    expect(f.host.isConnected).toBe(false); expect(title.textContent).toBe('Fonctionnalité');
  });
});

describe('SuiteRunner owned empty display fallback through existing public consumer seams', () => {
  it('renders the French empty fallback while preserving exact raw response/export bytes', async () => {
    await setLocalePreference('fr'); const f = await runner('');
    expect(f.run).toHaveBeenCalledOnce(); expect(f.container.querySelector('pre')?.textContent).toBe('(résultat vide)');
    expect(f.result!.resultPreview).toBe(''); expect(buildSuiteRunnerResultExport(f.result!).content).toBe(JSON.stringify(f.result, null, 2));
    expect(buildSuiteRunnerResultExport(f.result!).content).not.toContain('(résultat vide)');
  });

  it('updates only the empty fallback in place on an already-open result', async () => {
    const f = await runner(''); const pre = f.container.querySelector('pre')!;
    const source = f.container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')!;
    source.value = 'SELECT 1 AS draft'; source.dispatchEvent(new Event('input', { bubbles: true })); source.focus(); source.setSelectionRange(2, 7);
    const value = source.value, disabled = f.container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.disabled;
    await setLocalePreference('fr'); expect(pre.textContent).toBe('(résultat vide)'); expect(f.container.querySelector('pre')).toBe(pre);
    expect(source.value).toBe(value); expect(document.activeElement).toBe(source); expect([source.selectionStart, source.selectionEnd]).toEqual([2, 7]);
    expect(f.container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.disabled).toBe(disabled); expect(f.run).toHaveBeenCalledOnce();
    await f.scope.dispose(); await setLocalePreference('en'); expect(pre.textContent).toBe('(résultat vide)');
  });

  it.each(['(empty result)', '  Authored é\nraw bytes\n '])('never translates or normalizes nonempty authored resultPreview %j', async preview => {
    const f = await runner(preview); const pre = f.container.querySelector('pre')!;
    await setLocalePreference('fr'); expect(pre.textContent).toBe(preview); expect(f.result!.resultPreview).toBe(preview);
    expect(buildSuiteRunnerResultExport(f.result!).content).toBe(JSON.stringify(f.result, null, 2)); expect(f.run).toHaveBeenCalledOnce();
  });

  it('does not call even the authored consumer executor after real scope cancellation before launch', async () => {
    const f = await runner('', true); expect(f.scope.signal.aborted).toBe(true); expect(f.run).not.toHaveBeenCalled(); expect(f.container.querySelector('pre')).toBeNull();
  });
});

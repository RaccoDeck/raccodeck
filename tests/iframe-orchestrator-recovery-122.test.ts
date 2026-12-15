// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';
import { watchLocationChanges } from '../src/core/navigation/location-change-watcher';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_SETTINGS_VERSIONS_STORAGE_KEY, FEATURE_TOGGLE_MIGRATION_VERSION, FEATURE_TOGGLE_MIGRATION_VERSION_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { COLOR_THEME_LIBRARY_STORAGE_KEY } from '../src/modules/color-theme/theme-library-schema';
const io = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn(), toggles: {} as Record<string, boolean>, order: ['color-theme', 'bundle-dropdown-enhancer', 'fixed-sublist-headers'] }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { getURL: (p: string) => `chrome-extension://fixture/${p}`, sendMessage: io.send },
  storage: { local: { get: io.get }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } } } }));
// Restrict the catalog to the actual three definitions. Module hooks, watcher,
// adapters, scopes and state are production code; only storage/native transport IO
// and browser capability discovery are seams. No native receiver is fabricated.
vi.mock('../src/core/content-feature-registry', async () => {
  const [{ colorThemeManifest: theme }, { bundleDropdownEnhancerManifest: dropdown }, { fixedSublistHeadersManifest: headers }] = await Promise.all([
    import('../src/modules/color-theme/module.manifest'), import('../src/modules/bundle-dropdown-enhancer/module.manifest'), import('../src/modules/fixed-sublist-headers/module.manifest')]);
  const manifests = [theme, dropdown, headers];
  return { contentFeatureRegistry: io.order.map(id => manifests.find(manifest => manifest.id === id)!) };
});
vi.mock('../src/core/feature-loader', () => ({ loadFeatureEntry: async (feature: { id: string }) => {
  if (feature.id === 'color-theme') return (await import('../src/modules/color-theme/module.entry')).default;
  if (feature.id === 'bundle-dropdown-enhancer') return (await import('../src/modules/bundle-dropdown-enhancer/module.entry')).default;
  return (await import('../src/modules/fixed-sublist-headers/fusion-entry')).default;
} }));
vi.mock('../src/core/browser/capabilities', () => ({ getBrowserSupport: async () => ({ chromium: true, firefox: true, safari: false }), isFeatureSupported: () => true }));
// Authored storage is already migrated. This is the storage IO seam, not a
// successful browser/native receiver response.
const PAGE = 'https://12345.app.netsuite.com/app/bundler/bundlelist.nl';
let stop: (() => void) | undefined;
let runtime: typeof import('../src/core/content-orchestrator');
async function admittedFrame() {
  document.body.dataset.pageTheme = 'next';
  const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
  const child = frame.contentDocument!;
  new WindowBrowserContext(child.defaultView as unknown as BrowserWindow).getBrowserFrame()!.url = PAGE;
  child.body.innerHTML = '<form id="main_form" class="uir-classic"><div id="div__header"></div><input id="memo" value="native draft"><table class="uir-list-table"><thead><tr><th>A</th></tr></thead><tbody><tr><td>one</td></tr></tbody></table></form>';
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  const dropdown = await import('../src/modules/bundle-dropdown-enhancer/module.entry'); dropdown.writeBundleCache({ '100': 'Synthetic bundle' }, child.defaultView!.localStorage);
  return frame;
}
beforeEach(() => {
  vi.resetModules(); (window as any).happyDOM.setURL(PAGE);
  document.documentElement.innerHTML = '<head></head><body></body>'; localStorage.clear();
  io.toggles = { 'color-theme': true, 'bundle-dropdown-enhancer': true, 'fixed-sublist-headers': true };
  io.get.mockReset().mockImplementation(async () => ({ featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: { ...io.toggles }, featureSettings: { 'color-theme': { themeMode: 'dark', themePalette: 'graphite' } } }));
  io.send.mockReset().mockRejectedValue(new Error('No native transport fixture'));
});
afterEach(async () => { stop?.(); stop = undefined; if (runtime) await runtime.disposeActiveContentFeaturesForInvalidation(); });
async function bounded(pending: Promise<void>, phase: string) {
  let timer!: ReturnType<typeof setTimeout>;
  try { await Promise.race([pending, new Promise<void>((_, reject) => { timer = setTimeout(async () => {
    const diagnostics = await import('../src/platform/runtime/feature-state');
    reject(new Error(`${phase}: ${JSON.stringify({ states: diagnostics.getFeatureRuntimeSnapshot().features, storageCalls: io.get.mock.calls.length, transportCalls: io.send.mock.calls.length })}`));
  }, 1500); })]); } finally { clearTimeout(timer); }
}
describe('three-module same-identity generation recovery', () => {
  it.each([
    ['color-theme', 'bundle-dropdown-enhancer', 'fixed-sublist-headers'],
    ['fixed-sublist-headers', 'bundle-dropdown-enhancer', 'color-theme'],
    ['bundle-dropdown-enhancer', 'color-theme', 'fixed-sublist-headers'],
    ['color-theme', 'fixed-sublist-headers', 'bundle-dropdown-enhancer'],
    ['fixed-sublist-headers', 'color-theme', 'bundle-dropdown-enhancer'],
    ['bundle-dropdown-enhancer', 'fixed-sublist-headers', 'color-theme'],
  ])('retires then restores actual owning resources in order %s/%s/%s', async (...order) => {
    io.order = order; const frame = await admittedFrame(); const child = frame.contentDocument!;
    // Transform the real sizable lazy chunks before the bounded lifecycle probe.
    // This does not substitute their hook contracts or qualify startup latency.
    await Promise.all([import('../src/modules/color-theme/module.entry'), import('../src/modules/fixed-sublist-headers/fusion-entry')]);
    runtime = await import('../src/core/content-orchestrator'); await bounded(runtime.handlePageLoad(PAGE), 'initial');
    const diagnostics = await import('../src/platform/runtime/feature-state');
    const memo = child.getElementById('memo'); const style = child.getElementById('nsp-color-theme-style'); expect(style).not.toBeNull();
    expect(diagnostics.getFeatureRuntimeSnapshot().features.filter(f => f.state === 'running')).toHaveLength(3);
    let pending!: Promise<void>; stop = watchLocationChanges(url => { pending = runtime.handlePageLoad(url); });
    frame.dispatchEvent(new Event('load'));
    expect(diagnostics.getFeatureRuntimeSnapshot().features.every(f => f.state !== 'running')).toBe(true);
    await bounded(pending, 'recovery');
    expect(diagnostics.getFeatureRuntimeSnapshot().features.filter(f => f.state === 'running')).toHaveLength(3);
    expect(child.getElementById('nsp-color-theme-style')).not.toBe(style);
    expect(child.getElementById('memo')).toBe(memo); expect((memo as HTMLInputElement).value).toBe('native draft');
    const reads = io.get.mock.calls.length; const bursts: Promise<void>[] = [];
    stop(); stop = watchLocationChanges(url => { bursts.push(runtime.handlePageLoad(url)); });
    frame.dispatchEvent(new Event('load')); frame.dispatchEvent(new Event('load')); frame.dispatchEvent(new Event('load'));
    await bounded(Promise.all(bursts).then(() => undefined), 'burst recovery');
    expect(bursts).toHaveLength(3);
    // The current reconciliation reads one atomic getFeaturePreferencesSnapshot;
    // color-theme separately owns getColorThemeLibrary. Superseded load events
    // must add neither split preference reads nor another owner/library read.
    expect(io.get.mock.calls.slice(reads).map(([keys]) => keys)).toEqual([
      [FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY, FEATURE_SETTINGS_VERSIONS_STORAGE_KEY, FEATURE_TOGGLE_MIGRATION_VERSION_KEY],
      COLOR_THEME_LIBRARY_STORAGE_KEY,
    ]);
    expect(diagnostics.getFeatureRuntimeSnapshot().features.filter(f => f.state === 'running')).toHaveLength(3);
    io.toggles['color-theme'] = false; await bounded(runtime.handleFeatureTogglesChanged(PAGE, undefined, ['color-theme']), 'disable');
    expect(child.getElementById('nsp-color-theme-style')).toBeNull();
    expect(diagnostics.getFeatureRuntimeSnapshot().features.find(f => f.featureId === 'color-theme')).toMatchObject({ requestedEnabled: false, state: 'disabled' });
    expect(diagnostics.getFeatureRuntimeSnapshot().features.filter(f => f.state === 'running')).toHaveLength(2);
    stop(); stop = watchLocationChanges(url => { pending = runtime.handlePageLoad(url); });
    frame.dispatchEvent(new Event('load')); await bounded(pending, 'disabled preference recovery');
    expect(child.getElementById('nsp-color-theme-style')).toBeNull();
    expect(diagnostics.getFeatureRuntimeSnapshot().features.find(f => f.featureId === 'color-theme')).toMatchObject({ requestedEnabled: false, state: 'disabled' });
  }, 30000);
});

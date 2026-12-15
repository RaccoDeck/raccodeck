// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';
import { watchLocationChanges } from '../src/core/navigation/location-change-watcher';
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
describe('actual cohort after shared physical boundaries', () => {
  it.each(['body-aba', 'root-aba', 'body-replacement', 'root-replacement'] as const)('restores all three real owners after %s in both activation orders', async kind => {
    for (const order of [ ['color-theme', 'bundle-dropdown-enhancer', 'fixed-sublist-headers'], ['fixed-sublist-headers', 'bundle-dropdown-enhancer', 'color-theme'] ]) {
      io.order = order; const frame = await admittedFrame(); const child = frame.contentDocument!;
      await Promise.all([import('../src/modules/color-theme/module.entry'), import('../src/modules/fixed-sublist-headers/fusion-entry')]);
      runtime = await import('../src/core/content-orchestrator'); await bounded(runtime.handlePageLoad(PAGE), 'initial');
      const diagnostics = await import('../src/platform/runtime/feature-state');
      expect(diagnostics.getFeatureRuntimeSnapshot().features.filter(f => f.state === 'running')).toHaveLength(3);
      const oldStyle = child.getElementById('nsp-color-theme-style'); const memo = child.getElementById('memo');
      const requests: Promise<void>[] = [];
      stop = watchLocationChanges(url => { requests.push(runtime.handlePageLoad(url)); });
      const shell = kind.startsWith('body') ? child.body : child.documentElement;
      if (kind.endsWith('aba')) { const parent = shell.parentNode!; shell.remove(); parent.appendChild(shell); }
      else { const replacement = shell.cloneNode(true); const parent = shell.parentNode!; shell.remove(); parent.appendChild(replacement); }
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      expect(requests.length).toBeGreaterThan(0); await bounded(Promise.all(requests).then(() => undefined), 'boundary recovery');
      expect(diagnostics.getFeatureRuntimeSnapshot().features.filter(f => f.state === 'running')).toHaveLength(3);
      expect(child.getElementById('nsp-color-theme-style')).not.toBe(oldStyle);
      if (kind.endsWith('aba')) { expect(child.getElementById('memo')).toBe(memo); expect((memo as HTMLInputElement).value).toBe('native draft'); }
      else { expect(child.getElementById('memo')).not.toBe(memo); expect((child.getElementById('memo') as HTMLInputElement).value).toBe('native draft'); }
      io.toggles['color-theme'] = false; await bounded(runtime.handleFeatureTogglesChanged(PAGE, undefined, ['color-theme']), 'disable A');
      expect(child.getElementById('nsp-color-theme-style')).toBeNull(); expect(diagnostics.getFeatureRuntimeSnapshot().features.filter(f => f.state === 'running')).toHaveLength(2);
      const body = child.body; body.remove(); child.documentElement.append(body); await new Promise<void>(resolve => setTimeout(resolve, 0));
      await bounded(Promise.all(requests).then(() => undefined), 'disabled A recovery');
      expect(diagnostics.getFeatureRuntimeSnapshot().features.find(f => f.featureId === 'color-theme')).toMatchObject({ requestedEnabled: false, state: 'disabled' });
      expect(diagnostics.getFeatureRuntimeSnapshot().features.filter(f => f.state === 'running')).toHaveLength(2);
      stop(); stop = undefined; io.toggles = { 'color-theme': false, 'bundle-dropdown-enhancer': false, 'fixed-sublist-headers': false };
      await bounded(runtime.handleFeatureTogglesChanged(PAGE), 'disable all');
      expect(child.getElementById('nsp-color-theme-style')).toBeNull();
      frame.remove(); document.body.removeAttribute('data-page-theme'); io.toggles = { 'color-theme': true, 'bundle-dropdown-enhancer': true, 'fixed-sublist-headers': true };
    }
  }, 30000);
});

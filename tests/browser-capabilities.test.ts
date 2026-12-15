import { afterEach, describe, expect, it, vi } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import {
  getBrowserSupport,
  hasSidePanelCloseApi,
  hasSidePanelOpenApi,
  isFeatureSupported,
} from '../src/core/browser/capabilities';

const runtime = vi.hoisted(() => ({ getURL: vi.fn(), getBrowserInfo: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime } }));

describe('extension browser detection', () => {
  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['chrome-extension:', 'chromium', 'Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1.15'],
    ['chrome-extension:', 'chromium', 'Mozilla/5.0 (iPhone) Version/18.0 Mobile Safari/604.1'],
    ['chrome-extension:', 'chromium', 'Mozilla/5.0 (Android) Gecko/132 Firefox/132'],
    ['moz-extension:', 'firefox', 'Mozilla/5.0 Chrome/132 Safari/537.36'],
    ['safari-web-extension:', 'safari', 'Mozilla/5.0 Chrome/132 Safari/537.36'],
  ] as const)('uses the installed %s runtime even with a different tab user agent', async (scheme, family, userAgent) => {
    vi.stubGlobal('navigator', { userAgent });
    runtime.getURL.mockReturnValue(scheme + '//example/');
    const support = await getBrowserSupport();
    expect(support[family]).toBe(true);
    const eligible = featureRegistry.filter(feature => isFeatureSupported(feature.browserSupport, support));
    const expected = featureRegistry.filter(feature => feature.browserSupport?.[family] !== false);
    expect(eligible.map(feature => feature.id)).toEqual(expected.map(feature => feature.id));
  });

  it('uses browser info when the extension URL is unavailable', async () => {
    runtime.getURL.mockImplementation(() => { throw new Error('Unavailable'); });
    runtime.getBrowserInfo.mockResolvedValue({ name: 'Firefox' });
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/132 Safari/537.36' });
    expect((await getBrowserSupport()).firefox).toBe(true);
    expect(runtime.getURL).not.toHaveBeenCalled();
  });

  it('uses the installed extension URL if browser info rejects during emulation', async () => {
    runtime.getBrowserInfo.mockRejectedValue(new Error('Unavailable'));
    runtime.getURL.mockReturnValue('chrome-extension://example/');
    vi.stubGlobal('navigator', { userAgent: 'Version/18.0 Mobile Safari/604.1' });
    expect((await getBrowserSupport()).chromium).toBe(true);
  });

  it('retains user-agent detection when both extension identity APIs are unavailable', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Firefox/128.0' });
    expect((await getBrowserSupport()).firefox).toBe(true);
  });
});

describe('browser capability matching', () => {
  it('treats feature browserSupport as supported targets, not cumulative requirements', () => {
    expect(
      isFeatureSupported(
        { chromium: true, firefox: true, safari: false },
        { chromium: true, firefox: false, safari: false },
      ),
    ).toBe(true);

    expect(
      isFeatureSupported(
        { chromium: true, firefox: false, safari: false },
        { chromium: false, firefox: true, safari: false },
      ),
    ).toBe(false);
  });

  it('detects only complete Chrome or Firefox open capabilities', () => {
    expect(hasSidePanelOpenApi({
      sidePanel: {
        open: () => undefined,
        setOptions: () => undefined,
      },
    })).toBe(true);
    expect(hasSidePanelOpenApi({ sidebarAction: { open: () => undefined } })).toBe(true);
    expect(hasSidePanelOpenApi({ sidePanel: { open: () => undefined } })).toBe(false);
    expect(hasSidePanelOpenApi({ sidePanel: { setOptions: () => undefined } })).toBe(false);
    expect(hasSidePanelOpenApi({})).toBe(false);
  });

  it('detects close capability independently from open capability', () => {
    expect(hasSidePanelCloseApi({ sidePanel: { close: () => undefined } })).toBe(true);
    expect(hasSidePanelCloseApi({ sidebarAction: { close: () => undefined } })).toBe(true);
    expect(hasSidePanelCloseApi({ sidePanel: { open: () => undefined } })).toBe(false);
    expect(hasSidePanelCloseApi({ sidebarAction: { open: () => undefined } })).toBe(false);
    expect(hasSidePanelCloseApi({})).toBe(false);
  });
});

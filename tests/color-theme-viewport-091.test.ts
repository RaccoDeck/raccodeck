// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { cleanupColorTheme, mountColorThemeHeaderSwitcher } from '../src/modules/color-theme/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }), setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
const URL = 'https://1234567.app.netsuite.com/app/crm/support/case.nl?id=42';
const windowDescriptors: Array<{ owner: Window; key: string; descriptor?: PropertyDescriptor }> = [];

function viewport(owner: Window, width: number, height: number) {
  for (const [key, value] of [['innerWidth', width], ['innerHeight', height]] as const) {
    if (!windowDescriptors.some(entry => entry.owner === owner && entry.key === key)) windowDescriptors.push({ owner, key, descriptor: Object.getOwnPropertyDescriptor(owner, key) });
    Object.defineProperty(owner, key, { configurable: true, value });
  }
}
function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

function fixture(options: { width?: number; height?: number; left?: number; top?: number; menuWidth?: number; menuHeight?: number; child?: boolean } = {}) {
  let doc = document;
  if (options.child) { const frame = document.createElement('iframe'); document.body.append(frame); doc = frame.contentDocument!; }
  const owner = doc.defaultView!;
  viewport(owner, options.width ?? 320, options.height ?? 800);
  doc.body.innerHTML = '<div data-widget="ApplicationHeader"><button data-widget="MenuButton" data-automation-id="QuickLinkMenuItem" data-header-section="quick-link-menu" aria-label="Create New">Native quick link</button></div><input id="native-memo" value="Native memo">';
  const anchor = doc.querySelector<HTMLButtonElement>('[data-automation-id="QuickLinkMenuItem"]')!;
  const nativeMarkup = anchor.outerHTML, nativeValue = doc.querySelector<HTMLInputElement>('#native-memo')!.value;
  const geometry = { left: options.left ?? 8, top: options.top ?? 8, menuWidth: options.menuWidth ?? 306, menuHeight: options.menuHeight ?? 620 };
  let menuReads = 0;
  const prototype = (owner as unknown as { HTMLElement: typeof HTMLElement }).HTMLElement.prototype;
  const original = prototype.getBoundingClientRect;
  // happy-dom has no layout. Supply authored measurements and resolve ordinary
  // CSS pixel offsets only; production alone decides clamping and sizing.
  vi.spyOn(prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this === anchor) return rect(geometry.left, geometry.top, 38, 40);
    if (this.matches('[data-nsp-color-theme-switcher="1"]')) return rect(Number.parseFloat(this.style.left) || 0, Number.parseFloat(this.style.top) || 0, 38, 40);
    if (this.matches('.nsp-color-theme-switcher-menu')) {
      menuReads++;
      const host = (this.getRootNode() as ShadowRoot).host as HTMLElement;
      const hostRect = host.getBoundingClientRect();
      const maxWidth = Number.parseFloat(this.style.maxWidth), maxHeight = Number.parseFloat(this.style.maxHeight);
      const width = Number.isFinite(maxWidth) ? Math.min(geometry.menuWidth, maxWidth) : geometry.menuWidth;
      const height = Number.isFinite(maxHeight) ? Math.min(geometry.menuHeight, maxHeight) : geometry.menuHeight;
      const fixed = this.style.position === 'fixed';
      const left = this.style.left ? Number.parseFloat(this.style.left) + (fixed ? 0 : hostRect.left) : hostRect.right - width;
      const top = this.style.top ? Number.parseFloat(this.style.top) + (fixed ? 0 : hostRect.top) : hostRect.bottom + 8;
      return rect(left, top, width, height);
    }
    return original.call(this);
  });
  const settings = { themeMode: 'dark', themePalette: 'graphite', summaryPlacement: 'floating', actionBarPlacement: 'static' };
  const settingsBefore = JSON.stringify(settings);
  expect(mountColorThemeHeaderSwitcher({ url: URL, settings, frame: { isTopFrame: true }, uiAdapter: resolveNetSuiteUiAdapter(doc) })).toBe(true);
  const host = doc.querySelector<HTMLElement>('[data-nsp-color-theme-switcher="1"]')!;
  const root = host.shadowRoot!;
  root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')!.click();
  const menu = root.querySelector<HTMLElement>('.nsp-color-theme-switcher-menu')!;
  return { doc, owner, anchor, nativeMarkup, nativeValue, settings, settingsBefore, host, root, menu, geometry, menuReads: () => menuReads };
}

function withinOwner(f: ReturnType<typeof fixture>) {
  const measured = f.menu.getBoundingClientRect();
  expect(measured.left).toBeGreaterThanOrEqual(12); expect(measured.right).toBeLessThanOrEqual(f.owner.innerWidth - 12);
  expect(measured.top).toBeGreaterThanOrEqual(12); expect(measured.bottom).toBeLessThanOrEqual(f.owner.innerHeight - 12);
}

beforeEach(async () => { cleanupColorTheme(); disposeLocaleRuntime(); document.body.replaceChildren(); await initializeLocale(); });
afterEach(() => {
  try { cleanupColorTheme(); disposeLocaleRuntime(); }
  finally {
    for (const { owner, key, descriptor } of windowDescriptors.splice(0)) {
      if (descriptor) Object.defineProperty(owner, key, descriptor); else Reflect.deleteProperty(owner, key);
    }
    vi.restoreAllMocks(); vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren();
  }
});

describe('real Color Theme switcher owned viewport placement', () => {
  it.each([
    ['left narrow', 320, 8, 306], ['left desktop', 1280, 8, 456], ['right narrow', 320, 280, 306], ['right desktop', 1280, 1238, 456],
  ])('keeps the opened %s native-anchor menu inside the owner viewport', (_name, width, left, menuWidth) => {
    const f = fixture({ width: Number(width), left: Number(left), menuWidth: Number(menuWidth) });
    withinOwner(f); expect(f.menu.hidden).toBe(false); expect(f.root.querySelector('.nsp-color-theme-switcher-trigger svg')).toBeTruthy();
    expect(f.anchor.outerHTML).toBe(f.nativeMarkup); expect(JSON.stringify(f.settings)).toBe(f.settingsBefore);
  });

  it('bounds a tall menu with owned scrolling instead of clipping its controls below the viewport', () => {
    const f = fixture({ width: 320, height: 360, top: 280, menuHeight: 620 });
    withinOwner(f); expect(f.owner.getComputedStyle(f.menu).boxSizing).toBe('border-box');
    expect(f.owner.getComputedStyle(f.menu).overflowY).toMatch(/auto|scroll/);
    expect(f.root.querySelector('.nsp-color-theme-switcher-palette-list')).toBeTruthy();
  });

  it('reclamps resize and scroll in place without changing focus, labels, settings, native value or layers', async () => {
    const f = fixture({ width: 1280, height: 900, menuWidth: 456 });
    const focused = f.root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-summary')!; focused.focus();
    const nodes = Array.from(f.root.querySelectorAll('button')), layer = f.host.getAttribute('data-nsp-overlay-layer'), zIndex = f.host.style.zIndex;
    viewport(f.owner, 320, 420); f.owner.dispatchEvent(new Event('resize')); withinOwner(f);
    f.geometry.left = 280; f.geometry.top = 16; f.owner.dispatchEvent(new Event('scroll')); withinOwner(f);
    await setLocalePreference('fr'); withinOwner(f);
    expect(f.root.querySelector('.nsp-color-theme-switcher-menu')).toBe(f.menu); expect(Array.from(f.root.querySelectorAll('button'))).toEqual(nodes); expect(f.root.activeElement).toBe(focused);
    expect(f.root.querySelector('.nsp-color-theme-switcher-menu-title')?.textContent).toBe('Fonctionnalité');
    expect(f.host.getAttribute('data-nsp-overlay-layer')).toBe(layer); expect(f.host.style.zIndex).toBe(zIndex);
    expect(f.anchor.outerHTML).toBe(f.nativeMarkup); expect(f.doc.querySelector<HTMLInputElement>('#native-memo')!.value).toBe(f.nativeValue); expect(JSON.stringify(f.settings)).toBe(f.settingsBefore);
  });

  it('uses the actual owner child window, independently of the larger host viewport', () => {
    viewport(window, 1920, 1080); const f = fixture({ child: true, width: 320, height: 420 });
    expect(f.owner).not.toBe(window); expect(f.owner.innerWidth).toBe(320); withinOwner(f);
    expect(f.menu.ownerDocument).toBe(f.doc);
  });

  it('repositions each fresh open and releases owned placement work on real cleanup', async () => {
    vi.useFakeTimers(); const f = fixture({ width: 320 }); withinOwner(f);
    f.root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')!.click(); f.geometry.left = 280;
    f.root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')!.click();
    f.menu = f.root.querySelector<HTMLElement>('.nsp-color-theme-switcher-menu')!; withinOwner(f);
    cleanupColorTheme(); const reads = f.menuReads(), style = f.menu.getAttribute('style');
    f.owner.dispatchEvent(new Event('resize')); f.owner.dispatchEvent(new Event('scroll')); await vi.advanceTimersByTimeAsync(100);
    expect(f.host.isConnected).toBe(false); expect(f.menuReads()).toBe(reads); expect(f.menu.getAttribute('style')).toBe(style); expect(f.anchor.outerHTML).toBe(f.nativeMarkup);
  });
});

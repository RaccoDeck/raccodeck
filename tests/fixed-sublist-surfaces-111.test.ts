// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import ergonomics from '../src/modules/fixed-sublist-headers/module.entry';
import { applyColorTheme, cleanupColorTheme } from '../src/modules/color-theme/module.entry';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { nativeContrastRatio } from '../src/core/ui-kit/native-surface-contrast';
import { readNativeSublistSolidSurface, SUBLIST_PAINT_SAMPLING_ATTRIBUTE } from '../src/modules/fixed-sublist-headers/sublist-surfaces';
vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
const URL = 'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const surface = '--nsp-fixed-sublist-surface';
let scope: LifecycleScope;
function fixture(background = '#182430', color = '#f4f0e8') {
  document.body.innerHTML = '<div class="uir-machine-table-container"><table class="uir-machine-table"><thead><tr><th id="head">Item</th><th>Memo</th></tr></thead><tbody><tr id="row"><td id="first">SKU</td><td><input id="memo" value="native"></td></tr></tbody></table></div>';
  const table = document.querySelector('table')!;
  table.querySelectorAll<HTMLElement>('thead,tbody,tr,th,td').forEach(element => { element.style.backgroundColor = 'transparent'; });
  table.style.backgroundColor = background; table.style.color = color;
  return { table, head: document.getElementById('head')!, first: document.getElementById('first')!, row: document.getElementById('row')!, input: document.getElementById('memo')! };
}
const start = () => ergonomics.onPageLoad?.({ scope, settings: { freezeFirstColumn: true }, url: URL });
describe('native sublist surfaces 111 production regressions', () => {
  beforeEach(() => { document.head.innerHTML = ''; document.body.innerHTML = ''; document.documentElement.className = ''; scope = new LifecycleScope(); });
  afterEach(async () => { await scope.dispose(); cleanupColorTheme(); resetObserverBus(); vi.restoreAllMocks(); document.body.innerHTML = ''; document.head.innerHTML = ''; });
  it.each([null, 'native-sampling'] as const)('observes exact sampling restoration %s when the restore setter applies then throws', async baseline => {
    const f = fixture('#ffffff'); const body = document.body;
    const nativeBackground = f.table.style.backgroundColor;
    body.removeAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE);
    if (baseline !== null) body.setAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE, baseline);
    const set = body.setAttribute.bind(body), remove = body.removeAttribute.bind(body);
    let gateObserved = false, restorationFault = false;
    const setter = vi.spyOn(body, 'setAttribute').mockImplementation((name, value) => {
      set(name, value);
      if (name === SUBLIST_PAINT_SAMPLING_ATTRIBUTE && value === '') gateObserved = true;
      if (name === SUBLIST_PAINT_SAMPLING_ATTRIBUTE && value === baseline && !restorationFault) { restorationFault = true; throw new Error('restoration after mutation'); }
    });
    const remover = vi.spyOn(body, 'removeAttribute').mockImplementation(name => {
      remove(name);
      if (baseline === null && name === SUBLIST_PAINT_SAMPLING_ATTRIBUTE && !restorationFault) { restorationFault = true; throw new Error('restoration after mutation'); }
    });
    try {
      await expect(Promise.resolve().then(start)).rejects.toThrow('restoration after mutation');
      expect(gateObserved).toBe(true); expect(restorationFault).toBe(true);
      expect(body.getAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE)).toBe(baseline);
      expect(f.first.hasAttribute('data-nsp-form-ergonomics-first-visible')).toBe(false);
      expect(f.first.style.getPropertyValue(surface)).toBe('');
      expect(f.table.style.isolation).toBe(''); expect(f.table.style.backgroundColor).toBe(nativeBackground);
      expect(f.input.getAttribute('value')).toBe('native');
      await scope.dispose(); await ergonomics.onDisable?.({ url: URL, scope });
      expect(body.getAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE)).toBe(baseline);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    } finally { setter.mockRestore(); remover.mockRestore(); body.removeAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE); }
  });
  it.each(['#182430', '#ffffff'])('composes transparent cells over the actual native %s solid without color-scheme', async background => {
    const f = fixture(background); const nativeForeground = f.table.style.color; await start();
    const expected = background === '#ffffff' ? 'rgb(255, 255, 255)' : 'rgb(24, 36, 48)';
    expect(f.head.style.getPropertyValue(surface)).toBe(expected); expect(f.first.style.getPropertyValue(surface)).toBe(expected);
    expect(f.table.style.color).toBe(nativeForeground); expect(f.input.getAttribute('value')).toBe('native');
  });
  it('composes native alpha cell paint over its solid row and table', async () => {
    const f = fixture('#000000'); f.row.style.backgroundColor = 'rgb(20, 40, 60)'; f.first.style.backgroundColor = 'rgba(100, 120, 140, 0.5)';
    await start(); expect(f.first.style.getPropertyValue(surface)).toBe('rgb(60, 80, 100)');
  });
  it('uses actual Graphite CSS and resamples native paint after theme disable without retaining its own baseline', async () => {
    const f = fixture(); applyColorTheme({ url: URL, settings: { themeMode: 'dark', themePalette: 'graphite' } }); await start();
    expect(f.head.style.getPropertyValue(surface)).not.toBe(''); expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')!.textContent).not.toContain('background: #fff !important;');
    cleanupColorTheme(); await vi.waitFor(() => expect(f.first.style.getPropertyValue(surface)).toBe('rgb(24, 36, 48)'));
  });
  it('resamples an external native change but does not rediscover/read native paint after its own writes', async () => {
    const f = fixture(); const read = vi.spyOn(window, 'getComputedStyle'); await start(); await Promise.resolve(); await Promise.resolve();
    const reads = read.mock.calls.length; await Promise.resolve(); await Promise.resolve(); expect(read.mock.calls.length).toBe(reads);
    f.table.style.backgroundColor = '#253647'; await vi.waitFor(() => expect(f.first.style.getPropertyValue(surface)).toBe('rgb(37, 54, 71)'));
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
  });
  it('keeps unknown ancestor gradient native and preserves sticky/freeze geometry', async () => {
    const f = fixture(); f.table.style.backgroundImage = 'linear-gradient(red, blue)'; await start();
    expect(f.first.style.getPropertyValue(surface)).toBe(''); expect(f.table.style.backgroundImage).toBe('linear-gradient(red, blue)');
    expect(f.first.getAttribute('data-nsp-form-ergonomics-first-visible')).toBe('cell');
    const css = document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')!.textContent!;
    expect(css).toContain('position: sticky'); expect(css).not.toContain('background: #fff !important;');
  });
  it('releases a removed cell immediately and preserves later foreign inline paint and first-visible markers', async () => {
    const f = fixture(); await start(); f.first.style.setProperty(surface, 'rgb(9, 8, 7)', 'important'); f.first.setAttribute('data-nsp-form-ergonomics-first-visible', 'foreign'); f.first.remove();
    await vi.waitFor(() => expect(f.first.hasAttribute('data-nsp-fixed-sublist-headers')).toBe(false)); await scope.dispose();
    expect(f.first.style.getPropertyValue(surface)).toBe('rgb(9, 8, 7)'); expect(f.first.style.getPropertyPriority(surface)).toBe('important'); expect(f.first.getAttribute('data-nsp-form-ergonomics-first-visible')).toBe('foreign');
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  // GREEN-only: covers the coordinator's post-RED ownership/cascade finding.
  it('excludes foreign marker values from both paint and frozen geometry and never reacquires a ceded detached cell', async () => {
    const f = fixture(); await start(); const row = f.row;
    f.first.setAttribute('data-nsp-fixed-sublist-headers', 'foreign');
    f.first.setAttribute('data-nsp-form-ergonomics-first-visible', 'foreign');
    f.first.style.setProperty(surface, 'rgb(9, 8, 7)', 'important');
    f.first.remove(); await vi.waitFor(() => expect(f.first.getAttribute('data-nsp-fixed-sublist-headers')).toBe('foreign'));
    await Promise.resolve(); row.prepend(f.first); f.table.style.backgroundColor = '#253647';
    await vi.waitFor(() => expect(f.head.style.getPropertyValue(surface)).toBe('rgb(37, 54, 71)'));
    expect(f.first.style.getPropertyValue(surface)).toBe('rgb(9, 8, 7)'); expect(f.first.style.getPropertyPriority(surface)).toBe('important');
    expect(f.first.getAttribute('data-nsp-form-ergonomics-first-visible')).toBe('foreign');
    const css = document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')!.textContent!;
    expect(css).toContain('[data-nsp-fixed-sublist-headers=""]');
    expect(css).toContain('[data-nsp-form-ergonomics-first-visible][data-nsp-form-ergonomics-first-visible="cell"]');
    expect(window.getComputedStyle(f.first).backgroundColor).toBe('transparent');
  });
  it('composes real role-grid alpha cells and preserves a candidate image over the known opaque underlay', async () => {
    document.body.innerHTML = '<div role="grid" style="background-color:#182430"><div role="row" style="background-color:transparent"><div role="columnheader" style="background-color:transparent">Item</div></div><div role="row" style="background-color:transparent"><div role="gridcell" style="background-color:rgba(100,120,140,.5);background-image:linear-gradient(red,blue)">SKU</div></div></div>';
    await start(); const header = document.querySelector<HTMLElement>('[role="columnheader"]')!;
    expect(header.style.getPropertyValue(surface)).toBe('rgb(24, 36, 48)');
    expect(document.querySelector<HTMLElement>('[role="gridcell"]')!.style.getPropertyValue(surface)).toBe('rgb(62, 78, 94)');
    expect(document.querySelector<HTMLElement>('[role="gridcell"]')!.style.backgroundImage).toBe('linear-gradient(red, blue)');
  });
  it('reconciles captured first-visible rows after an actual native stylesheet change', async () => {
    const f = fixture(); await start(); const next = f.first.nextElementSibling!;
    const nativeStyle = document.createElement('style'); nativeStyle.textContent = '#first { display:none }'; document.head.append(nativeStyle);
    await vi.waitFor(() => expect(next.getAttribute('data-nsp-form-ergonomics-first-visible')).toBe('cell'));
    expect(f.first.hasAttribute('data-nsp-form-ergonomics-first-visible')).toBe(false);
    expect(f.first.hasAttribute('data-nsp-fixed-sublist-headers')).toBe(false);
    expect(window.getComputedStyle(f.first).display).toBe('none');
  });
  it('includes native colgroup paint and invalidates only that known table when its column changes', async () => {
    const f = fixture(); const group = document.createElement('colgroup'); group.style.backgroundColor = 'transparent';
    const col = document.createElement('col'); col.style.backgroundColor = '#0050a0'; group.append(col); f.table.prepend(group);
    await start(); expect(f.first.style.getPropertyValue(surface)).toBe('rgb(0, 80, 160)');
    col.style.backgroundColor = '#2468ac'; await vi.waitFor(() => expect(f.first.style.getPropertyValue(surface)).toBe('rgb(36, 104, 172)'));
    expect(f.head.style.getPropertyValue(surface)).toBe('rgb(36, 104, 172)');
  });
  // GREEN-only distinct post-delivery review correction; original 60-case seal is retained.
  it.each(['Infinity', 'NaN', '1.5', '0', '-1', '1001'])('preserves unknown native paint and geometry for invalid column span %s', async span => {
    const f = fixture(); const group = document.createElement('colgroup'); group.style.backgroundColor = 'transparent';
    const col = document.createElement('col'); col.setAttribute('span', span); col.style.backgroundColor = '#0050a0'; group.append(col); f.table.prepend(group);
    await start(); expect(f.first.style.getPropertyValue(surface)).toBe(''); expect(f.head.style.getPropertyValue(surface)).toBe('');
    expect(f.first.getAttribute('data-nsp-form-ergonomics-first-visible')).toBe('cell'); expect(col.getAttribute('span')).toBe(span);
  });
  it('corrects measured native-important paint using actual active theme tokens and independently releases text', async () => {
    const f = fixture(); f.first.style.setProperty('background-color', '#ffffff', 'important'); f.first.style.setProperty('color', '#abcdef', 'important');
    const before = f.first.style.getPropertyValue('color'), backgroundBefore = f.first.style.getPropertyValue('background-color');
    applyColorTheme({ url: URL, settings: { themeMode: 'dark', themePalette: 'graphite' } }); await start();
    const token = window.getComputedStyle(document.documentElement).getPropertyValue('--nsp-theme-text');
    expect(nativeContrastRatio(token, '#fff')).toBeLessThan(4.5);
    expect(nativeContrastRatio(window.getComputedStyle(f.first).color, '#fff')).toBeGreaterThanOrEqual(4.5);
    expect(f.first.style.getPropertyPriority('color')).toBe('important'); expect(f.first.style.getPropertyValue('background-color')).toBe(backgroundBefore);
    cleanupColorTheme(); await vi.waitFor(() => expect(f.first.style.color).toBe(before));
    expect(f.first.style.getPropertyPriority('color')).toBe('important'); expect(f.first.style.getPropertyValue(surface)).toBe('rgb(255, 255, 255)');
  });
  it('treats preserved images as unknown readability and keeps independent native control colors', async () => {
    const f = fixture(); f.first.style.setProperty('background-color', '#ffffff', 'important'); f.first.style.backgroundImage = 'linear-gradient(red,blue)';
    f.first.style.color = '#abcdef'; const nativeColor = f.first.style.color;
    applyColorTheme({ url: URL, settings: { themeMode: 'dark', themePalette: 'graphite' } }); await start();
    expect(readNativeSublistSolidSurface(f.first, new Map())).toBeUndefined(); expect(f.first.style.color).toBe(nativeColor);
    expect(f.first.style.backgroundImage).toBe('linear-gradient(red, blue)'); expect(f.input.getAttribute('value')).toBe('native');
  });
  it('recomputes from new actual tokens and never reacquires a foreign text priority after detach', async () => {
    const f = fixture(); f.first.style.setProperty('background-color', '#ffffff', 'important');
    applyColorTheme({ url: URL, settings: { themeMode: 'dark', themePalette: 'graphite' } }); await start(); expect(f.first.style.color).not.toBe('');
    applyColorTheme({ url: URL, settings: { themeMode: 'light', themePalette: 'graphite' } }); await vi.waitFor(() => expect(f.first.style.color).toBe(''));
    applyColorTheme({ url: URL, settings: { themeMode: 'dark', themePalette: 'graphite' } }); await vi.waitFor(() => expect(f.first.style.color).not.toBe(''));
    f.first.style.setProperty('color', 'red', ''); f.first.remove(); await Promise.resolve(); f.row.prepend(f.first);
    await vi.waitFor(() => expect(f.first.style.color).toBe('red')); await scope.dispose(); expect(f.first.style.color).toBe('red');
  });
  it('keeps nontrivial ancestor pseudo-overlay readability unknown and acquires no corrective text', async () => {
    const f = fixture(); f.first.style.setProperty('background-color', '#ffffff', 'important'); f.first.style.color = '#abcdef'; const before = f.first.style.color;
    const computed = window.getComputedStyle.bind(window), pseudo = document.createElement('div').style; pseudo.content = '""'; pseudo.backgroundColor = '#fff';
    // Explicit pseudo-style unit seam: happy-dom cannot render generated boxes.
    vi.spyOn(window, 'getComputedStyle').mockImplementation((node, selector) => node === f.table && selector === '::before' ? pseudo : computed(node, selector));
    expect(readNativeSublistSolidSurface(f.first, new Map())).toBeUndefined();
    applyColorTheme({ url: URL, settings: { themeMode: 'dark', themePalette: 'graphite' } }); await start(); expect(f.first.style.color).toBe(before);
  });
});

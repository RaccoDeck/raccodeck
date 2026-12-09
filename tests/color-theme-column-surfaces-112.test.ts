// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyColorTheme, cleanupColorTheme, getColorThemeStyleText } from '../src/modules/color-theme/module.entry';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));

const PAGE_URL = 'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const LAYER = 'nsp-color-theme-column-surfaces';
const STYLE_ID = 'nsp-color-theme-style';

// This verifies emitted author CSS and lifecycle. HappyDOM does not qualify
// native important-layer cascade, opaque paint or browser text contrast.
function assertColumnContract(css: string): void {
  const starts = [...css.matchAll(new RegExp(`@layer\\s+${LAYER}\\s*\\{`, 'g'))];
  expect(starts).toHaveLength(1);
  // Deliberately require exactly one flat rule, rather than accepting nested
  // rules or additional declarations in this narrowly owned layer.
  const rule = css.slice(starts[0].index! + starts[0][0].length).match(/^\s*([^{}]+)\{([^{}]*)\}\s*\}/);
  expect(rule).not.toBeNull();
  expect(rule![1].split(',').map(selector => selector.trim())).toEqual([
    'html.nsp-color-theme-active table col',
    'html.nsp-color-theme-active table colgroup',
  ]);
  expect(rule![2].split(';').map(value => value.trim()).filter(Boolean)).toHaveLength(1);
  const declarations = document.createElement('span').style;
  declarations.cssText = rule![2];
  expect(declarations.length).toBe(1);
  expect(declarations.item(0)).toBe('background-color');
  expect(declarations.getPropertyValue('background-color')).toBe('var(--nsp-theme-surface)');
  expect(declarations.getPropertyPriority('background-color')).toBe('important');
}
const lightContext = { url: PAGE_URL, settings: { themeMode: 'light', themePalette: 'graphite' } };
describe('Color Theme column surfaces 112 emitted contract', () => {
  beforeEach(() => { document.body.innerHTML = ''; document.head.innerHTML = ''; document.documentElement.className = ''; });
  afterEach(() => { cleanupColorTheme(); vi.restoreAllMocks(); document.body.innerHTML = ''; document.head.innerHTML = ''; });

  it.each(['graphite', 'graphiteLight'])('emits only the theme-owned background-color important layer for %s columns/groups', theme => {
    assertColumnContract(getColorThemeStyleText(theme));
  });

  it('updates the existing owned stylesheet and cleans up without editing native column paint, input or select state', () => {
    document.body.innerHTML = '<table id="item_splits"><colgroup style="background-image:linear-gradient(red,blue)"><col id="native-column" span="2" style="background-color:rgb(37,54,71)!important;background-image:linear-gradient(black,gray)"></colgroup><tbody><tr><td><input id="native-input" value="retained"></td><td><select><option selected value="exact">Exact native option</option></select></td></tr></tbody></table>';
    const col = document.getElementById('native-column')!, group = document.querySelector('colgroup')!;
    const input = document.querySelector<HTMLInputElement>('input')!, select = document.querySelector<HTMLSelectElement>('select')!;
    const inline = col.getAttribute('style'), groupInline = group.getAttribute('style');
    input.value = 'native draft'; input.focus();
    const nativeValue = select.value, selected = select.options[0];
    expect(applyColorTheme(lightContext)).toBe(true);
    const style = document.getElementById(STYLE_ID)!;
    assertColumnContract(style.textContent!);
    const lightText = style.textContent;
    applyColorTheme(lightContext);
    expect(document.getElementById(STYLE_ID)).toBe(style); expect(style.textContent).toBe(lightText);
    applyColorTheme({ url: PAGE_URL, settings: { themeMode: 'dark', themePalette: 'graphite' } });
    expect(document.getElementById(STYLE_ID)).toBe(style); expect(style.textContent).not.toBe(lightText);
    assertColumnContract(style.textContent!);
    expect(col.getAttribute('style')).toBe(inline); expect(group.getAttribute('style')).toBe(groupInline);
    expect(col.getAttribute('span')).toBe('2'); expect(col.style.getPropertyPriority('background-color')).toBe('important');
    expect(document.querySelector('input')).toBe(input); expect(input.value).toBe('native draft'); expect(document.activeElement).toBe(input);
    expect(document.querySelector('select')).toBe(select); expect(select.value).toBe(nativeValue); expect(select.options[0]).toBe(selected);
    cleanupColorTheme();
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(false);
    expect(col.getAttribute('style')).toBe(inline); expect(group.getAttribute('style')).toBe(groupInline);
    expect(input.value).toBe('native draft'); expect(document.activeElement).toBe(input);
    expect(select.value).toBe(nativeValue); expect(select.options[0]).toBe(selected);
  });

  it('emits the same rule in a current same-origin child and removes that stylesheet when the frame is retired', () => {
    const frame = document.createElement('iframe'); document.body.append(frame);
    const child = frame.contentDocument!;
    child.body.innerHTML = '<table><colgroup style="background-image:linear-gradient(red,blue)"><col style="background-color:rgb(37,54,71)"></colgroup><tbody><tr><td>Native child cell</td></tr></tbody></table>';
    const column = child.querySelector('col')!, nativeInline = column.getAttribute('style');
    applyColorTheme(lightContext);
    const childStyle = child.getElementById(STYLE_ID)!;
    assertColumnContract(childStyle.textContent!);
    applyColorTheme(lightContext);
    expect(child.getElementById(STYLE_ID)).toBe(childStyle); expect(column.getAttribute('style')).toBe(nativeInline);
    frame.remove();
    // HappyDOM tears down the frame's native style on removal, before theme
    // retirement runs. This checks only that retirement adds no mutation.
    const retiredInline = column.getAttribute('style');
    expect(retiredInline).toBeNull();
    applyColorTheme(lightContext);
    expect(child.getElementById(STYLE_ID)).toBeNull(); expect(column.getAttribute('style')).toBe(retiredInline);
    cleanupColorTheme(); expect(document.getElementById(STYLE_ID)).toBeNull();
  });
});

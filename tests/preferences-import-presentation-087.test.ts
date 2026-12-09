// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesImportPanel, type PreferencesImportPanelProps, type PreferencesImportReview } from '../src/ui/components/PreferencesImportPanel';

const boundary = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), sendMessage: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: boundary.get, set: boundary.set } }, runtime: { sendMessage: boundary.sendMessage } } }));
// Authored owner display projections; dictionary/Options wiring is Root-owned.
vi.mock('../src/ui/i18n', () => ({ t: (_key: string, fallback: string) => fallback }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type DisplayProps = PreferencesImportPanelProps & { settingName?: (featureId: string, key: string) => string };
let container: HTMLDivElement;
let root: Root;
let props: DisplayProps;
function review(): PreferencesImportReview {
  return {
    mode: 'import', sourceLabel: 'anonymous-preferences.json', expiresAt: Date.now() + 60_000,
    toggleChanges: [{ featureId: 'color-theme', before: false, after: true }],
    settingChanges: [
      { featureId: 'color-theme', key: 'themeMode', before: { present: false }, after: { present: true, value: false }, source: 'imported' },
      { featureId: 'foreign-owner', key: 'themeMode', before: { present: true, value: 0 }, after: { present: true, value: null }, source: 'migrated' },
      { featureId: 'color-theme', key: 'literal', before: { present: true, value: '' }, after: { present: false }, source: 'default' },
    ],
    warnings: ['Owner was not applied.'], unknownOwnerIds: ['foreign-owner'], permissionIds: ['contextMenus'],
  };
}
function render(update: Partial<DisplayProps> = {}) {
  props = { ...props, ...update };
  act(() => root.render(React.createElement(PreferencesImportPanel, props)));
}
function node<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = container.querySelector<T>(`[data-testid="preferences-import-${id}"]`);
  if (!element) throw new Error(`Missing import node ${id}`);
  return element;
}
function rows(): string[][] {
  return [...container.querySelectorAll('table')[1].querySelectorAll('tbody tr')].map(row => [...row.children].map(cell => cell.textContent ?? ''));
}
function search(value: string): void {
  const input = node<HTMLInputElement>('search');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('import presentation without preference authority (0.4.87)', () => {
  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
    props = { review: review(), outcome: null, state: 'ready', generation: 1, isCurrent: () => true,
      onApply: vi.fn(), onRestore: vi.fn(), onRefresh: vi.fn(), onDismiss: vi.fn(),
      featureName: id => id === 'color-theme' ? 'Colour theme' : id };
  });
  afterEach(() => {
    act(() => root.unmount()); container.remove();
    expect(boundary.get).not.toHaveBeenCalled(); expect(boundary.set).not.toHaveBeenCalled(); expect(boundary.sendMessage).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('gives each semantic table a readable floor inside its own bounded horizontal scroller', () => {
    render();
    const tables = [...container.querySelectorAll('table')];
    expect(tables).toHaveLength(2);
    tables.forEach((table, index) => {
      expect(table.style.minWidth.endsWith('rem')).toBe(true);
      expect(Number.parseFloat(table.style.minWidth)).toBeGreaterThanOrEqual(index ? 40 : 24);
      expect(table.parentElement!.style.maxWidth).toBe('100%');
      expect(Number.parseFloat(table.parentElement!.style.minWidth)).toBe(0);
      expect(table.parentElement!.style.overflow).toBe('auto');
      expect(table.querySelector('caption')).not.toBeNull();
      expect([...table.querySelectorAll('thead th')].every(cell => cell.getAttribute('scope') === 'col')).toBe(true);
    });
    expect(node('panel').style.maxWidth).toBe('100%');
  });

  it('deduplicates exact warning strings in first-seen order while retaining distinct text and whitespace', () => {
    render({ review: { ...review(), warnings: ['Shared warning.', 'Shared warning.', 'Distinct warning.'] },
      outcome: { status: 'conflict', canRestore: false, warnings: ['Shared warning.', 'Outcome warning.', 'shared warning.', 'Shared warning. '] } });
    expect([...container.querySelectorAll('section[aria-label="Warnings"] li')].map(li => li.textContent))
      .toEqual(['Shared warning.', 'Distinct warning.', 'Outcome warning.', 'shared warning.', 'Shared warning. ']);
    expect(node<HTMLButtonElement>('apply').disabled).toBe(true);
    expect(node('refresh')).not.toBeNull();
  });

  it('asks the owning feature for a setting label without borrowing a same-key label from another owner', () => {
    const settingName = vi.fn((featureId: string, key: string) => featureId === 'color-theme' && key === 'themeMode' ? 'Theme mode' : key);
    render({ settingName });
    expect(rows().map(row => row.slice(0, 2))).toEqual([['Colour theme', 'Theme mode'], ['foreign-owner', 'themeMode'], ['Colour theme', 'literal']]);
    expect(settingName).toHaveBeenCalledWith('color-theme', 'themeMode');
    expect(settingName).toHaveBeenCalledWith('foreign-owner', 'themeMode');
    render({ settingName: undefined });
    expect(rows()[0][1]).toBe('themeMode');
  });

  it('searches both owner labels and raw keys while retaining the search node, focus and caret across display refresh', () => {
    let label = 'Theme mode';
    render({ settingName: (featureId, key) => featureId === 'color-theme' && key === 'themeMode' ? label : key });
    const input = node<HTMLInputElement>('search'); input.focus(); search('Theme mode'); input.setSelectionRange(1, 4);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.textContent).toContain('foreign-owner'); // Unknown-owner warning remains outside filtering.
    render({ generation: 2 });
    expect(node('search')).toBe(input); expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(1); expect(input.selectionEnd).toBe(4);
    label = 'Mode du thème'; render(); search('Mode du thème');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    search('themeMode'); expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    search('Colour theme'); expect(container.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(props.onApply).not.toHaveBeenCalled(); expect(props.onRestore).not.toHaveBeenCalled();
  });

  it('preserves exact false/zero/null/empty/absent projections and provenance without changing the review', () => {
    const source = review(); const before = JSON.stringify(source);
    render({ review: source, settingName: (_owner, key) => `Label ${key}` });
    expect(rows().map(row => row.slice(2))).toEqual([
      ['Not saved; default', 'false', 'Explicitly imported'],
      ['0', 'null', 'Migrated imported key'],
      ['""', 'Not saved; default', 'Inferred default; absent keys only'],
    ]);
    expect(JSON.stringify(source)).toBe(before);
    expect(node<HTMLButtonElement>('apply').disabled).toBe(false);
    act(() => node<HTMLButtonElement>('apply').click()); act(() => node<HTMLButtonElement>('apply').click());
    expect(props.onApply).toHaveBeenCalledOnce(); expect(props.onRestore).not.toHaveBeenCalled();
    render({ generation: 2, isCurrent: () => false });
    expect(node<HTMLButtonElement>('apply').disabled).toBe(true);
    render({ isCurrent: () => true, review: { ...source, expiresAt: Date.now() - 1 } });
    expect(node<HTMLButtonElement>('apply').disabled).toBe(true);
    render({ outcome: { status: 'applied-unknown', canRestore: true } });
    expect(container.querySelector('[data-testid="preferences-import-restore"]')).toBeNull();
  });
});

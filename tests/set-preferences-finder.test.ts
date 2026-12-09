// @vitest-environment happy-dom

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { LifecycleScope } from '../src/platform/contracts';
import definition from '../src/modules/set-preferences-finder/module.definition';
import {
  isUserPreferencesUrl,
  collectPreferenceFields,
  injectSetPreferencesFinder,
} from '../src/modules/set-preferences-finder/module.entry';

const USER_PREFS_URL = 'https://td3050000.app.netsuite.com/app/center/userprefs.nl?sc=-29';
const OTHER_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl';

function loadTestPreferencesFixture(ownerDoc: Document = document): void {
  ownerDoc.body.innerHTML = `
    <h1>Set Preferences</h1>
    <div class="uir-preferences-tabs">
      <a id="tab_general" href="#pane_general">General</a>
      <a id="tab_appearance" href="#pane_appearance">Appearance</a>
      <a id="tab_transactions" href="#pane_transactions">Transactions</a>
      <a id="tab_analytics" href="#pane_analytics">Analytics</a>
    </div>
    <div id="pane_general">
      <div class="uir-field">
        <label for="nickname">User Nickname</label>
        <input type="text" id="nickname" value="Admin" />
      </div>
      <div class="uir-field">
        <label for="showinternalid">Show Internal IDs</label>
        <input type="checkbox" id="showinternalid" checked />
      </div>
      <div class="uir-field">
        <label for="timeformat">Time Format</label>
        <select id="timeformat">
          <option value="hh:mm">hh:mm</option>
          <option value="HH:mm">HH:mm</option>
        </select>
      </div>
    </div>
    <div id="pane_appearance">
      <div class="uir-field">
        <label for="colortheme">Color Theme</label>
        <select id="colortheme">
          <option value="classic">Classic</option>
          <option value="redwood">Redwood</option>
        </select>
      </div>
      <div class="uir-field">
        <label for="density">Display Density</label>
        <select id="density">
          <option value="compact">Compact</option>
        </select>
      </div>
    </div>
    <div id="pane_transactions">
      <div class="uir-field">
        <label for="csvformat">CSV Export Format</label>
        <input type="text" id="csvformat" value="UTF-8" />
      </div>
    </div>
  `;
}

describe('set-preferences-finder', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('validates manifest properties and inspirations', () => {
    expect(definition.manifest.id).toBe('set-preferences-finder');
    expect(definition.manifest.defaultEnabled).toBe(false);
    expect(definition.manifest.iconKey).toBe('search');
    expect(definition.manifest.inspirations).toEqual([
      { sourceId: 'suitepreferences-for-netsuite' },
    ]);
  });

  it('recognizes Set Preferences URLs accurately', () => {
    expect(isUserPreferencesUrl(USER_PREFS_URL)).toBe(true);
    expect(isUserPreferencesUrl('https://system.netsuite.com/userprefs.nl')).toBe(true);
    expect(isUserPreferencesUrl(OTHER_URL)).toBe(false);
    expect(isUserPreferencesUrl('invalid-url')).toBe(false);
  });

  it('indexes fields and maps them to their respective tabs', () => {
    loadTestPreferencesFixture();
    const fields = collectPreferenceFields(document);

    expect(fields.length).toBeGreaterThanOrEqual(5);

    const internalIdField = fields.find((f) => f.label.includes('Show Internal IDs'));
    expect(internalIdField).toBeDefined();
    expect(internalIdField?.tabName).toBe('General');
    expect(internalIdField?.fieldType).toBe('Checkbox');

    const colorThemeField = fields.find((f) => f.label.includes('Color Theme'));
    expect(colorThemeField).toBeDefined();
    expect(colorThemeField?.tabName).toBe('Appearance');
    expect(colorThemeField?.fieldType).toBe('Dropdown');

    const csvField = fields.find((f) => f.label.includes('CSV Export Format'));
    expect(csvField).toBeDefined();
    expect(csvField?.tabName).toBe('Transactions');
  });

  it('injects finder bar, filters matches, and switches tabs on selection', async () => {
    loadTestPreferencesFixture();

    // Mock document.location.href
    Object.defineProperty(document, 'location', {
      value: { href: USER_PREFS_URL },
      writable: true,
      configurable: true,
    });

    const controller = injectSetPreferencesFinder(document);
    expect(controller).not.toBeNull();

    // Bar injected
    const bar = document.querySelector('.nsp-preferences-finder-bar');
    expect(bar).not.toBeNull();

    const input = bar?.querySelector<HTMLInputElement>('.nsp-preferences-finder-input');
    const dropdown = bar?.querySelector<HTMLElement>('.nsp-preferences-finder-dropdown');
    expect(input).not.toBeNull();
    expect(dropdown).not.toBeNull();

    // Trigger search
    input!.value = 'internal id';
    input!.dispatchEvent(new Event('input', { bubbles: true }));

    // Dropdown should be displayed with matches
    expect(dropdown!.style.display).toBe('block');
    const items = dropdown!.querySelectorAll<HTMLElement>('.nsp-preferences-finder-item');
    expect(items.length).toBe(1);
    expect(items[0].textContent).toContain('Show Internal IDs');
    expect(items[0].textContent).toContain('General');

    // Spy on tab click
    const generalTab = document.getElementById('tab_general');
    const tabClickSpy = vi.fn();
    generalTab?.addEventListener('click', tabClickSpy);

    // Spy on scrollIntoView
    const targetField = document.getElementById('showinternalid')?.closest('.uir-field');
    const scrollSpy = vi.fn();
    if (targetField) targetField.scrollIntoView = scrollSpy;

    // Click item
    items[0].click();

    expect(tabClickSpy).toHaveBeenCalled();
    expect(dropdown!.style.display).toBe('none');

    // Wait for highlight / scroll timeout
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(scrollSpy).toHaveBeenCalled();

    // Cleanup
    controller?.dispose();
    expect(document.querySelector('.nsp-preferences-finder-bar')).toBeNull();
  });

  it('focuses input on slash key and shows match count', () => {
    loadTestPreferencesFixture();
    Object.defineProperty(document, 'location', {
      value: { href: USER_PREFS_URL },
      writable: true,
      configurable: true,
    });

    const controller = injectSetPreferencesFinder(document);
    const input = document.querySelector<HTMLInputElement>('.nsp-preferences-finder-input')!;
    const dropdown = document.querySelector<HTMLElement>('.nsp-preferences-finder-dropdown')!;

    // Trigger slash shortcut
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
    expect(document.activeElement).toBe(input);

    // Filter multiple matches
    input.value = 'format';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    const counter = dropdown.querySelector('.nsp-preferences-finder-count');
    expect(counter).not.toBeNull();
    expect(counter?.textContent).toContain('2 matches found');

    controller?.dispose();
  });

  it('integrates with lifecycle scope and disposes cleanly', async () => {
    loadTestPreferencesFixture();
    Object.defineProperty(document, 'location', {
      value: { href: USER_PREFS_URL },
      writable: true,
      configurable: true,
    });

    const entry = await definition.loaders.content!();
    const scope = new LifecycleScope();

    await entry.onPageLoad?.({
      url: USER_PREFS_URL,
      scope,
      uiAdapter: {
        supports: () => true,
        contentDocument: document,
      } as any,
    });

    expect(document.querySelector('.nsp-preferences-finder-bar')).not.toBeNull();

    await scope.dispose();
    expect(scope.disposed).toBe(true);
    expect(document.querySelector('.nsp-preferences-finder-bar')).toBeNull();
  });
});

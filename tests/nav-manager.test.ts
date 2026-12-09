// @vitest-environment happy-dom

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import definition from '../src/modules/nav-manager/module.definition';
import {
  scanNavigationTabs,
  applyNavigationFilter,
  parseHiddenTabPatterns,
  renderNavManagerPanel,
} from '../src/modules/nav-manager/module.entry';

describe('nav-manager', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('validates manifest properties and inspirations', () => {
    expect(definition.manifest.id).toBe('nav-manager');
    expect(definition.manifest.defaultEnabled).toBe(false);
    expect(definition.manifest.surface).toBe('inline');
    expect(definition.manifest.groupKey).toBe('navigation');
    expect(definition.manifest.iconKey).toBe('compass');
    expect(definition.manifest.inspirations).toEqual([
      { sourceId: 'ns-field-explorer-ex' },
    ]);
    expect(definition.manifest.settings).toEqual([
      {
        key: 'preset',
        labelKey: 'settingNavManagerPresetLabel',
        control: 'select',
        defaultValue: 'custom',
        options: [
          { value: 'custom', labelKey: 'settingNavManagerPresetCustomLabel' },
          { value: 'developer', labelKey: 'settingNavManagerPresetDeveloperLabel' },
          { value: 'finance', labelKey: 'settingNavManagerPresetFinanceLabel' },
          { value: 'minimal', labelKey: 'settingNavManagerPresetMinimalLabel' },
        ],
      },
      {
        key: 'compactMode',
        labelKey: 'settingNavManagerCompactModeLabel',
        control: 'toggle',
        defaultValue: false,
      },
      {
        key: 'hiddenTabsList',
        labelKey: 'settingNavManagerHiddenTabsLabel',
        control: 'text',
        defaultValue: '',
      },
    ]);
  });

  it('parses comma-separated hidden tab patterns safely', () => {
    expect(parseHiddenTabPatterns(undefined)).toEqual([]);
    expect(parseHiddenTabPatterns('')).toEqual([]);
    expect(parseHiddenTabPatterns('Documents, Customization , reports')).toEqual([
      'documents',
      'customization',
      'reports',
    ]);
  });

  it('scans navigation tabs from NetSuite Classic header menu', () => {
    document.body.innerHTML = `
      <div id="ns-header-menu-main">
        <ul>
          <li id="ns-tab-activities"><a href="#">Activities</a></li>
          <li id="ns-tab-transactions"><a href="#">Transactions</a></li>
          <li id="ns-tab-lists"><a href="#">Lists</a></li>
          <li id="ns-tab-reports"><a href="#">Reports</a></li>
          <li id="ns-tab-documents"><a href="#">Documents</a></li>
          <li id="ns-tab-customization"><a href="#">Customization</a></li>
          <li id="ns-search" class="ns-search"><input type="search" /></li>
        </ul>
      </div>
    `;

    const tabs = scanNavigationTabs(document);
    expect(tabs).toHaveLength(6);
    expect(tabs.map((t) => t.id)).toEqual([
      'activities',
      'transactions',
      'lists',
      'reports',
      'documents',
      'customization',
    ]);
    expect(tabs[1].label).toBe('Transactions');
    expect(tabs[1].isHidden).toBe(false);
  });

  it('scans navigation tabs from NetSuite Redwood navigation layout', () => {
    document.body.innerHTML = `
      <div data-widget="Navigation">
        <button role="tab" id="tab-home">Home</button>
        <button role="tab" id="tab-sales">Sales Orders</button>
        <button role="tab" id="tab-analytics">Analytics & Reports</button>
      </div>
    `;

    const tabs = scanNavigationTabs(document);
    expect(tabs).toHaveLength(3);
    expect(tabs[0].label).toBe('Home');
    expect(tabs[1].label).toBe('Sales Orders');
    expect(tabs[2].id).toBe('analytics-reports');
  });

  it('applies non-destructive hiding to targeted tabs and restores them on dispose', () => {
    document.body.innerHTML = `
      <div id="ns-header-menu-main">
        <ul>
          <li id="tab-act"><a href="#">Activities</a></li>
          <li id="tab-docs"><a href="#">Documents</a></li>
          <li id="tab-cust"><a href="#">Customization</a></li>
        </ul>
      </div>
    `;

    const docsTab = document.getElementById('tab-docs')!;
    const custTab = document.getElementById('tab-cust')!;
    const actTab = document.getElementById('tab-act')!;

    const result = applyNavigationFilter(document, {
      hiddenTabsList: 'documents, customization',
    });

    expect(result.hiddenCount).toBe(2);
    expect(docsTab.style.display).toBe('none');
    expect(docsTab.dataset.nspNavHidden).toBe('true');
    expect(custTab.style.display).toBe('none');
    expect(custTab.dataset.nspNavHidden).toBe('true');
    expect(actTab.style.display).not.toBe('none');
    expect(actTab.dataset.nspNavHidden).toBeUndefined();

    // Verify dispose restores native display and removes marker
    result.dispose();

    expect(docsTab.style.display).toBe('');
    expect(docsTab.dataset.nspNavHidden).toBeUndefined();
    expect(custTab.style.display).toBe('');
    expect(custTab.dataset.nspNavHidden).toBeUndefined();
  });

  it('applies compact padding mode and restores on dispose', () => {
    document.body.innerHTML = `
      <div id="ns-header-menu-main">
        <ul>
          <li id="tab-act"><a href="#" style="padding-left: 16px; padding-right: 16px;">Activities</a></li>
        </ul>
      </div>
    `;

    const anchor = document.querySelector<HTMLAnchorElement>('#tab-act a')!;
    expect(anchor.style.paddingLeft).toBe('16px');

    const result = applyNavigationFilter(document, {
      compactMode: true,
    });

    expect(result.compactApplied).toBe(true);
    expect(anchor.style.paddingLeft).toBe('6px');
    expect(anchor.style.paddingRight).toBe('6px');

    result.dispose();
    expect(anchor.style.paddingLeft).toBe('16px');
    expect(anchor.style.paddingRight).toBe('16px');
  });

  it('renders interactive Nav Manager panel with tab list and status badges', () => {
    document.body.innerHTML = `
      <div id="ns-header-menu-main">
        <ul>
          <li id="tab-tran"><a href="#">Transactions</a></li>
          <li id="tab-doc" style="display: none;" data-nsp-nav-hidden="true"><a href="#">Documents</a></li>
        </ul>
      </div>
    `;

    const panelContainer = document.createElement('div');
    renderNavManagerPanel(panelContainer, document);

    expect(panelContainer.textContent).toContain('Navigation Manager');
    expect(panelContainer.textContent).toContain('Transactions');
    expect(panelContainer.textContent).toContain('Documents');
    expect(panelContainer.textContent).toContain('Visible');
    expect(panelContainer.textContent).toContain('Hidden');
  });

  it('filters tabs based on selected preset', () => {
    document.body.innerHTML = `
      <div id="ns-header-menu-main">
        <ul>
          <li id="tab-tran"><a href="#">Transactions</a></li>
          <li id="tab-cust"><a href="#">Customization</a></li>
          <li id="tab-supp"><a href="#">Support</a></li>
        </ul>
      </div>
    `;

    const tranTab = document.getElementById('tab-tran')!;
    const custTab = document.getElementById('tab-cust')!;
    const suppTab = document.getElementById('tab-supp')!;

    // Test 'developer' preset: hides support
    const devResult = applyNavigationFilter(document, { preset: 'developer' });
    expect(suppTab.style.display).toBe('none');
    expect(custTab.style.display).not.toBe('none');
    expect(tranTab.style.display).not.toBe('none');
    devResult.dispose();

    // Test 'finance' preset: hides customization and support
    const finResult = applyNavigationFilter(document, { preset: 'finance' });
    expect(custTab.style.display).toBe('none');
    expect(suppTab.style.display).toBe('none');
    expect(tranTab.style.display).not.toBe('none');
    finResult.dispose();
  });
});

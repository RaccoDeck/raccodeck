// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { dashboardPortletRefresherManifest } from '../src/modules/dashboard-portlet-refresher/module.manifest';
import dashboardPortletRefresherEntry from '../src/modules/dashboard-portlet-refresher/module.entry';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { colorThemeManifest } from '../src/modules/color-theme/module.manifest';
import colorThemeEntry, { applyColorTheme, cleanupColorTheme, getColorThemeStyleText } from '../src/modules/color-theme/module.entry';
import {
  COLOR_THEME_EARLY_CLASS,
  COLOR_THEME_EARLY_STYLE_ID,
  getEarlyColorThemeStyleText,
} from '../src/modules/color-theme/early-theme';
import { recordScriptWorkflowViewerManifest } from '../src/modules/record-script-workflow-viewer/module.manifest';
import recordScriptWorkflowViewerEntry from '../src/modules/record-script-workflow-viewer/module.entry';
import { suiteQlSchemaExplorerLiteManifest } from '../src/modules/suiteql-schema-explorer-lite/module.manifest';
import suiteQlSchemaExplorerLiteEntry, {
  buildRecordCatalogUrl,
  buildSuiteQlSchemaFilename,
  buildSuiteQlSchemaListSnapshot,
  buildSuiteQlTableSchemaSnapshot,
  fetchSuiteQlRecordTypeDetail,
  fetchSuiteQlRecordTypes,
  serializeSuiteQlSchemaSnapshot,
} from '../src/modules/suiteql-schema-explorer-lite/module.entry';

const DASHBOARD_URL = 'https://td3050000.app.netsuite.com/app/center/card.nl?sc=-29';
const RECORD_URL = 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181';
const LOGIN_URL = 'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl';

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

describe('SuitePreferences clean-room migrations', () => {
  afterEach(() => {
    dashboardPortletRefresherEntry.onDisable?.({ url: DASHBOARD_URL });
    colorThemeEntry.onDisable?.({ url: RECORD_URL });
    document.documentElement.innerHTML = '';
  });

  it('starts the dashboard refresh migration paused and cleans its scoped ShadowRoot', async () => {
    const url = 'https://1234567.app.netsuite.com/app/center/card.nl';
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
    document.body.innerHTML = '<div id="ns-dashboard-heading-panel"></div><div class="ns-portlet"><button data-action="refresh">Refresh</button></div>';
    document.body.dataset.pageTheme = 'classic';
    const scope = new LifecycleScope();
    const context = { url, scope, uiAdapter: resolveNetSuiteUiAdapter(document, resolveNetSuitePageContext(document, { hostUrl: url })) };
    const native = document.querySelector<HTMLButtonElement>('[data-action="refresh"]')!;
    const click = vi.spyOn(native, 'click');
    await dashboardPortletRefresherEntry.onEnable?.(context);
    const shadow = document.getElementById('nsp-dashboard-portlet-refresher')?.shadowRoot;
    expect(shadow?.textContent).toContain('Start automatic refresh');
    expect(click).not.toHaveBeenCalled();
    await scope.dispose();
    expect(document.getElementById('nsp-dashboard-portlet-refresher')).toBeNull();
    // Detailed visibility, pause/resume, timer, stale-target and shell scenarios
    // live in dashboard-portlet-refresher.test.ts on the same real entry contract.
  });

  it('applies light and dark color themes when the feature is enabled', () => {
    const earlyStyle = document.createElement('style');
    earlyStyle.id = COLOR_THEME_EARLY_STYLE_ID;
    document.documentElement.classList.add(COLOR_THEME_EARLY_CLASS);
    document.head.append(earlyStyle);

    expect(applyColorTheme({ url: RECORD_URL, settings: { themeMode: 'light' } })).toBe(true);
    expect(document.getElementById('nsp-color-theme-style')?.textContent).toContain('--nsp-theme-bg: #f6f5f2');
    expect(document.getElementById(COLOR_THEME_EARLY_STYLE_ID)).toBeNull();
    expect(document.documentElement.dataset.nspColorThemePalette).toBe('graphiteLight');
    expect(document.documentElement.dataset.nspColorTheme).toBe('graphiteLight');
    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(true);
    expect(document.documentElement.classList.contains(COLOR_THEME_EARLY_CLASS)).toBe(false);
    cleanupColorTheme();

    const earlyStyleBeforeFullTheme = document.createElement('style');
    earlyStyleBeforeFullTheme.id = COLOR_THEME_EARLY_STYLE_ID;
    document.documentElement.classList.add(COLOR_THEME_EARLY_CLASS);
    document.head.append(earlyStyleBeforeFullTheme);

    expect(applyColorTheme({ url: RECORD_URL, settings: { themeMode: 'dark', themePalette: 'graphite' } })).toBe(true);
    const style = document.getElementById('nsp-color-theme-style');
    const css = style?.textContent ?? '';
    expect(css).toContain('--nsp-theme-bg: #101214');
    expect(css).toContain('--nsp-theme-surface: #181b1f');
    expect(css).toContain('html.nsp-color-theme-active[data-nsp-color-theme]');
    expect(css).toContain('--nsp-theme-page-bg: var(--nsp-theme-bg)');
    expect(css).toContain('--nsp-theme-control-bg: var(--nsp-theme-field)');
    expect(css).toContain('#body.ns-child-component');
    expect(css).toContain('#div__header');
    expect(css).toContain('#ns-dashboard-heading-panel');
    expect(css).toContain('#ns-dashboard-navigation-panel');
    expect(css).toContain('.highcharts-container text');
    expect(css).toContain('thead.header');
    expect(css).toContain('td.portlettext');
    expect(css).toContain('[role="listbox"]');
    expect(css).toContain('#timeoutblocker');
    expect(css).toContain('.uir-popup-body');
    expect(css).toContain('#div__header svg');
    expect(css).not.toContain('#div__header svg [stroke]:not([stroke="none"])');
    expect(css).toContain('#nsp-dashboard-portlet-refresher');
    expect(css).toContain('.ns-message-component');
    expect(css).toContain('.uir-warning-message');
    expect(css).toContain('[id*="template" i] .CodeMirror');
    expect(css).toContain('.ace_editor');
    expect(css).toContain('[id*="export" i][role="menu"]');
    expect(css).toContain('textarea[name*="template" i]');
    expect(css).toContain('.ns-tasklink-controls');
    expect(css).toContain('[class*="center-tab" i]');
    expect(css).toContain('.ns-image-action-icon img');
    expect(css).toContain('.smalltextnolink');
    expect(css).toContain('.uir-no-link');
    expect(css).toContain('#dashboard-tile-panel .dt-tile');
    expect(css).toContain('.oj-panel.myPanel');
    expect(css).toContain('.ns-portlet-content[data-portlet-class="SearchResultPortlet"]');
    expect(css).toContain('.uir-list-legend-row span[style]');
    expect(css).toContain('.highcharts-root > rect[fill="#ffffff" i]');
    expect(css).toContain('.highcharts-root [fill="white" i]');
    expect(css).toContain('svg[aria-label="logo"]');
    expect(css).toContain('min-width: 80px');
    expect(css).toContain('body > div[id^="uif"][style*="position"]');
    expect(css).toContain('body > div[id^="uif"],');
    expect(css).toContain('body > div[id^="uif"] [class^="uif"]');
    expect(css).toContain('.oj-listbox-drop');
    expect(css).toContain('.oj-select-drop');
    expect(css).toContain('.uir-filters-header');
    expect(css).toContain('[id^="list-cross-link"]');
    expect(css).toContain('.page-title-menu ul.ns-menu > li.ns-menuitem');
    expect(css).toContain('.page-title-menu-additional ul.ns-menu');
    expect(css).toContain('.nltabcontent');
    expect(css).toContain('.uir-form-header');
    expect(css).toContain('.uir-summarybox');
    expect(css).toContain('.uir-summarybox-wrapper');
    expect(css).toContain('box-shadow: none !important');
    expect(css).toContain('input[value="Edit"]');
    expect(css).toContain('.pgBntB .bntBgB input[value="Edit"]');
    expect(css).toContain('button.uir-button[data-button-type="primary"]');
    expect(css).toContain('tr.uir-field-group-row > td');
    expect(css).toContain('isolation: isolate !important');
    expect(css).toContain('.bgsubtabbar');
    expect(css).toContain('.uir-select-input-container');
    expect(css).toContain('#nsp-transaction-journey-map .nsp-tjm-stage');
    expect(css).toContain('option:checked');
    expect(css).toContain('[id^="ns-header-menu"]');
    expect(css).toContain('[class*="ns-header-menu" i]');
    expect(css).toContain('[nlmultidropdown]');
    expect(css).toContain('.dropdownSelected');
    expect(css).toContain('.dropdownNotSelected');
    expect(css).toContain('opacity: 1 !important');
    expect(css).not.toMatch(/html\s*\{[^}]*filter/i);
    expect(css).not.toContain('img, video, canvas, svg');
    expect(css).not.toMatch(/canvas\s*,|,\s*canvas|video\s*,|,\s*video/i);
    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(true);
    expect(document.documentElement.classList.contains(COLOR_THEME_EARLY_CLASS)).toBe(false);
    expect(document.getElementById(COLOR_THEME_EARLY_STYLE_ID)).toBeNull();
    expect(document.documentElement.dataset.nspColorThemePalette).toBe('graphite');
    expect(document.documentElement.dataset.nspColorTheme).toBe('graphite');

    cleanupColorTheme();
    expect(document.getElementById('nsp-color-theme-style')).toBeNull();
    expect(document.getElementById(COLOR_THEME_EARLY_STYLE_ID)).toBeNull();
    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(false);
    expect(document.documentElement.classList.contains(COLOR_THEME_EARLY_CLASS)).toBe(false);
    expect(document.documentElement.dataset.nspColorThemePalette).toBeUndefined();
    expect(document.documentElement.dataset.nspColorTheme).toBeUndefined();
  });

  it('uses explicit palette tokens and skips incompatible media pages', () => {
    const graphite = getColorThemeStyleText('graphite');
    const warm = getColorThemeStyleText('warm');
    const highContrast = getColorThemeStyleText('highContrast');
    const graphiteLight = getColorThemeStyleText('graphiteLight');
    const earlyGraphite = getEarlyColorThemeStyleText('graphite');
    const earlyGraphiteLight = getEarlyColorThemeStyleText('graphiteLight');
    const earlyWarm = getEarlyColorThemeStyleText('warm');

    expect(graphite).toContain('--nsp-theme-bg: #101214');
    expect(warm).toContain('--nsp-theme-bg: #12110f');
    expect(highContrast).toContain('--nsp-theme-bg: #050607');
    expect(graphiteLight).toContain('--nsp-theme-bg: #f6f5f2');
    expect(graphiteLight).toContain('color-scheme: light');
    expect(new Set([graphite, warm, highContrast, graphiteLight]).size).toBe(4);
    expect(earlyGraphite).toContain('--nsp-theme-bg: #101214');
    expect(earlyGraphiteLight).toContain('--nsp-theme-bg: #f6f5f2');
    expect(earlyGraphiteLight).toContain('color-scheme: light');
    expect(earlyWarm).toContain('--nsp-theme-bg: #12110f');
    expect(earlyGraphite).toContain('.ns-portlet');
    expect(earlyGraphite).toContain('.ns-tasklink-controls');
    expect(earlyGraphite).toContain('.uir-filters-header');
    expect(earlyGraphite).toContain('[id^="list-cross-link"]');
    expect(earlyGraphite).toContain('.nltabcontent');
    expect(earlyGraphite).toContain('.dropdownDiv');
    expect(earlyGraphite).toContain('[id^="ns-header-menu"]');
    expect(earlyGraphite).toContain('color-scheme: dark');
    expect(earlyGraphite).not.toMatch(/html\s*\{[^}]*filter/i);
    expect(earlyGraphite).not.toMatch(/img\s*,|,\s*img|canvas\s*,|,\s*canvas|video\s*,|,\s*video|svg\s*,|,\s*svg/i);
    expect(graphite).toContain('#ns-header img[src*="help"]');
    expect(graphite).toContain('.ns-link-button');
    expect(graphite).toContain('.highcharts-background');
    expect(graphite).toContain('#div__header [id^="uif"]');
    expect(graphite).toContain('[class*="listheadertd"]');
    expect(graphite).toContain('#dashboard-tile-panel img.dt-tile-icon');
    expect(graphite).toContain('#OJET_INLINEHTML_ARAP_PROECTDASHBOARD_CONTENT');
    expect(graphite).toContain('.ns-tasklink-controls a:hover');
    expect(graphite).toContain('.ns-menucontainer');
    expect(graphite).toContain('[id^="ns-header-menu"] a:hover');
    expect(graphite).toContain('[nlmultidropdown] td[role="option"]');
    expect(graphite).toContain('.highcharts-root path[fill="#e4eaf2" i]');
    expect(graphite).toContain('.highcharts-root path[fill="#f5f7fa" i]');
    expect(graphite).toContain('.oj-combobox-drop');
    expect(graphite).not.toMatch(/html\s*\{[^}]*filter/i);

    expect(
      applyColorTheme({
        url: 'https://td3050000.app.netsuite.com/core/media/media.nl?id=1',
        settings: { themeMode: 'dark', themePalette: 'graphite' },
      }),
    ).toBe(false);
    expect(document.getElementById('nsp-color-theme-style')).toBeNull();
  });

  it('builds Record Catalog SuiteQL endpoint URLs without broad crawls', () => {
    const url = buildRecordCatalogUrl('getRecordTypeDetail', { scriptId: 'transaction' }, 'https://td3050000.app.netsuite.com');

    expect(url).toContain('/app/recordscatalog/rcendpoint.nl');
    expect(url).toContain('action=getRecordTypeDetail');
    expect(decodeURIComponent(url)).toContain('"scriptId":"transaction"');
    expect(decodeURIComponent(url)).toContain('"catalogType":"SUITEQL"');
  });

  it('accepts Record Catalog JSON responses with charset content types', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      headers: new Headers({ 'content-type': 'application/json;charset=utf-8' }),
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({
        status: 'ok',
        data: [
          { type: 'RECORD_TYPE', id: 'transaction', label: 'Transaction', isAvailable: true },
          { type: 'FIELD', id: 'entity', label: 'Entity' },
        ],
      }),
    })));

    try {
      await expect(fetchSuiteQlRecordTypes()).resolves.toEqual([
        { id: 'transaction', isAvailable: true, label: 'Transaction' },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('normalizes and serializes SuiteQL schema JSON snapshots', async () => {
    const detail = {
      id: 'transaction',
      isAvailable: true,
      label: 'Transaction',
      fields: [{ dataType: 'INTEGER', fieldType: 'NORMAL', id: 'id', isAvailable: true, label: 'Internal ID' }],
      joins: [{ cardinality: 'MANY_TO_ONE', fieldId: 'entity', id: 'entity', label: 'Entity', targetTable: 'entity' }],
    };
    const listSnapshot = buildSuiteQlSchemaListSnapshot([
      { id: 'transaction', isAvailable: true, label: 'Transaction' },
    ]);
    const tableSnapshot = buildSuiteQlTableSchemaSnapshot(detail);
    const filename = buildSuiteQlSchemaFilename(
      { tableId: detail.id, type: 'table' },
      'json',
      'https://td3050000.app.netsuite.com/app/center/card.nl?_csrf=secret&h=secret',
    );

    expect(listSnapshot).toMatchObject({ schemaVersion: 1, tableCount: 1 });
    expect(tableSnapshot).toMatchObject({ fieldCount: 1, joinCount: 1 });
    expect(serializeSuiteQlSchemaSnapshot(tableSnapshot)).toContain('"targetTable": "entity"');
    expect(filename).toContain('suiteql-schema');
    expect(filename).toContain('table-transaction');
    expect(filename).not.toMatch(/csrf|secret|h=/i);
  });

  it('normalizes Record Catalog table detail and renders schema JSON export actions', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const action = new URL(String(input)).searchParams.get('action');
      const data = action === 'getRecordTypes'
        ? [
          { type: 'RECORD_TYPE', id: 'transaction', label: 'Transaction', isAvailable: true },
        ]
        : {
          id: 'transaction',
          label: 'Transaction',
          isAvailable: true,
          fields: [{ id: 'entity', label: 'Entity', fieldType: 'NORMAL', dataType: 'TEXT', isAvailable: true }],
          joins: [{ id: 'customer', label: 'Customer', fieldId: 'entity', sourceTargetType: { id: 'customer', label: 'Customer' } }],
        };

      return {
        headers: new Headers({ 'content-type': 'application/json;charset=utf-8' }),
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify({ status: 'ok', data }),
      };
    }));

    try {
      await expect(fetchSuiteQlRecordTypeDetail('transaction')).resolves.toMatchObject({
        fields: [{ id: 'entity', dataType: 'TEXT' }],
        joins: [{ id: 'customer', targetTable: 'customer' }],
      });

      const helpers = {
        close: () => undefined,
        openFeature: async () => undefined,
        setBusy: () => undefined,
        setStatus: () => undefined,
      };
      const container = document.createElement('div');
      suiteQlSchemaExplorerLiteEntry.renderPanel?.(container, { url: RECORD_URL }, helpers);

      Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent === 'Load SuiteQL tables')
        ?.click();
      await flush();

      expect(container.textContent).toContain('Copy table list JSON');
      expect(container.textContent).toContain('Download table list JSON');

      Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent === 'Transaction (transaction)')
        ?.click();
      await flush();

      expect(container.textContent).toContain('Transaction (transaction)');
      expect(container.textContent).toContain('Copy schema JSON');
      expect(container.textContent).toContain('Download schema JSON');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reports Record Catalog HTML responses without leaking a JSON parser error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      headers: new Headers({ 'content-type': 'text/html;charset=utf-8' }),
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => '<!DOCTYPE html><html><body>My Roles</body></html>',
    })));

    try {
      await expect(fetchSuiteQlRecordTypes()).rejects.toThrow(
        'getRecordTypes did not return Record Catalog JSON (text/html;charset=utf-8).',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renders launcher panels for record scripts/workflows and SuiteQL schema explorer', () => {
    (window as any).happyDOM?.setURL(RECORD_URL);
    const helpers = {
      close: () => undefined,
      openFeature: async () => undefined,
      setBusy: () => undefined,
      setStatus: () => undefined,
    };
    const scriptsContainer = document.createElement('div');
    const schemaContainer = document.createElement('div');

    recordScriptWorkflowViewerEntry.renderPanel?.(scriptsContainer, { url: RECORD_URL }, helpers);
    expect(scriptsContainer.textContent).toContain('Loading scripts and workflows');

    suiteQlSchemaExplorerLiteEntry.renderPanel?.(schemaContainer, { url: RECORD_URL }, helpers);
    expect(schemaContainer.textContent).toContain('Load SuiteQL tables');
  });

  it('keeps SuitePreferences-inspired modules opt-in with explicit refresh risk', () => {
    const manifests = [
      dashboardPortletRefresherManifest,
      colorThemeManifest,
      recordScriptWorkflowViewerManifest,
      suiteQlSchemaExplorerLiteManifest,
    ];

    expect(manifests.map((manifest) => manifest.defaultEnabled)).toEqual([false, false, false, false]);
    expect(manifests.map((manifest) => manifest.riskLevel)).toEqual(['session', 'read', 'export', 'export']);
  });
});

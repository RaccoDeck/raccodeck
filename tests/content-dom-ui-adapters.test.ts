// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import binFormOrganizerEntry from '../src/modules/bin-form-organizer/module.entry';
import { binFormOrganizerManifest } from '../src/modules/bin-form-organizer/module.manifest';
import { renderCodeFieldViewerPanel } from '../src/modules/code-field-viewer/module.entry';
import { codeFieldViewerManifest } from '../src/modules/code-field-viewer/module.manifest';
import editRecordHotkeyEntry from '../src/modules/edit-record-hotkey/module.entry';
import { editRecordHotkeyManifest } from '../src/modules/edit-record-hotkey/module.manifest';
import jsonPrettyViewerEntry from '../src/modules/json-pretty-viewer/module.entry';
import { jsonPrettyViewerManifest } from '../src/modules/json-pretty-viewer/module.manifest';
import nativeCodeEditorEntry from '../src/modules/native-code-editor/module.entry';
import { nativeCodeEditorManifest } from '../src/modules/native-code-editor/module.manifest';
import textEnhanceToolbarDetacherEntry from '../src/modules/text-enhance-toolbar-detacher/module.entry';
import { textEnhanceToolbarDetacherManifest } from '../src/modules/text-enhance-toolbar-detacher/module.manifest';
import lineIdOverlayEntry from '../src/modules/line-id-overlay/module.entry';
import { lineIdOverlayManifest } from '../src/modules/line-id-overlay/module.manifest';
import recordVisualTaggerEntry from '../src/modules/record-visual-tagger/module.entry';
import { recordVisualTaggerManifest } from '../src/modules/record-visual-tagger/module.manifest';
import timeEntryTextareaExpanderEntry from '../src/modules/time-entry-textarea-expander/module.entry';
import { timeEntryTextareaExpanderManifest } from '../src/modules/time-entry-textarea-expander/module.manifest';
import turboModeEntry from '../src/modules/turbo-mode/module.entry';
import { turboModeManifest } from '../src/modules/turbo-mode/module.manifest';
import { renderMfaTrustDeviceSafetyPanel } from '../src/modules/mfa-trust-device/module.entry';
import { mfaTrustDeviceManifest } from '../src/modules/mfa-trust-device/module.manifest';
import { renderSearchResultColumnInspectorPanel } from '../src/modules/search-result-column-inspector/module.entry';
import { searchResultColumnInspectorManifest } from '../src/modules/search-result-column-inspector/module.manifest';
import { renderPolicyDiagnostics } from '../src/modules/role-account-feature-exclusions/module.entry';
import { roleAccountFeatureExclusionsManifest } from '../src/modules/role-account-feature-exclusions/module.manifest';
import dashboardPortletRefresherEntry from '../src/modules/dashboard-portlet-refresher/module.entry';
import { dashboardPortletRefresherManifest } from '../src/modules/dashboard-portlet-refresher/module.manifest';
import quickSearchCreationEntry from '../src/modules/quick-search-creation/module.entry';
import { quickSearchCreationManifest } from '../src/modules/quick-search-creation/module.manifest';
import newSearchFavoritesEntry from '../src/modules/new-search-favorites/module.entry';
import { newSearchFavoritesManifest } from '../src/modules/new-search-favorites/module.manifest';

vi.mock('../src/core/page-bridge/page-bridge', () => ({
  getLineIds: vi.fn(() => Promise.resolve({ ok: true, data: { item: ['4711'] } })),
}));

const BIN_URL = 'https://td3050000.app.netsuite.com/app/common/inventory/bin.nl?id=1';
const RECORD_URL = 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312';

function createNextDocuments(): { adapter: ReturnType<typeof resolveNetSuiteUiAdapter>; contentDocument: Document } {
  document.documentElement.innerHTML = `
    <head></head>
    <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>`;
  const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
  return { adapter: resolveNetSuiteUiAdapter(document), contentDocument };
}

afterEach(async () => {
  binFormOrganizerEntry.onDisable?.({ url: BIN_URL });
  editRecordHotkeyEntry.onDisable?.({ url: RECORD_URL });
  jsonPrettyViewerEntry.onDisable?.({ url: RECORD_URL });
  nativeCodeEditorEntry.onDisable?.({ url: RECORD_URL });
  textEnhanceToolbarDetacherEntry.onDisable?.({ url: RECORD_URL });
  lineIdOverlayEntry.onDisable?.({ url: RECORD_URL });
  recordVisualTaggerEntry.onDisable?.({ url: RECORD_URL });
  timeEntryTextareaExpanderEntry.onDisable?.({ url: RECORD_URL });
  turboModeEntry.onDisable?.({ url: RECORD_URL });
  dashboardPortletRefresherEntry.onDisable?.({ url: RECORD_URL });
  await quickSearchCreationEntry.onDisable?.();
  await newSearchFavoritesEntry.onDisable?.({ url: RECORD_URL });
  resetObserverBus();
  document.documentElement.innerHTML = '';
});

describe('content DOM UI adapters', () => {
  it('organizes embedded Classic bin fields without changing the Next host DOM', () => {
    expect(binFormOrganizerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(binFormOrganizerManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <div data-field-name="binnumber"><input id="binnumber"></div>
      <div data-field-name="location"><input id="location"></div>`;

    binFormOrganizerEntry.onEnable?.({ uiAdapter: adapter, url: BIN_URL });

    expect(document.querySelector('[data-nsp-bin-form-organizer-header]')).toBeNull();
    expect(contentDocument.querySelectorAll('[data-nsp-bin-form-organizer-header]')).toHaveLength(2);
  });

  it('installs the edit shortcut in embedded content and uses the lifecycle route', () => {
    expect(editRecordHotkeyManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(editRecordHotkeyManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = '<button id="edit">Edit</button>';
    let clicks = 0;
    contentDocument.getElementById('edit')?.addEventListener('click', () => { clicks += 1; });

    editRecordHotkeyEntry.onEnable?.({ uiAdapter: adapter, url: RECORD_URL });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }));
    expect(clicks).toBe(0);
    const ContentKeyboardEvent = contentDocument.defaultView?.KeyboardEvent ?? KeyboardEvent;
    contentDocument.dispatchEvent(new ContentKeyboardEvent('keydown', { key: 'e' }));
    expect(clicks).toBe(1);
  });

  it('renders panel UI in its owner document while reading code from embedded content', () => {
    expect(codeFieldViewerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(codeFieldViewerManifest.requiredUiCapabilities).toEqual(['content-document']);
    const { contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = '<pre>{"alpha":1,"beta":[2,3]}</pre>';
    const panel = document.createElement('section');
    document.body.append(panel);

    renderCodeFieldViewerPanel(panel, contentDocument);

    expect(panel.textContent).toContain('1 visible code/response candidate');
    expect(panel.textContent).toContain('"alpha": 1');
    expect(contentDocument.querySelector('[data-nsp-code-field-viewer]')).toBeNull();
  });

  it('overlays native code textareas only inside embedded content', () => {
    expect(nativeCodeEditorManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(nativeCodeEditorManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <textarea id="script-source">define(['N/record'], function(record) {
        return record;
      });</textarea>`;

    nativeCodeEditorEntry.onEnable?.({ uiAdapter: adapter, url: RECORD_URL });

    expect(document.querySelector('[data-nsp-native-code-editor-wrapper="1"]')).toBeNull();
    expect(contentDocument.querySelectorAll('[data-nsp-native-code-editor-wrapper="1"]')).toHaveLength(1);
  });

  it('formats response previews only inside embedded content', () => {
    expect(jsonPrettyViewerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(jsonPrettyViewerManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = '<pre>{"alpha":1,"beta":[2,3]}</pre>';

    jsonPrettyViewerEntry.onEnable?.({ uiAdapter: adapter, url: RECORD_URL });

    expect(document.querySelector('[data-nsp-json-pretty-viewer="1"]')).toBeNull();
    expect(contentDocument.querySelector('[data-nsp-json-pretty-viewer="1"]')).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-json-tree="1"]')).toBeTruthy();
  });

  it('does not replace a NetSuite Next application body containing bootstrap JSON', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next">{"environment":{"runtimeCanary":false}}</body>';
    const adapter = resolveNetSuiteUiAdapter(document);

    jsonPrettyViewerEntry.onEnable?.({
      uiAdapter: adapter,
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });

    expect(document.body.textContent).toContain('"runtimeCanary":false');
    expect(document.body.getAttribute('data-nsp-json-pretty-viewer')).toBeNull();
    expect(document.querySelector('[data-nsp-json-tree="1"]')).toBeNull();
  });

  it('detaches Text Enhance controls only inside embedded content', () => {
    expect(textEnhanceToolbarDetacherManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(textEnhanceToolbarDetacherManifest.requiredUiCapabilities).toEqual(['content-document']);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <div class="uir-text-area-wrapper">
        <textarea></textarea>
        <div class="uir-text-area-toolbar"><button aria-label="Clean up">Clean up</button></div>
      </div>`;

    textEnhanceToolbarDetacherEntry.onEnable?.({ uiAdapter: adapter, url: RECORD_URL });

    expect(document.querySelector('[data-nsp-text-enhance-toolbar-detacher-host="1"]')).toBeNull();
    expect(contentDocument.querySelector(
      '[data-nsp-text-enhance-toolbar-detacher-host="1"]',
    )).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-native-bridge="text-enhance-toolbar-detacher"]')).toBeTruthy();
  });

  it('adds line identifiers to embedded transaction rows and rejects stale host placement', async () => {
    expect(lineIdOverlayManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(lineIdOverlayManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <table id="item_splits" class="uir-machine-table">
        <tbody><tr class="uir-machine-row"><td>Item</td></tr></tbody>
      </table>`;

    lineIdOverlayEntry.onEnable?.({ uiAdapter: adapter, url: RECORD_URL });

    await vi.waitFor(() => {
      const badge = contentDocument.querySelector<HTMLElement>('.nsp-line-id-badge');
      expect(badge?.shadowRoot?.textContent).toContain('key 4711');
      expect(badge?.shadowRoot).not.toBeNull();
    });
    expect(document.querySelector('.nsp-line-id-badge')).toBeNull();
  });

  it('merges embedded record evidence into the visible Next host title', () => {
    expect(recordVisualTaggerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(recordVisualTaggerManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();
    document.body.insertAdjacentHTML('afterbegin', `
      <h1 data-automation-id="header-title-wrapper">
        <span data-automation-id="ns-ui-header-title-text">SO0000333</span>
        <span class="ns-ui-toolkit-header__status"><span class="ns-ui-toolkit-badge__text">Pending Approval</span></span>
      </h1>`);
    contentDocument.body.innerHTML = `
      <h1 class="uir-page-title">Sales Order</h1>
      <span class="uir-record-status">Pending Approval</span>
      <div data-field-name="entity"><span class="uir-field">Acme VIP Enterprise</span></div>`;

    recordVisualTaggerEntry.onEnable?.({ uiAdapter: adapter, url: RECORD_URL });

    const tagger = document.querySelector<HTMLElement>('[data-testid="record-visual-tagger-bar"]');
    expect(tagger?.shadowRoot?.querySelector('[data-testid="record-tag-status-pending"]')).toBeTruthy();
    expect(tagger?.shadowRoot?.querySelector('[data-testid="record-tag-entity-vip"]')).toBeTruthy();
    expect(document.querySelector('[data-nsp-injected="record-visual-tagger"]')).toBeTruthy();
    expect(contentDocument.querySelector('[data-testid="record-visual-tagger-bar"]')).toBeNull();
  });

  it('expands time-entry notes only inside embedded content', () => {
    expect(timeEntryTextareaExpanderManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(timeEntryTextareaExpanderManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <label for="memo">Memo</label>
      <textarea id="memo" maxlength="40">Worked on UAT</textarea>`;
    const timeUrl = 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl?id=1';

    timeEntryTextareaExpanderEntry.onEnable?.({
      settings: { minHeight: 130 },
      uiAdapter: adapter,
      url: timeUrl,
    });

    expect(document.querySelector('[data-nsp-time-entry-textarea-expander="1"]')).toBeNull();
    expect(contentDocument.querySelector<HTMLTextAreaElement>('#memo')?.style.minHeight).toBe('130px');
    expect(contentDocument.querySelector('[data-nsp-time-entry-textarea-counter="1"]')).toBeTruthy();
  });

  it('scopes Turbo Mode styles to embedded content', () => {
    expect(turboModeManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(turboModeManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();

    turboModeEntry.onEnable?.({ uiAdapter: adapter, url: RECORD_URL });

    expect(document.querySelector('[data-nsp-native-bridge="turbo-mode"]')).toBeNull();
    expect(contentDocument.querySelector('[data-nsp-native-bridge="turbo-mode"]')).toBeTruthy();
    expect(contentDocument.documentElement.hasAttribute('data-nsp-turbo-mode')).toBe(true);
    turboModeEntry.onDisable?.({ url: RECORD_URL });
    expect(contentDocument.querySelector('[data-nsp-native-bridge="turbo-mode"]')).toBeNull();
    expect(contentDocument.documentElement.hasAttribute('data-nsp-turbo-mode')).toBe(false);
  });

  it('renders shell-agnostic MFA guidance in the panel owner document', () => {
    expect(mfaTrustDeviceManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    document.documentElement.innerHTML = '<head></head><body><iframe id="panel"></iframe></body>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);

    renderMfaTrustDeviceSafetyPanel(
      container,
      'https://td3050000.app.netsuite.com/app/login/secure/loginchallenge/entry.nl',
    );

    expect(container.querySelector('[data-nsp-mfa-trust-device-boundary="manual-only"]')).toBeTruthy();
    expect(document.querySelector('[data-nsp-mfa-trust-device-boundary]')).toBeNull();
  });

  it('reads saved-search columns from content and renders the inspector in the panel document', () => {
    expect(searchResultColumnInspectorManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(searchResultColumnInspectorManifest.requiredUiCapabilities).toEqual(['content-document']);
    const { contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <table id="div__body" class="uir-list-body">
        <thead><tr><th data-field-id="entity">Customer</th><th data-field-id="amount">Amount</th></tr></thead>
        <tbody><tr><td>Acme</td><td>42.00</td></tr></tbody>
      </table>`;
    const panel = document.createElement('section');
    document.body.append(panel);

    renderSearchResultColumnInspectorPanel(
      panel,
      'https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1',
      contentDocument,
    );

    expect(panel.textContent).toContain('2 result columns detected');
    expect(panel.textContent).toContain('Customer');
    expect(contentDocument.querySelector('button')).toBeNull();
  });

  it('reads role context from content while rendering exclusion diagnostics in the panel', () => {
    expect(roleAccountFeatureExclusionsManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(roleAccountFeatureExclusionsManifest.requiredUiCapabilities).toEqual(['content-document']);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = '<span data-role-name="Administrator">Administrator</span>';
    const panel = document.createElement('section');
    document.body.append(panel);

    renderPolicyDiagnostics(panel, {
      settings: { policyJson: '{"rules":[]}' },
      uiAdapter: adapter,
      url: RECORD_URL,
    });

    expect(panel.textContent).toContain('Administrator');
    expect(contentDocument.querySelector('table')).toBeNull();
  });

  it('keeps paused dashboard refresh controls inside embedded dashboard content', async () => {
    expect(dashboardPortletRefresherManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(dashboardPortletRefresherManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const dashboardUrl = 'https://td3050000.app.netsuite.com/app/center/card.nl';
    const hostUrl = 'https://td3050000.app.netsuite.com/next/app/center/card.nl';
    const previousUrl = window.location.href;
    const fixtureWindow = window as unknown as { happyDOM: { setURL(url: string): void } };
    const scope = new LifecycleScope();
    try {
      // The adapter must see a same-account host and an actual native content
      // route. Child-frame network navigation is disabled in vitest.config.ts.
      fixtureWindow.happyDOM.setURL(hostUrl);
      document.documentElement.innerHTML = `<head></head><body data-page-theme="next"><iframe id="classicIframe" src="${dashboardUrl}"></iframe></body>`;
      const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
      contentDocument.body.innerHTML = '<div id="ns-dashboard-heading-panel"></div><div class="ns-portlet"><h2>Fixture portlet</h2><button data-action="refresh">Native refresh</button></div>';
      const nativeRefresh = vi.spyOn(contentDocument.querySelector<HTMLButtonElement>('[data-action="refresh"]')!, 'click');
      const adapter = resolveNetSuiteUiAdapter(document);

      await dashboardPortletRefresherEntry.onEnable?.({
        settings: { intervalSeconds: 15, showCountdown: true }, scope,
        uiAdapter: adapter, url: hostUrl,
      });

      expect(document.getElementById('nsp-dashboard-portlet-refresher')).toBeNull();
      const widget = contentDocument.getElementById('nsp-dashboard-portlet-refresher');
      expect(widget?.shadowRoot).toBeTruthy();
      expect(widget?.shadowRoot?.textContent).toContain('Automatic refresh paused');
      expect(widget?.shadowRoot?.querySelectorAll('button')).toHaveLength(2);
      expect(nativeRefresh).not.toHaveBeenCalled();
      await scope.dispose();
      expect(contentDocument.getElementById('nsp-dashboard-portlet-refresher')).toBeNull();
    } finally {
      await scope.dispose();
      fixtureWindow.happyDOM.setURL(previousUrl);
    }
  });

  it('creates quick-search navigation only in embedded search content', async () => {
    expect(quickSearchCreationManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(quickSearchCreationManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <div class="pt_title">Search</div>
      <div id="__tab"><a href="/app/common/search/search.nl?cu=T&type=customer">Customer</a></div>
      <div><span id="div__pt_title">Search</span></div>`;
    const searchUrl = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?cu=T';

    await quickSearchCreationEntry.onPageLoad?.({ uiAdapter: adapter, url: searchUrl });

    expect(document.getElementById('nsp-quick-search-container')).toBeNull();
    expect(contentDocument.getElementById('nsp-quick-search-container')).toBeTruthy();
  });

  it('renders search favorites only inside embedded search content', async () => {
    expect(newSearchFavoritesManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(newSearchFavoritesManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <h1 class="uir-page-title">New Search</h1>
      <table class="listtable"><tbody><tr id="customer-row"><td>
        <a href="/app/common/search/search.nl?searchtype=Customer">Customer</a>
      </td></tr></tbody></table>`;
    const searchUrl = 'https://td3050000.app.netsuite.com/app/common/search/search.nl';

    await newSearchFavoritesEntry.onPageLoad?.({ uiAdapter: adapter, url: searchUrl });

    expect(document.getElementById('nsp-search-favorites-container')).toBeNull();
    expect(contentDocument.getElementById('nsp-search-favorites-container')?.shadowRoot).not.toBeNull();
    expect(contentDocument.querySelector('.nsp-nsf-star')).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-native-bridge="new-search-favorites"]')).not.toBeNull();
  });
});

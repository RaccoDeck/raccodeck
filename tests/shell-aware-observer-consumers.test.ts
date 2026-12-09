// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext, FeatureEntry, ModuleManifest } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { binFormOrganizerManifest } from '../src/modules/bin-form-organizer/module.manifest';
import bundleDropdownEnhancer from '../src/modules/bundle-dropdown-enhancer/module.entry';
import { bundleDropdownEnhancerManifest } from '../src/modules/bundle-dropdown-enhancer/module.manifest';
import bundleLockNoticeSilencer from '../src/archive/bundle-lock-notice-silencer/module.entry';
import { bundleLockNoticeSilencerManifest } from '../src/archive/bundle-lock-notice-silencer/module.manifest';
import customRecordListEnhancer from '../src/modules/custom-record-list-enhancer/module.entry';
import { customRecordListEnhancerManifest } from '../src/modules/custom-record-list-enhancer/module.manifest';
import { csvImportStatusExporterManifest } from '../src/modules/csv-import-status-exporter/module.manifest';
import { massUpdateDocumenterManifest } from '../src/modules/mass-update-documenter/module.manifest';
import printTemplateOpenHelper from '../src/modules/print-template-open-helper/module.entry';
import { printTemplateOpenHelperManifest } from '../src/modules/print-template-open-helper/module.manifest';
import { reportColumnResizeHelperManifest } from '../src/modules/report-column-resize-helper/module.manifest';
import { quickSearchCreationManifest } from '../src/modules/quick-search-creation/module.manifest';
import { savedSearchSummaryMassSetterManifest } from '../src/modules/saved-search-summary-mass-setter/module.manifest';
import { searchFormulaAutocompleteManifest } from '../src/modules/search-formula-autocomplete/module.manifest';
import { csvResponseViewerManifest } from '../src/modules/csv-response-viewer/module.manifest';
import { glImpactQuickViewManifest } from '../src/modules/gl-impact-quick-view/module.manifest';
import { quickCashApplicationHelperManifest } from '../src/modules/quick-cash-application-helper/module.manifest';
import { savedSearchTemplatesManifest } from '../src/modules/saved-search-templates/module.manifest';
import { scriptUploadManifest } from '../src/modules/script-upload/module.manifest';
import { searchResultExporterManifest } from '../src/modules/search-result-exporter/module.manifest';
import { transactionJourneyMapManifest } from '../src/modules/transaction-journey-map/module.manifest';
import { timeEntryTextareaExpanderManifest } from '../src/modules/time-entry-textarea-expander/module.manifest';
import { wfColouredTransitionsManifest } from '../src/modules/wf-coloured-transitions/module.manifest';
import { workflowFieldFinderManifest } from '../src/modules/workflow-field-finder/module.manifest';
import { workflowPanelResizerManifest } from '../src/modules/workflow-panel-resizer/module.manifest';
import scriptExecutionLogShortcut from '../src/modules/script-execution-log-shortcut/module.entry';
import { scriptExecutionLogShortcutManifest } from '../src/modules/script-execution-log-shortcut/module.manifest';
import scriptEditorNewTab from '../src/modules/script-editor-new-tab/module.entry';
import { scriptEditorNewTabManifest } from '../src/modules/script-editor-new-tab/module.manifest';
import { scriptFileLabManifest } from '../src/modules/script-file-lab/module.manifest';
import scriptNoteRangeStickyControl from '../src/modules/script-note-range-sticky-control/module.entry';
import { scriptNoteRangeStickyControlManifest } from '../src/modules/script-note-range-sticky-control/module.manifest';
import scriptNotesFormatter from '../src/modules/script-notes-formatter/module.entry';
import { scriptNotesFormatterManifest } from '../src/modules/script-notes-formatter/module.manifest';
import scriptLogLiveMode from '../src/modules/script-log-live-mode/module.entry';
import scriptLogControlsFixture from './fixtures/script-log-controls.html?raw';
import { scriptLogLiveModeManifest } from '../src/modules/script-log-live-mode/module.manifest';
import { soapLogModalViewerManifest } from '../src/modules/soap-log-modal-viewer/module.manifest';
import { matchesWebExtensionMatchPattern } from '../src/core/netsuite/hosts';

const entries: FeatureEntry[] = [
  bundleDropdownEnhancer,
  bundleLockNoticeSilencer,
  customRecordListEnhancer,
  printTemplateOpenHelper,
  scriptExecutionLogShortcut,
  scriptEditorNewTab,
  scriptNoteRangeStickyControl,
  scriptNotesFormatter,
  scriptLogLiveMode,
];

function embeddedContext(url: string, html: string): { contentDocument: Document; context: FeatureContext } {
  document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
  const contentDocument = (document.getElementById('classicIframe') as HTMLIFrameElement).contentDocument!;
  contentDocument.body.className = 'uir-classic';
  contentDocument.body.innerHTML = html;
  return {
    contentDocument,
    context: { settings: {}, uiAdapter: resolveNetSuiteUiAdapter(document), url },
  };
}

describe('shell-aware observer consumers', () => {
  afterEach(async () => {
    await Promise.all(entries.map((entry) => entry.onDisable?.({ settings: {}, url: location.href })));
    resetObserverBus();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('silences and restores bundle notices only in adapter content', async () => {
    const { contentDocument, context } = embeddedContext(
      'https://123.app.netsuite.com/app/bundler/bundle.nl?id=4',
      '<span id="embedded-lock" title="The bundle author has locked this object."></span>',
    );
    document.body.insertAdjacentHTML('beforeend', '<span id="host-lock" title="The bundle author has locked this host object."></span>');

    await bundleLockNoticeSilencer.onEnable?.(context);

    expect(contentDocument.getElementById('embedded-lock')?.hasAttribute('title')).toBe(false);
    expect(document.getElementById('host-lock')?.hasAttribute('title')).toBe(true);
    await bundleLockNoticeSilencer.onDisable?.(context);
    expect(contentDocument.getElementById('embedded-lock')?.getAttribute('title')).toContain('bundle author');
  });

  it('enhances bundle dropdowns in the adapter document', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    const contentDocument = frame.contentDocument!;
    contentDocument.body.className = 'uir-classic';
    contentDocument.body.innerHTML = '<select id="bundlefilter"><option value="">All</option><option value="2">Zulu</option><option value="1">Alpha</option></select>';
    // The actual initial iframe load retires a captured initializer. Complete it
    // before capturing the adapter/context for this admitted stable positive.
    await (window as any).happyDOM.waitUntilComplete();
    expect(frame.isConnected).toBe(true);
    expect(frame.contentDocument).toBe(contentDocument);
    expect(contentDocument.defaultView!.document).toBe(contentDocument);
    const scope = new LifecycleScope();
    const context: FeatureContext = {
      settings: {}, scope, uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://123.app.netsuite.com/app/bundler/bundle.nl',
    };
    expect(context.uiAdapter!.contentDocument).toBe(contentDocument);
    const discovery = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network prohibited in the settled dropdown fixture'));
    try {
      await bundleDropdownEnhancer.onEnable?.(context);
      const select = contentDocument.getElementById('bundlefilter') as HTMLSelectElement;
      expect(select.isConnected).toBe(true);
      expect(Array.from(select.options).map((option) => option.textContent)).toEqual(['All', 'Alpha', 'Zulu']);
      expect(select.getAttribute('data-nsp-bundle-dropdown-enhancer')).toBe('1');
      expect(document.querySelector('[data-nsp-bundle-dropdown-enhancer]')).toBeNull();
    } finally {
      await scope.dispose();
      await bundleDropdownEnhancer.onDisable?.(context);
      discovery.mockRestore();
    }
  });

  it('moves custom-record list links inside embedded Classic content', async () => {
    const { contentDocument, context } = embeddedContext(
      'https://123.app.netsuite.com/app/common/custom/custrecords.nl',
      `<table id="div__body" class="uir-list-body">
        <thead><tr><th>Name</th><th>Owner</th><th data-label="List">List</th></tr></thead>
        <tbody><tr><td>Record</td><td>Admin</td><td><a href="/app/common/custom/custrecord.nl">List</a></td></tr></tbody>
      </table>`,
    );

    await customRecordListEnhancer.onEnable?.(context);

    const labels = Array.from(contentDocument.querySelectorAll('thead th')).map((cell) => cell.textContent);
    expect(labels).toEqual(['Name', 'Owner', 'List']);
    const buttonLink = contentDocument.querySelector<HTMLAnchorElement>('[data-nsp-custom-record-list-button="1"]')!;
    expect(buttonLink.ownerDocument).toBe(contentDocument);
    expect(buttonLink.querySelector('.uir-button-label')?.ownerDocument).toBe(contentDocument);
  });

  it('creates script and print-template controls in their adapter document', async () => {
    const script = embeddedContext(
      'https://123.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=777',
      `<input name="script" value="123">${scriptLogControlsFixture}`,
    );
    await scriptExecutionLogShortcut.onEnable?.(script.context);
    const scriptButton = script.contentDocument.getElementById('nsp-script-execution-log-shortcut');
    expect(scriptButton?.ownerDocument).toBe(script.contentDocument);
    await scriptExecutionLogShortcut.onDisable?.(script.context);

    const print = embeddedContext(
      'https://123.app.netsuite.com/app/common/custom/custform.nl?tt=SalesOrd&ft=TRANSACTION',
      `<div class="uir-field-wrapper" data-field-name="advformlayout">
        <input name="advformlayout" value="456">
      </div>`,
    );
    await printTemplateOpenHelper.onEnable?.(print.context);
    const printButton = print.contentDocument.getElementById('nsp-print-template-open-helper');
    expect(printButton?.ownerDocument).toBe(print.contentDocument);
    expect(document.getElementById('nsp-print-template-open-helper')).toBeNull();
  });

  it('adds script editor links and sticky note filters in embedded Classic content', async () => {
    const editor = embeddedContext(
      'https://123.app.netsuite.com/app/common/media/mediaitem.nl?id=11',
      `<div><a id="native-edit" onclick="nlOpenWindow('/app/common/media/edittextmediaitem.nl?id=11')">Edit</a></div>`,
    );
    await scriptEditorNewTab.onEnable?.(editor.context);
    const newTabLink = editor.contentDocument.querySelector<HTMLAnchorElement>('.nsp-script-editor-new-tab-btn');
    expect(newTabLink?.ownerDocument).toBe(editor.contentDocument);
    expect(newTabLink?.href).toContain('/app/common/media/edittextmediaitem.nl?id=11');
    await scriptEditorNewTab.onDisable?.();

    const notes = embeddedContext(
      'https://123.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=777',
      `<div id="scriptnote_scriptnoterange_fs">
        <select id="ScriptNote_RANGE" name="ScriptNote_RANGE"><option value="TODAY">Today</option></select>
      </div>`,
    );
    await scriptNoteRangeStickyControl.onEnable?.(notes.context);
    expect(notes.contentDocument.getElementById('nsp-script-note-range-sticky-control')?.ownerDocument)
      .toBe(notes.contentDocument);
    expect(document.getElementById('nsp-script-note-range-sticky-control')).toBeNull();
    await scriptNoteRangeStickyControl.onDisable?.(notes.context);
    expect(notes.contentDocument.getElementById('nsp-script-note-range-sticky-control')).toBeNull();
  });

  it('formats script notes and mounts live-log controls in embedded Classic content', async () => {
    const notes = embeddedContext(
      'https://123.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=777',
      '<div class="debuggingText">{"status":"ok","count":2}</div>',
    );
    await scriptNotesFormatter.onEnable?.(notes.context);
    expect(notes.contentDocument.querySelector('[data-nsp-script-notes-json="1"]')?.ownerDocument)
      .toBe(notes.contentDocument);
    expect(document.querySelector('[data-nsp-script-notes-json="1"]')).toBeNull();
    await scriptNotesFormatter.onDisable?.(notes.context);

    const live = embeddedContext(
      'https://123.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=777',
      scriptLogControlsFixture,
    );
    await scriptLogLiveMode.onEnable?.(live.context);
    const liveLabel = Array.from(live.contentDocument.querySelectorAll('span'))
      .find((span) => span.textContent === 'Live Mode');
    expect(liveLabel?.ownerDocument).toBe(live.contentDocument);
    expect(Array.from(document.querySelectorAll('span')).some((span) => span.textContent === 'Live Mode')).toBe(false);
    await scriptLogLiveMode.onDisable?.();
    expect(Array.from(live.contentDocument.querySelectorAll('span')).some((span) => span.textContent === 'Live Mode')).toBe(false);
  });

  it('stops the live-log refresh interval when the feature is disabled', async () => {
    const live = embeddedContext(
      'https://123.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=777',
      scriptLogControlsFixture,
    );
    const ownerWindow = live.contentDocument.defaultView!;
    const intervalId = 42 as unknown as ReturnType<typeof ownerWindow.setInterval>;
    const setInterval = vi.spyOn(ownerWindow, 'setInterval').mockReturnValue(intervalId);
    const clearInterval = vi.spyOn(ownerWindow, 'clearInterval');
    try {
      await scriptLogLiveMode.onEnable?.(live.context);
      const toggle = live.contentDocument.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      toggle.checked = true;
      toggle.dispatchEvent(new Event('change'));
      expect(setInterval).toHaveBeenCalledTimes(1);

      await scriptLogLiveMode.onDisable?.();

      expect(clearInterval).toHaveBeenCalledTimes(1);
      expect(live.contentDocument.querySelector('input[type="checkbox"]')).toBeNull();
    } finally {
      setInterval.mockRestore();
      clearInterval.mockRestore();
    }
  });

  it.each([
    bundleDropdownEnhancerManifest,
    bundleLockNoticeSilencerManifest,
    customRecordListEnhancerManifest,
    printTemplateOpenHelperManifest,
    scriptExecutionLogShortcutManifest,
    scriptEditorNewTabManifest,
    scriptNoteRangeStickyControlManifest,
    scriptNotesFormatterManifest,
    scriptLogLiveModeManifest,
  ] satisfies ModuleManifest[])('declares content-document targeting for %s', (manifest) => {
    expect(manifest.requiredUiCapabilities).toContain('content-document');
    expect(manifest.uiSupport?.classic).toBe('supported');
    expect(manifest.uiSupport?.next).toBe('not-applicable');
  });

  it.each([
    [
      scriptEditorNewTabManifest,
      'https://123.app.netsuite.com/app/common/media/mediaitem.nl?id=11',
    ],
    [
      scriptFileLabManifest,
      'https://123.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42',
    ],
    [
      scriptNotesFormatterManifest,
      'https://123.app.netsuite.com/app/common/scripting/scriptnotearchive.nl?whence=',
    ],
    [
      binFormOrganizerManifest,
      'https://123.app.netsuite.com/app/common/inventory/binnumberrecord.nl?id=42',
    ],
    [
      bundleDropdownEnhancerManifest,
      'https://123.app.netsuite.com/app/bundler/bundle.nl?id=42',
    ],
    [
      bundleLockNoticeSilencerManifest,
      'https://123.app.netsuite.com/app/bundler/bundle.nl?id=42',
    ],
    [
      customRecordListEnhancerManifest,
      'https://123.app.netsuite.com/app/common/custom/custrecords.nl',
    ],
    [
      printTemplateOpenHelperManifest,
      'https://123.app.netsuite.com/app/common/custom/custform.nl?tt=SalesOrd',
    ],
    [
      reportColumnResizeHelperManifest,
      'https://123.app.netsuite.com/app/reporting/reportrunner.nl?report=42',
    ],
    [
      timeEntryTextareaExpanderManifest,
      'https://123.app.netsuite.com/app/accounting/transactions/timebill.nl?id=42',
    ],
    [
      workflowPanelResizerManifest,
      'https://123.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=42',
    ],
    [
      workflowFieldFinderManifest,
      'https://123.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=42',
    ],
    [
      wfColouredTransitionsManifest,
      'https://123.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=42',
    ],
    [
      csvImportStatusExporterManifest,
      'https://123.app.netsuite.com/app/setup/csvimport.nl',
    ],
    [
      massUpdateDocumenterManifest,
      'https://123.app.netsuite.com/app/common/bulk/massupdate.nl',
    ],
    [
      soapLogModalViewerManifest,
      'https://123.app.netsuite.com/app/common/integration/soaplog.nl',
    ],
    [
      quickSearchCreationManifest,
      'https://123.app.netsuite.com/app/common/search/search.nl?cu=T',
    ],
    [
      savedSearchSummaryMassSetterManifest,
      'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
    ],
    [
      searchFormulaAutocompleteManifest,
      'https://123.app.netsuite.com/app/common/custom/entitycustfield.nl?id=42',
    ],
    [
      csvResponseViewerManifest,
      'https://123.app.netsuite.com/app/setup/csvimport.nl',
    ],
    [
      scriptUploadManifest,
      'https://123.app.netsuite.com/app/common/media/mediaitem.nl?id=42',
    ],
    [
      savedSearchTemplatesManifest,
      'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
    ],
    [
      searchResultExporterManifest,
      'https://123.app.netsuite.com/app/common/search/savedsearchresults.nl?id=42',
    ],
  ] satisfies ReadonlyArray<[ModuleManifest, string]>)('loads %s only on its supported page family', (manifest, supportedUrl) => {
    const matchPatterns = manifest.matchPatterns ?? [];
    expect(matchPatterns.some((pattern) => matchesWebExtensionMatchPattern(pattern, supportedUrl))).toBe(true);
    expect(matchPatterns.some((pattern) => matchesWebExtensionMatchPattern(
      pattern,
      'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=38882',
    ))).toBe(false);
  });

  it.each([
    [
      transactionJourneyMapManifest,
      'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=38882',
    ],
    [
      quickCashApplicationHelperManifest,
      'https://123.app.netsuite.com/app/accounting/transactions/custpymt.nl?id=42',
    ],
    [
      glImpactQuickViewManifest,
      'https://123.app.netsuite.com/app/accounting/transactions/invoice.nl?id=42',
    ],
  ] satisfies ReadonlyArray<[ModuleManifest, string]>)('loads %s only on transaction pages', (manifest, supportedUrl) => {
    const matchPatterns = manifest.matchPatterns ?? [];
    expect(matchPatterns.some((pattern) => matchesWebExtensionMatchPattern(pattern, supportedUrl))).toBe(true);
    expect(matchPatterns.some((pattern) => matchesWebExtensionMatchPattern(
      pattern,
      'https://123.app.netsuite.com/app/center/card.nl',
    ))).toBe(false);
  });
});

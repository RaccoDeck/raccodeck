// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { formFieldDocumentationGeneratorManifest } from '../src/modules/form-field-documentation-generator/module.manifest';
import {
  buildFormDocumentationReport,
  serializeFormDocumentationMarkdown,
} from '../src/modules/form-field-documentation-generator/module.entry';
import { formSwitcherReadonlyManifest } from '../src/modules/form-switcher-readonly/module.manifest';
import { collectFormSwitcherOptions, renderFormSwitcherReadonlyPanel } from '../src/modules/form-switcher-readonly/module.entry';
import { jsonFieldInspectorManifest } from '../src/modules/json-field-inspector/module.manifest';
import {
  collectJsonFieldCandidates,
  renderJsonFieldInspectorPanel,
} from '../src/modules/json-field-inspector/module.entry';
import { relatedRecordsTreeLiteManifest } from '../src/modules/related-records-tree-lite/module.manifest';
import { collectRelatedRecordLinks, renderRelatedRecordsTreeLitePanel } from '../src/modules/related-records-tree-lite/module.entry';
import { scriptNotesFormatterManifest } from '../src/modules/script-notes-formatter/module.manifest';
import { cleanupScriptNotesFormatter, formatVisibleScriptNotes } from '../src/modules/script-notes-formatter/module.entry';
import { suiteScriptModuleNavigatorManifest } from '../src/modules/suitescript-module-navigator/module.manifest';
import {
  analyzeSuiteScriptModules,
  renderSuiteScriptModuleNavigatorPanel,
} from '../src/modules/suitescript-module-navigator/module.entry';
import { timesheetUtilisationHelperManifest } from '../src/modules/timesheet-utilisation-helper/module.manifest';
import {
  TIMESHEET_HOURS_LIMIT,
  TIMESHEET_TABLE_LIMIT,
  buildTimesheetUtilisationReport,
  isSupportedTimesheetUtilisationPage,
  parseTimesheetHours,
  renderTimesheetUtilisationPanel,
  serializeTimesheetUtilisationMarkdown,
  writeTimesheetClipboardText,
} from '../src/modules/timesheet-utilisation-helper/module.entry';
import { transactionJourneyMapManifest } from '../src/modules/transaction-journey-map/module.manifest';
import { timeEntryTextareaExpanderManifest } from '../src/modules/time-entry-textarea-expander/module.manifest';
import timeEntryTextareaExpanderEntry, {
  TIME_ENTRY_TEXTAREA_CANDIDATE_LIMIT,
  TIME_ENTRY_TEXTAREA_MAX_HEIGHT,
  TIME_ENTRY_TEXTAREA_TARGET_LIMIT,
  expandTimeEntryTextareas,
  isSupportedTimeEntryTextareaPage,
} from '../src/modules/time-entry-textarea-expander/module.entry';

const RECORD_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';
const TIMESHEET_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl';
const FILE_CABINET_URL = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=42&e=T';
let timesheetPreviousUrl: string | undefined;

describe('P3 clean-room feature batch', () => {
  afterEach(() => {
    cleanupScriptNotesFormatter(document);
    timeEntryTextareaExpanderEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl',
    });
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '';
    if (timesheetPreviousUrl !== undefined) {
      window.location.href = timesheetPreviousUrl;
      timesheetPreviousUrl = undefined;
    }
  });

  it('analyzes SuiteScript dependencies and entry points locally', () => {
    const source = `
      define(['N/record', 'N/search', './lib/rules', 'SuiteScripts/shared/format'], function(record) {
        function beforeLoad(context) {}
        return { beforeLoad: beforeLoad };
      });
    `;

    const summary = analyzeSuiteScriptModules(source);

    expect(summary.nativeModules).toEqual(['N/record', 'N/search']);
    expect(summary.relativeModules).toEqual(['./lib/rules']);
    expect(summary.suiteScriptsModules).toEqual(['SuiteScripts/shared/format']);
    expect(summary.entryPoints).toContain('beforeLoad');
  });

  it('reads visible File Cabinet editor source into the SuiteScript navigator panel', () => {
    window.location.href = FILE_CABINET_URL;
    document.body.innerHTML = `
      <textarea id="mediaitemtxt" name="mediaitemtxt">
        define(['N/record', './lib/helper'], function(record) { function beforeSubmit(context) {} return { beforeSubmit: beforeSubmit }; });
      </textarea>
    `;
    const container = document.createElement('div');

    renderSuiteScriptModuleNavigatorPanel(container, { url: FILE_CABINET_URL });

    expect(container.querySelector('textarea')?.value).toContain('N/record');
    expect(container.textContent).toContain('N/record');
    expect(container.textContent).toContain('./lib/helper');
    expect(container.textContent).toContain('beforeSubmit');
    window.location.href = RECORD_URL;
  });

  it('detects valid JSON fields without replacing the original field UI', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Payload">
        <textarea id="custrecord_payload" name="custrecord_payload">{ "ok": true, "count": 2 }</textarea>
      </div>
      <textarea id="not_json">not json</textarea>
    `;

    const fields = collectJsonFieldCandidates(document);

    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({
      fieldId: 'custrecord_payload',
      label: 'Payload',
      rootType: 'object',
    });

    const container = document.createElement('div');
    document.body.append(container);
    renderJsonFieldInspectorPanel(container);

    expect(container.textContent).toContain('1 valid visible JSON object/array field(s) detected');
    expect(container.textContent).toContain('custrecord_payload');
    expect(container.textContent).toContain('"ok": true');
    expect(document.getElementById('custrecord_payload')).not.toBeNull();
    expect(container.querySelectorAll('[data-nsp-json-field-inspector]')).toHaveLength(1);
    expect(document.querySelectorAll('textarea#custrecord_payload')).toHaveLength(1);
  });

  it('does not treat ordinary scalar fields as JSON inspector candidates', () => {
    document.body.innerHTML = `
      <input id="filesize_formattedvalue" name="filesize_formattedvalue" type="text" value="44" />
      <textarea id="description"></textarea>
      <pre id="json_payload">[{"line": 1}]</pre>
    `;

    const fields = collectJsonFieldCandidates(document);

    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({
      fieldId: 'json_payload',
      rootType: 'array',
    });
    expect(fields.map((field) => field.fieldId)).not.toContain('filesize_formattedvalue');
  });

  it('summarizes visible timesheet utilization without changing time rows', () => {
    document.body.innerHTML = `
      <table id="time">
        <caption>Weekly Time</caption>
        <thead>
          <tr><th>Date</th><th>Project</th><th>Task</th><th>Hours</th><th>Billable</th></tr>
        </thead>
        <tbody>
          <tr><td>2026-05-18</td><td>Project Alpha</td><td>Implementation</td><td>6.5</td><td>Yes</td></tr>
          <tr><td>2026-05-18</td><td>Project Alpha</td><td>Non-billable admin</td><td>1.5</td><td>No</td></tr>
          <tr><td>2026-05-19</td><td>Project Beta</td><td>Support</td><td>02:00</td><td><input type="checkbox" checked /></td></tr>
          <tr><td>2026-05-19</td><td>Project Beta</td><td>Unknown admin</td><td>3</td><td></td></tr>
        </tbody>
      </table>
    `;
    const before = document.querySelector<HTMLTableElement>('#time')!.outerHTML;

    const report = buildTimesheetUtilisationReport(document, `${TIMESHEET_URL}?token=secret#private`);
    const markdown = serializeTimesheetUtilisationMarkdown(report);
    const container = document.createElement('div');
    document.body.append(container);
    timesheetPreviousUrl = window.location.href;
    window.location.href = TIMESHEET_URL;
    renderTimesheetUtilisationPanel(container, TIMESHEET_URL);

    expect(report.rows).toHaveLength(3);
    expect(report.totalHours).toBe(10);
    expect(report.billableHours).toBe(8.5);
    expect(report.nonBillableHours).toBe(1.5);
    expect(report.billablePercent).toBe(85);
    expect(report.capture).toMatchObject({ rowsCaptured: 3, tablesCaptured: 1, truncated: false });
    expect(report.supportedPage).toBe(true);
    expect(report.url).toBe(TIMESHEET_URL);
    expect(report.rows[0]).not.toHaveProperty('rowText');
    expect(report.projects.map((project) => project.project)).toEqual(['Project Alpha', 'Project Beta']);
    expect(markdown).toContain('| Project Alpha | 8 | 6.5 | 1.5 | 81.3% |');
    expect(container.textContent).toContain('3 visible time row(s)');
    expect(container.textContent).toContain('85%');
    expect(document.querySelector<HTMLTableElement>('#time')!.outerHTML).toBe(before);
    expect(timesheetUtilisationHelperManifest.version).toBe('0.2.0');
  });

  it('strictly gates, bounds, and filters timesheet utilisation evidence', () => {
    document.body.innerHTML = `
      <div hidden><table><tr><th>Date</th><th>Hours</th><th>Billable</th></tr><tr><td>2026-01-01</td><td>8</td><td>Yes</td></tr></table></div>
      <div data-nsp-workbench><table><tr><th>Date</th><th>Hours</th><th>Billable</th></tr><tr><td>2026-01-01</td><td>8</td><td>Yes</td></tr></table></div>
      <table><tr><td><table><tr><th>Date</th><th>Hours</th><th>Billable</th></tr><tr><td>2026-01-01</td><td>8</td><td>Yes</td></tr></table></td></tr></table>
      ${Array.from({ length: TIMESHEET_TABLE_LIMIT + 2 }, (_, index) => `
        <table id="time-${index}">
          <tr><th>Date</th><th>Project</th><th>Hours</th><th>Billable</th></tr>
          <tr><td>2026-01-01</td><td>Project ${index}</td><td>1</td><td>Yes</td></tr>
        </table>
      `).join('')}
    `;

    expect(isSupportedTimesheetUtilisationPage(document, TIMESHEET_URL)).toBe(true);
    expect(isSupportedTimesheetUtilisationPage(document, TIMESHEET_URL.replace('https:', 'http:'))).toBe(false);
    expect(isSupportedTimesheetUtilisationPage(document, RECORD_URL)).toBe(false);
    expect(isSupportedTimesheetUtilisationPage(document, 'https://example.com/app/accounting/transactions/timebill.nl')).toBe(false);

    const report = buildTimesheetUtilisationReport(document, TIMESHEET_URL);
    expect(report.rows).toHaveLength(TIMESHEET_TABLE_LIMIT);
    expect(report.capture.tablesCaptured).toBe(TIMESHEET_TABLE_LIMIT);
    expect(report.capture.truncated).toBe(true);
    expect(report.rows.some((row) => row.project === 'Unassigned')).toBe(false);

    const unsupported = buildTimesheetUtilisationReport(document, RECORD_URL);
    expect(unsupported.supportedPage).toBe(false);
    expect(unsupported.rows).toHaveLength(0);
    expect(unsupported.capture.tableCandidatesTotal).toBe(0);

    document.head.innerHTML = '<title>Notice</title>';
    expect(isSupportedTimesheetUtilisationPage(document, TIMESHEET_URL)).toBe(false);
    document.title = '';
    document.body.insertAdjacentHTML('beforeend', '<input type="password">');
    expect(isSupportedTimesheetUtilisationPage(document, TIMESHEET_URL)).toBe(false);
  });

  it('parses only bounded exact hour values', () => {
    expect(parseTimesheetHours('02:30')).toBe(2.5);
    expect(parseTimesheetHours('7,5 hours')).toBe(7.5);
    expect(parseTimesheetHours(`${TIMESHEET_HOURS_LIMIT}`)).toBe(TIMESHEET_HOURS_LIMIT);
    expect(parseTimesheetHours('Total: 8')).toBeUndefined();
    expect(parseTimesheetHours('-1')).toBeUndefined();
    expect(parseTimesheetHours(String(TIMESHEET_HOURS_LIMIT + 1))).toBeUndefined();
  });

  it('acknowledges timesheet copy immediately and prevents duplicate clicks', async () => {
    document.body.innerHTML = `
      <table><tr><th>Date</th><th>Project</th><th>Hours</th><th>Billable</th></tr>
      <tr><td>2026-01-01</td><td>Project Alpha</td><td>1</td><td>Yes</td></tr></table>
    `;
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      const container = document.createElement('div');
      document.body.append(container);
      timesheetPreviousUrl = window.location.href;
      window.location.href = TIMESHEET_URL;
      renderTimesheetUtilisationPanel(container, TIMESHEET_URL);
      const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === 'Copy JSON')!;

      button.click();
      button.click();
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('aria-busy')).toBe('true');
      expect(button.textContent).toBe('Copy JSON');
      expect(container.querySelector('[data-testid="timesheet-copy-status"]')?.textContent).toBe('Copying…');
      expect(writeText).toHaveBeenCalledTimes(1);

      resolveCopy();
      await vi.waitFor(() => expect(button.disabled).toBe(false));
      expect(button.textContent).toBe('Copy JSON');
      expect(button.disabled).toBe(false);
      expect(container.querySelector('[data-testid="timesheet-copy-status"]')?.textContent).toBe('Copied.');
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    }
  });

  it('falls back to selection copy when clipboard write is unavailable for timesheet exports', async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const originalExecCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');
    const writeText = vi.fn();
    let copiedText = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    const execCommand = vi.fn((command: string) => {
      copiedText = document.querySelector('textarea')?.value ?? '';
      return command === 'copy';
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });

    try {
      await writeTimesheetClipboardText('# Timesheet utilisation\n\nVisible rows: 50');
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else delete (navigator as unknown as { clipboard?: unknown }).clipboard;
      if (originalExecCommand) Object.defineProperty(document, 'execCommand', originalExecCommand);
      else delete (document as unknown as { execCommand?: unknown }).execCommand;
    }

    expect(writeText).not.toHaveBeenCalled();
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(copiedText).toBe('# Timesheet utilisation\n\nVisible rows: 50');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('expands time-entry description textareas and restores native layout', () => {
    const url = 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl?id=42&e=T';
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span id="memo_fs_lbl">Description</span>
        <textarea id="memo" name="memo" rows="2" maxlength="40" style="height: 40px; resize: none;">Visible time note</textarea>
      </div>
      <textarea id="custpage_unrelated" name="custpage_unrelated" rows="1">No matching label</textarea>
      <textarea id="hiddenmemo" name="memo" style="display: none;">Hidden</textarea>
    `;
    const memo = document.querySelector<HTMLTextAreaElement>('#memo')!;
    const originalValue = memo.value;

    expect(expandTimeEntryTextareas(document, url, 144)).toBe(1);
    expect(expandTimeEntryTextareas(document, url, 144)).toBe(0);
    expect(memo.getAttribute('data-nsp-time-entry-textarea-expander')).toBe('1');
    expect(memo.style.minHeight).toBe('144px');
    expect(memo.style.resize).toBe('vertical');
    expect(Number(memo.rows)).toBe(4);
    expect(document.querySelector('[data-nsp-time-entry-textarea-counter="1"]')?.textContent).toBe('17/40 characters');
    memo.value = `${memo.value} updated`;
    memo.dispatchEvent(new Event('input'));
    expect(document.querySelector('[data-nsp-time-entry-textarea-counter="1"]')?.textContent).toBe('25/40 characters');
    memo.value = originalValue;
    memo.dispatchEvent(new Event('input'));
    expect(document.querySelector<HTMLTextAreaElement>('#custpage_unrelated')?.getAttribute('data-nsp-time-entry-textarea-expander')).toBeNull();
    expect(memo.value).toBe(originalValue);

    timeEntryTextareaExpanderEntry.onDisable?.({ url });

    expect(document.querySelector('[data-nsp-time-entry-textarea-counter="1"]')).toBeNull();
    expect(memo.getAttribute('data-nsp-time-entry-textarea-expander')).toBeNull();
    expect(memo.style.minHeight).toBe('');
    expect(memo.style.resize).toBe('none');
    expect(Number(memo.rows)).toBe(2);
    expect(memo.value).toBe(originalValue);
  });

  it('strictly gates time-entry pages and excludes hidden or RaccoDeck-owned fields', () => {
    const url = 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl?whence=';
    document.body.innerHTML = `
      <div hidden><textarea id="hidden-parent-memo" name="memo">Hidden</textarea></div>
      <div data-nsp-workbench-host><textarea id="owned-memo" name="memo">Owned</textarea></div>
      <label for="memo">Memo</label><textarea id="memo" rows="2">Visible</textarea>
    `;

    expect(isSupportedTimeEntryTextareaPage(document, url)).toBe(true);
    expect(isSupportedTimeEntryTextareaPage(document, url.replace('https:', 'http:'))).toBe(false);
    expect(isSupportedTimeEntryTextareaPage(document, 'https://example.com/app/accounting/transactions/timebill.nl')).toBe(false);
    expect(isSupportedTimeEntryTextareaPage(document, `${RECORD_URL}&rectype=time`)).toBe(false);
    expect(expandTimeEntryTextareas(document, url)).toBe(1);
    expect(document.querySelector('#hidden-parent-memo')?.hasAttribute('data-nsp-time-entry-textarea-expander')).toBe(false);
    expect(document.querySelector('#owned-memo')?.hasAttribute('data-nsp-time-entry-textarea-expander')).toBe(false);

    document.title = 'Notice';
    expect(isSupportedTimeEntryTextareaPage(document, url)).toBe(false);
  });

  it('bounds candidate/target capture and the configured height', () => {
    const url = 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl';
    document.body.innerHTML = Array.from(
      { length: TIME_ENTRY_TEXTAREA_CANDIDATE_LIMIT + 5 },
      (_, index) => `<textarea id="memo${index}" name="memo" rows="2"></textarea>`,
    ).join('');

    expect(expandTimeEntryTextareas(document, url, 50_000)).toBe(TIME_ENTRY_TEXTAREA_TARGET_LIMIT);
    expect(document.querySelectorAll('[data-nsp-time-entry-textarea-expander="1"]')).toHaveLength(
      TIME_ENTRY_TEXTAREA_TARGET_LIMIT,
    );
    expect(document.querySelector<HTMLTextAreaElement>('#memo0')?.style.minHeight).toBe(
      `${TIME_ENTRY_TEXTAREA_MAX_HEIGHT}px`,
    );
    expect(timeEntryTextareaExpanderManifest.version).toBe('0.2.1');
  });

  it('restores detached targets and preserves later user-owned layout changes', () => {
    const url = 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl';
    document.body.innerHTML = '<textarea id="memo" name="memo" rows="2" style="height: 41px; resize: none"></textarea>';
    const memo = document.querySelector<HTMLTextAreaElement>('#memo')!;
    memo.setAttribute('data-nsp-time-entry-textarea-expander', '1');
    memo.setAttribute('data-nsp-time-entry-textarea-expander-original-rows', 'stale');

    expect(expandTimeEntryTextareas(document, url, 140)).toBe(1);
    memo.style.height = '177px';
    memo.style.minHeight = '155px';
    memo.rows = 6;
    memo.title = 'User title';
    memo.remove();

    timeEntryTextareaExpanderEntry.onDisable?.({ url });

    expect(memo.style.height).toBe('177px');
    expect(memo.style.minHeight).toBe('155px');
    expect(Number(memo.rows)).toBe(6);
    expect(memo.title).toBe('User title');
    expect(memo.style.resize).toBe('none');
    expect(memo.hasAttribute('data-nsp-time-entry-textarea-expander')).toBe(false);
    expect(memo.hasAttribute('data-nsp-time-entry-textarea-expander-original-rows')).toBe(false);
    expect(memo.nextElementSibling).toBeNull();
  });

  it('reconciles owned settings and restores immediately after unsupported navigation', () => {
    const url = 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl';
    document.body.innerHTML = '<textarea id="memo" name="memo" rows="2"></textarea>';
    const memo = document.querySelector<HTMLTextAreaElement>('#memo')!;

    timeEntryTextareaExpanderEntry.onEnable?.({ settings: { minHeight: 130 }, url });
    expect(memo.style.minHeight).toBe('130px');
    expect(expandTimeEntryTextareas(document, url, 210)).toBe(0);
    expect(memo.style.minHeight).toBe('210px');

    timeEntryTextareaExpanderEntry.onPageLoad?.({ url: RECORD_URL });
    expect(memo.style.minHeight).toBe('');
    expect(Number(memo.rows)).toBe(2);
    expect(memo.hasAttribute('data-nsp-time-entry-textarea-expander')).toBe(false);
    expect(document.querySelector('[data-nsp-time-entry-textarea-counter="1"]')).toBeNull();
  });

  it('keeps time-entry counter refresh idempotent during DOM mutation callbacks', () => {
    const url = 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl?whence=';
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span id="memo_fs_lbl">Memo</span>
        <textarea id="memo" name="memo" rows="2">Visible time note</textarea>
      </div>
    `;
    const NativeMutationObserver = globalThis.MutationObserver;
    let observedCallback: MutationCallback | undefined;
    class TestMutationObserver {
      constructor(callback: MutationCallback) {
        observedCallback = callback;
      }
      disconnect(): void {}
      observe(): void {}
    }
    globalThis.MutationObserver = TestMutationObserver as unknown as typeof MutationObserver;

    try {
      vi.stubGlobal('location', { href: url });
      timeEntryTextareaExpanderEntry.onEnable?.({ url });
      const memo = document.querySelector<HTMLTextAreaElement>('#memo')!;
      const counter = document.querySelector<HTMLElement>('[data-nsp-time-entry-textarea-counter="1"]')!;
      const originalCounterTextNode = counter.firstChild;

      observedCallback?.([{ type: 'childList' } as MutationRecord], {} as MutationObserver);

      expect(memo.getAttribute('data-nsp-time-entry-textarea-expander')).toBe('1');
      expect(document.querySelectorAll('[data-nsp-time-entry-textarea-counter="1"]')).toHaveLength(1);
      expect(counter.firstChild).toBe(originalCounterTextNode);
      expect(counter.textContent).toBe('17 characters');
    } finally {
      timeEntryTextareaExpanderEntry.onDisable?.({ url });
      globalThis.MutationObserver = NativeMutationObserver;
    }
  });

  it('generates Markdown form documentation from visible fields and sublists', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Memo">
        <span id="memo_fs_lbl">Memo</span>
        <textarea id="memo">Visible memo</textarea>
      </div>
      <table id="item_splits" class="uir-machine-table">
        <thead><tr><th id="item_col">Item</th><th id="amount_col">Amount</th></tr></thead>
        <tbody><tr><td>Widget</td><td>10.00</td></tr></tbody>
      </table>
    `;

    const report = buildFormDocumentationReport(RECORD_URL, document);
    const markdown = serializeFormDocumentationMarkdown(report);

    expect(report.fields.map((field) => field.id)).toContain('memo');
    expect(report.sublists.map((sublist) => sublist.id)).toContain('item');
    expect(markdown).toContain('| General | memo | Memo | textarea | normal | No |  | Visible memo |');
    expect(markdown).toContain('| item | item | 1 | 2 | item, amount |');
  });

  it('lists custom form options without enabling inactive forms', () => {
    document.body.innerHTML = `
      <select id="customform" name="customform">
        <option value="101" selected>Standard Sales Order</option>
        <option value="102">Inactive Sales Order (Inactive)</option>
        <option value="103" disabled>Disabled Form</option>
      </select>
    `;

    const options = collectFormSwitcherOptions(document, RECORD_URL);

    expect(options).toHaveLength(3);
    expect(options[0].current).toBe(true);
    expect(options[0].previewUrl).toContain('cf=101');
    expect(options[0].previewUrl).toContain('customform=101');
    expect(options[1].inactive).toBe(true);
    expect(options[1].previewUrl).toBeUndefined();
    expect(options[2].disabled).toBe(true);
    expect(options[2].previewUrl).toBeUndefined();

    const container = document.createElement('div');
    renderFormSwitcherReadonlyPanel(container);
    const openLink = container.querySelector<HTMLAnchorElement>('a')!;
    expect(openLink.rel).toBe('noopener noreferrer');
    expect(openLink.target).toBe('_blank');
    expect(openLink.href).toContain('cf=101');
    expect(openLink.href).toContain('customform=101');
  });

  it('lists the current Redwood custom form dropdown without opening the native picker', () => {
    document.body.innerHTML = `
      <span id="customform_fs" class="nldropdown">
        <input id="inpt_customform_4" name="inpt_customform" value="Example Services - Sales Order" title="Example Services - Sales Order" />
        <input id="hddn_customform_4" name="customform" type="hidden" value="240" />
      </span>
    `;

    const options = collectFormSwitcherOptions(document, RECORD_URL);

    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({
      current: true,
      disabled: false,
      inactive: false,
      label: 'Example Services - Sales Order',
      value: '240',
    });
    expect(options[0].previewUrl).toContain('cf=240');
    expect(options[0].previewUrl).toContain('customform=240');

    const container = document.createElement('div');
    renderFormSwitcherReadonlyPanel(container);
    const openLink = container.querySelector<HTMLAnchorElement>('a')!;
    expect(container.textContent).toContain('1 form options found.');
    expect(container.textContent).toContain('Example Services - Sales Order');
    expect(container.textContent).toContain('240');
    expect(openLink.rel).toBe('noopener noreferrer');
    expect(openLink.target).toBe('_blank');
    expect(openLink.href).toContain('cf=240');
    expect(openLink.href).toContain('customform=240');
  });

  it('collects related NetSuite record links from visible anchors', () => {
    document.body.innerHTML = `
      <a href="/app/accounting/transactions/custinvc.nl?id=1001">Invoice 1001</a>
      <a href="/app/common/entity/custjob.nl?id=312">Customer ACME</a>
      <a href="https://example.com/app/accounting/transactions/custinvc.nl?id=9999">Cross-origin fake transaction</a>
      <a href="https://example.com/not-netsuite">Ignore</a>
    `;

    const links = collectRelatedRecordLinks(document, RECORD_URL);

    expect(links).toHaveLength(2);
    expect(links.map((link) => link.category)).toEqual(['entity', 'transaction']);
    expect(links.map((link) => link.recordType)).toEqual(['custjob', 'custinvc']);
  });

  it('renders related record links as explicit same-origin open actions', () => {
    document.body.innerHTML = `
      <a href="/app/accounting/transactions/custinvc.nl?id=1001">Invoice 1001</a>
      <a href="/app/common/entity/custjob.nl?id=312">Customer ACME</a>
      <a href="https://example.com/app/accounting/transactions/custinvc.nl?id=9999">Cross-origin fake transaction</a>
    `;
    const container = document.createElement('div');

    renderRelatedRecordsTreeLitePanel(container, RECORD_URL);

    const openLinks = Array.from(container.querySelectorAll<HTMLAnchorElement>('a'));
    expect(openLinks).toHaveLength(2);
    expect(openLinks.every((link) => link.textContent === 'Open')).toBe(true);
    expect(openLinks.every((link) => link.target === '_blank')).toBe(true);
    expect(openLinks.every((link) => link.rel === 'noopener noreferrer')).toBe(true);
    expect(openLinks.map((link) => new URL(link.href).origin)).toEqual([
      'https://td3050000.app.netsuite.com',
      'https://td3050000.app.netsuite.com',
    ]);
    expect(container.textContent).not.toContain('Cross-origin fake transaction');
  });

  it('adds and cleans up read-only pretty JSON script note details', () => {
    document.body.innerHTML = `
      <table><tbody><tr><td class="uir-list-row-cell">{ "recordType": "salesorder", "id": 6606 }</td></tr></tbody></table>
    `;

    const url = 'https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl';
    expect(formatVisibleScriptNotes(document, url, url)).toBe(1);
    expect(document.querySelector('[data-nsp-script-notes-json="1"]')?.textContent).toContain('"salesorder"');

    cleanupScriptNotesFormatter(document);
    expect(document.querySelector('[data-nsp-script-notes-json="1"]')).toBeNull();
    expect(document.querySelector('[data-nsp-script-note-formatted="1"]')).toBeNull();
  });

  it('keeps the new batch default-off and below write risk', () => {
    const manifests = [
      suiteScriptModuleNavigatorManifest,
      jsonFieldInspectorManifest,
      formFieldDocumentationGeneratorManifest,
      formSwitcherReadonlyManifest,
      relatedRecordsTreeLiteManifest,
      scriptNotesFormatterManifest,
      timesheetUtilisationHelperManifest,
      timeEntryTextareaExpanderManifest,
      transactionJourneyMapManifest,
    ];

    expect(manifests.map((manifest) => manifest.defaultEnabled)).toEqual([false, false, false, false, false, false, false, false, false]);
    expect(manifests.map((manifest) => manifest.riskLevel)).toEqual(['export', 'export', 'export', 'read', 'export', 'read', 'export', 'export', 'destructive']);
  });
});

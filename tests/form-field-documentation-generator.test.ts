// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import {
  FORM_DOCUMENTATION_FIELD_CANDIDATE_LIMIT,
  FORM_DOCUMENTATION_FIELD_LIMIT,
  FORM_DOCUMENTATION_SUBLIST_LIMIT,
  buildFormDocumentationReport,
  qualifyFormDocumentationTarget,
  renderFormFieldDocumentationGeneratorPanel,
  serializeFormDocumentationMarkdown,
} from '../src/modules/form-field-documentation-generator/module.entry';
import { formFieldDocumentationGeneratorManifest } from '../src/modules/form-field-documentation-generator/module.manifest';

const RECORD_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';
const NEXT_RECORD_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';

function installForm(): HTMLTextAreaElement {
  document.body.innerHTML = `
    <fieldset data-field-group="primary">
      <legend>Primary Information</legend>
      <div class="uir-field-wrapper">
        <label id="memo_fs_lbl" for="memo">Memo *</label>
        <span id="memo_help">Visible help https://td3050000.app.netsuite.com/app/help/helpcenter.nl?token=secret</span>
        <textarea id="memo" required aria-describedby="memo_help">Visible memo</textarea>
      </div>
      <div class="uir-field-wrapper">
        <label id="externalid_fs_lbl" for="externalid">External ID</label>
        <input id="externalid" readonly value="EXT-1">
      </div>
      <div class="uir-field-wrapper">
        <label id="secret_token_fs_lbl" for="secret_token">Secret Token</label>
        <input id="secret_token" value="do-not-export">
      </div>
    </fieldset>
    <div hidden><label id="hidden_fs_lbl" for="hidden">Hidden</label><input id="hidden" value="x"></div>
    <div data-nsp-workbench><label id="owned_fs_lbl" for="owned">Owned</label><input id="owned" value="x"></div>
    <table id="item_splits" class="uir-machine-table" aria-label="Items">
      <thead><tr><th id="item_col">Item</th><th id="amount_col">Amount</th></tr></thead>
      <tbody><tr><td>Widget</td><td>10.00</td></tr></tbody>
    </table>
  `;
  return document.querySelector<HTMLTextAreaElement>('#memo')!;
}

function panelHelpers() {
  return {
    close: vi.fn(),
    openFeature: vi.fn(),
    setBusy: vi.fn(),
    setStatus: vi.fn(),
  };
}

describe('Form/Field Documentation Generator 0.3', () => {
  beforeEach(() => { window.location.href = RECORD_URL; });
  afterEach(() => {
    resetObserverBus();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '';
    document.title = '';
  });

  it('publishes the attributed default-off export manifest without promoting browser or Next qualification', () => {
    expect(formFieldDocumentationGeneratorManifest.version).toBe('0.3.0');
    expect(formFieldDocumentationGeneratorManifest.riskLevel).toBe('export');
    expect(formFieldDocumentationGeneratorManifest.defaultEnabled).toBe(false);
    expect(formFieldDocumentationGeneratorManifest.uiSupport).toEqual({
      classic: 'needs-uat', redwood: 'needs-uat', next: 'limited',
    });
    expect(formFieldDocumentationGeneratorManifest.requiredUiCapabilities).toEqual(['content-document']);
    expect(formFieldDocumentationGeneratorManifest.inspirations?.map((source) => source.sourceId))
      .toEqual(['field-finder', 'netsuite-field-explorer']);
  });

  it('documents the embedded Classic form while rendering only in the Next panel document', () => {
    window.location.href = NEXT_RECORD_URL;
    document.body.dataset.pageTheme = 'next';
    const classicFrame = document.createElement('iframe');
    classicFrame.id = 'classicIframe';
    const panelFrame = document.createElement('iframe');
    document.body.append(classicFrame, panelFrame);
    const contentDocument = classicFrame.contentDocument!;
    Object.defineProperty(contentDocument, 'location', {
      configurable: true,
      value: new URL(RECORD_URL),
    });
    contentDocument.body.innerHTML = `
      <div class="uir-field-wrapper">
        <label id="memo_fs_lbl" for="memo">Memo *</label>
        <textarea id="memo" required>Embedded memo</textarea>
      </div>`;
    const panelDocument = panelFrame.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);

    renderFormFieldDocumentationGeneratorPanel(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NEXT_RECORD_URL,
    });

    expect(container.textContent).toContain('1 visible field(s)');
    expect(container.querySelector('textarea')?.value).toContain('Embedded memo');
    expect(container.querySelector('[data-nsp-form-field-documentation-generator]')?.ownerDocument)
      .toBe(panelDocument);
    expect(contentDocument.querySelector('[data-nsp-form-field-documentation-generator]')).toBeNull();
  });

  it('fails closed on external, stale, non-application, login, Notice, permission, error, and expired targets', () => {
    expect(qualifyFormDocumentationTarget('https://example.com/app/record.nl', document, RECORD_URL).allowed).toBe(false);
    expect(qualifyFormDocumentationTarget(RECORD_URL, document, `${RECORD_URL}&whence=stale`).reason).toContain('target changed');
    expect(qualifyFormDocumentationTarget('https://td3050000.app.netsuite.com/', document).allowed).toBe(false);
    for (const blocked of [
      '<input type="password">',
      '<main>Permission Violation: You do not have permission</main>',
      '<main>Your session has timed out</main>',
      '<main>Unexpected Error</main>',
    ]) {
      document.body.innerHTML = blocked;
      expect(qualifyFormDocumentationTarget(RECORD_URL, document, RECORD_URL).allowed).toBe(false);
    }
    document.body.innerHTML = '<main>Normal form</main>';
    document.title = 'Notice';
    expect(qualifyFormDocumentationTarget(RECORD_URL, document, RECORD_URL).allowed).toBe(false);
  });

  it('documents visible sections, types, display states, mandatory markers, help, values, sublists, and completeness safely', () => {
    installForm();
    const report = buildFormDocumentationReport(`${RECORD_URL}&token=secret#private`, document, `${RECORD_URL}&token=secret#private`);

    expect(report.qualification.allowed).toBe(true);
    expect(report.url).toBe(RECORD_URL);
    expect(report.sections).toEqual(['Primary Information']);
    expect(report.fields).toHaveLength(3);
    expect(report.fields[0]).toMatchObject({
      displayType: 'readonly',
      id: 'externalid',
      kind: 'input',
      mandatory: false,
      section: 'Primary Information',
    });
    expect(report.fields.find((field) => field.id === 'memo')).toMatchObject({
      displayType: 'normal',
      helpText: `Visible help ${new URL('/app/help/helpcenter.nl', RECORD_URL).toString()}`,
      kind: 'textarea',
      mandatory: true,
      valuePreview: 'Visible memo',
    });
    expect(report.fields.find((field) => field.id === 'secret_token')?.valuePreview).toBe('[redacted]');
    expect(report.fields.map((field) => field.id)).not.toContain('hidden');
    expect(report.fields.map((field) => field.id)).not.toContain('owned');
    expect(report.sublists[0]).toMatchObject({ id: 'item', label: 'Items', rowCount: 1, columnCount: 2 });
    expect(report.sublists[0].columns.map((column) => column.id)).toEqual(['item', 'amount']);
    expect(report.capture).toMatchObject({
      columnsCaptured: 2,
      fieldsCaptured: 3,
      hiddenOrOwnedFieldsExcluded: 2,
      sectionsCaptured: 1,
      sensitiveValuesRedacted: 1,
      sublistsCaptured: 1,
      truncated: false,
    });
  });

  it('bounds field and sublist candidates and captured results with explicit truncation', () => {
    document.body.innerHTML = Array.from({ length: FORM_DOCUMENTATION_FIELD_CANDIDATE_LIMIT + 1 }, (_, index) => `
      <label id="field_${index}_fs_lbl" for="field_${index}">Field ${index}</label>
      <input id="field_${index}" value="${'x'.repeat(1_000)}">
    `).join('') + Array.from({ length: FORM_DOCUMENTATION_SUBLIST_LIMIT + 1 }, (_, index) => `
      <table id="sublist_${index}_splits" class="uir-machine-table"><tr><th>Column</th></tr><tr><td>Value</td></tr></table>
    `).join('');
    const report = buildFormDocumentationReport(RECORD_URL, document, RECORD_URL);

    expect(report.capture.fieldCandidatesObserved).toBe(FORM_DOCUMENTATION_FIELD_CANDIDATE_LIMIT + 1);
    expect(report.capture.fieldCandidatesExamined).toBe(FORM_DOCUMENTATION_FIELD_CANDIDATE_LIMIT);
    expect(report.fields.length).toBeLessThanOrEqual(FORM_DOCUMENTATION_FIELD_LIMIT);
    expect(report.sublists.length).toBeLessThanOrEqual(FORM_DOCUMENTATION_SUBLIST_LIMIT);
    expect(report.capture.truncated).toBe(true);
  });

  it('serializes completeness-aware Markdown and renders malicious labels inertly', () => {
    window.location.href = RECORD_URL;
    document.body.innerHTML = `
      <label id="memo_fs_lbl" for="memo">&lt;img src=x onerror=alert(1)&gt; | Memo</label>
      <textarea id="memo">Visible value</textarea>
    `;
    const report = buildFormDocumentationReport(RECORD_URL, document, RECORD_URL);
    const markdown = serializeFormDocumentationMarkdown(report);
    expect(markdown).toContain(`Source: ${RECORD_URL}`);
    expect(markdown).toContain('Fields captured: 1');
    expect(markdown).toContain('\\| Memo');

    const container = document.createElement('div');
    document.body.append(container);
    renderFormFieldDocumentationGeneratorPanel(container, { url: RECORD_URL });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('textarea')?.value).toContain('<img src=x onerror=alert(1)>');
  });

  it('acknowledges refresh immediately, prevents duplicates, and never changes form values, URL, or network', () => {
    vi.useFakeTimers();
    window.location.href = RECORD_URL;
    const memo = installForm();
    const initialValue = memo.value;
    const initialUrl = window.location.href;
    const fetchSpy = vi.spyOn(window, 'fetch');
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = panelHelpers();
    renderFormFieldDocumentationGeneratorPanel(container, { url: RECORD_URL }, helpers);
    const refresh = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Refresh visible form')!;
    refresh.click();
    refresh.click();
    expect(refresh.disabled).toBe(true);
    expect(refresh.textContent).toBe('Refreshing...');
    expect(container.querySelector('[role="status"]')?.getAttribute('aria-busy')).toBe('true');
    vi.runAllTimers();
    expect(container.textContent).toContain('Refresh complete: 3 visible field(s), 1 visible sublist(s).');
    expect(memo.value).toBe(initialValue);
    expect(window.location.href).toBe(initialUrl);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(helpers.setBusy.mock.calls.filter(([busy]) => busy)).toHaveLength(1);
  });

  it('provides duplicate-safe copy, rejects stale evidence, and disposes pending work', async () => {
    window.location.href = RECORD_URL;
    const memo = installForm();
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const scope = new LifecycleScope();
    const container = document.createElement('div');
    document.body.append(container);
    renderFormFieldDocumentationGeneratorPanel(container, { url: RECORD_URL, scope }, panelHelpers());

    const markdown = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Copy Markdown')!;
    const json = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Copy report JSON')!;
    markdown.click();
    json.click();
    expect(markdown.textContent).toBe('Copying...');
    expect(json.disabled).toBe(true);
    expect(writeText).toHaveBeenCalledTimes(1);
    resolveCopy();
    await vi.waitFor(() => expect(container.textContent).toContain('Markdown copied'));

    memo.value = 'Changed visible memo';
    json.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Visible form evidence changed');

    vi.useFakeTimers();
    const refresh = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Refresh visible form')!;
    refresh.click();
    await scope.dispose();
    vi.runAllTimers();
    expect(container.childElementCount).toBe(0);
  });
});

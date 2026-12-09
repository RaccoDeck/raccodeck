// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requiredFieldChecklistManifest } from '../src/modules/required-field-checklist/module.manifest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  buildRequiredFieldChecklist,
  qualifyRequiredFieldChecklistTarget,
  renderRequiredFieldChecklistPanel,
} from '../src/modules/required-field-checklist/module.entry';

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&e=T';
const NEXT_NETSUITE_URL = 'https://td3050000.app.netsuite.com/next/sales-order/1';

describe('required field checklist', () => {
  beforeEach(() => {
    location.href = NETSUITE_URL;
    document.title = '';
  });

  afterEach(() => {
    document.documentElement.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('detects required fields from NetSuite wrappers and empty values', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-required="true" data-field-name="entityid">
        <span id="entityid_fs_lbl" class="uir-label-span">Name *</span>
        <input id="entityid" name="entityid" value="">
      </div>
      <div class="uir-field-wrapper" data-required="false" data-field-name="memo">
        <span id="memo_fs_lbl" class="uir-label-span">Memo</span>
        <input id="memo" name="memo" value="Optional">
      </div>
      <div class="uir-field-wrapper" data-required="true" data-field-name="subsidiary">
        <span id="subsidiary_fs_lbl" class="uir-label-span">Subsidiary *</span>
        <select id="subsidiary" name="subsidiary">
          <option value="Parent Company" selected>Parent Company</option>
        </select>
      </div>
    `;

    const report = buildRequiredFieldChecklist(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181&e=T',
    );

    expect(report.requiredCount).toBe(2);
    expect(report.emptyCount).toBe(1);
    expect(report.supportedPage).toBe(true);
    expect(report.fields.map((field) => [field.id, field.label, field.isEmpty, field.value])).toEqual([
      ['entityid', 'Name', true, ''],
      ['subsidiary', 'Subsidiary', false, 'Parent Company'],
    ]);
  });

  it('checks the embedded Classic form while rendering only in the Next panel document', () => {
    document.body.dataset.pageTheme = 'next';
    const classicFrame = document.createElement('iframe');
    classicFrame.id = 'classicIframe';
    const panelFrame = document.createElement('iframe');
    document.body.append(classicFrame, panelFrame);
    const contentDocument = classicFrame.contentDocument!;
    Object.defineProperty(contentDocument, 'location', {
      configurable: true,
      value: new URL(NETSUITE_URL),
    });
    contentDocument.body.innerHTML = `
      <div class="uir-field-wrapper" data-required="true" data-field-name="entityid">
        <label id="entityid_fs_lbl" for="entityid">Customer *</label>
        <input id="entityid" name="entityid" value="">
      </div>`;
    const panelDocument = panelFrame.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);

    renderRequiredFieldChecklistPanel(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NEXT_NETSUITE_URL,
    });

    expect(container.textContent).toContain('1 empty required field(s) out of 1 visible required field(s)');
    expect(container.textContent).toContain('entityid');
    expect(container.querySelector('[data-nsp-required-field-checklist]')?.ownerDocument)
      .toBe(panelDocument);
    expect(contentDocument.querySelector('[data-nsp-required-field-checklist]')).toBeNull();
  });

  it('detects required inputs through aria labels', () => {
    document.body.innerHTML = `
      <span id="trandate_fs_lbl">Date</span>
      <input id="trandate" name="trandate" aria-labelledby="trandate_fs_lbl" aria-required="true" value="5/17/2026">
    `;

    const report = buildRequiredFieldChecklist(
      document,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&e=T',
    );

    expect(report.fields).toHaveLength(1);
    expect(report.fields[0]).toMatchObject({
      id: 'trandate',
      isEmpty: false,
      label: 'Date',
    });
  });

  it('renders copy buttons and field rows', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-required="true" data-field-name="entityid">
        <span id="entityid_fs_lbl" class="uir-label-span">Name *</span>
        <input id="entityid" name="entityid" value="">
      </div>
    `;
    const container = document.createElement('section');
    document.body.append(container);

    renderRequiredFieldChecklistPanel(container);

    expect(container.textContent).toContain('1 empty required field(s) out of 1 visible required field(s)');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Refresh checklist',
      'Copy JSON',
      'Copy Markdown',
    ]);
    expect(container.querySelector('tbody')?.textContent).toContain('entityid');
  });

  it('rejects external, stale, login, and sensitive target URLs', () => {
    expect(qualifyRequiredFieldChecklistTarget('https://example.com/app/record.nl', document, NETSUITE_URL).allowed).toBe(false);
    expect(qualifyRequiredFieldChecklistTarget(NETSUITE_URL, document, `${NETSUITE_URL}&whence=changed`).reason).toContain('target changed');

    document.title = 'NetSuite Login';
    expect(qualifyRequiredFieldChecklistTarget(NETSUITE_URL, document, NETSUITE_URL).reason).toContain('unavailable');
    document.title = '';

    const qualified = qualifyRequiredFieldChecklistTarget(
      `${NETSUITE_URL}&token=secret&csrf=hidden#fragment`,
      document,
      `${NETSUITE_URL}&token=secret&csrf=hidden#fragment`,
    );
    expect(qualified.allowed).toBe(true);
    expect(qualified.url).not.toContain('secret');
    expect(qualified.url).not.toContain('hidden');
    expect(qualified.url).not.toContain('#fragment');
  });

  it('excludes hidden required fields, handles unchecked controls, and redacts sensitive values', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-required="true">
        <label id="accept_fs_lbl" for="accept">Accept *</label>
        <input id="accept" name="accept" type="checkbox" value="on">
      </div>
      <div class="uir-field-wrapper" data-required="true">
        <label id="password_fs_lbl" for="password">Password *</label>
        <input id="password" name="password" value="do-not-export">
      </div>
      <div style="display:none">
        <div class="uir-field-wrapper" data-required="true">
          <label id="hiddenvalue_fs_lbl" for="hiddenvalue">Hidden value *</label>
          <input id="hiddenvalue" name="hiddenvalue" value="">
        </div>
      </div>
    `;

    const report = buildRequiredFieldChecklist(document, NETSUITE_URL);

    expect(report.fields.map((field) => [field.id, field.isEmpty, field.value])).toEqual([
      ['accept', true, ''],
      ['password', false, '[redacted]'],
    ]);
    expect(report.capture.hiddenRequiredFieldsExcluded).toBe(1);
    expect(report.capture.sensitiveValuesRedacted).toBe(1);
  });

  it('bounds the exported result and reports truncation', () => {
    document.body.innerHTML = Array.from({ length: 1_002 }, (_, index) => `
      <div class="uir-field-wrapper" data-required="true">
        <label id="field_${index}_fs_lbl" for="field_${index}">Field ${index} *</label>
        <input id="field_${index}" name="field_${index}" value="">
      </div>
    `).join('');

    const report = buildRequiredFieldChecklist(document, NETSUITE_URL);

    expect(report.fields).toHaveLength(500);
    expect(report.capture.candidatesCaptured).toBe(1_000);
    expect(report.capture.candidatesTotal).toBe(1_001);
    expect(report.capture.truncated).toBe(true);
  });

  it('marks copy immediately busy and suppresses overlapping copy actions', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-required="true">
        <label id="entityid_fs_lbl" for="entityid">Name *</label>
        <input id="entityid" name="entityid" value="">
      </div>
    `;
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = document.createElement('section');
    document.body.append(container);
    renderRequiredFieldChecklistPanel(container);
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
    const copyJson = buttons.find((button) => button.textContent === 'Copy JSON')!;
    const copyMarkdown = buttons.find((button) => button.textContent === 'Copy Markdown')!;

    copyJson.click();
    expect(copyJson.textContent).toBe('Copying...');
    expect(copyJson.getAttribute('aria-busy')).toBe('true');
    expect(copyMarkdown.disabled).toBe(true);
    copyMarkdown.click();
    expect(writeText).toHaveBeenCalledTimes(1);

    resolveCopy();
    await vi.waitFor(() => expect(copyJson.textContent).toBe('Copy JSON'));
    expect(container.querySelector('[role="status"]')?.textContent).toContain('JSON copied');
  });

  it('refreshes with immediate feedback and cancels pending work on scope disposal', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-required="true">
        <label id="entityid_fs_lbl" for="entityid">Name *</label>
        <input id="entityid" name="entityid" value="">
      </div>
    `;
    const container = document.createElement('section');
    document.body.append(container);
    const scope = new LifecycleScope();
    renderRequiredFieldChecklistPanel(container, { url: NETSUITE_URL, scope });
    const refresh = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Refresh checklist')!;

    refresh.click();
    refresh.click();
    expect(refresh.textContent).toBe('Refreshing...');
    expect(refresh.getAttribute('aria-busy')).toBe('true');
    (document.querySelector<HTMLInputElement>('#entityid')!).value = 'Filled later';
    await scope.dispose();
    container.remove();
    await vi.runAllTimersAsync();
    expect(container.textContent).toContain('1 empty required field(s)');
    vi.useRealTimers();
  });

  it('rejects copy after navigation instead of exporting a stale report', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-required="true">
        <label id="entityid_fs_lbl" for="entityid">Name *</label>
        <input id="entityid" name="entityid" value="">
      </div>
    `;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = document.createElement('section');
    document.body.append(container);
    renderRequiredFieldChecklistPanel(container, { url: NETSUITE_URL });
    window.history.replaceState({}, '', `${NETSUITE_URL}&whence=changed`);

    const copyJson = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Copy JSON')!;
    copyJson.click();

    expect(writeText).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')?.textContent).toContain('target changed');
  });

  it('stays default-off and read-scoped', () => {
    expect(requiredFieldChecklistManifest.defaultEnabled).toBe(false);
    expect(requiredFieldChecklistManifest.riskLevel).toBe('read');
    expect(requiredFieldChecklistManifest.netSuiteApis).toEqual(['dom']);
    expect(requiredFieldChecklistManifest.uiSupport).toEqual({
      classic: 'needs-uat', redwood: 'needs-uat', next: 'supported',
    });
  });
});

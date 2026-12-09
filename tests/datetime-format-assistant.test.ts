// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import datetimeFormatAssistantEntry, {
  DATETIME_FORMAT_FIELD_CANDIDATE_LIMIT,
  DATETIME_FORMAT_TARGET_LIMIT,
  attachDateTimeFormatAssistant,
  buildDateTimeFormatReport,
  cleanupDateTimeFormatAssistant,
  findDateTimeFormatTargets,
  isSupportedDateTimeFormatPage,
  parsedPreview,
  renderDateTimeFormatAssistantPanel,
} from '../src/modules/datetime-format-assistant/module.entry';
import { datetimeFormatAssistantManifest } from '../src/modules/datetime-format-assistant/module.manifest';

const RECORD_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
const NEXT_RECORD_URL = 'https://td3050000.app.netsuite.com/next/sales-order/1';

describe('datetime format assistant', () => {
  afterEach(() => {
    cleanupDateTimeFormatAssistant();
    document.documentElement.innerHTML = '';
  });

  it('adds removable hints to visible date, time, and datetime fields without changing values', () => {
    document.body.innerHTML = `
      <label for="trandate">Date</label>
      <input id="trandate" name="trandate" type="text" value="6/13/2026">
      <label for="starttime">Start Time</label>
      <input id="starttime" name="starttime" type="time" value="14:30">
      <label for="lastmodifieddate">Last Modified Date/Time</label>
      <input id="lastmodifieddate" name="lastmodifieddate" type="datetime-local" value="2026-06-13T14:30">
    `;

    expect(attachDateTimeFormatAssistant(document, RECORD_URL)).toBe(3);
    expect(document.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]')).toHaveLength(3);
    expect((document.getElementById('trandate') as HTMLInputElement).value).toBe('6/13/2026');
    expect(document.body.textContent).toContain('Parsed');

    cleanupDateTimeFormatAssistant();

    expect(document.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]')).toHaveLength(0);
    expect(document.querySelector('[data-nsp-datetime-format-assistant="1"]')).toBeNull();
    expect((document.getElementById('starttime') as HTMLInputElement).value).toBe('14:30');
  });

  it('uses shared NetSuite field labels and skips unrelated inputs', () => {
    document.body.innerHTML = `
      <span id="shipdate_fs_lbl">Ship Date</span>
      <input id="shipdate" name="shipdate" value="2026-06-13">
      <label for="entity">Customer</label>
      <input id="entity" name="entity" value="ACME">
    `;

    const targets = findDateTimeFormatTargets(document, RECORD_URL);

    expect(targets).toHaveLength(1);
    expect(targets[0].id).toBe('shipdate');
    expect(targets[0].label).toBe('Ship Date');
    expect(targets[0].kind).toBe('date');
    expect(targets[0].parsedPreview).toBe('2026-06-13');
  });

  it('is idempotent and updates parsed previews when users type locally', () => {
    document.body.innerHTML = `
      <label for="starttime">Start Time</label>
      <input id="starttime" name="starttime" type="text" value="2:30 PM">
    `;

    const input = document.getElementById('starttime') as HTMLInputElement;
    expect(attachDateTimeFormatAssistant(document, RECORD_URL)).toBe(1);
    expect(attachDateTimeFormatAssistant(document, RECORD_URL)).toBe(0);
    expect(document.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]')).toHaveLength(1);

    input.value = '9:05 AM';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    expect(document.querySelector('[data-nsp-datetime-format-assistant-hint="1"]')?.textContent).toContain('09:05');
  });

  it('renders a report and keeps the manifest default-off and read-only', () => {
    document.body.innerHTML = `
      <label for="duedate">Due Date</label>
      <input id="duedate" name="duedate" value="2026-06-13">
    `;

    const report = buildDateTimeFormatReport(document, `${RECORD_URL}&token=secret#private`);

    expect(report.targets).toHaveLength(1);
    expect(report.targets[0].example).toBeTruthy();
    expect(report.url).toBe(RECORD_URL);
    expect(datetimeFormatAssistantManifest.version).toBe('0.2.0');
    expect(datetimeFormatAssistantManifest.defaultEnabled).toBe(false);
    expect(datetimeFormatAssistantManifest.riskLevel).toBe('read');
    expect(datetimeFormatAssistantManifest.netSuiteApis).toEqual(['dom', 'url']);
  });

  it('observes embedded Classic date fields and renders the Next panel in its owner document', async () => {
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
      <label for="trandate">Transaction Date</label>
      <input id="trandate" name="trandate" value="2026-06-13">`;
    const context = {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NEXT_RECORD_URL,
    };

    await datetimeFormatAssistantEntry.onEnable?.(context);
    expect(contentDocument.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]'))
      .toHaveLength(1);
    expect(document.querySelector('[data-nsp-datetime-format-assistant-hint="1"]')).toBeNull();

    contentDocument.body.insertAdjacentHTML('beforeend', `
      <label for="starttime">Start Time</label>
      <input id="starttime" name="starttime" value="9:05 AM">`);
    await new Promise((resolve) => contentDocument.defaultView!.setTimeout(resolve, 350));
    expect(contentDocument.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]'))
      .toHaveLength(2);

    const panelDocument = panelFrame.contentDocument!;
    const panel = panelDocument.createElement('div');
    panelDocument.body.append(panel);
    renderDateTimeFormatAssistantPanel(panel, context);
    expect(panel.textContent).toContain('2 visible date/time field(s) detected.');
    expect(panel.querySelector('[data-nsp-datetime-format-assistant-panel]')?.ownerDocument)
      .toBe(panelDocument);
    expect(contentDocument.querySelector('[data-nsp-datetime-format-assistant-panel]')).toBeNull();
  });

  it('fails closed outside authenticated HTTPS NetSuite application pages', () => {
    document.body.innerHTML = '<label for="trandate">Date</label><input id="trandate" value="2026-06-13">';

    expect(isSupportedDateTimeFormatPage(document, RECORD_URL)).toBe(true);
    expect(isSupportedDateTimeFormatPage(document, RECORD_URL.replace('https:', 'http:'))).toBe(false);
    expect(isSupportedDateTimeFormatPage(document, 'https://example.com/app/accounting/transactions/salesord.nl')).toBe(false);
    expect(isSupportedDateTimeFormatPage(document, 'https://td3050000.app.netsuite.com/pages/home.shtml')).toBe(false);

    document.head.innerHTML = '<title>Notice</title>';
    expect(isSupportedDateTimeFormatPage(document, RECORD_URL)).toBe(false);
    document.title = '';
    document.body.insertAdjacentHTML('beforeend', '<input type="password">');
    expect(isSupportedDateTimeFormatPage(document, RECORD_URL)).toBe(false);
  });

  it('rejects hidden, RaccoDeck-owned, and misleading candidate/runtime fields', () => {
    document.body.innerHTML = `
      <div hidden><label for="hidden-date">Start Date</label><input id="hidden-date"></div>
      <div data-nsp-workbench><label for="owned-date">Due Date</label><input id="owned-date"></div>
      <label for="candidate">Candidate</label><input id="candidate" name="candidate" value="Alice">
      <label for="runtime">Runtime</label><input id="runtime" name="runtime" value="Fast">
      <label for="trandate">Transaction Date</label><input id="trandate" value="2026-06-13">
    `;

    const targets = findDateTimeFormatTargets(document, RECORD_URL);

    expect(targets.map((target) => target.id)).toEqual(['trandate']);
  });

  it('uses deterministic validated date/time parsing', () => {
    expect(parsedPreview('2026-02-28', 'date')).toBe('2026-02-28');
    expect(parsedPreview('2026-02-30', 'date')).toBe('');
    expect(parsedPreview('2026-06-13T14:30', 'datetime')).toBe('2026-06-13 14:30');
    expect(parsedPreview('13:30 PM', 'time')).toBe('');
    expect(parsedPreview('12:05 AM', 'time')).toBe('00:05');
    expect(parsedPreview('tomorrow', 'date')).toBe('');
  });

  it('reconciles a subtree without releasing valid hints elsewhere in the document', () => {
    document.body.innerHTML = `
      <div id="first"><label for="startdate">Start Date</label><input id="startdate" value="2026-06-13"></div>
      <div id="second"><label for="enddate">End Date</label><input id="enddate" value="2026-06-14"></div>
    `;
    expect(attachDateTimeFormatAssistant(document, RECORD_URL)).toBe(2);
    const first = document.querySelector<HTMLElement>('#first')!;
    const second = document.querySelector<HTMLElement>('#second')!;

    first.hidden = true;
    attachDateTimeFormatAssistant(first, RECORD_URL);

    expect(first.querySelector('[data-nsp-datetime-format-assistant-hint="1"]')).toBeNull();
    expect(second.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]')).toHaveLength(1);
  });

  it('bounds discovery and reconciles moved, hidden, detached, and unsupported targets', () => {
    document.body.innerHTML = Array.from(
      { length: DATETIME_FORMAT_FIELD_CANDIDATE_LIMIT + 5 },
      (_, index) => `<div><label for="field-${index}">Start Date</label><input id="field-${index}" value="2026-06-13"></div>`,
    ).join('');

    expect(attachDateTimeFormatAssistant(document, RECORD_URL)).toBe(DATETIME_FORMAT_TARGET_LIMIT);
    expect(document.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]')).toHaveLength(
      DATETIME_FORMAT_TARGET_LIMIT,
    );

    const input = document.querySelector<HTMLInputElement>('#field-0')!;
    const parent = input.parentElement!;
    const hint = input.nextElementSibling!;
    hint.remove();
    attachDateTimeFormatAssistant(document, RECORD_URL);
    expect(input.nextElementSibling).toBe(hint);

    parent.hidden = true;
    attachDateTimeFormatAssistant(document, RECORD_URL);
    expect(input.hasAttribute('data-nsp-datetime-format-assistant')).toBe(false);
    expect(hint.isConnected).toBe(false);

    const second = document.querySelector<HTMLInputElement>('#field-1')!;
    second.remove();
    attachDateTimeFormatAssistant(document, RECORD_URL);
    expect(second.hasAttribute('data-nsp-datetime-format-assistant')).toBe(false);

    attachDateTimeFormatAssistant(document, 'https://td3050000.app.netsuite.com/pages/home.shtml');
    expect(document.querySelector('[data-nsp-datetime-format-assistant-hint="1"]')).toBeNull();
    expect(document.querySelector('[data-nsp-datetime-format-assistant="1"]')).toBeNull();
  });

  it('does not attach hints to sublist table rows and never misclassifies unlabelled inputs', () => {
    document.body.innerHTML = `
      <label for="trandate">Date</label>
      <input id="trandate" name="trandate" value="2026-06-13">

      <table class="uir-machine-table" id="item_splits">
        <tr class="uir-machine-row">
          <td><input id="item_expecteddate_1" name="item_expecteddate_1" value="2026-06-14"></td>
          <td><input class="dropdownInput" value="Option A"></td>
          <td><input class="input" value="Unlabelled generic input"></td>
        </tr>
        <tr class="uir-machine-row">
          <td><input id="item_expecteddate_2" name="item_expecteddate_2" value="2026-06-15"></td>
          <td><input class="dropdownInput" value="Option B"></td>
        </tr>
      </table>

      <!-- Unrelated unlabelled inputs outside sublists -->
      <input type="text" value="Search...">
      <input class="dropdownInput" value="Select option">
    `;

    const targets = findDateTimeFormatTargets(document, RECORD_URL);
    expect(targets).toHaveLength(1);
    expect(targets[0].id).toBe('trandate');

    expect(attachDateTimeFormatAssistant(document, RECORD_URL)).toBe(1);
    expect(document.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]')).toHaveLength(1);
    expect(document.querySelector('#item_splits')?.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]')).toHaveLength(0);
  });

  it('deduplicates complex field wrappers containing both container and input elements', () => {
    document.body.innerHTML = `
      <table class="uir-field-wrapper">
        <tr>
          <td><span id="trandate_fs_lbl" class="uir-label-span">Date</span></td>
          <td>
            <span id="trandate_fs" class="uir-field-wrapper" data-fieldtype="date">
              <input type="text" id="inpt_trandate" name="inpt_trandate" class="input" value="06/13/2026">
              <input type="hidden" id="trandate" name="trandate" value="06/13/2026">
            </span>
          </td>
        </tr>
      </table>
    `;

    const targets = findDateTimeFormatTargets(document, RECORD_URL);
    // Should resolve to exactly 1 target, preferring the visible input
    expect(targets).toHaveLength(1);
    expect(targets[0].element.id).toBe('inpt_trandate');

    expect(attachDateTimeFormatAssistant(document, RECORD_URL)).toBe(1);
    // Exactly 1 hint attached, no duplicates
    expect(document.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]')).toHaveLength(1);

    // Repeated call must be strictly idempotent
    expect(attachDateTimeFormatAssistant(document, RECORD_URL)).toBe(0);
    expect(document.querySelectorAll('[data-nsp-datetime-format-assistant-hint="1"]')).toHaveLength(1);
  });
});


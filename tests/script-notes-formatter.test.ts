// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import scriptNotesFormatterEntry, {
  SCRIPT_NOTES_CANDIDATE_LIMIT,
  SCRIPT_NOTES_DEPTH_LIMIT,
  SCRIPT_NOTES_FORMAT_LIMIT,
  SCRIPT_NOTES_TEXT_LIMIT,
  buildRecordUrl,
  cleanupScriptNotesFormatter,
  formatVisibleScriptNotesWithReport,
  qualifyScriptNotesTarget,
  resolveDefaultView,
} from '../src/modules/script-notes-formatter/module.entry';
import { scriptNotesFormatterManifest } from '../src/modules/script-notes-formatter/module.manifest';

const SCRIPT_NOTES_URL = 'https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl?whence=';
const OTHER_URL = 'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=42';
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const originalExecCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');

describe('Script Notes Formatter 0.2', () => {
  it.each([
    '<p><a href="java&#x09;script:alert(1)">Details</a></p>',
    '<p><svg><a xlink:href="javascript:alert(1)">Details</a></svg></p>',
    '<p><img src="/pixel"><span style="color:red">Text</span></p>',
  ])('keeps markup in Raw log values inert: %s', (markup) => {
    document.body.innerHTML = '<table><tr><td class="uir-list-row-cell"></td></tr></table>';
    const source = JSON.stringify({ detail: markup });
    document.querySelector('td')!.textContent = source;
    formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL, 'raw');
    const raw = document.querySelector('[data-nsp-script-notes-raw="1"]')!;
    expect(raw).not.toBeNull();
    expect(raw.querySelector('a,svg,img,style,iframe')).toBeNull();
    expect(raw.querySelector('pre')?.textContent).toBe(source);
  });
  beforeEach(() => {
    localStorage.clear();
    location.href = SCRIPT_NOTES_URL;
    document.documentElement.innerHTML = '<head><title>Script Notes</title></head><body></body>';
  });

  afterEach(() => {
    localStorage.clear();
    cleanupScriptNotesFormatter(document);
    scriptNotesFormatterEntry.onDisable?.({ url: SCRIPT_NOTES_URL });
    vi.restoreAllMocks();
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
    else delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    if (originalExecCommand) Object.defineProperty(document, 'execCommand', originalExecCommand);
    else delete (document as unknown as { execCommand?: unknown }).execCommand;
    document.documentElement.innerHTML = '';
  });

  it('requires the exact authenticated same-origin NetSuite application target', () => {
    expect(qualifyScriptNotesTarget(SCRIPT_NOTES_URL, document, SCRIPT_NOTES_URL)).toMatchObject({
      allowed: true,
      url: SCRIPT_NOTES_URL,
    });
    expect(qualifyScriptNotesTarget('https://example.com/app/common/scripting/scriptnotearchive.nl', document, SCRIPT_NOTES_URL).allowed).toBe(false);
    expect(qualifyScriptNotesTarget(SCRIPT_NOTES_URL, document, `${SCRIPT_NOTES_URL}&changed=1`).reason).toContain('target changed');

    document.title = 'Notice';
    expect(qualifyScriptNotesTarget(SCRIPT_NOTES_URL, document, SCRIPT_NOTES_URL).reason).toContain('unavailable');
    document.title = 'Script Notes';
    document.body.innerHTML = '<input type="password">';
    expect(qualifyScriptNotesTarget(SCRIPT_NOTES_URL, document, SCRIPT_NOTES_URL).allowed).toBe(false);
  });

  it('formats only visible log-context JSON while preserving source text and redacting copied data', () => {
    document.body.innerHTML = `
      <table id="logs"><caption>Execution Log</caption><thead><tr><th>Details</th></tr></thead><tbody>
        <tr><td id="valid" class="uir-list-row-cell">{"recordType":"salesorder","token":"abc","url":"${SCRIPT_NOTES_URL}&token=secret#private"}</td></tr>
        <tr><td id="invalid" class="uir-list-row-cell">not json</td></tr>
      </tbody></table>
      <table id="ordinary"><tr><td id="unrelated">{"ordinary":true}</td></tr></table>
      <div hidden><span class="debuggingText">{"hidden":true}</span></div>
      <div data-nsp-workbench><span class="debuggingText">{"owned":true}</span></div>
    `;
    const source = document.getElementById('valid')!;
    const original = source.textContent;

    const report = formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);

    expect(report).toMatchObject({ formatted: 1, redactedValues: 1, supportedPage: true, truncated: false });
    expect(document.querySelectorAll('[data-nsp-script-notes-json="1"]')).toHaveLength(1);
    expect(source.firstChild?.textContent).toBe(original);
    expect(source.textContent).toContain('[redacted]');
    expect(source.querySelector(('[data-nsp-script-notes-json="1"]'))?.textContent).not.toContain('token=secret');
    expect(document.getElementById('unrelated')?.hasAttribute('data-nsp-script-note-formatted')).toBe(false);

    cleanupScriptNotesFormatter(document);
    expect(source.textContent).toBe(original);
    expect(source.hasAttribute('data-nsp-script-note-formatted')).toBe(false);
  });

  it('enforces candidate, formatted-output, text, depth, and node bounds', () => {
    document.body.innerHTML = Array.from({ length: SCRIPT_NOTES_FORMAT_LIMIT + 2 }, (_, index) =>
      `<span class="debuggingText">{"index":${index}}</span>`).join('');
    let report = formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);
    expect(report.formatted).toBe(SCRIPT_NOTES_FORMAT_LIMIT);
    expect(report.truncated).toBe(true);

    cleanupScriptNotesFormatter(document);
    document.body.innerHTML = [
      ...Array.from({ length: SCRIPT_NOTES_CANDIDATE_LIMIT + 1 }, () => '<span class="debuggingText">plain text</span>'),
      '<span class="debuggingText">{"outsideBound":true}</span>',
    ].join('');
    report = formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);
    expect(report.candidateElementsExamined).toBe(SCRIPT_NOTES_CANDIDATE_LIMIT);
    expect(report.formatted).toBe(0);
    expect(report.truncated).toBe(true);

    document.body.innerHTML = `
      <span class="debuggingText">{"tooLong":"${'x'.repeat(SCRIPT_NOTES_TEXT_LIMIT)}"}</span>
      <span class="debuggingText">${`${'{"next":'.repeat(SCRIPT_NOTES_DEPTH_LIMIT + 1)}null${'}'.repeat(SCRIPT_NOTES_DEPTH_LIMIT + 1)}`}</span>
      <span class="debuggingText">[${Array.from({ length: 2_001 }, () => '0').join(',')}]</span>
    `;
    report = formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);
    expect(report.formatted).toBe(0);
    expect(report.oversizedOrComplexExcluded).toBe(3);
  });

  it('accepts a generic search-results page only when the table has log context', () => {
    document.body.innerHTML = `
      <table><caption>Saved Search</caption><tr><th>Details</th><th>Date</th></tr>
        <tr><td>{"ok":true}</td><td>2026-08-10</td></tr>
      </table>
      <table><caption>Customers</caption><tr><th>Payload</th></tr><tr><td>{"ignored":true}</td></tr></table>
    `;
    const report = formatVisibleScriptNotesWithReport(document, OTHER_URL, OTHER_URL);
    expect(report.formatted).toBe(1);
  });

  it('shows immediate copy progress, prevents duplicate clicks, and reports completion', async () => {
    document.body.innerHTML = '<span class="debuggingText">{"ok":true}</span>';
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);
    const button = document.querySelector<HTMLButtonElement>('[data-nsp-script-notes-json="1"] button')!;
    const status = document.querySelector<HTMLElement>('[data-nsp-script-notes-json="1"] [role="status"]')!;

    button.click();
    button.click();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toBe('Copying...');
    expect(status.textContent).toBe('Copying formatted JSON...');
    expect(writeText).toHaveBeenCalledTimes(1);

    resolveCopy();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Copy');
    expect(status.textContent).toContain('Copied');
  });

  it('falls back to a temporary local selection and removes it after clipboard rejection', async () => {
    document.body.innerHTML = '<span class="debuggingText">{"fallback":true}</span>';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => { throw new Error('denied'); }) },
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);
    const button = document.querySelector<HTMLButtonElement>('[data-nsp-script-notes-json="1"] button')!;

    button.click();
    await vi.waitFor(() => expect(execCommand).toHaveBeenCalledWith('copy'));
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Copied');
  });

  it('fails closed when the source or target changes before copy', async () => {
    document.body.innerHTML = '<span class="debuggingText">{"ok":true}</span>';
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);
    const source = document.querySelector<HTMLElement>('.debuggingText')!;
    const button = source.querySelector<HTMLButtonElement>('button')!;
    const status = source.querySelector<HTMLElement>('[role="status"]')!;

    source.firstChild!.textContent = '{"changed":true}';
    button.click();
    await Promise.resolve();
    expect(writeText).not.toHaveBeenCalled();
    expect(status.textContent).toContain('source note changed');

    source.firstChild!.textContent = '{"ok":true}';
    window.history.replaceState({}, '', `${SCRIPT_NOTES_URL}&changed=1`);
    button.click();
    await Promise.resolve();
    expect(writeText).not.toHaveBeenCalled();
    expect(status.textContent).toContain('target changed');
  });

  it('formats dynamically loaded rows and removes owned UI on lifecycle disposal', async () => {
    const scope = new LifecycleScope();
    scriptNotesFormatterEntry.onEnable?.({ scope, url: SCRIPT_NOTES_URL });
    document.body.insertAdjacentHTML('beforeend', '<span class="debuggingText">{"dynamic":true}</span>');
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelectorAll('[data-nsp-script-notes-json="1"]')).toHaveLength(1);

    window.history.replaceState({}, '', OTHER_URL);
    document.title = 'Notice';
    scriptNotesFormatterEntry.onPageLoad?.({ scope, url: OTHER_URL });
    expect(document.querySelector('[data-nsp-script-notes-json="1"]')).toBeNull();

    await scope.dispose();
    expect(document.querySelector('[data-nsp-script-notes-json="1"]')).toBeNull();
    document.body.insertAdjacentHTML('beforeend', '<span class="debuggingText">{"late":true}</span>');
    await Promise.resolve();
    expect(document.querySelector('[data-nsp-script-notes-json="1"]')).toBeNull();
  });

  it('publishes the hardened module as version 0.3 with full script and deployment coverage', () => {
    expect(scriptNotesFormatterManifest.version).toBe('0.3.0');
    expect(scriptNotesFormatterManifest.defaultEnabled).toBe(false);
    expect(scriptNotesFormatterManifest.riskLevel).toBe('read');
    expect(scriptNotesFormatterManifest.matchPatterns).toEqual(
      expect.arrayContaining([
        expect.stringContaining('/app/common/scripting/script.nl*'),
        expect.stringContaining('/app/common/scripting/scriptrecord.nl*'),
        expect.stringContaining('/app/common/scripting/scriptdeployment.nl*'),
        expect.stringContaining('/app/common/scripting/scriptnotearchive.nl*'),
      ]),
    );
  });

  it('recovers truncated NetSuite execution log JSON with truncation badge and status notice', () => {
    const truncatedUserSample =
      '[{"id":10542036,"tranid":"IR0224618","memo":null,"lastmodifiedby":null},' +
      '{"id":10609500,"tranid":"IR0226574","memo":"PO 12345","lastmodifiedby":nu';

    document.body.innerHTML = `
      <div id="scriptnote__div">
        <table id="scriptnote_splits" class="listtable">
          <tr class="uir-list-headerrow">
            <td class="listheadertd">Date</td>
            <td class="listheadertd">Type</td>
            <td class="listheadertd">Title</td>
            <td class="listheadertd">Details</td>
          </tr>
          <tr class="uir-list-row-tr">
            <td class="uir-list-row-cell">12/31/2025</td>
            <td class="uir-list-row-cell">DEBUG</td>
            <td class="uir-list-row-cell">Receipts</td>
            <td id="truncated-cell" class="uir-list-row-cell">${truncatedUserSample}</td>
          </tr>
        </table>
      </div>
    `;

    const report = formatVisibleScriptNotesWithReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=77',
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=77',
    );

    expect(report.formatted).toBe(1);
    const cell = document.getElementById('truncated-cell')!;
    const details = cell.querySelector('[data-nsp-script-notes-json="1"]')!;
    expect(details).toBeTruthy();
    expect(details.querySelector('summary')?.textContent).toContain('(truncated by NetSuite)');
    expect(details.querySelector('[role="status"]')?.textContent).toContain('truncated at NetSuite log limit');
    expect(details.textContent).toContain('IR0226574');
    expect(details.textContent).toContain('[truncated]');
  });

  it('recovers truncated objects cut off inside strings or dangling property keys', () => {
    document.body.innerHTML = `
      <div class="debuggingText" id="cut-string">{"id":1,"memo":"Incomplete message text</div>
      <div class="debuggingText" id="cut-key">{"id":2,"status":</div>
    `;

    const report = formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);
    expect(report.formatted).toBe(2);

    const stringDetails = document.querySelector('#cut-string [data-nsp-script-notes-json="1"]')!;
    expect(stringDetails.querySelector('summary')?.textContent).toContain('(truncated by NetSuite)');
    expect(stringDetails.textContent).toContain('Incomplete message text... [truncated]');

    const keyDetails = document.querySelector('#cut-key [data-nsp-script-notes-json="1"]')!;
    expect(keyDetails.querySelector('summary')?.textContent).toContain('(truncated by NetSuite)');
    expect(keyDetails.textContent).toContain('[truncated]');
  });

  it('formats on subtab click when execution log becomes visible', async () => {
    const scope = new LifecycleScope();
    scriptNotesFormatterEntry.onEnable?.({ scope, url: SCRIPT_NOTES_URL });

    document.body.innerHTML = `
      <div class="uir-tab" id="scriptnotetxt">Execution Log</div>
      <div id="scriptnote__div">
        <span class="debuggingText">{"tabLoaded":true}</span>
      </div>
    `;

    const tab = document.getElementById('scriptnotetxt')!;
    tab.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await Promise.resolve();
    await Promise.resolve();

    expect(document.querySelectorAll('[data-nsp-script-notes-json="1"]')).toHaveLength(1);
    await scope.dispose();
  });

  it('formats execution log inside realistic nested NetSuite layout tables (table#div__body)', () => {
    document.body.innerHTML = `
      <table id="div__body">
        <tbody>
          <tr>
            <td>
              <div id="scriptnotetxt" class="uir-tab-content">
                <table id="scriptnote_splits" class="uir-list-table">
                  <tbody>
                    <tr class="uir-list-headerrow">
                      <td class="listheadertd">Details</td>
                    </tr>
                    <tr class="uir-list-row-tr">
                      <td id="nested-cell" class="uir-list-row-cell">{"nested":true}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    `;

    const report = formatVisibleScriptNotesWithReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1723',
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1723',
    );

    expect(report.formatted).toBe(1);
  });

  it('formats execution log inside Redwood grid structure (div[role="grid"] and [role="gridcell"])', () => {
    document.body.innerHTML = `
      <div role="grid" aria-label="Execution Log">
        <div role="row">
          <div role="columnheader">Date</div>
          <div role="columnheader">Type</div>
          <div role="columnheader">Title</div>
          <div role="columnheader">Details</div>
        </div>
        <div role="row">
          <div role="gridcell">9/8/2026</div>
          <div role="gridcell">Debug</div>
          <div role="gridcell">receipts</div>
          <div role="gridcell" id="redwood-cell">{"redwood":true,"itemCount":42}</div>
        </div>
      </div>
    `;

    const report = formatVisibleScriptNotesWithReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=12',
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=12',
    );

    expect(report.formatted).toBe(1);
    const cell = document.getElementById('redwood-cell')!;
    expect(cell.querySelector('[data-nsp-script-notes-json="1"]')).toBeTruthy();
  });

  it('resolves correct NetSuite record URLs for various standard and custom records', () => {
    expect(buildRecordUrl('createdfrom', 9969062)).toBe('/app/accounting/transactions/transaction.nl?id=9969062');
    expect(buildRecordUrl('invoice', '10542036')).toBe('/app/accounting/transactions/transaction.nl?id=10542036');
    expect(buildRecordUrl('salesorder', 12345)).toBe('/app/accounting/transactions/transaction.nl?id=12345');
    expect(buildRecordUrl('entity', 743278)).toBe('/app/common/entity/entity.nl?id=743278');
    expect(buildRecordUrl('customer', 456)).toBe('/app/common/entity/entity.nl?id=456');
    expect(buildRecordUrl('item', 789)).toBe('/app/common/item/item.nl?id=789');
    expect(buildRecordUrl('location', 249)).toBe('/app/common/other/location.nl?id=249');
    expect(buildRecordUrl('subsidiary', 4)).toBe('/app/common/other/subsidiary.nl?id=4');
    expect(buildRecordUrl('department', 12)).toBe('/app/common/other/department.nl?id=12');
    expect(buildRecordUrl('class', 104)).toBe('/app/common/other/classification.nl?id=104');
    expect(buildRecordUrl('script', 1723)).toBe('/app/common/scripting/script.nl?id=1723');
    expect(buildRecordUrl('customrecord_cseg_test', 88)).toBe('/app/common/custom/custrecordentry.nl?rectype=customrecord_cseg_test&id=88');
    expect(buildRecordUrl('unknown_random_field', 99)).toBeUndefined();
    expect(buildRecordUrl('entity', 0)).toBeUndefined();
  });

  it('renders a Redwood switch that toggles between Formatted and Raw views', () => {
    document.body.innerHTML = `
      <table id="logs">
        <tr><td class="uir-list-row-cell" id="switch-cell">{"recordType":"salesorder","entity":743278,"location":249,"items":["item:101","item:102"]}</td></tr>
      </table>
    `;

    formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);

    const container = document.querySelector('[data-nsp-script-notes-json="1"]')!;
    expect(container).toBeTruthy();

    const switchBtn = container.querySelector<HTMLElement>('[role="switch"]')!;
    const switchLabel = container.querySelector<HTMLElement>('.nsp-script-notes-switch-label')!;
    const consoleView = container.querySelector<HTMLElement>('[data-nsp-script-notes-console="1"]')!;
    const rawView = container.querySelector<HTMLElement>('[data-nsp-script-notes-raw="1"]')!;

    // Initial state: Formatted (pretty)
    expect(switchBtn.getAttribute('aria-checked')).toBe('true');
    expect(switchLabel.textContent).toBe('Formatted');
    expect(consoleView.style.display).toBe('block');
    expect(rawView.style.display).toBe('none');

    // Click switch to toggle to Raw
    switchBtn.click();
    expect(switchBtn.getAttribute('aria-checked')).toBe('false');
    expect(switchLabel.textContent).toBe('Raw');
    expect(consoleView.style.display).toBe('none');
    expect(rawView.style.display).toBe('block');

    // Toggle back via label click
    switchLabel.click();
    expect(switchBtn.getAttribute('aria-checked')).toBe('true');
    expect(switchLabel.textContent).toBe('Formatted');
    expect(consoleView.style.display).toBe('block');
    expect(rawView.style.display).toBe('none');

    // Toggle via Keyboard (Enter key)
    switchBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(switchBtn.getAttribute('aria-checked')).toBe('false');
    expect(consoleView.style.display).toBe('none');
    expect(rawView.style.display).toBe('block');
  });

  it('generates clickable record links with Redwood styling and target _blank', () => {
    document.body.innerHTML = `
      <table id="logs">
        <tr><td class="uir-list-row-cell" id="links-cell">{"entity":743278,"location":249,"subsidiary":4,"linkedDoc":"invoice:10542036"}</td></tr>
      </table>
    `;

    formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);

    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.nsp-record-link'));
    expect(links.length).toBeGreaterThanOrEqual(4);

    const entityLink = links.find((l) => l.href.includes('/app/common/entity/entity.nl?id=743278'));
    expect(entityLink).toBeTruthy();
    expect(entityLink?.target).toBe('_blank');
    expect(entityLink?.rel).toBe('noopener noreferrer');

    const locLink = links.find((l) => l.href.includes('/app/common/other/location.nl?id=249'));
    expect(locLink).toBeTruthy();

    const subLink = links.find((l) => l.href.includes('/app/common/other/subsidiary.nl?id=4'));
    expect(subLink).toBeTruthy();

    const invLink = links.find((l) => l.href.includes('/app/accounting/transactions/transaction.nl?id=10542036'));
    expect(invLink).toBeTruthy();
  });

  it('respects the defaultView setting from configuration and injects dark mode styles', () => {
    expect(resolveDefaultView({ defaultView: 'raw' })).toBe('raw');
    expect(resolveDefaultView({ defaultView: 'pretty' })).toBe('pretty');
    expect(resolveDefaultView({})).toBe('pretty');

    document.body.innerHTML = `
      <table id="logs">
        <tr><td class="uir-list-row-cell" id="raw-default-cell">{"configuredRaw":true}</td></tr>
      </table>
    `;

    formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL, 'raw');

    const container = document.querySelector('[data-nsp-script-notes-json="1"]')!;
    const switchBtn = container.querySelector<HTMLElement>('[role="switch"]')!;
    const consoleView = container.querySelector<HTMLElement>('[data-nsp-script-notes-console="1"]')!;
    const rawView = container.querySelector<HTMLElement>('[data-nsp-script-notes-raw="1"]')!;

    expect(switchBtn.getAttribute('aria-checked')).toBe('false');
    expect(consoleView.style.display).toBe('none');
    expect(rawView.style.display).toBe('block');

    const styleEl = document.getElementById('nsp-script-notes-styles');
    expect(styleEl).toBeTruthy();
    expect(styleEl?.textContent).toContain('body.dark-mode .nsp-script-notes-container');
    expect(styleEl?.textContent).toContain('[data-theme="dark"]');
    expect(styleEl?.textContent).toContain('#087994');
  });

  it('renders a single clean toolbar without button pollution and uses SVG icons', () => {
    document.body.innerHTML = `
      <table id="logs">
        <tr><td class="uir-list-row-cell">{"line1":1,"line2":2,"line3":3,"line4":4,"line5":5}</td></tr>
      </table>
    `;

    formatVisibleScriptNotesWithReport(document, SCRIPT_NOTES_URL, SCRIPT_NOTES_URL);

    const container = document.querySelector('[data-nsp-script-notes-json="1"]')!;
    const buttons = container.querySelectorAll('button');

    // Only 3 toolbar buttons: Copy, Download, Expand
    expect(buttons.length).toBe(3);
    const buttonTexts = Array.from(buttons).map((b) => b.textContent?.trim());
    expect(buttonTexts).toContain('Copy');
    expect(buttonTexts).toContain('Download');
    expect(buttonTexts).toContain('Expand');

    // Buttons contain Redwood SVG icons
    const svgs = container.querySelectorAll('svg[data-nsp-icon]');
    expect(svgs.length).toBeGreaterThanOrEqual(2);
    expect(Array.from(svgs).some((s) => s.getAttribute('data-nsp-icon') === 'copy')).toBe(true);
    expect(Array.from(svgs).some((s) => s.getAttribute('data-nsp-icon') === 'download')).toBe(true);
  });

  it('preserves native NetSuite table structure, headers, and non-detail columns (Date, Type, Title)', () => {
    document.body.innerHTML = `
      <div id="scriptnotetxt">
        <table id="scriptnote_splits" class="listtable">
          <thead>
            <tr class="uir-list-headerrow">
              <td class="listheadertd">Date</td>
              <td class="listheadertd">Type</td>
              <td class="listheadertd">Title</td>
              <td class="listheadertd">Details</td>
            </tr>
          </thead>
          <tbody>
            <tr class="uir-list-row-tr" id="row0">
              <td id="row0-date" class="uir-list-row-cell listtext">12/4/2025 10:15 am</td>
              <td id="row0-type" class="uir-list-row-cell listtext">DEBUG</td>
              <td id="row0-title" class="uir-list-row-cell listtext">Receipts</td>
              <td id="row0-details" class="uir-list-row-cell listtext">[{"id":10542036,"tranid":"IR0224618"}]</td>
            </tr>
            <tr class="uir-list-row-tr" id="row1">
              <td id="row1-date" class="uir-list-row-cell listtext">12/4/2025 10:16 am</td>
              <td id="row1-type" class="uir-list-row-cell listtext">AUDIT</td>
              <td id="row1-title" class="uir-list-row-cell listtext">Finished job</td>
              <td id="row1-details" class="uir-list-row-cell listtext">Processed 1 item successfully.</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    const report = formatVisibleScriptNotesWithReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=45',
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=45',
    );

    // Only row 0's details cell is formatted
    expect(report.formatted).toBe(1);

    // Native table element is intact
    const table = document.getElementById('scriptnote_splits')!;
    expect(table).toBeTruthy();
    expect(table.querySelectorAll('tr').length).toBe(3);

    // Headers are completely untouched
    const headers = Array.from(table.querySelectorAll('.listheadertd')).map((h) => h.textContent?.trim());
    expect(headers).toEqual(['Date', 'Type', 'Title', 'Details']);

    // Row 0 non-detail cells are completely untouched and visible
    const row0Date = document.getElementById('row0-date')!;
    const row0Type = document.getElementById('row0-type')!;
    const row0Title = document.getElementById('row0-title')!;
    expect(row0Date.textContent).toBe('12/4/2025 10:15 am');
    expect(row0Type.textContent).toBe('DEBUG');
    expect(row0Title.textContent).toBe('Receipts');
    expect(row0Date.hasAttribute('data-nsp-script-note-formatted')).toBe(false);
    expect(row0Type.hasAttribute('data-nsp-script-note-formatted')).toBe(false);
    expect(row0Title.hasAttribute('data-nsp-script-note-formatted')).toBe(false);

    // All row 0 cells are vertically aligned to top
    expect(row0Date.style.verticalAlign).toBe('top');
    expect(row0Type.style.verticalAlign).toBe('top');
    expect(row0Title.style.verticalAlign).toBe('top');

    // Row 0 details cell has the formatted console injected inside it
    const row0Details = document.getElementById('row0-details')!;
    expect(row0Details.getAttribute('data-nsp-script-note-formatted')).toBe('1');
    expect(row0Details.querySelector('[data-nsp-script-notes-json="1"]')).toBeTruthy();
    expect(row0Details.querySelector('.nsp-script-notes-console')?.textContent).toContain('IR0224618');

    // Row 1 cells are completely untouched (plain text detail)
    const row1Details = document.getElementById('row1-details')!;
    expect(row1Details.hasAttribute('data-nsp-script-note-formatted')).toBe(false);
    expect(row1Details.textContent).toBe('Processed 1 item successfully.');
  });

  it('rejects outer layout table cells containing nested tables to prevent swallowing the subtab table', () => {
    document.body.innerHTML = `
      <table id="outer_layout_table">
        <tr>
          <td id="outer_layout_td">
            <div id="scriptnotetxt">
              <table id="scriptnote_splits" class="listtable">
                <tr class="uir-list-headerrow">
                  <td class="listheadertd">Date</td>
                  <td class="listheadertd">Type</td>
                  <td class="listheadertd">Title</td>
                  <td class="listheadertd">Details</td>
                </tr>
                <tr class="uir-list-row-tr">
                  <td class="uir-list-row-cell">12/4/2025</td>
                  <td class="uir-list-row-cell">DEBUG</td>
                  <td class="uir-list-row-cell">Test</td>
                  <td id="inner_detail_td" class="uir-list-row-cell">[{"nestedValid":1}]</td>
                </tr>
              </table>
            </div>
          </td>
        </tr>
      </table>
    `;

    const report = formatVisibleScriptNotesWithReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=99',
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=99',
    );

    expect(report.formatted).toBe(1);

    // Outer layout TD must NOT be formatted
    const outerTd = document.getElementById('outer_layout_td')!;
    expect(outerTd.hasAttribute('data-nsp-script-note-formatted')).toBe(false);
    expect(outerTd.querySelector('#scriptnote_splits')).toBeTruthy();

    // Only inner detail TD is formatted
    const innerTd = document.getElementById('inner_detail_td')!;
    expect(innerTd.getAttribute('data-nsp-script-note-formatted')).toBe('1');
    expect(innerTd.querySelector('[data-nsp-script-notes-json="1"]')).toBeTruthy();
  });

  it('does not format non-detail columns even if their content happens to be valid JSON', () => {
    document.body.innerHTML = `
      <div id="scriptnotetxt">
        <table id="scriptnote_splits" class="listtable">
          <tr class="uir-list-headerrow">
            <td class="listheadertd">Date</td>
            <td class="listheadertd">Type</td>
            <td class="listheadertd">Title</td>
            <td class="listheadertd">Details</td>
          </tr>
          <tr class="uir-list-row-tr">
            <td class="uir-list-row-cell">12/4/2025</td>
            <td class="uir-list-row-cell">DEBUG</td>
            <td id="json-title" class="uir-list-row-cell">{"titleKey":"titleValue"}</td>
            <td id="json-details" class="uir-list-row-cell">{"payloadKey":"payloadValue"}</td>
          </tr>
        </table>
      </div>
    `;

    const report = formatVisibleScriptNotesWithReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=45',
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=45',
    );

    // Only the details column is formatted, Title column is ignored
    expect(report.formatted).toBe(1);
    expect(document.getElementById('json-title')?.hasAttribute('data-nsp-script-note-formatted')).toBe(false);
    expect(document.getElementById('json-title')?.textContent).toBe('{"titleKey":"titleValue"}');
    expect(document.getElementById('json-details')?.getAttribute('data-nsp-script-note-formatted')).toBe('1');
  });
});



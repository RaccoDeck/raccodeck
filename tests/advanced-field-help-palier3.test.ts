// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { runPageBridgeCommand, runReadOnlySuiteQl } from '../src/core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { beginHighRiskAction, completeHighRiskAction } from '../src/core/storage/write-power-mode';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import {
  renderAdvancedFieldHelpRedwoodPopup,
  detachAdvancedFieldHelpEnhancer,
  detectSublistContext,
  fetchSublistMachineAuditHistory,
  parseSystemNotesPagination,
} from '../src/modules/advanced-field-help-panel/module.entry';
import { disposeLocaleRuntime, initializeLocale } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/page-bridge/page-bridge', () => ({
  runPageBridgeCommand: vi.fn(),
  runReadOnlySuiteQl: vi.fn(),
}));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({
  runRecordWriteOperation: vi.fn(),
}));
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(async () => undefined),
  completeHighRiskAction: vi.fn(async () => undefined),
}));

const RECORD_VIEW_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';

describe('Advanced Field Help - Palier 3: SuiteQL Audit, Sublists & View Mode Direct Edit', () => {
  let scope: LifecycleScope;

  beforeEach(async () => {
    scope = new LifecycleScope();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('External reads unavailable in this synthetic fixture')));
    vi.mocked(runPageBridgeCommand).mockReset().mockResolvedValue({ ok: false, error: 'Unavailable transport' });
    vi.mocked(runReadOnlySuiteQl).mockReset().mockResolvedValue({ ok: false, error: 'Unavailable SuiteQL' });
    vi.mocked(runRecordWriteOperation).mockReset();
    vi.mocked(beginHighRiskAction).mockImplementation(async input => createHighRiskAuditEntryV2({ ...input, status: 'intent-recorded', result: 'Intent recorded; execution pending.' }));
    vi.mocked(completeHighRiskAction).mockImplementation(async (intent, outcome) => createHighRiskAuditEntryV2({
      actionId: intent.actionId, featureId: intent.featureId, id: intent.id, operation: intent.operation, pageUrl: intent.pageUrl,
      target: intent.targetLabel, targetUrl: intent.targetUrl, role: intent.role, riskLevel: intent.riskLevel,
      status: outcome.status, result: outcome.result, safeguards: outcome.safeguards ?? intent.safeguards,
    }));
    await initializeLocale();
  });

  afterEach(async () => {
    await scope.dispose();
    detachAdvancedFieldHelpEnhancer();
    disposeLocaleRuntime();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  describe('detectSublistContext', () => {
    it('detects sublistId and 0-based lineIndex from row id with _row_ pattern', () => {
      document.body.innerHTML = `
        <table>
          <tr id="item_row_1">
            <td><input id="item_rate" value="100"></td>
          </tr>
        </table>
      `;
      const input = document.getElementById('item_rate')!;
      const context = detectSublistContext(input);
      expect(context.sublistId).toBe('item');
      expect(context.lineIndex).toBe(0);
    });

    it('detects sublistId and lineIndex from row id with itemrow pattern', () => {
      document.body.innerHTML = `
        <table>
          <tr id="expenserow5">
            <td><span id="expense_amount">50.00</span></td>
          </tr>
        </table>
      `;
      const span = document.getElementById('expense_amount')!;
      const context = detectSublistContext(span);
      expect(context.sublistId).toBe('expense');
      expect(context.lineIndex).toBe(4);
    });

    it('falls back to machine table attributes when row id does not follow pattern', () => {
      document.body.innerHTML = `
        <table class="uir-machine-table" data-sublist-id="line">
          <thead><tr><th>Col</th></tr></thead>
          <tbody>
            <tr class="uir-machine-row">
              <td><input id="custcol_memo"></td>
            </tr>
          </tbody>
        </table>
      `;
      const input = document.getElementById('custcol_memo')!;
      const context = detectSublistContext(input);
      expect(context.sublistId).toBe('line');
    });

    it('returns empty object when element is not inside a sublist', () => {
      document.body.innerHTML = '<div class="uir-field"><input id="memo"></div>';
      const input = document.getElementById('memo')!;
      expect(detectSublistContext(input)).toEqual({});
    });
  });

  describe('Sublist Field Runtime & Overview display', () => {
    it('passes sublistId and lineIndex to page-bridge and displays them in Overview', async () => {
      (window as any).happyDOM.setURL(RECORD_VIEW_URL);
      document.body.innerHTML = `
        <table>
          <tr id="item_row_2">
            <td>
              <span id="item_rate_fs_lbl">Rate</span>
              <span id="item_rate_val">25.00</span>
              <button id="item_rate_help" data-help-field="item_rate">Help</button>
            </td>
          </tr>
        </table>
      `;
      const label = document.getElementById('item_rate_fs_lbl')!;
      const value = document.getElementById('item_rate_val')!;
      const marker = document.getElementById('item_rate_help')!;

      vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
        ok: true,
        data: {
          fieldId: 'item_rate',
          value: '25.00',
          text: '25.00',
          sublistId: 'item',
          lineIndex: 1,
          options: [],
          recordId: '42',
          recordType: 'salesorder',
        },
      });

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        {
          id: 'item_rate',
          fieldKind: 'number',
          label: 'Rate',
          value: '25.00',
          labelElement: label,
          valueElement: value,
          uiMode: 'classic',
        },
        marker,
        { url: RECORD_VIEW_URL, scope },
      );
      document.body.append(popup);
      const root = popup.shadowRoot!;

      await vi.waitFor(() => {
        expect(runPageBridgeCommand).toHaveBeenCalledWith(
          'fieldHelpSnapshot',
          { fieldId: 'item_rate', sublistId: 'item', lineIndex: 1 },
          4500,
        );
      });

      const details = root.querySelector('.nsp-afh__field-list')!;
      expect(details.textContent).toContain('Sublistitem');
      expect(details.textContent).toContain('Line2');
    });
  });

  describe('SuiteQL Audit Tab', () => {
    it('renders audit history rows from SuiteQL systemnote query', async () => {
      (window as any).happyDOM.setURL(RECORD_VIEW_URL);
      document.body.innerHTML = `
        <label id="memo_fs_lbl">Memo</label>
        <span id="memo_val">Initial text</span>
        <button id="memo_help" data-help-field="memo">Help</button>
      `;

      vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
        ok: true,
        data: {
          fieldId: 'memo',
          value: 'Initial text',
          text: 'Initial text',
          options: [],
          recordId: '42',
          recordType: 'salesorder',
        },
      });

      vi.mocked(runReadOnlySuiteQl).mockResolvedValueOnce({
        ok: true,
        data: {
          columns: ['date', 'name', 'role', 'oldvalue', 'newvalue'],
          rows: [
            {
              date: '2026-09-15 14:30',
              name: 'Jane Doe',
              role: 'Administrator',
              oldvalue: 'Draft',
              newvalue: 'Initial text',
            },
          ],
        },
      });

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        {
          id: 'memo',
          fieldKind: 'text',
          label: 'Memo',
          value: 'Initial text',
          labelElement: document.getElementById('memo_fs_lbl')!,
          valueElement: document.getElementById('memo_val')!,
          uiMode: 'classic',
        },
        document.getElementById('memo_help')!,
        { url: RECORD_VIEW_URL, scope },
      );
      document.body.append(popup);
      const root = popup.shadowRoot!;

      await vi.waitFor(() => {
        const auditTab = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-audit"]');
        expect(auditTab).not.toBeNull();
        expect(auditTab?.hidden).toBe(false);
      });

      const auditTab = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-audit"]')!;
      auditTab.click();

      await vi.waitFor(() => {
        expect(runReadOnlySuiteQl).toHaveBeenCalledTimes(1);
      });

      const callArg = vi.mocked(runReadOnlySuiteQl).mock.calls[0][0];
      expect(callArg).toContain('systemnote');
      expect(callArg).toContain('recordid = 42');
      expect(callArg).toContain('BUILTIN.DF');

      await vi.waitFor(() => {
        const rows = root.querySelectorAll('.nsp-afh__audit tbody tr');
        expect(rows).toHaveLength(1);
        expect(rows[0].textContent).toContain('Jane Doe');
        expect(rows[0].textContent).toContain('Administrator');
        expect(rows[0].textContent).toContain('Draft');
        expect(rows[0].textContent).toContain('Initial text');
      });
    });

    it('displays empty message when SuiteQL returns zero rows', async () => {
      (window as any).happyDOM.setURL(RECORD_VIEW_URL);
      document.body.innerHTML = `
        <label id="memo_fs_lbl">Memo</label>
        <span id="memo_val">Initial text</span>
        <button id="memo_help" data-help-field="memo">Help</button>
      `;

      vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
        ok: true,
        data: {
          fieldId: 'memo',
          value: 'Initial text',
          text: 'Initial text',
          options: [],
          recordId: '42',
          recordType: 'salesorder',
        },
      });

      vi.mocked(runReadOnlySuiteQl).mockResolvedValueOnce({
        ok: true,
        data: {
          columns: ['date', 'name', 'role', 'oldvalue', 'newvalue'],
          rows: [],
        },
      });

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        {
          id: 'memo',
          fieldKind: 'text',
          label: 'Memo',
          value: 'Initial text',
          labelElement: document.getElementById('memo_fs_lbl')!,
          valueElement: document.getElementById('memo_val')!,
          uiMode: 'classic',
        },
        document.getElementById('memo_help')!,
        { url: RECORD_VIEW_URL, scope },
      );
      document.body.append(popup);
      const root = popup.shadowRoot!;

      await vi.waitFor(() => {
        expect(root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-audit"]')?.hidden).toBe(false);
      });

      root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-audit"]')!.click();

      await vi.waitFor(() => {
        const status = root.querySelector('.nsp-afh__audit-status');
        expect(status?.textContent).toContain('No audit history found');
      });
    });

    it('loads audit history directly via fieldHelpAuditHistory page bridge search when available', async () => {
      (window as any).happyDOM.setURL(RECORD_VIEW_URL);
      document.body.innerHTML = `
        <label id="memo_fs_lbl">Memo</label>
        <span id="memo_val">Initial text</span>
        <button id="memo_help" data-help-field="memo">Help</button>
      `;

      vi.mocked(runPageBridgeCommand).mockImplementation(async (command: string) => {
        if (command === 'fieldHelpSnapshot') {
          return {
            ok: true,
            data: {
              fieldId: 'memo',
              value: 'Initial text',
              text: 'Initial text',
              options: [],
              recordId: '42',
              recordType: 'salesorder',
            },
          };
        }
        if (command === 'fieldHelpAuditHistory') {
          return {
            ok: true,
            data: [
              {
                date: '2026-09-20 10:00',
                name: 'Jane Doe',
                role: 'Administrator',
                fieldname: 'Memo',
                oldvalue: 'Old Memo',
                newvalue: 'Initial text',
              },
            ],
          };
        }
        return { ok: false, error: 'Unknown command' };
      });

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        {
          id: 'memo',
          fieldKind: 'text',
          label: 'Memo',
          value: 'Initial text',
          labelElement: document.getElementById('memo_fs_lbl')!,
          valueElement: document.getElementById('memo_val')!,
          uiMode: 'classic',
        },
        document.getElementById('memo_help')!,
        { url: RECORD_VIEW_URL, scope },
      );
      document.body.append(popup);
      const root = popup.shadowRoot!;

      await vi.waitFor(() => {
        expect(root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-audit"]')?.hidden).toBe(false);
      });

      root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-audit"]')!.click();

      await vi.waitFor(() => {
        const rows = root.querySelectorAll('.nsp-afh__audit tbody tr');
        expect(rows.length).toBe(1);
        expect(rows[0].textContent).toContain('Jane Doe');
        expect(rows[0].textContent).toContain('Old Memo');
        expect(rows[0].textContent).toContain('Initial text');
      });
      expect(runReadOnlySuiteQl).not.toHaveBeenCalled();
    });

    it('fetches and parses native sublist machine response correctly with 6-column filtered table', async () => {
      const mockResponseHtml = `
document.getElementById('systemnotes__div').innerHTML = slave_machines['systemnotes'];

var opt;
var sel = window.getFormElementViaFormName('systemnotes_main_form', 'systemnotesrange');
disableSelect(sel, true, window);
deleteAllSelectOptions(sel);addSelectOption(window.document,sel,'1 to 1 of 1','0',true,window);
disableSelect(sel, false, window);
window.showFieldAndLabel('systemnotes_systemnotesrange_fs', false);window.setFieldAndLabelVisibility('systemnotes_systemnotesrange_fs', true);

NS.form.setInited(true);
window.status = '';

<machine name='systemnotes'>
<table id="systemnotes__tab" border="0" cellspacing="0" class="listtable listborder openList uir-list-table" cellpadding='0' width='100%'><thead>
<tr class='uir-list-headerrow'>
<td data-label='Date'><div class="listheader">Date</div></td>
<td data-label='Set by'><div class="listheader">Set by</div></td>
<td data-label='Context'><div class="listheader">Context</div></td>
<td data-label='Type'><div class="listheader">Type</div></td>
<td data-label='Old Value'><div class="listheader">Old Value</div></td>
<td data-label='New Value'><div class="listheader">New Value</div></td>
</tr>
</thead>
<tr class='uir-list-row-tr uir-list-row-even' id='systemnotesrow0'>
<td class="listtext uir-list-row-cell">9/9/2025 14:31</td>
<td class="listtext uir-list-row-cell">-System-</td>
<td class="listtext uir-list-row-cell">Script (Map/Reduce)</td>
<td class="listtext uir-list-row-cell">Set</td>
<td class="listtext uir-list-row-cell">&nbsp;</td>
<td class="listtext uir-list-row-cell">ACS - 1300000 Acme Creative Examples, Inc.</td>
</tr>
</table>
</machine>
      `;

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        text: async () => mockResponseHtml,
      });
      global.fetch = fetchMock;

      const result = await fetchSublistMachineAuditHistory(
        'https://1234567.app.netsuite.com/app/common/custom/custrecordentry.nl?cf=1567&rectype=4218&id=1169317',
        'custrecord_bits_subscription_main',
        'Subscription Main',
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const requestedUrl = new URL(fetchMock.mock.calls[0][0]);
      expect(requestedUrl.searchParams.get('machine')).toBe('systemnotes');
      expect(requestedUrl.searchParams.get('si_searchid')).toBe('-2300');
      expect(requestedUrl.searchParams.get('si_SystemNote_FIELD')).toBe('CUSTRECORD_BITS_SUBSCRIPTION_MAIN');

      expect(result.rows.length).toBe(1);
      expect(result.rows[0].date).toBe('9/9/2025 14:31');
      expect(result.rows[0].name).toBe('-System-');
      expect(result.rows[0].context).toBe('Script (Map/Reduce)');
      expect(result.rows[0].type).toBe('Set');
      expect(result.rows[0].role).toBe('Set • Script (Map/Reduce)');
      expect(result.rows[0].oldvalue).toBe('');
      expect(result.rows[0].newvalue).toBe('ACS - 1300000 Acme Creative Examples, Inc.');
    });

    it('parses system notes pagination metadata correctly', () => {
      const sampleMultiPageScript = `
document.getElementById('systemnotes__div').innerHTML = slave_machines['systemnotes'];

var opt;
var sel = window.getFormElementViaFormName('systemnotes_main_form', 'systemnotesrange');
disableSelect(sel, true, window);
deleteAllSelectOptions(sel);addSelectOption(window.document,sel,'1 to 25 of 36','0',true,window);
addSelectOption(window.document,sel,'26 to 36 of 36','1',false,window);
disableSelect(sel, false, window);
      `;

      const pagination = parseSystemNotesPagination(sampleMultiPageScript);
      expect(pagination.pageIndex).toBe(0);
      expect(pagination.totalPages).toBe(2);
      expect(pagination.totalCount).toBe(36);
      expect(pagination.pageLabel).toBe('1 to 25 of 36');
      expect(pagination.options.length).toBe(2);
      expect(pagination.options[0]).toEqual({ label: '1 to 25 of 36', index: 0, selected: true });
      expect(pagination.options[1]).toEqual({ label: '26 to 36 of 36', index: 1, selected: false });
    });

    it('prefers native sublist machine request over SuiteQL and bridge search and renders 6 columns and pagination', async () => {
      (window as any).happyDOM.setURL(RECORD_VIEW_URL);
      document.body.innerHTML = `
        <label id="memo_fs_lbl">Memo</label>
        <span id="memo_val">Initial text</span>
        <button id="memo_help" data-help-field="memo">Help</button>
      `;

      const page1Html = `
document.getElementById('systemnotes__div').innerHTML = slave_machines['systemnotes'];
deleteAllSelectOptions(sel);addSelectOption(window.document,sel,'1 to 25 of 36','0',true,window);
addSelectOption(window.document,sel,'26 to 36 of 36','1',false,window);
<machine name='systemnotes'>
<table id="systemnotes__tab" class="uir-list-table"><thead>
<tr class='uir-list-headerrow'>
<td data-label='Date'>Date</td>
<td data-label='Set by'>Set by</td>
<td data-label='Context'>Context</td>
<td data-label='Type'>Type</td>
<td data-label='Old Value'>Old Value</td>
<td data-label='New Value'>New Value</td>
</tr>
</thead>
<tr class='uir-list-row-tr' id='systemnotesrow0'>
<td>9/20/2026 0:31</td>
<td>Example, Tester</td>
<td>UI</td>
<td>Change</td>
<td>2044375</td>
<td>2045623</td>
</tr>
</table>
</machine>
      `;

      const page2Html = `
document.getElementById('systemnotes__div').innerHTML = slave_machines['systemnotes'];
deleteAllSelectOptions(sel);addSelectOption(window.document,sel,'1 to 25 of 36','0',false,window);
addSelectOption(window.document,sel,'26 to 36 of 36','1',true,window);
<machine name='systemnotes'>
<table id="systemnotes__tab" class="uir-list-table"><thead>
<tr class='uir-list-headerrow'>
<td data-label='Date'>Date</td>
<td data-label='Set by'>Set by</td>
<td data-label='Context'>Context</td>
<td data-label='Type'>Type</td>
<td data-label='Old Value'>Old Value</td>
<td data-label='New Value'>New Value</td>
</tr>
</thead>
<tr class='uir-list-row-tr' id='systemnotesrow1'>
<td>9/15/2026 21:05</td>
<td>Example, Tester</td>
<td>Script (User Event)</td>
<td>Change</td>
<td>19.25</td>
<td>20.25</td>
</tr>
</table>
</machine>
      `;

      const fetchMock = vi.fn().mockImplementation(async (input: string) => {
        const urlStr = String(input);
        const urlObj = new URL(urlStr);
        const si = urlObj.searchParams.get('si');
        return {
          ok: true,
          text: async () => (si === '1' ? page2Html : page1Html),
        };
      });
      global.fetch = fetchMock;

      vi.mocked(runPageBridgeCommand).mockImplementation(async (command: string) => {
        if (command === 'fieldHelpSnapshot') {
          return {
            ok: true,
            data: {
              fieldId: 'memo',
              value: 'Initial text',
              text: 'Initial text',
              options: [],
              recordId: '42',
              recordType: 'salesorder',
            },
          };
        }
        return { ok: false, error: 'Should not be called for audit' };
      });

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        {
          id: 'memo',
          fieldKind: 'text',
          label: 'Memo',
          value: 'Initial text',
          labelElement: document.getElementById('memo_fs_lbl')!,
          valueElement: document.getElementById('memo_val')!,
          uiMode: 'classic',
        },
        document.getElementById('memo_help')!,
        { url: RECORD_VIEW_URL, scope },
      );
      document.body.append(popup);
      const root = popup.shadowRoot!;

      await vi.waitFor(() => {
        expect(root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-audit"]')?.hidden).toBe(false);
      });

      root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-audit"]')!.click();

      // Verify 6 columns rendered in row 1
      await vi.waitFor(() => {
        const rows = root.querySelectorAll('.nsp-afh__audit tbody tr');
        expect(rows.length).toBe(1);
        const cells = rows[0].querySelectorAll('td');
        expect(cells.length).toBe(6);
        expect(cells[0].textContent).toBe('9/20/2026 0:31');
        expect(cells[1].textContent).toBe('Example, Tester');
        expect(cells[2].textContent).toBe('UI');
        expect(cells[3].textContent).toBe('Change');
        expect(cells[4].textContent).toBe('2044375');
        expect(cells[5].textContent).toBe('2045623');
      });

      // Verify pagination UI
      const paginationContainer = root.querySelector<HTMLElement>('[data-testid="advanced-field-help-audit-pagination"]');
      expect(paginationContainer).toBeTruthy();
      expect(paginationContainer!.style.display).toBe('flex');

      const prevBtn = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-audit-prev"]');
      const nextBtn = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-audit-next"]');
      const pageInfo = root.querySelector<HTMLElement>('[data-testid="advanced-field-help-audit-page-info"]');
      const pageSelect = root.querySelector<HTMLSelectElement>('[data-testid="advanced-field-help-audit-page-select"]');

      expect(prevBtn?.disabled).toBe(true);
      expect(nextBtn?.disabled).toBe(false);
      expect(pageInfo?.textContent).toBe('1 to 25 of 36');
      expect(pageSelect?.children.length).toBe(2);

      // Click Next to navigate to page 2
      nextBtn!.click();

      await vi.waitFor(() => {
        const rows = root.querySelectorAll('.nsp-afh__audit tbody tr');
        expect(rows.length).toBe(1);
        const cells = rows[0].querySelectorAll('td');
        expect(cells[0].textContent).toBe('9/15/2026 21:05');
        expect(cells[2].textContent).toBe('Script (User Event)');
        expect(cells[4].textContent).toBe('19.25');
        expect(cells[5].textContent).toBe('20.25');
      });

      expect(prevBtn?.disabled).toBe(false);
      expect(nextBtn?.disabled).toBe(true);
      expect(pageInfo?.textContent).toBe('26 to 36 of 36');

      expect(runReadOnlySuiteQl).not.toHaveBeenCalled();
    });
  });

  describe('Code Tab and Command Center shortcuts', () => {
    it('renders Open in Scratchpad button and Command Center tools list', async () => {
      (window as any).happyDOM.setURL(RECORD_VIEW_URL);
      document.body.innerHTML = `
        <label id="memo_fs_lbl">Memo</label>
        <span id="memo_val">Test memo</span>
        <button id="memo_help" data-help-field="memo">Help</button>
      `;

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        {
          id: 'memo',
          fieldKind: 'text',
          label: 'Memo',
          value: 'Test memo',
          labelElement: document.getElementById('memo_fs_lbl')!,
          valueElement: document.getElementById('memo_val')!,
          uiMode: 'classic',
        },
        document.getElementById('memo_help')!,
        { url: RECORD_VIEW_URL, scope },
      );
      document.body.append(popup);
      const root = popup.shadowRoot!;

      root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-code"]')!.click();

      const openSuiteQlBtn = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-code-open-suiteql"]');
      expect(openSuiteQlBtn).not.toBeNull();

      openSuiteQlBtn!.click();
      expect(sessionStorage.getItem('nsp_pending_suiteql_query')).toContain('SELECT id, memo FROM');

      await vi.waitFor(() => {
        const ccToolsCard = root.querySelector('.nsp-afh__cc-tools-card');
        expect(ccToolsCard).not.toBeNull();
        expect(ccToolsCard?.textContent).toContain('Command Center Tools');
        expect(ccToolsCard?.textContent).toContain('SuiteQL Scratchpad');
      });
    });
  });

  describe('Badge standardization', () => {
    it('renders ID and Value badges with standardized badge-tag classes', () => {
      (window as any).happyDOM.setURL(RECORD_VIEW_URL);
      document.body.innerHTML = `
        <label id="memo_fs_lbl">Memo</label>
        <span id="memo_val">Test value</span>
        <button id="memo_help" data-help-field="memo">Help</button>
      `;

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        {
          id: 'memo',
          fieldKind: 'text',
          label: 'Memo',
          value: 'Test value',
          labelElement: document.getElementById('memo_fs_lbl')!,
          valueElement: document.getElementById('memo_val')!,
          uiMode: 'classic',
        },
        document.getElementById('memo_help')!,
        { url: RECORD_VIEW_URL, scope },
      );
      document.body.append(popup);
      const root = popup.shadowRoot!;

      const idTag = root.querySelector('.nsp-afh__id-tag');
      expect(idTag).not.toBeNull();
      expect(idTag?.classList.contains('nsp-afh__badge-tag')).toBe(true);

      const valTag = root.querySelector('.nsp-afh__val-tag');
      expect(valTag).not.toBeNull();
      expect(valTag?.classList.contains('nsp-afh__badge-tag')).toBe(true);
    });
  });

  describe('Direct Edit in View mode', () => {
    it('provides a direct edit control in View mode that dispatches runRecordWriteOperation after confirmation', async () => {
      (window as any).happyDOM.setURL(RECORD_VIEW_URL);
      document.body.innerHTML = `
        <label id="memo_fs_lbl">Memo</label>
        <span id="memo_val">Current View Memo</span>
        <button id="memo_help" data-help-field="memo">Help</button>
      `;

      vi.mocked(runPageBridgeCommand).mockResolvedValueOnce({
        ok: true,
        data: {
          fieldId: 'memo',
          value: 'Current View Memo',
          text: 'Current View Memo',
          options: [],
          recordId: '42',
          recordType: 'salesorder',
        },
      });

      vi.mocked(runRecordWriteOperation).mockResolvedValueOnce({
        ok: true,
        data: {
          kind: 'bodyField',
          recordId: '42',
          recordType: 'salesorder',
          fieldId: 'memo',
          beforeValue: 'Current View Memo',
          afterValue: 'Updated via Direct Edit',
        },
      } as any);

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        {
          id: 'memo',
          fieldKind: 'text',
          label: 'Memo',
          value: 'Current View Memo',
          labelElement: document.getElementById('memo_fs_lbl')!,
          valueElement: document.getElementById('memo_val')!,
          uiMode: 'classic',
        },
        document.getElementById('memo_help')!,
        { url: RECORD_VIEW_URL, scope },
      );
      document.body.append(popup);
      const root = popup.shadowRoot!;

      const directEditBtn = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-view-edit"]');
      expect(directEditBtn).not.toBeNull();

      await vi.waitFor(() => {
        expect(root.querySelector('.nsp-afh__field-list')?.textContent).toContain('salesorder');
      });

      // Open the inline editor
      directEditBtn!.click();

      const input = root.querySelector<HTMLInputElement>('[data-testid="advanced-field-help-view-edit-input"]')!;
      const submitBtn = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-view-edit-submit"]')!;

      expect(input).not.toBeNull();
      expect(input.value).toBe('Current View Memo');
      expect(root.querySelector('[data-testid="advanced-field-help-tab-actions"]')?.getAttribute('aria-selected')).toBe('true');
      expect(root.querySelector<HTMLElement>('[data-testid="advanced-field-help-panel-actions"]')?.hidden).toBe(false);
      expect(root.activeElement).toBe(input);
      expect(runRecordWriteOperation).not.toHaveBeenCalled();

      // Change input value
      input.value = 'Updated via Direct Edit';

      // Mock confirmation modal
      const confirmMock = vi.fn().mockReturnValue(true);
      window.confirm = confirmMock;

      // Submit direct edit
      submitBtn.click();

      await vi.waitFor(() => {
        expect(confirmMock).toHaveBeenCalledTimes(1);
        expect(runRecordWriteOperation).toHaveBeenCalledWith(expect.objectContaining({
          kind: 'fieldHelpScopedWrite', mutation: expect.objectContaining({
          value: 'Updated via Direct Edit',
          beforeValue: 'Current View Memo',
          fieldId: 'memo',
          kind: 'fieldHelpViewValue',
          recordId: '42',
          recordType: 'salesorder',
          url: RECORD_VIEW_URL,
          }),
        }));
      });

      // Verify the value in the panel was updated
      await vi.waitFor(() => {
        const currentValue = root.querySelector('.nsp-afh__current-value');
        expect(currentValue?.textContent).toContain('Updated via Direct Edit');
        const status = root.querySelector('.nsp-afh__status');
        expect(status?.textContent).toContain('successfully');
      });
    });

    it('reloads options in EDIT mode when options tab is clicked and initially empty', async () => {
      const RECORD_EDIT_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T';
      (window as any).happyDOM.setURL(RECORD_EDIT_URL);
      document.body.innerHTML = `
        <label id="subsidiary_fs_lbl">Subsidiary</label>
        <div id="subsidiary_fs"></div>
        <button id="subsidiary_help" data-help-field="subsidiary">Help</button>
      `;

      let snapshotCalls = 0;
      vi.mocked(runPageBridgeCommand).mockImplementation(async (command: string) => {
        if (command === 'fieldHelpSnapshot') {
          snapshotCalls++;
          return {
            ok: true,
            data: {
              fieldId: 'subsidiary',
              value: '1',
              text: 'Headquarters',
              options: snapshotCalls === 1 ? [] : [
                { value: '1', text: 'Headquarters' },
                { value: '2', text: 'France Sub' },
              ],
              recordId: '42',
              recordType: 'salesorder',
            },
          };
        }
        return { ok: false, error: 'unknown command' };
      });

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        {
          id: 'subsidiary',
          fieldKind: 'select',
          label: 'Subsidiary',
          value: '1',
          labelElement: document.getElementById('subsidiary_fs_lbl')!,
          valueElement: document.getElementById('subsidiary_fs')!,
          uiMode: 'classic',
        },
        document.getElementById('subsidiary_help')!,
        { url: RECORD_EDIT_URL, scope },
      );
      document.body.append(popup);
      const root = popup.shadowRoot!;

      await vi.waitFor(() => {
        expect(runPageBridgeCommand).toHaveBeenCalledTimes(1);
      });

      const optionsTab = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-options"]')!;
      expect(optionsTab.hidden).toBe(false);

      optionsTab.click();

      await vi.waitFor(() => {
        expect(runPageBridgeCommand).toHaveBeenCalledTimes(2);
        expect(root.querySelectorAll('.nsp-afh__options tbody tr')).toHaveLength(2);
      });
      expect(root.querySelector('.nsp-afh__options')?.textContent).toContain('France Sub');
    });
  });
});

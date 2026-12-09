// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  computeWordDiff,
  buildAuditRowsCsv,
  exportAuditRowsToCsv,
  renderAdvancedFieldHelpRedwoodPopup,
} from '../src/modules/advanced-field-help-panel/module.entry';
import type { NetSuiteFieldReference } from '../src/core/netsuite/dom-fields';
import * as pageBridge from '../src/core/page-bridge/page-bridge';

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
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(async () => undefined),
  completeHighRiskAction: vi.fn(async () => undefined),
}));

describe('Advanced Field Help - Audit Diff & CSV Export', () => {
  let scope: LifecycleScope;

  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42');
    vi.mocked(pageBridge.runPageBridgeCommand).mockReset().mockResolvedValue({ ok: false, error: 'Synthetic fixture runtime transport unavailable' });
    scope = new LifecycleScope();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('External reads unavailable in this synthetic fixture')));
  });

  afterEach(async () => {
    await scope.dispose();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  describe('computeWordDiff', () => {
    it('returns empty array when both inputs are empty', () => {
      expect(computeWordDiff('', '')).toEqual([]);
    });

    it('returns single same token for identical strings', () => {
      const diff = computeWordDiff('Pending Approval', 'Pending Approval');
      expect(diff).toEqual([{ type: 'same', text: 'Pending Approval' }]);
    });

    it('returns added token for pure addition', () => {
      const diff = computeWordDiff('', 'New Text');
      expect(diff).toEqual([{ type: 'added', text: 'New Text' }]);
    });

    it('returns removed token for pure deletion', () => {
      const diff = computeWordDiff('Old Text', '');
      expect(diff).toEqual([{ type: 'removed', text: 'Old Text' }]);
    });

    it('detects word-level replacement with removed and added tokens', () => {
      const diff = computeWordDiff('Pending Approval', 'Approved');
      expect(diff.some((t) => t.type === 'removed' && t.text.includes('Pending Approval'))).toBe(true);
      expect(diff.some((t) => t.type === 'added' && t.text.includes('Approved'))).toBe(true);
    });

    it('preserves matching words and tags changes', () => {
      const diff = computeWordDiff('Order #100 created', 'Order #200 created');
      expect(diff.some((t) => t.type === 'same' && t.text.includes('Order'))).toBe(true);
      expect(diff.some((t) => t.type === 'removed' && t.text.includes('100'))).toBe(true);
      expect(diff.some((t) => t.type === 'added' && t.text.includes('200'))).toBe(true);
      expect(diff.some((t) => t.type === 'same' && t.text.includes('created'))).toBe(true);
    });
  });

  describe('exportAuditRowsToCsv', () => {
    it.each(['=1+1', '+1+1', '-1+1', '@SUM(1)', '\t=1', '\r\n =1'])('neutralizes spreadsheet formula prefixes in audit data: %j', (value) => {
      const csv = buildAuditRowsCsv([{date:'2026-01-01',user:value,oldValue:value,newValue:value}]);
      expect(csv).toContain(`'${value}`);
    });
    it('prepends UTF-8 BOM and formats standard rows', () => {
      const rows = [
        {
          date: '2026-09-20 10:00',
          user: 'John Doe',
          role: 'Administrator',
          oldValue: 'Pending',
          newValue: 'Approved',
        },
      ];

      const csv = exportAuditRowsToCsv(rows);
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('"Date","User","Context","Type","Old Value","New Value"');
      expect(csv).toContain('"2026-09-20 10:00","John Doe","Administrator","","Pending","Approved"');
    });

    it('escapes quotes and handles special characters properly', () => {
      const rows = [
        {
          date: '2026-09-20',
          user: 'Jane "Admin" Smith',
          role: 'Finance, Controller',
          oldValue: 'Line 1\nLine 2',
          newValue: 'Normal',
        },
      ];

      const csv = exportAuditRowsToCsv(rows);
      expect(csv).toContain('"Jane ""Admin"" Smith"');
      expect(csv).toContain('"Finance, Controller"');
      expect(csv).toContain('"Line 1\nLine 2"');
    });
  });

  describe('Audit Panel UI with Diff and CSV buttons', () => {
    it('renders visual diff and allows CSV export in audit panel', async () => {
      const mockSuiteQl = vi.mocked(pageBridge.runReadOnlySuiteQl).mockResolvedValue({
        ok: true,
        data: {
          columns: ['date', 'name', 'role', 'oldvalue', 'newvalue'],
          rows: [
            {
              date: '2026-09-20 14:00',
              name: 'Alice',
              role: 'Administrator',
              oldvalue: 'Pending Approval',
              newvalue: 'Approved by CEO',
            },
          ],
        },
      });

      const labelEl = document.createElement('label');
      document.body.append(labelEl);

      const field: NetSuiteFieldReference = {
        id: 'orderstatus',
        fieldKind: 'select',
        label: 'Status',
        labelElement: labelEl,
        uiMode: 'classic',
        value: 'A',
      };

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        field,
        field.labelElement,
        { url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42', scope },
      );
      document.body.append(popup);

      const shadowRoot = popup.shadowRoot!;
      const auditTab = shadowRoot.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-audit"]');
      expect(auditTab).toBeTruthy();
      auditTab!.click();

      // Wait for SuiteQL query to complete
      await new Promise((resolve) => setTimeout(resolve, 100));

      const auditPanel = shadowRoot.querySelector<HTMLElement>('[data-testid="advanced-field-help-panel-audit"]');
      expect(auditPanel).toBeTruthy();

      const diffToggle = auditPanel!.querySelector<HTMLButtonElement>('.nsp-afh__audit-diff-toggle');
      expect(diffToggle).toBeTruthy();

      const exportBtn = auditPanel!.querySelector<HTMLButtonElement>('.nsp-afh__audit-export-csv');
      expect(exportBtn).toBeTruthy();

      // Toggle diff mode
      diffToggle!.click();
      const delElements = auditPanel!.querySelectorAll('.nsp-afh__diff-del');
      const insElements = auditPanel!.querySelectorAll('.nsp-afh__diff-ins');
      expect(delElements.length).toBeGreaterThan(0);
      expect(insElements.length).toBeGreaterThan(0);

      // Verify CSV export click
      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      exportBtn!.click();
      expect(clickSpy).toHaveBeenCalled();
      clickSpy.mockRestore();

      mockSuiteQl.mockRestore();
    });
  });
});

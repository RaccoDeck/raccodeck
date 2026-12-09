// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  renderAdvancedFieldHelpRedwoodPopup,
  resolveFieldFromElement,
  showAdvancedFieldHelpFloatingCard,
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
  runPageBridgeCommand: vi.fn(async () => ({ ok: false, error: 'Runtime read unavailable in this synthetic fixture' })),
  runReadOnlySuiteQl: vi.fn(),
}));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(async () => { throw new Error('Writes unavailable in this read-only fixture'); }),
  completeHighRiskAction: vi.fn(async () => { throw new Error('Writes unavailable in this read-only fixture'); }),
}));

describe('Advanced Field Help - Scripts Inspector & Alt+Click', () => {
  let scope: LifecycleScope;

  beforeEach(() => {
    scope = new LifecycleScope();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('External reads unavailable in this synthetic fixture')));
  });

  afterEach(async () => {
    await scope.dispose();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  describe('resolveFieldFromElement', () => {
    it('resolves field from direct labelElement or valueElement match', () => {
      const wrapper = document.createElement('div');
      wrapper.className = 'uir-field-wrapper';
      const label = document.createElement('label');
      label.id = 'companyname_fs_lbl';
      label.textContent = 'Company Name';
      const input = document.createElement('input');
      input.id = 'companyname';
      input.name = 'companyname';
      input.value = 'Oracle NetSuite';
      wrapper.append(label, input);
      document.body.append(wrapper);

      const resolvedFromLabel = resolveFieldFromElement(label, document);
      expect(resolvedFromLabel).toBeTruthy();
      expect(resolvedFromLabel?.id).toBe('companyname');

      const resolvedFromInput = resolveFieldFromElement(input, document);
      expect(resolvedFromInput).toBeTruthy();
      expect(resolvedFromInput?.id).toBe('companyname');
    });

    it('resolves field from element inside a field wrapper with data attributes', () => {
      const wrapper = document.createElement('div');
      wrapper.className = 'uir-field';
      wrapper.setAttribute('data-field-name', 'custbody_approval_status');
      const span = document.createElement('span');
      span.textContent = 'Approved';
      wrapper.append(span);
      document.body.append(wrapper);

      const resolved = resolveFieldFromElement(span, document);
      expect(resolved).toBeTruthy();
      expect(resolved?.id).toBe('custbody_approval_status');
    });

    it('resolves field from a sublist row cell', () => {
      const table = document.createElement('table');
      table.id = 'item_splits';
      const row = document.createElement('tr');
      row.id = 'item_row_1';
      const cell = document.createElement('td');
      const input = document.createElement('input');
      input.id = 'item_quantity_0';
      input.name = 'quantity';
      input.value = '5';
      cell.append(input);
      row.append(cell);
      table.append(row);
      document.body.append(table);

      const resolved = resolveFieldFromElement(input, document);
      expect(resolved).toBeTruthy();
      expect(resolved?.id).toBe('quantity');
    });
  });

  describe('showAdvancedFieldHelpFloatingCard', () => {
    beforeEach(() => {
      const previousUrl = location.href;
      const fixtureWindow = window as unknown as HappyWindow;
      fixtureWindow.happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42');
      scope.add(() => fixtureWindow.happyDOM.setURL(previousUrl));
    });

    it('creates a floating modal overlay with Redwood header, SVG close button, and cleanup', () => {
      const fieldEl = document.createElement('input');
      fieldEl.id = 'memo';
      fieldEl.name = 'memo';
      fieldEl.value = 'Test';
      const label = document.createElement('label');
      label.id = 'memo_fs_lbl';
      label.htmlFor = fieldEl.id;
      label.textContent = 'Memo';
      document.body.append(label, fieldEl);

      const field: NetSuiteFieldReference = {
        id: 'memo',
        fieldKind: 'text',
        label: 'Memo',
        labelElement: label,
        valueElement: fieldEl,
        uiMode: 'classic',
        value: 'Test',
      };

      const overlay = showAdvancedFieldHelpFloatingCard(
        field,
        fieldEl,
        { url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42', scope },
      );

      expect(overlay).toBeTruthy();
      expect(overlay.getAttribute('data-nsp-advanced-field-help-card')).toBe('1');
      expect(overlay.isConnected).toBe(true);
      expect(overlay.ownerDocument).toBe(document);
      const leaseHost = overlay.parentElement!;
      expect(leaseHost.getAttribute('data-nsp-overlay-owner')).toBe('advanced-field-help-panel');
      expect(leaseHost.getAttribute('data-nsp-overlay-slot')).toBe('floating-card');

      // Verify close button contains SVG icon
      const closeBtn = overlay.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
      expect(closeBtn).toBeTruthy();
      expect(closeBtn?.querySelector('svg')).toBeTruthy();

      // Click close button closes the overlay
      closeBtn?.click();
      expect(overlay.isConnected).toBe(false);
      expect(leaseHost.isConnected).toBe(false);
    });

    it('closes on Escape key press', () => {
      const fieldEl = document.createElement('input');
      fieldEl.id = 'memo';
      fieldEl.name = 'memo';
      const label = document.createElement('label');
      label.id = 'memo_fs_lbl';
      label.htmlFor = fieldEl.id;
      label.textContent = 'Memo';
      document.body.append(label, fieldEl);

      const field: NetSuiteFieldReference = {
        id: 'memo',
        fieldKind: 'text',
        label: 'Memo',
        labelElement: label,
        valueElement: fieldEl,
        uiMode: 'classic',
        value: '',
      };

      const overlay = showAdvancedFieldHelpFloatingCard(
        field,
        fieldEl,
        { url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42', scope },
      );

      expect(overlay.isConnected).toBe(true);
      expect(overlay.ownerDocument).toBe(document);
      const leaseHost = overlay.parentElement!;
      expect(leaseHost.getAttribute('data-nsp-overlay-owner')).toBe('advanced-field-help-panel');
      expect(leaseHost.getAttribute('data-nsp-overlay-slot')).toBe('floating-card');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(overlay.isConnected).toBe(false);
      expect(leaseHost.isConnected).toBe(false);
    });
  });

  describe('Client Scripts & Dependencies Tab', () => {
    it('renders client scripts and event badges from runtime and SuiteQL', async () => {
      const mockSuiteQl = vi.mocked(pageBridge.runReadOnlySuiteQl).mockImplementation(async (sql: string) => {
        if (sql.includes('ScriptDeployment') || sql.includes('recordtype')) {
          return {
            ok: true,
            data: {
              columns: ['name', 'scriptid', 'fieldchangedfunction', 'validatefieldfunction', 'status'],
              rows: [
                {
                  scriptid: 'customscript_so_validator',
                  name: 'Sales Order Validator CS',
                  status: 'Testing',
                  fieldchangedfunction: 'soFieldChanged',
                  validatefieldfunction: 'soValidateField',
                },
              ],
            },
          };
        }
        if (sql.includes('FROM Script') || sql.includes('custbody_custom_field')) {
          return {
            ok: true,
            data: {
              columns: ['id', 'name', 'scriptid', 'scripttype'],
              rows: [
                {
                  id: 101,
                  name: 'Discount Calculation UE',
                  scriptid: 'customscript_discount_calc',
                  scripttype: 'USER_EVENT',
                },
              ],
            },
          };
        }
        return { ok: true, data: { columns: [], rows: [] } };
      });

      const pageUrl = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
      const previousUrl = location.href;
      const fixtureWindow = window as unknown as { happyDOM: { setURL: (url: string) => void } };
      fixtureWindow.happyDOM.setURL(pageUrl);
      scope.add(() => fixtureWindow.happyDOM.setURL(previousUrl));

      const wrapper = document.createElement('div');
      wrapper.className = 'uir-field-wrapper';
      wrapper.dataset.fieldName = 'custbody_custom_field';
      const input = document.createElement('input');
      input.id = 'custbody_custom_field';
      input.name = input.id;
      input.value = 'custom';
      const label = document.createElement('label');
      label.id = `${input.id}_fs_lbl`;
      label.htmlFor = input.id;
      label.textContent = 'Custom Field';
      label.dataset.recordType = 'salesorder';
      wrapper.append(label, input);
      document.body.append(wrapper);

      const field: NetSuiteFieldReference = {
        id: input.id,
        fieldKind: 'text',
        label: 'Custom Field',
        labelElement: label,
        valueElement: input,
        uiMode: 'classic',
        value: input.value,
      };

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        field,
        field.labelElement,
        { url: pageUrl, scope },
      );
      document.body.append(popup);
      expect(field.labelElement.isConnected).toBe(true);
      expect(input.isConnected).toBe(true);
      expect(popup.isConnected).toBe(true);

      const shadowRoot = popup.shadowRoot!;
      const scriptsTab = shadowRoot.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-scripts"]');
      expect(scriptsTab).toBeTruthy();
      scriptsTab!.click();

      const scriptsPanel = shadowRoot.querySelector<HTMLElement>('[data-testid="advanced-field-help-panel-scripts"]');
      expect(scriptsPanel).toBeTruthy();

      // Dependency rendering follows both asynchronous reads on the mounted popup.
      await vi.waitFor(() => {
        expect(scriptsPanel!.querySelector('.nsp-afh__dep-section')?.textContent)
          .toContain('Discount Calculation UE');
      });

      // Verify active client script is rendered
      expect(scriptsPanel!.textContent).toContain('Sales Order Validator CS');
      expect(scriptsPanel!.textContent).toContain('customscript_so_validator');

      // Verify event badges
      const badges = Array.from(scriptsPanel!.querySelectorAll('.nsp-afh__event-badge')).map((b) => b.textContent);
      expect(badges.some((b) => b?.includes('fieldChanged'))).toBe(true);
      expect(badges.some((b) => b?.includes('validateField'))).toBe(true);

      // Verify custom field dependencies section
      expect(scriptsPanel!.textContent).toContain('Discount Calculation UE');

      mockSuiteQl.mockRestore();
    });
  });
});

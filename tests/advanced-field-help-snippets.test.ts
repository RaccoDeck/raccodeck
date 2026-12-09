// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  formatJsValue,
  renderAdvancedFieldHelpRedwoodPopup,
} from '../src/modules/advanced-field-help-panel/module.entry';
import type { NetSuiteFieldReference } from '../src/core/netsuite/dom-fields';
import * as clipboard from '../src/core/dom/clipboard';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/page-bridge/page-bridge', () => ({
  runPageBridgeCommand: vi.fn(),
  runReadOnlySuiteQl: vi.fn(async () => ({ ok: true, data: { columns: [], rows: [] } })),
}));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(async () => undefined),
  completeHighRiskAction: vi.fn(async () => undefined),
}));

describe('Advanced Field Help - Code Snippets', () => {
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

  describe('formatJsValue', () => {
    it('formats numbers as numeric literals', () => {
      expect(formatJsValue('123')).toBe('123');
      expect(formatJsValue('0')).toBe('0');
      expect(formatJsValue('-42.5')).toBe('-42.5');
    });

    it('formats NetSuite booleans (T/F) as JS booleans', () => {
      expect(formatJsValue('T')).toBe('true');
      expect(formatJsValue('F')).toBe('false');
      expect(formatJsValue('true')).toBe('true');
      expect(formatJsValue('false')).toBe('false');
    });

    it('formats normal strings with JSON quotes and escapes', () => {
      expect(formatJsValue('hello')).toBe('"hello"');
      expect(formatJsValue("it's cool")).toBe('"it\'s cool"');
      expect(formatJsValue('line1\nline2')).toBe('"line1\\nline2"');
    });
  });

  describe('Code snippets tab rendering', () => {
    it('renders standard SuiteScript 2.1 snippets for standard fields', () => {
      const fieldEl = document.createElement('input');
      fieldEl.id = 'entity';
      fieldEl.value = '105';
      const labelEl = document.createElement('label');
      labelEl.htmlFor = 'entity';
      labelEl.textContent = 'Customer';
      labelEl.setAttribute('data-record-type', 'salesorder');
      document.body.append(labelEl, fieldEl);

      const field: NetSuiteFieldReference = {
        id: 'entity',
        fieldKind: 'select',
        label: 'Customer',
        labelElement: labelEl,
        uiMode: 'classic',
        value: '105',
        valueElement: fieldEl,
      };

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        field,
        labelEl,
        { url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T', scope },
        { helpText: 'Select a customer', title: 'Customer' },
      );
      document.body.append(popup);

      const shadowRoot = popup.shadowRoot!;
      const codeTab = shadowRoot.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-code"]');
      expect(codeTab).toBeTruthy();
      codeTab!.click();

      const codePanel = shadowRoot.querySelector<HTMLElement>('[data-testid="advanced-field-help-panel-code"]');
      expect(codePanel).toBeTruthy();

      const codeBlocks = Array.from(codePanel!.querySelectorAll('pre code')).map((c) => c.textContent);
      expect(codeBlocks.some((c) => c?.includes("record.getValue({ fieldId: 'entity' })"))).toBe(true);
      expect(codeBlocks.some((c) => c?.includes("record.setValue({ fieldId: 'entity', value: 105 })"))).toBe(true);
      expect(codeBlocks.some((c) => c?.includes("record.getText({ fieldId: 'entity' })"))).toBe(true);
      expect(codeBlocks.some((c) => c?.includes("record.setText({ fieldId: 'entity'"))).toBe(true);

      // SuiteQL query
      expect(codeBlocks.some((c) => c?.includes('SELECT') && c?.includes('entity') && c?.includes('WHERE id = 42'))).toBe(true);

      // Records Browser link
      const recordsBrowserLink = codePanel!.querySelector<HTMLAnchorElement>('a[href*="srb"]');
      expect(recordsBrowserLink).toBeTruthy();
      expect(recordsBrowserLink!.href).toContain('salesorder.html');
    });

    it('renders sublist snippets when field is inside a sublist line', () => {
      const table = document.createElement('table');
      table.id = 'item_splits';
      const row = document.createElement('tr');
      row.id = 'item_row_2';
      const cell = document.createElement('td');
      const input = document.createElement('input');
      input.id = 'item_rate_1';
      input.setAttribute('name', 'rate');
      input.value = '25.50';
      cell.append(input);
      row.append(cell);
      table.append(row);
      document.body.append(table);

      const field: NetSuiteFieldReference = {
        id: 'rate',
        fieldKind: 'number',
        label: 'Item Rate',
        labelElement: cell,
        uiMode: 'classic',
        value: '25.50',
        valueElement: input,
      };

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        field,
        input,
        { url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T', scope },
      );
      document.body.append(popup);

      const shadowRoot = popup.shadowRoot!;
      shadowRoot.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-code"]')?.click();
      const codePanel = shadowRoot.querySelector<HTMLElement>('[data-testid="advanced-field-help-panel-code"]');
      expect(codePanel).toBeTruthy();

      const codeText = codePanel!.textContent ?? '';
      expect(codeText).toContain("record.getSublistValue({ sublistId: 'item', fieldId: 'rate', line: 1 })");
      expect(codeText).toContain("record.setSublistValue({ sublistId: 'item', fieldId: 'rate', line: 1, value: 25.50 })");
      expect(codeText).toContain("record.getSublistText({ sublistId: 'item', fieldId: 'rate', line: 1 })");
    });

    it('copies snippet to clipboard on button click', async () => {
      const copySpy = vi.spyOn(clipboard, 'copyTextToClipboard').mockResolvedValue(undefined);

      const field: NetSuiteFieldReference = {
        id: 'memo',
        fieldKind: 'text',
        label: 'Memo',
        labelElement: document.createElement('label'),
        uiMode: 'classic',
        value: 'Test Memo',
      };
      document.body.append(field.labelElement);

      const popup = renderAdvancedFieldHelpRedwoodPopup(
        document,
        field,
        field.labelElement,
        { url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42', scope },
      );
      document.body.append(popup);

      const shadowRoot = popup.shadowRoot!;
      shadowRoot.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-code"]')?.click();

      const copyBtn = shadowRoot.querySelector<HTMLButtonElement>('.nsp-afh__code-copy');
      expect(copyBtn).toBeTruthy();
      copyBtn!.click();

      expect(copySpy).toHaveBeenCalled();
      expect(copySpy.mock.calls[0][0]).toContain("record.getValue({ fieldId: 'memo' })");

      copySpy.mockRestore();
    });
  });
});

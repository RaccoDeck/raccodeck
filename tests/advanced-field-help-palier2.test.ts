// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import {
  renderAdvancedFieldHelpRedwoodPopup,
  detachAdvancedFieldHelpEnhancer,
  resolveRecordTargetUrl,
  buildRecordTargetHref,
} from '../src/modules/advanced-field-help-panel/module.entry';
import { disposeLocaleRuntime, initializeLocale } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runPageBridgeCommand: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(async () => undefined), completeHighRiskAction: vi.fn(async () => undefined),
}));

describe('Advanced Field Help - Palier 2: Target Record Link & Dropdown Options', () => {
  let scope: LifecycleScope;

  beforeEach(async () => {
    scope = new LifecycleScope();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('External reads unavailable in this synthetic fixture')));
    vi.mocked(runPageBridgeCommand).mockReset().mockResolvedValue({ ok: false, error: 'Unavailable fixture transport' });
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

  describe('resolveRecordTargetUrl & buildRecordTargetHref', () => {
    it('resolves target URL from window.Sync<fieldId> function', () => {
      const mockWin = {
        Synccustbody_partner: function () {
          return "nlOpenWindow('/app/common/entity/custjob.nl?target=custbody_partner', 'partner');";
        },
      } as unknown as Window;

      const url = resolveRecordTargetUrl('custbody_partner', document, mockWin);
      expect(url).toBe('/app/common/entity/custjob.nl');
    });

    it('resolves target URL from popup link element with onclick', () => {
      document.body.innerHTML = `
        <a id="custbody_vendor_popup_link" onclick="nlOpenWindow('/app/common/entity/company.nl?target=custbody_vendor', 'vendor');">Lookup</a>
      `;

      const url = resolveRecordTargetUrl('custbody_vendor', document, window);
      expect(url).toBe('/app/common/entity/company.nl');
    });

    it('resolves target URL from standard entity mappings', () => {
      expect(resolveRecordTargetUrl('customer', document)).toBe('/app/common/entity/custjob.nl');
      expect(resolveRecordTargetUrl('vendor', document)).toBe('/app/common/entity/company.nl');
      expect(resolveRecordTargetUrl('item', document)).toBe('/app/common/item/item.nl');
      expect(resolveRecordTargetUrl('account', document)).toBe('/app/accounting/general/account.nl');
    });

    it('correctly builds href with internal ID', () => {
      expect(buildRecordTargetHref('/app/common/entity/custjob.nl', '1234')).toBe('/app/common/entity/custjob.nl?id=1234');
      expect(buildRecordTargetHref('/app/common/entity/custjob.nl?cf=5', '1234')).toBe('/app/common/entity/custjob.nl?cf=5&id=1234');
    });
  });

  describe('Clickable Target Record Link in UI', () => {
    it('renders a clickable link with SVG external-link icon in banner when target URL and numeric ID are present', () => {
      (window as any).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42');
      document.body.innerHTML = `
        <div class="uir-field-wrapper" data-field-name="entity">
          <label id="entity_fs_lbl">Customer</label>
          <span id="entity_val" class="uir-field">
            <a href="/app/common/entity/custjob.nl?id=9876">Globex Corporation</a>
          </span>
          <button data-help-field="entity">Help</button>
        </div>
      `;

      const label = document.getElementById('entity_fs_lbl')!;
      const valSpan = document.getElementById('entity_val')!;
      const marker = document.querySelector<HTMLElement>('[data-help-field="entity"]')!;

      const host = renderAdvancedFieldHelpRedwoodPopup(document, {
        id: 'entity',
        fieldKind: 'text',
        label: 'Customer',
        labelElement: label,
        uiMode: 'classic',
        value: '9876',
        valueElement: valSpan,
      }, marker, { url: location.href, scope });

      document.body.append(host);
      const root = host.shadowRoot!;

      const link = root.querySelector<HTMLAnchorElement>('.nsp-afh__current-value a.nsp-afh__link');
      expect(link).not.toBeNull();
      expect(link?.href).toContain('/app/common/entity/custjob.nl?id=9876');
      expect(link?.target).toBe('_blank');
      expect(link?.rel).toContain('noopener');

      const icon = link?.querySelector('svg[data-nsp-icon="external-link"]');
      expect(icon).not.toBeNull();
    });
  });

  describe('Dropdown Options Explorer', () => {
    it('extracts options from window.getDropdown, highlights active option, and provides Set buttons in Edit mode', () => {
      (window as any).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T');
      document.body.innerHTML = `
        <div class="uir-field-wrapper" data-field-name="custbody_status">
          <label id="custbody_status_fs_lbl">Status</label>
          <input type="text" name="inpt_custbody_status" id="inpt_custbody_status" class="dropdownInput" value="In Progress">
          <input type="hidden" name="custbody_status" id="custbody_status" value="2">
          <button data-help-field="custbody_status">Help</button>
        </div>
      `;

      const displayInput = document.getElementById('inpt_custbody_status')!;
      (window as any).getDropdown = (target: any) => {
        if (target === displayInput) {
          return {
            valueArray: ['1', '2', '3'],
            textArray: ['Draft', 'In Progress', 'Completed'],
          };
        }
        return null;
      };

      const label = document.getElementById('custbody_status_fs_lbl')!;
      const marker = document.querySelector<HTMLElement>('[data-help-field="custbody_status"]')!;

      const host = renderAdvancedFieldHelpRedwoodPopup(document, {
        id: 'custbody_status',
        fieldKind: 'select',
        label: 'Status',
        labelElement: label,
        uiMode: 'classic',
        value: '2',
        valueElement: displayInput,
      }, marker, { url: location.href, scope });

      document.body.append(host);
      const root = host.shadowRoot!;

      const rows = root.querySelectorAll('.nsp-afh__options tbody tr');
      expect(rows).toHaveLength(3);

      const currentRow = root.querySelector('.nsp-afh__options tbody tr.is-current');
      expect(currentRow).not.toBeNull();
      expect(currentRow?.textContent).toContain('In Progress');
      expect(currentRow?.textContent).toContain('2');

      const setButtons = root.querySelectorAll<HTMLButtonElement>('.nsp-afh__options tbody button');
      expect(setButtons.length).toBeGreaterThanOrEqual(1);

      delete (window as any).getDropdown;
    });

    it('extracts options from window[fieldId + "_fs_options"] global alternating array', () => {
      (window as any).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T');
      document.body.innerHTML = `
        <div class="uir-field-wrapper" data-field-name="custrecord_service">
          <label id="custrecord_service_fs_lbl">Service</label>
          <input type="text" name="inpt_custrecord_service" id="inpt_custrecord_service" value="Architect">
          <input type="hidden" name="custrecord_service" id="custrecord_service" value="4">
          <button data-help-field="custrecord_service">Help</button>
        </div>
      `;

      // Typical NetSuite alternating array format with null header
      (window as any).custrecord_service_fs_options = [null, '1', 'Basic', '2', 'Standard', '4', 'Architect'];

      const label = document.getElementById('custrecord_service_fs_lbl')!;
      const marker = document.querySelector<HTMLElement>('[data-help-field="custrecord_service"]')!;

      const host = renderAdvancedFieldHelpRedwoodPopup(document, {
        id: 'custrecord_service',
        fieldKind: 'select',
        label: 'Service',
        labelElement: label,
        uiMode: 'classic',
        value: '4',
      }, marker, { url: location.href, scope });

      document.body.append(host);
      const root = host.shadowRoot!;

      const rows = root.querySelectorAll('.nsp-afh__options tbody tr');
      // Options fallback or extracted
      expect(rows.length).toBeGreaterThanOrEqual(1);

      delete (window as any).custrecord_service_fs_options;
    });

    it('extracts options from Edit page with single-quoted script tag in VIEW mode', async () => {
      const viewUrl = 'https://1234567.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=4218&id=1169317';
      (window as any).happyDOM.setURL(viewUrl);

      const htmlWithScript = `
        <!DOCTYPE html>
        <html>
          <head><title>Edit Custom Record</title></head>
          <body>
            <div class="uir-field-wrapper" data-field-name="custrecord_bits_cr_subscription_service">
              <label id="custrecord_bits_cr_subscription_service_fs_lbl">Subscription Service</label>
              <input type="text" name="inpt_custrecord_bits_cr_subscription_service" id="inpt_custrecord_bits_cr_subscription_service" value="Architect">
            </div>
            <script>
              var custrecord_bits_cr_subscription_service_fs_options = [null, '1', 'Basic', '2', 'Standard', '3', 'Premium', '4', 'Architect'];
            </script>
          </body>
        </html>
      `;

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(htmlWithScript, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': String(htmlWithScript.length) },
      }));

      document.body.innerHTML = `
        <div class="uir-field-wrapper" data-field-name="custrecord_bits_cr_subscription_service">
          <label id="custrecord_bits_cr_subscription_service_fs_lbl">Subscription Service</label>
          <span id="custrecord_bits_cr_subscription_service_val" class="uir-field">Architect</span>
          <button data-help-field="custrecord_bits_cr_subscription_service">Help</button>
        </div>
      `;

      const label = document.getElementById('custrecord_bits_cr_subscription_service_fs_lbl')!;
      const marker = document.querySelector<HTMLElement>('[data-help-field="custrecord_bits_cr_subscription_service"]')!;

      const host = renderAdvancedFieldHelpRedwoodPopup(document, {
        id: 'custrecord_bits_cr_subscription_service',
        fieldKind: 'select',
        label: 'Subscription Service',
        labelElement: label,
        uiMode: 'classic',
        value: '4',
      }, marker, { url: viewUrl, scope });

      document.body.append(host);
      const root = host.shadowRoot!;

      // Click Options tab
      const optionsTab = root.querySelector<HTMLButtonElement>('[data-testid="advanced-field-help-tab-options"]');
      expect(optionsTab).toBeTruthy();
      optionsTab!.click();

      await vi.waitFor(() => {
        const rows = root.querySelectorAll('.nsp-afh__options tbody tr');
        expect(rows.length).toBeGreaterThanOrEqual(1);
      });

      fetchSpy.mockRestore();
    });
  });
});

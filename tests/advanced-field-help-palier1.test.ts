// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { runPageBridgeCommand } from '../src/core/page-bridge/page-bridge';
import { renderAdvancedFieldHelpRedwoodPopup, detachAdvancedFieldHelpEnhancer } from '../src/modules/advanced-field-help-panel/module.entry';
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

describe('Advanced Field Help - Palier 1: getValue vs getText (Real Internal ID)', () => {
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
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('correctly extracts numeric Internal ID from hidden input in Edit mode when valueElement is the dropdown display input', () => {
    (window as any).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T');
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-field-name="custbody_vendor">
        <label id="custbody_vendor_fs_lbl">Vendor</label>
        <input type="text" name="inpt_custbody_vendor" id="inpt_custbody_vendor" class="dropdownInput" value="Acme Corp">
        <input type="hidden" name="custbody_vendor" id="custbody_vendor" value="1234">
        <button data-help-field="custbody_vendor">Help</button>
      </div>
    `;

    const label = document.getElementById('custbody_vendor_fs_lbl')!;
    const displayInput = document.getElementById('inpt_custbody_vendor')! as HTMLInputElement;
    const marker = document.querySelector<HTMLElement>('[data-help-field="custbody_vendor"]')!;

    const host = renderAdvancedFieldHelpRedwoodPopup(document, {
      id: 'custbody_vendor',
      fieldKind: 'select',
      label: 'Vendor',
      labelElement: label,
      uiMode: 'classic',
      value: '',
      valueElement: displayInput,
    }, marker, { url: location.href, scope });

    document.body.append(host);
    const root = host.shadowRoot!;

    const bannerValue = root.querySelector('.nsp-afh__current-value');
    expect(bannerValue?.textContent).toContain('1234');
    expect(bannerValue?.textContent).toContain('Acme Corp');
  });

  it('correctly extracts numeric Internal ID from NetSuite Classic View mode container with entity link', () => {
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
      value: '',
      valueElement: valSpan,
    }, marker, { url: location.href, scope });

    document.body.append(host);
    const root = host.shadowRoot!;

    const bannerValue = root.querySelector('.nsp-afh__current-value');
    expect(bannerValue?.textContent).toContain('9876');
    expect(bannerValue?.textContent).toContain('Globex Corporation');
  });

  it('handles multi-select fields in Edit mode by extracting comma-separated IDs and labels', () => {
    (window as any).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T');
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-field-name="custbody_tags">
        <label id="custbody_tags_fs_lbl">Tags</label>
        <select multiple name="custbody_tags" id="custbody_tags">
          <option value="101" selected>Alpha</option>
          <option value="102">Beta</option>
          <option value="103" selected>Gamma</option>
        </select>
        <button data-help-field="custbody_tags">Help</button>
      </div>
    `;

    const label = document.getElementById('custbody_tags_fs_lbl')!;
    const select = document.getElementById('custbody_tags')! as HTMLSelectElement;
    const marker = document.querySelector<HTMLElement>('[data-help-field="custbody_tags"]')!;

    const host = renderAdvancedFieldHelpRedwoodPopup(document, {
      id: 'custbody_tags',
      fieldKind: 'multiselect',
      label: 'Tags',
      labelElement: label,
      uiMode: 'classic',
      value: '',
      valueElement: select,
    }, marker, { url: location.href, scope });

    document.body.append(host);
    const root = host.shadowRoot!;

    const bannerValue = root.querySelector('.nsp-afh__current-value');
    expect(bannerValue?.textContent).toContain('101,103');
    expect(bannerValue?.textContent).toContain('Alpha, Gamma');
  });

  it('handles multi-select hidden inputs with NetSuite \\u0005 delimiter', () => {
    (window as any).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T');
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-field-name="custbody_regions">
        <label id="custbody_regions_fs_lbl">Regions</label>
        <input type="text" name="inpt_custbody_regions" id="inpt_custbody_regions" class="dropdownInput" value="EMEA, APAC">
        <input type="hidden" name="custbody_regions" id="custbody_regions" value="201\u0005202">
        <button data-help-field="custbody_regions">Help</button>
      </div>
    `;

    const label = document.getElementById('custbody_regions_fs_lbl')!;
    const displayInput = document.getElementById('inpt_custbody_regions')! as HTMLInputElement;
    const marker = document.querySelector<HTMLElement>('[data-help-field="custbody_regions"]')!;

    const host = renderAdvancedFieldHelpRedwoodPopup(document, {
      id: 'custbody_regions',
      fieldKind: 'multiselect',
      label: 'Regions',
      labelElement: label,
      uiMode: 'classic',
      value: '',
      valueElement: displayInput,
    }, marker, { url: location.href, scope });

    document.body.append(host);
    const root = host.shadowRoot!;

    const bannerValue = root.querySelector('.nsp-afh__current-value');
    expect(bannerValue?.textContent).toContain('201,202');
    expect(bannerValue?.textContent).toContain('EMEA, APAC');
  });

  it('handles multi-select in Classic View mode with multiple entity links', () => {
    (window as any).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42');
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-field-name="custbody_projects">
        <label id="custbody_projects_fs_lbl">Projects</label>
        <span id="custbody_projects_val" class="uir-field">
          <a href="/app/accounting/project/project.nl?id=501">Project Alpha</a>,
          <a href="/app/accounting/project/project.nl?id=502">Project Beta</a>
        </span>
        <button data-help-field="custbody_projects">Help</button>
      </div>
    `;

    const label = document.getElementById('custbody_projects_fs_lbl')!;
    const valSpan = document.getElementById('custbody_projects_val')!;
    const marker = document.querySelector<HTMLElement>('[data-help-field="custbody_projects"]')!;

    const host = renderAdvancedFieldHelpRedwoodPopup(document, {
      id: 'custbody_projects',
      fieldKind: 'multiselect',
      label: 'Projects',
      labelElement: label,
      uiMode: 'classic',
      value: '',
      valueElement: valSpan,
    }, marker, { url: location.href, scope });

    document.body.append(host);
    const root = host.shadowRoot!;

    const bannerValue = root.querySelector('.nsp-afh__current-value');
    expect(bannerValue?.textContent).toContain('501,502');
    expect(bannerValue?.textContent).toContain('Project Alpha, Project Beta');
  });
});

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/platform/contracts';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';
import definition from '../src/modules/multiselect-hierarchy-tree/module.definition';
import { multiselectHierarchyTreeManifest } from '../src/modules/multiselect-hierarchy-tree/module.manifest';
import {
  APPLIED_ATTR,
  applyHierarchyToOption,
  BRANCH_CONNECTOR,
  cleanupMultiselectHierarchy,
  COUNTER_ATTR,
  createCounterBadge,
  findFieldLabelElement,
  formatAllMultiselects,
  formatHierarchyOption,
  formatMultiselectControl,
  getSelectionMetrics,
  OPT_APPLIED_ATTR,
  restoreOption,
  updateMultiselectCounter,
} from '../src/modules/multiselect-hierarchy-tree/module.entry';

// Isolate preference persistence, not translation: tooltip assertions exercise
// the shipped EN/FR dictionaries and real parameter interpolation.
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'en' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));

describe('multiselect-hierarchy-tree', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    disposeLocaleRuntime();
  });

  afterEach(() => {
    cleanupMultiselectHierarchy(document);
    disposeLocaleRuntime();
  });

  it('declares a safe experimental manifest matching platform standards', () => {
    expect(multiselectHierarchyTreeManifest.id).toBe('multiselect-hierarchy-tree');
    expect(multiselectHierarchyTreeManifest.defaultEnabled).toBe(false);
    expect(multiselectHierarchyTreeManifest.riskLevel).toBe('read');
    expect(multiselectHierarchyTreeManifest.iconKey).toBe('list-tree');
    expect(multiselectHierarchyTreeManifest.categoryKey).toBe('categoryProductivity');
    expect(multiselectHierarchyTreeManifest.groupKey).toBe('qol');
    expect(multiselectHierarchyTreeManifest.cleanupRequired).toBe(true);
    expect(multiselectHierarchyTreeManifest.requiredUiCapabilities).toEqual(['content-document']);
    expect(multiselectHierarchyTreeManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
  });

  it('parses hierarchy levels and leaf names accurately', () => {
    // Flat
    const flat = formatHierarchyOption('USA');
    expect(flat.isHierarchical).toBe(false);
    expect(flat.depth).toBe(0);
    expect(flat.leaf).toBe('USA');
    expect(flat.displayText).toBe('USA');

    // 2 levels
    const twoLevel = formatHierarchyOption('North America : United States');
    expect(twoLevel.isHierarchical).toBe(true);
    expect(twoLevel.depth).toBe(1);
    expect(twoLevel.leaf).toBe('United States');
    expect(twoLevel.displayText).toContain(BRANCH_CONNECTOR);
    expect(twoLevel.displayText).toContain('United States');

    // 4 levels
    const fourLevel = formatHierarchyOption(
      '1000 Assets : 1100 Current Assets : 1110 Bank Accounts : 1111 Operating Checking',
    );
    expect(fourLevel.isHierarchical).toBe(true);
    expect(fourLevel.depth).toBe(3);
    expect(fourLevel.leaf).toBe('1111 Operating Checking');
    expect(fourLevel.displayText).toContain('1111 Operating Checking');
  });

  it('applies and restores hierarchical formatting on options non-destructively', () => {
    const opt = document.createElement('option');
    opt.value = '1111';
    opt.textContent = '1000 Assets : 1100 Current Assets : 1111 Checking';
    opt.title = 'Active account';

    const applied = applyHierarchyToOption(opt);
    expect(applied).toBe(true);
    expect(opt.getAttribute(OPT_APPLIED_ATTR)).toBe('true');
    expect(opt.textContent).toContain('1111 Checking');
    expect(opt.title).toContain('1000 Assets : 1100 Current Assets : 1111 Checking');
    expect(opt.title).toContain('Active account');
    expect(opt.dataset.nspMshOriginal).toBe('1000 Assets : 1100 Current Assets : 1111 Checking');

    // Re-applying should be a no-op
    expect(applyHierarchyToOption(opt)).toBe(false);

    // Restore
    restoreOption(opt);
    expect(opt.getAttribute(OPT_APPLIED_ATTR)).toBeNull();
    expect(opt.textContent).toBe('1000 Assets : 1100 Current Assets : 1111 Checking');
    expect(opt.title).toBe('Active account');
  });

  it('computes selection metrics for native select elements', () => {
    const select = document.createElement('select');
    select.multiple = true;

    const opt1 = document.createElement('option');
    opt1.value = '1';
    opt1.selected = true;

    const opt2 = document.createElement('option');
    opt2.value = '2';
    opt2.selected = false;

    const opt3 = document.createElement('option');
    opt3.value = '3';
    opt3.selected = true;

    select.append(opt1, opt2, opt3);

    const metrics = getSelectionMetrics(select);
    expect(metrics.total).toBe(3);
    expect(metrics.selected).toBe(2);
  });

  it('computes selection metrics for NetSuite custom dropdown divs', () => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <div class="dropdownDiv">
        <table>
          <tr><td class="dropdownSelected">Option 1</td></tr>
          <tr><td class="dropdownNotSelected">Option 2</td></tr>
          <tr><td class="dropdownNotSelected">Option 3</td></tr>
        </table>
      </div>
    `;

    const metrics = getSelectionMetrics(wrapper);
    expect(metrics.total).toBe(3);
    expect(metrics.selected).toBe(1);
  });

  it('creates and updates selection counter badge on field label', () => {
    const select = document.createElement('select');
    select.multiple = true;
    const opt = document.createElement('option');
    opt.selected = true;
    select.append(opt);

    const counter = createCounterBadge(document);
    expect(counter.getAttribute(COUNTER_ATTR)).toBe('true');

    updateMultiselectCounter(select, counter);
    expect(counter.textContent).toBe('1 / 1');
    expect(['#e0f2fe', 'rgb(224, 242, 254)']).toContain(counter.style.background);
  });

  it('interpolates the selection tooltip through the real English and French catalogs', async () => {
    const select = document.createElement('select');
    select.multiple = true;
    select.innerHTML = '<option selected>A</option><option>B</option><option selected>C</option>';
    const counter = createCounterBadge(document);
    await initializeLocale();
    updateMultiselectCounter(select, counter);
    expect(counter.title).toBe('Selected items: 2 of 3');
    await setLocalePreference('fr');
    updateMultiselectCounter(select, counter);
    expect(counter.title).toBe('Éléments sélectionnés : 2 sur 3');
    expect(counter.textContent).toBe('2 / 3');
    expect(Array.from(select.selectedOptions, (option) => option.text)).toEqual(['A', 'C']);
  });

  it('formats native select and attaches reactive counter to field label', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="uir-label-span">Accounts</span>
        <select multiple id="account_multiselect">
          <option value="1">1000 Assets : 1100 Cash</option>
          <option value="2">2000 Liabilities : 2100 AP</option>
          <option value="3">Simple Category</option>
        </select>
      </div>
    `;

    const select = document.getElementById('account_multiselect') as HTMLSelectElement;
    const changed = formatMultiselectControl(select);
    expect(changed).toBe(true);

    // Formatted options
    expect(select.options[0].textContent).toContain('1100 Cash');
    expect(select.options[1].textContent).toContain('2100 AP');
    expect(select.options[2].textContent).toBe('Simple Category');

    // Counter badge attached to label
    const counter = document.querySelector(`[${COUNTER_ATTR}]`);
    expect(counter).not.toBeNull();
    expect(counter?.textContent).toBe('0 / 3');

    // Select an option and trigger change
    select.options[0].selected = true;
    select.dispatchEvent(new Event('change'));
    expect(counter?.textContent).toBe('1 / 3');
  });

  it('does not create observer feedback when an unrelated node triggers reformatting', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <label>Subsidiary</label>
        <select multiple>
          <option selected>Parent</option>
          <option>Parent : Child</option>
        </select>
      </div>
    `;

    formatAllMultiselects(document);
    const observer = new MutationObserver(() => undefined);
    observer.observe(document.body, { childList: true, subtree: true });

    document.body.append(document.createElement('div'));
    expect(observer.takeRecords().length).toBeGreaterThan(0);

    formatAllMultiselects(document);
    const feedback = observer.takeRecords();
    observer.disconnect();

    expect(feedback).toEqual([]);
    expect(document.querySelector(`[${COUNTER_ATTR}]`)?.textContent).toBe('1 / 2');
  });

  it('formats custom NetSuite multiselect wrappers and options', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="uir-label-span">Subsidiaries</span>
        <span class="uir-multiselect" data-fieldtype="multiselect">
          <div class="dropdownDiv">
            <div class="uir-multiselect-option">Global : EMEA : France</div>
            <div class="uir-multiselect-option">Global : APAC : Japan</div>
          </div>
        </span>
      </div>
    `;

    const count = formatAllMultiselects(document);
    expect(count).toBeGreaterThanOrEqual(1);

    const options = document.querySelectorAll('.uir-multiselect-option');
    expect(options[0].textContent).toContain('France');
    expect(options[1].textContent).toContain('Japan');
    expect(options[0].getAttribute(OPT_APPLIED_ATTR)).toBe('true');
  });

  it('treats nested custom multiselect wrappers as one logical control', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <label>Subsidiaries</label>
        <span class="uir-multiselect" data-fieldtype="multiselect">
          <div class="ns-multi-dropdown">
            <div class="dropdownDiv">
              <div class="uir-multiselect-option" aria-selected="true">Global : EMEA</div>
              <div class="uir-multiselect-option">Global : APAC</div>
            </div>
          </div>
        </span>
      </div>
    `;

    formatAllMultiselects(document);

    const outer = document.querySelector<HTMLElement>('span.uir-multiselect')!;
    const nested = document.querySelectorAll<HTMLElement>('.ns-multi-dropdown, .dropdownDiv');
    expect(outer.getAttribute(APPLIED_ATTR)).toBe('true');
    expect(Array.from(nested, (wrapper) => wrapper.getAttribute(APPLIED_ATTR))).toEqual([null, null]);
    expect(document.querySelectorAll(`[${COUNTER_ATTR}]`)).toHaveLength(1);
    expect(document.querySelector(`[${COUNTER_ATTR}]`)?.textContent).toBe('1 / 2');

    const added = document.createElement('div');
    added.className = 'uir-multiselect-option';
    added.textContent = 'Global : Americas';
    document.querySelector('.dropdownDiv')?.append(added);
    formatAllMultiselects(document);

    expect(added.getAttribute(OPT_APPLIED_ATTR)).toBe('true');
    expect(document.querySelector(`[${COUNTER_ATTR}]`)?.textContent).toBe('1 / 3');
  });

  it('cleans up completely on teardown', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="uir-label-span">Accounts</span>
        <select multiple id="sel">
          <option value="1">Parent : Child</option>
        </select>
      </div>
    `;

    formatAllMultiselects(document);
    expect(document.querySelector(`[${COUNTER_ATTR}]`)).not.toBeNull();

    cleanupMultiselectHierarchy(document);
    expect(document.querySelector(`[${COUNTER_ATTR}]`)).toBeNull();
    expect(document.querySelector(`[${APPLIED_ATTR}]`)).toBeNull();
    expect(document.querySelector(`[${OPT_APPLIED_ATTR}]`)).toBeNull();
    expect(document.querySelector('option')?.textContent).toBe('Parent : Child');
  });

  it('integrates with feature lifecycle and disposes cleanly', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="uir-label-span">Accounts</span>
        <select multiple id="sel">
          <option value="1">Parent : Child</option>
        </select>
      </div>
    `;

    const entry = await definition.loaders.content!();
    const scope = new LifecycleScope();

    await entry.onPageLoad?.({
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?e=T&id=123',
      scope,
    });

    expect(document.querySelector('option')?.getAttribute(OPT_APPLIED_ATTR)).toBe('true');

    await scope.dispose();
    await scope.dispose();

    expect(document.querySelector('option')?.getAttribute(OPT_APPLIED_ATTR)).toBeNull();
    expect(scope.disposed).toBe(true);
  });

  it('formats multiselect inside an iframe across realms and updates counter on change', () => {
    const iframe = document.createElement('iframe');
    document.body.append(iframe);
    const iframeDoc = iframe.contentDocument!;
    expect(iframeDoc).toBeDefined();

    iframeDoc.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="uir-label-span">Iframe Accounts</span>
        <select multiple id="iframe_accounts">
          <option value="1" selected>1000 Assets : 1100 Cash</option>
          <option value="2">2000 Liabilities : 2100 Accounts Payable</option>
          <option value="3">3000 Equity : 3100 Common Stock</option>
        </select>
      </div>
    `;

    const select = iframeDoc.getElementById('iframe_accounts') as HTMLSelectElement;
    expect(select).not.toBeNull();

    // Verify cross-realm metrics computation
    const metrics = getSelectionMetrics(select);
    expect(metrics.total).toBe(3);
    expect(metrics.selected).toBe(1);

    // Format the control inside the iframe
    const changed = formatMultiselectControl(select, iframeDoc);
    expect(changed).toBe(true);

    // Verify option hierarchy formatting
    expect(select.options[0].textContent).toContain('1100 Cash');
    expect(select.options[1].textContent).toContain('2100 Accounts Payable');
    expect(select.options[2].textContent).toContain('3100 Common Stock');

    // Verify counter badge created in iframe document and attached to label
    const label = iframeDoc.querySelector('.uir-label-span');
    const counter = label?.querySelector(`[${COUNTER_ATTR}]`);
    expect(counter).not.toBeNull();
    expect(counter?.textContent).toBe('1 / 3');

    // Trigger change event on select in iframe realm
    select.options[1].selected = true;
    select.dispatchEvent(new Event('change'));
    expect(counter?.textContent).toBe('2 / 3');

    // Deselect first option
    select.options[0].selected = false;
    select.dispatchEvent(new Event('change'));
    expect(counter?.textContent).toBe('1 / 3');
  });

  it('finds field labels using Next UI and JET structures (oj-label, data-automation-id, label[for])', () => {
    // 1. Direct label[for]
    const container1 = document.createElement('div');
    container1.innerHTML = `
      <div>
        <label for="jet_select_1">JET Field 1</label>
        <div>
          <select multiple id="jet_select_1">
            <option selected>A</option>
            <option>B</option>
          </select>
        </div>
      </div>
    `;
    document.body.append(container1);
    const select1 = container1.querySelector<HTMLSelectElement>('#jet_select_1')!;
    const label1 = findFieldLabelElement(select1);
    expect(label1?.textContent).toBe('JET Field 1');

    formatMultiselectControl(select1);
    expect(label1?.querySelector(`[${COUNTER_ATTR}]`)?.textContent).toBe('1 / 2');

    // 2. oj-label[for] in oj-form-layout
    const container2 = document.createElement('div');
    container2.className = 'oj-form-layout';
    container2.innerHTML = `
      <div class="oj-flex-item">
        <oj-label for="jet_select_2"><span>JET Field 2</span></oj-label>
      </div>
      <div class="oj-flex-item">
        <select multiple id="jet_select_2">
          <option selected>X</option>
          <option selected>Y</option>
          <option>Z</option>
        </select>
      </div>
    `;
    document.body.append(container2);
    const select2 = container2.querySelector<HTMLSelectElement>('#jet_select_2')!;
    const label2 = findFieldLabelElement(select2);
    expect(label2).not.toBeNull();
    expect(label2?.textContent).toContain('JET Field 2');

    formatMultiselectControl(select2);
    expect(label2?.querySelector(`[${COUNTER_ATTR}]`)?.textContent).toBe('2 / 3');

    // 3. data-automation-id container with data-automation-id label
    const container3 = document.createElement('div');
    container3.setAttribute('data-automation-id', 'form-field-container');
    container3.innerHTML = `
      <div data-automation-id="field-label">Automation Field</div>
      <div data-automation-id="field-control">
        <select multiple id="jet_select_3">
          <option selected>Option 1</option>
        </select>
      </div>
    `;
    document.body.append(container3);
    const select3 = container3.querySelector<HTMLSelectElement>('#jet_select_3')!;
    const label3 = findFieldLabelElement(select3);
    expect(label3).not.toBeNull();
    expect(label3?.textContent).toContain('Automation Field');

    formatMultiselectControl(select3);
    expect(label3?.querySelector(`[${COUNTER_ATTR}]`)?.textContent).toBe('1 / 1');
  });

  it('discovers and formats multiselects inside child iframes when invoking formatAllMultiselects(document)', () => {
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    const iframeDoc = iframe.contentDocument!;
    iframeDoc.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="uir-label-span">Iframe Form Field</span>
        <select multiple id="sub_iframe_select">
          <option value="1" selected>Parent : Child 1</option>
          <option value="2">Parent : Child 2</option>
        </select>
      </div>
    `;

    const count = formatAllMultiselects(document);
    expect(count).toBe(1);

    const label = iframeDoc.querySelector('.uir-label-span');
    const counter = label?.querySelector(`[${COUNTER_ATTR}]`);
    expect(counter).not.toBeNull();
    expect(counter?.textContent).toBe('1 / 2');

    cleanupMultiselectHierarchy(document);
    expect(label?.querySelector(`[${COUNTER_ATTR}]`)).toBeNull();
  });

  it('handles Next UI oj-select-many with value array fallback when dropdown options are not in DOM', () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <div class="oj-form-layout">
        <oj-label for="next_oj_select"><span>JET Multi Select</span></oj-label>
        <oj-select-many id="next_oj_select"></oj-select-many>
      </div>
    `;
    document.body.appendChild(container);

    const ojSelect = container.querySelector<HTMLElement>('oj-select-many')!;
    (ojSelect as unknown as { value: string[] }).value = ['val1', 'val2', 'val3'];

    const counter = createCounterBadge(document);
    updateMultiselectCounter(ojSelect, counter);

    expect(counter.style.display).toBe('inline-flex');
    expect(counter.textContent).toBe('3');

    // Deselect all
    (ojSelect as unknown as { value: string[] }).value = [];
    updateMultiselectCounter(ojSelect, counter);
    expect(counter.style.display).toBe('none');
  });
});



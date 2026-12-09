// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  FORM_SWITCHER_LABEL_LIMIT,
  FORM_SWITCHER_OPTION_LIMIT,
  FORM_SWITCHER_OPTION_SCAN_LIMIT,
  FORM_SWITCHER_SELECTOR_LIMIT,
  buildFormPreviewUrl,
  buildFormSwitcherReport,
  qualifyFormSwitcherTarget,
  renderFormSwitcherReadonlyPanel,
} from '../src/modules/form-switcher-readonly/module.entry';
import { formSwitcherReadonlyManifest } from '../src/modules/form-switcher-readonly/module.manifest';

const RECORD_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606&e=T';
const NEXT_RECORD_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';

function installNativeSelect(options = `
  <option value="101" selected>Standard Sales Order</option>
  <option value="102">Inactive Sales Order (Inactive)</option>
  <optgroup label="Disabled" disabled><option value="103">Disabled Form</option></optgroup>
`): HTMLSelectElement {
  document.body.innerHTML = `<select id="customform" name="customform">${options}</select>`;
  return document.querySelector('select')!;
}

describe('Form Switcher Read-only 0.2', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '';
    document.title = '';
  });

  it('publishes the hardened 0.2 manifest with separate inspiration metadata', () => {
    expect(formSwitcherReadonlyManifest.version).toBe('0.2.0');
    expect(formSwitcherReadonlyManifest.riskLevel).toBe('read');
    expect(formSwitcherReadonlyManifest.inspirations).toEqual([
      { sourceId: 'tampermonkey-transaction-form-switcher' },
    ]);
    expect(formSwitcherReadonlyManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'supported',
    });
    expect(formSwitcherReadonlyManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
  });

  it('reads an embedded Classic selector while rendering only in the panel document', () => {
    document.body.dataset.pageTheme = 'next';
    const classicFrame = document.createElement('iframe');
    classicFrame.id = 'classicIframe';
    const panelFrame = document.createElement('iframe');
    document.body.append(classicFrame, panelFrame);
    const contentDocument = classicFrame.contentDocument!;
    contentDocument.body.innerHTML = `
      <select id="customform" name="customform">
        <option value="101" selected>Embedded Sales Order</option>
      </select>`;
    const panelDocument = panelFrame.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);

    renderFormSwitcherReadonlyPanel(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NEXT_RECORD_URL,
    });

    expect(container.textContent).toContain('Embedded Sales Order');
    expect(container.querySelector('[data-nsp-form-switcher-readonly]')?.ownerDocument)
      .toBe(panelDocument);
    expect(contentDocument.querySelector('[data-nsp-form-switcher-readonly]')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
  });

  it('fails closed on external, stale, non-application, login, Notice, permission, and expired targets', () => {
    expect(qualifyFormSwitcherTarget(NEXT_RECORD_URL, document, NEXT_RECORD_URL)).toMatchObject({
      allowed: true,
      url: NEXT_RECORD_URL,
    });
    expect(qualifyFormSwitcherTarget('https://example.com/app/record.nl', document, RECORD_URL).allowed).toBe(false);
    expect(qualifyFormSwitcherTarget(RECORD_URL, document, `${RECORD_URL}&whence=stale`).reason).toContain('target changed');
    expect(qualifyFormSwitcherTarget('https://td3050000.app.netsuite.com/', document, 'https://td3050000.app.netsuite.com/').allowed).toBe(false);

    for (const blocked of [
      '<input type="password">',
      '<main>Permission Violation: You do not have permission</main>',
      '<main>Your session has timed out</main>',
      '<main>Unexpected Error</main>',
    ]) {
      document.body.innerHTML = blocked;
      expect(qualifyFormSwitcherTarget(RECORD_URL, document, RECORD_URL).allowed).toBe(false);
    }
    document.body.innerHTML = '<main>Normal record</main>';
    document.title = 'Notice';
    expect(qualifyFormSwitcherTarget(RECORD_URL, document, RECORD_URL).allowed).toBe(false);
  });

  it('builds sanitized same-origin preview URLs only for positive numeric form IDs', () => {
    const source = `${RECORD_URL}&token=secret&CF=9&customform=9#private`;
    const preview = new URL(buildFormPreviewUrl(source, '240')!);
    expect(preview.origin).toBe('https://td3050000.app.netsuite.com');
    expect(preview.pathname).toBe('/app/accounting/transactions/salesord.nl');
    expect(preview.searchParams.get('id')).toBe('6606');
    expect(preview.searchParams.get('cf')).toBe('240');
    expect(preview.searchParams.get('customform')).toBe('240');
    expect(preview.searchParams.has('token')).toBe(false);
    expect(preview.hash).toBe('');
    expect(buildFormPreviewUrl(RECORD_URL, 'javascript:alert(1)')).toBeUndefined();
    expect(buildFormPreviewUrl(RECORD_URL, '0')).toBeUndefined();
    expect(buildFormPreviewUrl('https://example.com/app/record.nl', '240')).toBeUndefined();
    expect(buildFormPreviewUrl(NEXT_RECORD_URL, '240')).toBeUndefined();
  });

  it('captures visible Classic options, current state, disabled groups, inactive state, and inert labels', () => {
    window.location.href = RECORD_URL;
    installNativeSelect(`
      <option value="101" selected>&lt;img src=x onerror=alert(1)&gt;</option>
      <option value="102" data-inactive="true">Legacy</option>
      <optgroup label="Disabled" disabled><option value="103">Disabled Form</option></optgroup>
      <option value="javascript:alert(1)">Invalid</option>
    `);
    const report = buildFormSwitcherReport(RECORD_URL, document, RECORD_URL);

    expect(report.options).toHaveLength(3);
    expect(report.options[0]).toMatchObject({ current: true, disabled: false, inactive: false, value: '101' });
    expect(report.options[1]).toMatchObject({ inactive: true, previewUrl: undefined, value: '102' });
    expect(report.options[2]).toMatchObject({ disabled: true, previewUrl: undefined, value: '103' });
    expect(report.capture.invalidOptionsExcluded).toBe(1);

    const container = document.createElement('div');
    document.body.append(container);
    renderFormSwitcherReadonlyPanel(container, { url: RECORD_URL });
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.querySelectorAll('a')).toHaveLength(1);
  });

  it('supports the current Redwood dropdown only when its visible companion is usable', () => {
    document.body.innerHTML = `
      <span id="customform_fs" class="nldropdown">
        <input id="inpt_customform_4" name="inpt_customform" value="Example Services - Sales Order" />
        <input id="hddn_customform_4" name="customform" type="hidden" value="240" />
      </span>
      <span hidden>
        <input id="inpt_customform_5" name="inpt_customform" value="Hidden clone" />
        <input id="hddn_customform_5" name="customform" type="hidden" value="241" />
      </span>
    `;
    const report = buildFormSwitcherReport(RECORD_URL, document, RECORD_URL);
    expect(report.options).toEqual([
      expect.objectContaining({ current: true, label: 'Example Services - Sales Order', value: '240' }),
    ]);
    expect(report.capture.hiddenSelectorsExcluded).toBe(1);

    document.querySelector<HTMLInputElement>('#inpt_customform_4')!.setAttribute('aria-disabled', 'true');
    const disabled = buildFormSwitcherReport(RECORD_URL, document, RECORD_URL);
    expect(disabled.options[0]).toMatchObject({ disabled: true, previewUrl: undefined });
  });

  it('excludes hidden and RaccoDeck-owned selectors and merges duplicate form IDs safely', () => {
    document.body.innerHTML = `
      <select name="customform"><option value="101" selected>Current</option></select>
      <select name="customform"><option value="101">Duplicate</option></select>
      <select name="customform" hidden><option value="102">Hidden</option></select>
      <div data-nsp-workbench><select name="customform"><option value="103">Owned</option></select></div>
    `;
    const report = buildFormSwitcherReport(RECORD_URL, document, RECORD_URL);
    expect(report.options.map((option) => option.value)).toEqual(['101']);
    expect(report.options[0].current).toBe(true);
    expect(report.capture.duplicateOptionsExcluded).toBe(1);
    expect(report.capture.hiddenSelectorsExcluded).toBe(1);
    expect(report.capture.ownedSelectorsExcluded).toBe(1);
  });

  it('bounds selectors, scanned options, captured rows, and labels with explicit truncation', () => {
    const selectors = Array.from({ length: FORM_SWITCHER_SELECTOR_LIMIT + 1 }, (_, selectorIndex) => {
      const options = Array.from(
        { length: Math.ceil(FORM_SWITCHER_OPTION_SCAN_LIMIT / FORM_SWITCHER_SELECTOR_LIMIT) + 1 },
        (_, optionIndex) => {
          const value = selectorIndex * 100 + optionIndex + 1;
          return `<option value="${value}">${'L'.repeat(FORM_SWITCHER_LABEL_LIMIT + 50)}</option>`;
        },
      ).join('');
      return `<select name="customform">${options}</select>`;
    }).join('');
    document.body.innerHTML = selectors;
    const report = buildFormSwitcherReport(RECORD_URL, document, RECORD_URL);

    expect(report.capture.selectorsObserved).toBe(FORM_SWITCHER_SELECTOR_LIMIT + 1);
    expect(report.capture.selectorsExamined).toBe(FORM_SWITCHER_SELECTOR_LIMIT);
    expect(report.capture.optionsScanned).toBe(FORM_SWITCHER_OPTION_SCAN_LIMIT);
    expect(report.options).toHaveLength(FORM_SWITCHER_OPTION_LIMIT);
    expect(report.options[0].label).toHaveLength(FORM_SWITCHER_LABEL_LIMIT);
    expect(report.capture.truncated).toBe(true);
  });

  it('acknowledges refresh immediately, prevents duplicates, and applies the refreshed visible state', () => {
    vi.useFakeTimers();
    window.location.href = RECORD_URL;
    const select = installNativeSelect('<option value="101">First</option>');
    const initialValue = select.value;
    const initialUrl = window.location.href;
    const container = document.createElement('div');
    document.body.append(container);
    const setBusy = vi.fn();
    const setStatus = vi.fn();
    renderFormSwitcherReadonlyPanel(container, { url: RECORD_URL }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy,
      setStatus,
    });
    const refresh = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Refresh visible forms')!;
    refresh.click();
    refresh.click();
    expect(refresh.disabled).toBe(true);
    expect(refresh.textContent).toBe('Refreshing...');
    expect(container.querySelector('[role="status"]')?.getAttribute('aria-busy')).toBe('true');
    const second = document.createElement('option');
    second.value = '102';
    second.textContent = 'Second';
    select.append(second);
    vi.runAllTimers();
    expect(container.textContent).toContain('Refresh complete: 2 form options found.');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(select.value).toBe(initialValue);
    expect(window.location.href).toBe(initialUrl);
    expect(setBusy.mock.calls.filter(([busy]) => busy)).toHaveLength(1);
    expect(setStatus).toHaveBeenCalledWith({ text: 'Visible form list refreshed.', tone: 'success' });
  });

  it('blocks stale preview links and cancels pending UI work when its lifecycle ends', async () => {
    vi.useFakeTimers();
    window.location.href = RECORD_URL;
    const select = installNativeSelect('<option value="101">First</option>');
    const scope = new LifecycleScope();
    const container = document.createElement('div');
    document.body.append(container);
    renderFormSwitcherReadonlyPanel(container, { url: RECORD_URL, scope });

    const link = container.querySelector<HTMLAnchorElement>('a')!;
    select.options[0].textContent = 'Changed';
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(container.textContent).toContain('selector changed');

    const refresh = container.querySelector<HTMLButtonElement>('button')!;
    refresh.click();
    await scope.dispose();
    vi.runAllTimers();
    expect(container.childElementCount).toBe(0);
  });
});

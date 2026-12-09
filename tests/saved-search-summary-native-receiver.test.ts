// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildPageWriteMainWorldSource } from '../src/core/page-bridge/page-write-main-world';
import type { SavedSearchSummaryNativeApply } from '../src/core/page-bridge/saved-search-summary-native-contract';
import { sha256Hex } from '../src/core/security/hash';
import { loadPageWriteReceivers, pageWriteReceiverModes, representPageWriteInjection, type PageWriteReceiverMode } from './helpers/page-write-receiver-modes';

const PAGE_URL = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42';
const receivers = await loadPageWriteReceivers();
let receiverMode: PageWriteReceiverMode = 'original';

function operation(): SavedSearchSummaryNativeApply {
  const targetFingerprint = sha256Hex(JSON.stringify([
    'inpt_rfsummary_1', 'rfsummary', 'returnfields_form', 'returnfields_splits', 'returnfields_row_1', 1,
  ]));
  const baselineFingerprint = sha256Hex(JSON.stringify([[
    'returnfields_row_1', '1', [['rffield', 'Name', ''], ['rfsummary', '', ''], ['marker', '', 'checkbox:1']],
  ]]));
  const issuedAt = Date.now();
  return {
    auditId: 'summary-receiver-audit', expiresAt: issuedAt + 5_000,
    featureId: 'saved-search-summary-mass-setter', formId: 'returnfields_form', inputId: 'inpt_rfsummary_1',
    inputName: 'inpt_rfsummary', issuedAt, kind: 'savedSearchSummaryNativeApply', nonce: 'nsp-summary-receiver',
    rowId: 'returnfields_row_1', rowLine: 1, selection: 'group', tableId: 'returnfields_splits', targetFingerprint,
    baselineFingerprint, batchFingerprint: baselineFingerprint, auditPayloadHash: 'd'.repeat(64), url: PAGE_URL,
  };
}

function execute(request: SavedSearchSummaryNativeApply): Promise<unknown> {
  const source = buildPageWriteMainWorldSource({
    correlationId: 'nsp_write_summary_receiver', expiresAt: request.expiresAt,
    operation: request, pageUrl: PAGE_URL, source: 'netsuite-powertoys-background',
  });
  return window.eval(representPageWriteInjection(source, receivers, receiverMode));
}

function mountNativeController(): { controller: { inpt: HTMLInputElement; name: string; setAndClose: ReturnType<typeof vi.fn>; textArray: string[] }; ok: ReturnType<typeof vi.fn> } {
  document.body.innerHTML = '<form id="returnfields_form"><table id="returnfields_splits"><tbody><tr id="returnfields_row_1" data-line-number="1"><td data-field-name="rffield">Name</td><td data-field-name="rfsummary"><input id="inpt_rfsummary_1" name="inpt_rfsummary" value=""></td><td data-field-name="marker"><input type="checkbox" checked></td></tr></tbody></table><input id="returnfields_addedit" type="button" onclick="returnfields_machine.doAddEdit();return false;"></form>';
  const input = document.querySelector<HTMLInputElement>('#inpt_rfsummary_1')!;
  const controller = {
    inpt: input,
    name: 'rfsummary',
    setAndClose: vi.fn((index: number) => { input.value = controller.textArray[index]; }),
    textArray: ['', 'Group', 'Count'],
  };
  const ok = vi.fn(() => {
    const cell = input.closest('td')!;
    cell.textContent = input.value || '\u00a0';
    input.remove();
    document.querySelector('#returnfields_addedit')?.remove();
  });
  document.querySelector<HTMLInputElement>('#returnfields_addedit')!.addEventListener('click', ok);
  Object.assign(window as Window & { dropdowns?: unknown }, { dropdowns: { rfsummary: controller } });
  return { controller, ok };
}

function appendExcludedChecks(cell: HTMLTableCellElement): void {
  const exclusions = [
    ['checkbox', { hidden: true }],
    ['radio', { style: 'display: none' }],
    ['checkbox', { id: 'nsp-summary-test' }],
    ['radio', { 'data-nsp-overlay-portal': 'summary-test' }],
    ['checkbox', { 'data-nsp-workbench': 'summary-test' }],
    ['radio', { 'data-nsp-command-center': 'summary-test' }],
  ] as const;
  for (const [type, attributes] of exclusions) {
    const wrapper = document.createElement('span');
    for (const [name, value] of Object.entries(attributes)) wrapper.setAttribute(name, value);
    const control = document.createElement('input');
    control.type = type;
    Object.defineProperty(control, 'checked', { get: () => { throw new Error('excluded checked state must not be read'); } });
    Object.defineProperty(control, 'value', { get: () => { throw new Error('excluded control value must not be read'); } });
    wrapper.append(control);
    cell.append(wrapper);
  }
}

describe.each(pageWriteReceiverModes)('saved-search Summary native receiver (%s)', (mode) => {
  beforeEach(() => {
    receiverMode = mode;
    (window as any).happyDOM?.setURL(PAGE_URL);
    document.body.replaceChildren();
  });

  afterEach(() => { delete (window as Window & { dropdowns?: unknown }).dropdowns; vi.restoreAllMocks(); });

  it('uses the exact native controller and commits Group through its visible inline OK once', async () => {
    const { controller, ok } = mountNativeController();

    await expect(execute(operation())).resolves.toEqual({
      ok: true,
      data: { affectedCount: 1, displayLabel: 'Group', kind: 'savedSearchSummaryNativeApply', outcome: 'committed-visible', selection: 'group' },
    });

    expect(controller.setAndClose).toHaveBeenCalledExactlyOnceWith(1);
    expect(ok).toHaveBeenCalledOnce();
    expect(document.querySelector('#returnfields_row_1 td[data-field-name="rfsummary"]')?.textContent).toBe('Group');
    expect(document.querySelector<HTMLInputElement>('td[data-field-name="marker"] input')?.checked).toBe(true);
  });

  it('serially commits all five public rows through the packaged receiver without changing sibling cells or checks', async () => {
    const fields = ['Name', 'Display Name', 'Description', 'Type', 'Base Price'];
    const summaries = ['', '', '', '', ''];
    document.body.innerHTML = `<form id="returnfields_form"><table id="returnfields_splits"><tbody>${fields.map((field, index) => `<tr id="returnfields_row_${index + 1}" data-line-number="${index + 1}"><td data-field-name="rffield">${field}</td><td data-field-name="rfsummary">&nbsp;</td><td data-field-name="rfformula">Formula ${index + 1}</td><td data-field-name="rffunction">Function ${index + 1}</td><td data-field-name="rfcustomlabel">Label ${index + 1}</td><td data-field-name="marker"><input type="checkbox" ${index % 2 === 0 ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></form>`;
    const baseline = () => sha256Hex(JSON.stringify(fields.map((field, index) => [
      `returnfields_row_${index + 1}`, String(index + 1), [['rffield', field, ''], ['rfsummary', summaries[index], ''], ['rfformula', `Formula ${index + 1}`, ''], ['rffunction', `Function ${index + 1}`, ''], ['rfcustomlabel', `Label ${index + 1}`, ''], ['marker', '', `checkbox:${index % 2 === 0 ? '1' : '0'}`]],
    ])));
    for (let index = 0; index < 5; index += 1) {
      const row = document.querySelector<HTMLTableRowElement>(`#returnfields_row_${index + 1}`)!;
      const cell = row.querySelector<HTMLTableCellElement>('td[data-field-name="rfsummary"]')!;
      const input = Object.assign(document.createElement('input'), { id: `inpt_rfsummary_${index + 1}`, name: 'inpt_rfsummary', value: summaries[index] });
      cell.replaceChildren(input);
      const ok = Object.assign(document.createElement('input'), { id: 'returnfields_addedit', type: 'button' });
      ok.setAttribute('onclick', 'returnfields_machine.doAddEdit();return false;');
      document.querySelector('form')!.append(ok);
      const controller = { inpt: input, name: 'rfsummary', textArray: ['', 'Group'], setAndClose: (choice: number) => { input.value = controller.textArray[choice]; } };
      Object.assign(window as Window & { dropdowns?: unknown }, { dropdowns: { [`controller-${index}`]: controller } });
      ok.addEventListener('click', () => { cell.textContent = input.value || '\u00a0'; input.remove(); ok.remove(); });
      const issuedAt = Date.now();
      const request: SavedSearchSummaryNativeApply = {
        auditId: 'summary-five-row', auditPayloadHash: 'd'.repeat(64), baselineFingerprint: baseline(), batchFingerprint: baseline(), expiresAt: issuedAt + 5_000,
        featureId: 'saved-search-summary-mass-setter', formId: 'returnfields_form', inputId: input.id, inputName: 'inpt_rfsummary', issuedAt,
        kind: 'savedSearchSummaryNativeApply', nonce: `nsp-summary-five-${index}`, rowId: row.id, rowLine: index + 1, selection: 'group', tableId: 'returnfields_splits',
        targetFingerprint: sha256Hex(JSON.stringify([input.id, 'rfsummary', 'returnfields_form', 'returnfields_splits', row.id, index + 1])), url: PAGE_URL,
      };
      await expect(execute(request)).resolves.toMatchObject({ ok: true, data: { outcome: 'committed-visible', affectedCount: 1 } });
      summaries[index] = 'Group';
    }
    expect([...document.querySelectorAll<HTMLTableCellElement>('td[data-field-name="rfsummary"]')].map(cell => cell.textContent)).toEqual(['Group', 'Group', 'Group', 'Group', 'Group']);
    expect([...document.querySelectorAll<HTMLInputElement>('td[data-field-name="marker"] input')].map(input => input.checked)).toEqual([true, false, true, false, true]);
    expect([...document.querySelectorAll<HTMLTableCellElement>('td[data-field-name="rfformula"]')].map(cell => cell.textContent)).toEqual(['Formula 1', 'Formula 2', 'Formula 3', 'Formula 4', 'Formula 5']);
  });

  it('does not click inline OK after the controller changes a sibling public cell', async () => {
    const { controller, ok } = mountNativeController();
    controller.setAndClose.mockImplementation((index: number) => {
      controller.inpt.value = controller.textArray[index];
      document.querySelector('td[data-field-name="rffield"]')!.textContent = 'Changed sibling';
    });

    await expect(execute(operation())).resolves.toEqual({
      ok: true,
      data: { affectedCount: 0, kind: 'savedSearchSummaryNativeApply', outcome: 'unknown', selection: 'group' },
    });
    expect(ok).not.toHaveBeenCalled();
  });

  it('does not click inline OK after the controller changes a visible native check', async () => {
    const { controller, ok } = mountNativeController();
    controller.setAndClose.mockImplementation((index: number) => {
      controller.inpt.value = controller.textArray[index];
      document.querySelector<HTMLInputElement>('td[data-field-name="marker"] input')!.checked = false;
    });

    await expect(execute(operation())).resolves.toEqual({
      ok: true,
      data: { affectedCount: 0, kind: 'savedSearchSummaryNativeApply', outcome: 'unknown', selection: 'group' },
    });
    expect(ok).not.toHaveBeenCalled();
  });

  it.each([
    ['group', 'Group', 1],
    ['none', '', 0],
  ] as const)('excludes hidden and owned control state from the packaged public snapshot for %s', async (selection, label, controllerIndex) => {
    const { controller, ok } = mountNativeController();
    const field = document.querySelector<HTMLTableCellElement>('td[data-field-name="rffield"]')!;
    const hiddenText = document.createElement('textarea');
    hiddenText.hidden = true;
    hiddenText.textContent = 'hidden textarea text';
    const hiddenSelect = document.createElement('select');
    hiddenSelect.style.display = 'none';
    hiddenSelect.append(Object.assign(document.createElement('option'), { textContent: 'hidden select text', value: 'hidden-select' }));
    Object.defineProperty(hiddenText, 'value', { get: () => { throw new Error('hidden textarea value must not be read'); } });
    Object.defineProperty(hiddenSelect, 'value', { get: () => { throw new Error('hidden select value must not be read'); } });
    const owned = Object.assign(document.createElement('span'), { textContent: 'owned descendant text' });
    owned.setAttribute('data-nsp-command-center', 'summary-test');
    field.append(hiddenText, hiddenSelect, owned);
    appendExcludedChecks(document.querySelector<HTMLTableCellElement>('td[data-field-name="marker"]')!);

    const request = { ...operation(), nonce: `nsp-summary-projection-${selection}`, selection };
    await expect(execute(request)).resolves.toEqual({
      ok: true,
      data: { affectedCount: 1, displayLabel: label, kind: 'savedSearchSummaryNativeApply', outcome: 'committed-visible', selection },
    });
    expect(controller.setAndClose).toHaveBeenCalledExactlyOnceWith(controllerIndex);
    expect(ok).toHaveBeenCalledOnce();
  });

  it.each([
    'returnfields_machine.doAddEdit();return false',
    'returnfields_machine.doAddEdit();return false;evil()',
  ])('rejects a non-attested inline OK handler: %s', async (onclick) => {
    const { controller, ok } = mountNativeController();
    document.querySelector<HTMLInputElement>('#returnfields_addedit')!.setAttribute('onclick', onclick);

    await expect(execute(operation())).resolves.toEqual({
      ok: true,
      data: { affectedCount: 0, kind: 'savedSearchSummaryNativeApply', outcome: 'blocked', selection: 'group' },
    });
    expect(controller.setAndClose).not.toHaveBeenCalled();
    expect(ok).not.toHaveBeenCalled();
  });
});

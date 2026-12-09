// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { sha256Hex } from '../src/core/security/hash';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import entry, { mountSavedSearchFieldFinderLauncher } from '../src/modules/field-option-inspector/module.entry';

// The real Finder/lifecycle consumes the existing public audited-service result.
// This fixture does not certify the receiver, native SDK, audit or account UAT.
const transport = vi.hoisted(() => ({ run: vi.fn(), begin: vi.fn(), complete: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: transport.run }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: transport.begin, completeHighRiskAction: transport.complete }));

const url = 'https://fixture.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&reload=T&whence=';
let owner: LifecycleScope;
beforeEach(() => { owner = new LifecycleScope(); });

afterEach(async () => {
  await entry.onDisable?.({ url });
  await owner.dispose();
  resetObserverBus();
  document.documentElement.innerHTML = '<head></head><body></body>';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each(['remove', 'revoke', 'hidden first incarnation'])('retains only the confirmed Related Date identity after native rebuild and reopening: %s', async scenario => {
  (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
  const originalLabels = ['Name', 'Display Name', 'Description', 'Type', 'Base Price'];
  const nativeRow = (label: string, line: number) => `<tr id="returnfields_row_${line}" class="uir-machine-row" data-ui-role="sublist-row" data-line-number="${line}" data-line-id="00000000-0000-4000-8000-${String(line).padStart(12, '0')}"><td></td><td>${label}</td>${'<td></td>'.repeat(8)}</tr>`;
  document.body.innerHTML = `<form id="main_form"><input name="id" value=""><input name="searchtype" value="Item">
    <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
      <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"FIXTURE_SN","text":"System Notes Fields..."},{"value":"date","text":"Date"}]'></div>
    </span><table id="returnfields_splits"><tbody>${originalLabels.map((label, index) => nativeRow(label, index + 1)).join('')}</tbody></table></form>`;
  const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
  Object.defineProperty(filter, 'offsetParent', { value: document.body });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"FIXTURE_SN_DATE","text":"Date"}]'></div>`)));
  registerSavedSearchDraftRuntime(document, url, owner);
  transport.begin.mockResolvedValue({ id: 'fixture-audit' }); transport.complete.mockResolvedValue({});
  transport.run.mockResolvedValueOnce({ ok: true, data: { kind: 'savedSearchDraftSnapshot', action: 'add', hash: 'a'.repeat(64) } }).mockImplementationOnce(async () => {
    const template = document.createElement('template');
    template.innerHTML = `<table><tbody>${nativeRow('Date', 6)}</tbody></table>`;
    const added = template.content.querySelector('tr')!;
    // Native buildtable may reconstruct every original row while retaining its
    // values; the new target has only one observed incarnation.
    const body = document.querySelector('#returnfields_splits tbody')!;
    body.replaceChildren(...Array.from(body.children, row => row.cloneNode(true)), added);
    const nativeEvidenceRow = { id: added.id, key: added.getAttribute('data-line-id')!, revision: sha256Hex(added.outerHTML.replace(' class="uir-machine-row"', '')) };
    if (scenario === 'hidden first incarnation') {
      const replacement = added.cloneNode(true);
      added.removeAttribute('id'); added.removeAttribute('data-line-number');
      added.replaceWith(replacement);
    }
    const editor = document.createElement('tr'); editor.className = 'uir-machine-row';
    editor.setAttribute('data-ui-role', 'sublist-editor');
    editor.innerHTML = '<td></td><td><input name="rffield_editor" value=""><script type="text/plain">prototype</script></td>';
    body.append(editor);
    return { ok: true, data: { kind: 'savedSearchDraftApply', action: 'add', outcome: 'applied', affectedCount: 1, line: 5,
      receipt: { fieldId: 'FIXTURE_SN_DATE', dropdownName: 'rffield', line: 5, revision: 'b'.repeat(64),
        nativeRow: nativeEvidenceRow } } };
  });
  mountSavedSearchFieldFinderLauncher({ url, scope: owner });
  const launcher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!;
  launcher.click();
  const host = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!;
  const root = host.shadowRoot!;
  root.querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!.click();
  await vi.waitFor(() => expect(root.querySelector('.nsp-field-finder-related-child')?.textContent).toContain('System Notes: Date'));
  root.querySelector<HTMLElement>('.nsp-field-finder-related-child')!.click();
  await vi.waitFor(() => expect(host.hidden).toBe(true));
  expect(transport.run).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'add', dropdownName: 'rffield', inputId: filter.id, fieldValues: ['FIXTURE_SN_DATE'], joinId: 'FIXTURE_SN', fieldLabel: 'System Notes: Date' }), 5000);
  expect(Array.from(document.querySelectorAll('#returnfields_splits tr[id^="returnfields_row_"] td:nth-child(2)'), cell => cell.textContent)).toEqual([...originalLabels, 'Date']);
  launcher.click();
  const addStatus = root.querySelector('.nsp-field-finder-status')?.textContent;
  const expectedAddStatus = scenario === 'hidden first incarnation'
    ? 'System Notes: Date added to NetSuite Results row 6. Verification stage, not a confirmed cause: [observer=observing;rawReceipt=present;nativeRow=present;confirmation=candidate-count;candidateNodes=two-plus;candidateInvalidations=candidate-attribute,native-slot-history,removal]'
    : 'System Notes: Date added to NetSuite Results row 6.';
  expect(addStatus).toBe(expectedAddStatus);
  if (scenario === 'hidden first incarnation') {
    expect(addStatus).toContain('confirmation=candidate-count');
    expect(addStatus).toContain('candidateNodes=two-plus');
    expect(addStatus).toContain('candidateInvalidations=candidate-attribute,native-slot-history,removal');
    expect(root.querySelector('[aria-label="Remove Results row 6"]')).toBeNull();
    // Quarantine is negative evidence only. A fresh authoritative native field
    // ID can still identify a row; no label/slot witness is fabricated for it.
    const nativeId = document.createElement('input'); nativeId.type = 'hidden'; nativeId.name = 'rffield'; nativeId.value = 'date';
    document.querySelector('#returnfields_row_6 td:nth-child(2)')!.append(nativeId);
    root.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); launcher.click();
    expect(root.querySelector('.nsp-field-finder-row:not(.nsp-field-finder-related-child) [aria-label="Remove Results row 6"]')).not.toBeNull();
    expect(root.querySelector('.nsp-field-finder-related-child [aria-label="Remove Results row 6"]')).toBeNull();
    return;
  }
  expect(root.querySelector('.nsp-field-finder-related-child [aria-label="Remove Results row 6"]')).not.toBeNull();
  expect(root.querySelector('.nsp-field-finder-row:not(.nsp-field-finder-related-child) [aria-label="Remove Results row 6"]')).toBeNull();
  if (scenario === 'revoke') {
    const cell = document.querySelector('#returnfields_row_6 td:nth-child(2)')!;
    cell.replaceWith(cell.cloneNode(true));
    root.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
    launcher.click();
    expect(root.querySelector('[aria-label="Remove Results row 6"]')).toBeNull();
    expect(root.querySelector('.nsp-field-finder-related-child')?.textContent).not.toContain('#6');
    expect(transport.run).toHaveBeenCalledTimes(2);
    return;
  }
  const committedReceipt = transport.run.mock.results.length;
  expect(committedReceipt).toBe(2);
  transport.run.mockResolvedValueOnce({ ok: true, data: { kind: 'savedSearchDraftSnapshot', action: 'remove', hash: 'c'.repeat(64) } }).mockImplementationOnce(async operation => {
    expect(operation.expectedOccurrence).toMatchObject({ fieldId: 'FIXTURE_SN_DATE', line: 5, revision: 'b'.repeat(64) });
    const marker = document.getElementById(operation.cancelMarkerId)!;
    const probe = (phase: string) => marker.dispatchEvent(new CustomEvent('nsp-saved-search-draft-current', { cancelable: true,
      detail: JSON.stringify({ phase, revision: operation.expectedOccurrence.revision, line: 5, fieldId: 'FIXTURE_SN_DATE' }) }));
    expect(probe('before-remove')).toBe(false);
    document.getElementById('returnfields_row_6')!.remove();
    expect(probe('after-remove')).toBe(false);
    return { ok: true, data: { kind: 'savedSearchDraftApply', action: 'remove', outcome: 'applied', affectedCount: 1 } };
  });
  root.querySelector<HTMLButtonElement>('.nsp-field-finder-related-child [aria-label="Remove Results row 6"]')!.click();
  await vi.waitFor(() => expect(transport.run).toHaveBeenCalledTimes(4));
  await vi.waitFor(() => expect(root.querySelector('.nsp-field-finder-status')?.textContent).toContain('verified'));
  expect(root.querySelector('[aria-label="Remove Results row 6"]')).toBeNull();
  expect(Array.from(document.querySelectorAll('#returnfields_splits tr[id^="returnfields_row_"] td:nth-child(2)'), cell => cell.textContent)).toEqual(originalLabels);
});

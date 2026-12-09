// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const io = vi.hoisted(() => ({ run: vi.fn(), begin: vi.fn(), complete: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: io.run }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: io.begin, completeHighRiskAction: io.complete }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: vi.fn() } } } }));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import inspector, { mountSavedSearchFieldFinderLauncher } from '../src/modules/field-option-inspector/module.entry';

// Reuses authored shapes from field-option-inspector.test.ts:712/783 and
// saved-search-related-diagnostic-integration.test.ts:19. The Finder, content
// service, local runtime grant and MAIN receiver are production code. Transport,
// audit IO, catalogue response and native SDK/row rendering are fixtures. This
// neither certifies background authorization nor reproduces native199's raw DOM.
const source = readFileSync('public/page-write-runner.js', 'utf8');
const url = 'https://12345.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&reload=T';
const relatedId = 'SN_SystemNote_DATE';
const page = window as unknown as Record<string, any>;
let scope: LifecycleScope;

function fixture(existingRelated = false) {
  document.body.innerHTML = `<form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value=""><input type="hidden" id="searchtype" name="searchtype" value="Account"><input id="searchtitle" value="Synthetic Account Search"><input id="sort1" name="sort1" value="Account_NAME"></form>
    <form id="returnfields_form" name="returnfields_form"><span class="nldropdown"><input id="inpt_rffield_14" name="inpt_rffield" type="text" placeholder="Filter by Name or ID"><input type="hidden" id="rffield_hidden" name="rffield" value=""><div class="ns-dropdown" data-name="rffield" data-options='[{"value":"Account_NAME","text":"Name"},{"value":"SN","text":"System Notes Fields..."}]'></div></span></form>
    <table id="returnfields_splits"><tbody></tbody></table>`;
  const target = document.getElementById('inpt_rffield_14') as HTMLInputElement;
  Object.defineProperty(target, 'offsetParent', { value: document.body });
  const hidden = document.getElementById('rffield_hidden') as HTMLInputElement & { machine?: unknown };
  const lines = [['Account_NAME'], ['Account_DISPLAYNAME'], ['Account_TYPE'], ['Account_DESCRIPTION'], ['Account_BALANCE']];
  if (existingRelated) lines.push([relatedId]);
  function renderNativeRows() {
    const tbody = document.querySelector('tbody')!;
    tbody.replaceChildren();
    lines.forEach(([id], index) => {
      const row = document.createElement('tr'); row.id = `returnfields_row_${index + 1}`;
      row.dataset.lineNumber = String(index + 1);
      row.innerHTML = '<td class="uir-grippy"></td><td data-field-name="rffield"></td>';
      const cell = row.children[1]; cell.append(id === relatedId ? 'System Notes: Date' : id);
      const identity = document.createElement('input'); identity.type = 'hidden'; identity.name = 'rffield'; identity.value = id;
      cell.append(identity); tbody.append(row);
    });
  }
  renderNativeRows();
  const machine = { name: 'returnfields', currentRowNum: lines.length + 1,
    dataManager: { getLineArray: () => lines }, getLineCount: () => lines.length,
    clearline: vi.fn(), buildtable: vi.fn(),
    insertdata: vi.fn((value: string, line: number) => { lines.splice(line - 1, 0, [value]); renderNativeRows(); }),
    deleteline: vi.fn((line: number) => { lines.splice(line - 1, 1); renderNativeRows(); }),
  };
  const dropdown = { name: 'rffield', inpt: target, hddn: hidden, valueArray: ['Account_NAME', 'SN'],
    getIndexForValue: (value: string) => dropdown.valueArray.indexOf(value),
    addOption: (_label: string, value: string, at: number) => { dropdown.valueArray.splice(at, 0, value); },
    setAndClose: (at: number) => { hidden.value = dropdown.valueArray[at]; },
  };
  hidden.machine = machine; page.dropdowns = { rffield: dropdown }; page.machines = { returnfields: machine }; page.setRfType = vi.fn();
  return { target, lines, machine, renderNativeRows };
}

function host(): HTMLElement { return document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!; }
function root(): ShadowRoot { return host().shadowRoot!; }
function relatedRow(): HTMLElement { return root().querySelector<HTMLElement>('.nsp-field-finder-related-child')!; }
async function openRelated() {
  mountSavedSearchFieldFinderLauncher({ url: window.location.href, scope });
  document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher')!.click();
  root().querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!.click();
  await vi.waitFor(() => expect(relatedRow()?.textContent).toContain(relatedId));
}

beforeEach(() => {
  vi.resetAllMocks(); sessionStorage.clear();
  (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
  scope = new LifecycleScope(); registerSavedSearchDraftRuntime(document, url, scope);
  io.begin.mockResolvedValue({ id: 'related-removal-repro-audit', status: 'intent-recorded' }); io.complete.mockResolvedValue({});
  io.run.mockImplementation(async operation => {
    const envelope = { correlationId: 'nsp_write_related_removal_repro', expiresAt: Date.now() + 5000, operation, pageUrl: window.location.href, source: 'netsuite-powertoys-background' };
    return await window.eval(`(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${source}\n}())`);
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"SN_SystemNote_DATE","text":"System Notes: Date"}]'></div>`)));
});
afterEach(async () => {
  await inspector.onDisable?.({ url }); await scope.dispose(); document.body.replaceChildren();
  delete page.dropdowns; delete page.machines; delete page.setRfType;
  vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('SS-05 production Finder Related removal reproduction', () => {
  it('maps an already present Related row when its catalogue is first expanded, without a second native event', async () => {
    const { lines } = fixture(true); const before = structuredClone(lines);
    await openRelated();
    expect(fetch).toHaveBeenCalledOnce();
    expect(lines).toEqual(before); expect(io.run).not.toHaveBeenCalled();
    expect(relatedRow().querySelector('[aria-label="Remove Results row 6"]'), 'Loading Related must refresh existing row mappings').not.toBeNull();
  });

  it('can map the same existing Related row after an explicit production resync (diagnostic control)', async () => {
    fixture(true); await openRelated();
    host().dispatchEvent(new CustomEvent('nsp-field-finder-resync'));
    expect(relatedRow().querySelector('[aria-label="Remove Results row 6"]')).not.toBeNull();
    expect(io.run).not.toHaveBeenCalled();
  });

  it('maps existing Related rows when a fresh palette completes from the session cache', async () => {
    fixture(true); await openRelated();
    await inspector.onDisable?.({ url });
    vi.mocked(fetch).mockClear();
    fixture(true); await openRelated();
    expect(fetch).not.toHaveBeenCalled();
    expect(relatedRow().querySelector('[aria-label="Remove Results row 6"]')).not.toBeNull();
    expect(io.run).not.toHaveBeenCalled();
  });

  it('retires the Related removal control and its retained gesture on lifecycle disposal', async () => {
    fixture(true); await openRelated();
    const palette = host();
    const remove = relatedRow().querySelector<HTMLButtonElement>('[aria-label="Remove Results row 6"]')!;
    expect(remove).not.toBeNull();
    await scope.dispose();
    expect(palette.isConnected).toBe(false);
    remove.click();
    expect(document.querySelector('[data-nsp-field-finder-palette]')).toBeNull();
    expect(io.run).not.toHaveBeenCalled();
  });

  it('reopens with current row indexing and resync retires removed occurrences', async () => {
    const { lines, renderNativeRows } = fixture(true); await openRelated();
    root().querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
    lines.unshift(['Account_NAME']); renderNativeRows();
    document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher')!.click();
    expect(relatedRow().querySelector('[aria-label="Remove Results row 7"]')).not.toBeNull();
    expect(relatedRow().querySelector('[aria-label="Remove Results row 6"]')).toBeNull();
    lines.pop(); renderNativeRows(); host().dispatchEvent(new CustomEvent('nsp-field-finder-resync'));
    expect(relatedRow().querySelector('.nsp-field-finder-remove')).toBeNull();
    expect(io.run).not.toHaveBeenCalled();
  });

  it.each(['close-reopen', 'same-id-replacement', 'dispose'] as const)('ignores a stale Related response after %s', async retirement => {
    const { target } = fixture(true);
    // Use an existing authored join identity whose catalogue has not been
    // loaded by these SN cases. No positive receiver capability is invented.
    document.querySelector<HTMLElement>('.ns-dropdown')!.dataset.options = '[{"value":"LA","text":"Login Audit Trail Fields..."}]';
    let finish!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
    mountSavedSearchFieldFinderLauncher({ url, scope });
    document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher')!.click();
    const originalHost = host(); const originalRoot = root();
    originalRoot.querySelector<HTMLButtonElement>('[aria-label="Expand Login Audit Trail"]')!.click();
    const signal = vi.mocked(fetch).mock.calls[0][1]?.signal;
    if (retirement === 'close-reopen') {
      originalRoot.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
      document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher')!.click();
      expect(signal?.aborted).toBe(true);
    } else if (retirement === 'same-id-replacement') {
      target.replaceWith(target.cloneNode(true));
    } else await scope.dispose();
    finish(new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"loginAuditTrail.date","text":"Date"}]'></div>`));
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
    expect(originalRoot.querySelector('.nsp-field-finder-related-child')).toBeNull();
    if (retirement === 'dispose') expect(originalHost.isConnected).toBe(false);
    expect(io.run).not.toHaveBeenCalled();
  });

  it.each(['duplicate-label', 'unknown-hidden-id', 'duplicate-hidden-id', 'foreign-table', 'foreign-form', 'duplicate-table', 'conflicting-index', 'malformed-index'] as const)
    ('does not expose a deletion control from ambiguous %s evidence', async ambiguity => {
      fixture(true); await openRelated();
      const nativeRow = document.getElementById('returnfields_row_6')!;
      const cell = nativeRow.querySelector<HTMLElement>('[data-field-name="rffield"]')!;
      const hidden = cell.querySelector<HTMLInputElement>('input')!;
      if (ambiguity === 'foreign-form' || ambiguity === 'duplicate-table') {
        const originalHost = host(), originalTable = document.getElementById('returnfields_splits')!;
        const oldRemove = root().querySelector<HTMLButtonElement>('[aria-label="Remove Results row 6"]')!;
        expect(originalHost.isConnected).toBe(true); expect(originalHost.hidden).toBe(false);
        expect(oldRemove).not.toBeNull(); expect(oldRemove.isConnected).toBe(true); expect(oldRemove.disabled).toBe(false);
        const matrix = (table: Element) => Array.from(table.querySelectorAll<HTMLTableRowElement>('tr'), row =>
          [row.id, row.getAttribute('data-line-number'), Array.from(row.cells, entry => entry.innerHTML)]);
        const beforeMatrix = matrix(originalTable);
        const machine = page.machines.returnfields, beforeLines = structuredClone(machine.dataManager.getLineArray());
        const facade = await import('../src/core/write/saved-search-draft');
        const service = vi.spyOn(facade, 'runAuditedSavedSearchDraft');
        if (ambiguity === 'foreign-form') document.getElementById('main_form')!.append(originalTable);
        else document.body.append(originalTable.cloneNode(true));
        originalHost.dispatchEvent(new CustomEvent('nsp-field-finder-resync'));
        // Root arbitration: invalid owners retire the surface, rather than
        // retaining a stale palette merely to inspect its pruned controls.
        await vi.waitFor(() => expect(originalHost.isConnected).toBe(false));
        expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
        expect(document.querySelector('[aria-label="Remove Results row 6"]')).toBeNull();
        expect(oldRemove.isConnected).toBe(false);
        oldRemove.disabled = false; oldRemove.click();
        oldRemove.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        originalHost.dispatchEvent(new CustomEvent('nsp-field-finder-resync'));
        for (let index = 0; index < 20; index++) await Promise.resolve();
        expect(service).not.toHaveBeenCalled(); expect(io.run).not.toHaveBeenCalled(); expect(io.begin).not.toHaveBeenCalled();
        expect(machine.deleteline).not.toHaveBeenCalled();
        expect(machine.dataManager.getLineArray()).toEqual(beforeLines);
        const tables = document.querySelectorAll('[id="returnfields_splits"]');
        expect(tables).toHaveLength(ambiguity === 'duplicate-table' ? 2 : 1);
        tables.forEach(table => expect(matrix(table)).toEqual(beforeMatrix));
        expect(originalHost.isConnected).toBe(false); expect(oldRemove.isConnected).toBe(false);
        expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
        expect(document.querySelector('[aria-label="Remove Results row 6"]')).toBeNull();
        return;
      }
      if (ambiguity === 'duplicate-label') {
        // Existing authored native identities, deliberately ambiguous labels.
        hidden.remove(); cell.textContent = 'Name';
        const dropdown = document.querySelector<HTMLElement>('.ns-dropdown')!;
        dropdown.dataset.options = '[{"value":"Account_NAME","text":"Name"},{"value":"Account_DISPLAYNAME","text":"Name"},{"value":"SN","text":"System Notes Fields..."}]';
      } else if (ambiguity === 'unknown-hidden-id') { hidden.value = 'Account_TYPE'; cell.firstChild!.textContent = 'Name'; }
      else if (ambiguity === 'duplicate-hidden-id') cell.append(hidden.cloneNode(true));
      else if (ambiguity === 'conflicting-index') nativeRow.setAttribute('data-line-number', '5');
      else if (ambiguity === 'malformed-index') nativeRow.setAttribute('data-line-number', '6garbage');
      else {
        const foreign = document.createElement('table'); foreign.id = 'other-feature-results';
        foreign.append(nativeRow); document.body.append(foreign);
      }
      host().dispatchEvent(new CustomEvent('nsp-field-finder-resync'));
      expect(root().querySelector('[aria-label="Remove Results row 6"]')).toBeNull();
      if (ambiguity.endsWith('index')) expect(relatedRow().querySelector('.nsp-field-finder-remove')).toBeNull();
      expect(io.run).not.toHaveBeenCalled();
    });

  it('keeps a unique native hidden ID authoritative when display labels are duplicated', async () => {
    fixture(true); await openRelated();
    document.querySelector<HTMLElement>('.ns-dropdown')!.dataset.options = '[{"value":"Account_NAME","text":"Name"},{"value":"Account_DISPLAYNAME","text":"Name"},{"value":"SN","text":"System Notes Fields..."}]';
    const cell = document.getElementById('returnfields_row_6')!.querySelector<HTMLElement>('[data-field-name="rffield"]')!;
    cell.firstChild!.textContent = 'Name'; cell.querySelector<HTMLInputElement>('input')!.value = 'Account_DISPLAYNAME';
    host().dispatchEvent(new CustomEvent('nsp-field-finder-resync'));
    const field = Array.from(root().querySelectorAll<HTMLElement>('.nsp-field-finder-row'))
      .find(row => row.querySelector('.nsp-field-finder-id')?.textContent === 'Account_DISPLAYNAME');
    expect(field?.querySelector('[aria-label="Remove Results row 6"]')).not.toBeNull();
    expect(relatedRow().querySelector('.nsp-field-finder-remove')).toBeNull();
    expect(io.run).not.toHaveBeenCalled();
  });

  it.each(['reorder', 'replace-row', 'replace-table', 'reassign-form'] as const)
    ('refuses a retained e=T removal button after native %s before any resync', async change => {
      const editUrl = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T';
      (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(editUrl);
      registerSavedSearchDraftRuntime(document, editUrl, scope);
      const { lines, machine, renderNativeRows, target } = fixture(true);
      await openRelated();
      const remove = relatedRow().querySelector<HTMLButtonElement>('[aria-label="Remove Results row 6"]')!;
      expect(remove).not.toBeNull();
      if (change === 'reorder') { [lines[0], lines[5]] = [lines[5], lines[0]]; renderNativeRows(); }
      else if (change === 'replace-row') { lines[5] = ['Account_NAME']; renderNativeRows(); }
      else if (change === 'replace-table') {
        const table = document.getElementById('returnfields_splits')!; table.replaceWith(table.cloneNode(true));
      } else document.getElementById('main_form')!.append(target.closest('.nldropdown')!);
      const afterNativeChange = structuredClone(lines);
      // No event/resync/wait before click: exercise the retained UI control in
      // the window before the Results observer can rebuild its occurrence.
      expect(remove.isConnected).toBe(true); remove.click();
      await vi.waitFor(() => expect(remove.disabled).toBe(false));
      expect(lines, 'A retained control must not remove a different current field/owner').toEqual(afterNativeChange);
      expect(machine.deleteline).not.toHaveBeenCalled();
      expect(io.run).not.toHaveBeenCalled(); expect(io.begin).not.toHaveBeenCalled();
    });

  it.each(['same-table', 'same-table-fallback-row', 'nested-table', 'nested-cell'] as const)('never exposes or dispatches a foreign Related claim for native line 1 in %s', async placement => {
    const editUrl = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T';
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(editUrl);
    registerSavedSearchDraftRuntime(document, editUrl, scope);
    const { lines, machine } = fixture(); const before = structuredClone(lines);
    expect(lines[0]).toEqual(['Account_NAME']);
    const foreignRow = document.createElement('tr'); foreignRow.id = 'returnfields_row_1'; foreignRow.dataset.lineNumber = '1';
    foreignRow.innerHTML = '<td></td><td data-field-name="rffield">System Notes: Date<input type="hidden" name="rffield" value="SN_SystemNote_DATE"></td>';
    const tbody = document.querySelector('tbody')!;
    if (placement.startsWith('same-table')) {
      if (placement === 'same-table-fallback-row') { foreignRow.removeAttribute('id'); foreignRow.className = 'uir-machine-row'; }
      tbody.append(foreignRow);
    }
    else {
      const foreignTable = document.createElement('table'); foreignTable.id = 'other-feature-results';
      foreignTable.append(foreignRow);
      if (placement === 'nested-cell') {
        const nativeCell = document.getElementById('returnfields_row_1')!.querySelector<HTMLElement>('[data-field-name="rffield"]')!;
        nativeCell.querySelector('input')!.remove(); nativeCell.append(foreignTable);
      } else {
        const wrapperRow = document.createElement('tr'); const cell = document.createElement('td');
        cell.append(foreignTable); wrapperRow.append(cell); tbody.append(wrapperRow);
      }
    }
    await openRelated();
    const remove = relatedRow().querySelector<HTMLButtonElement>('[aria-label="Remove Results row 1"]');
    // If a regression exposes the foreign control, exercise the actual service
    // and receiver so the failure proves the wrong native line was removed.
    remove?.click();
    if (remove) await vi.waitFor(() => expect(remove.disabled).toBe(false));
    expect(lines, 'A foreign SN claim must not remove native Account_NAME').toEqual(before);
    expect(remove).toBeNull();
    if (placement.startsWith('same-table')) expect(root().querySelector('[aria-label="Remove Results row 1"]')).toBeNull();
    expect(machine.deleteline).not.toHaveBeenCalled();
    expect(io.run).not.toHaveBeenCalled(); expect(io.begin).not.toHaveBeenCalled(); expect(io.complete).not.toHaveBeenCalled();
  });

  it.each(['different-field', 'same-field'] as const)('refuses a retained removal control when a second %s same-table row claims its line before resync', async duplicate => {
    const editUrl = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T';
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(editUrl);
    registerSavedSearchDraftRuntime(document, editUrl, scope);
    const { lines, machine } = fixture(true); const before = structuredClone(lines);
    await openRelated();
    const remove = relatedRow().querySelector<HTMLButtonElement>('[aria-label="Remove Results row 6"]')!;
    const secondOwner = document.getElementById('returnfields_row_6')!.cloneNode(true) as HTMLElement;
    if (duplicate === 'different-field') secondOwner.querySelector<HTMLInputElement>('input')!.value = 'Account_NAME';
    document.querySelector('tbody')!.append(secondOwner);
    remove.click();
    await vi.waitFor(() => expect(remove.disabled).toBe(false));
    expect(lines).toEqual(before); expect(machine.deleteline).not.toHaveBeenCalled();
    expect(io.run).not.toHaveBeenCalled(); expect(io.begin).not.toHaveBeenCalled(); expect(io.complete).not.toHaveBeenCalled();
    expect(root().querySelector('[aria-label="Remove Results row 6"]')).toBeNull();
  });

  it('preserves repeated fields on distinct valid native lines and removes only the chosen occurrence', async () => {
    const editUrl = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T';
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(editUrl);
    registerSavedSearchDraftRuntime(document, editUrl, scope);
    const { lines, machine, renderNativeRows } = fixture(true);
    lines[0] = [relatedId]; renderNativeRows(); const expected = structuredClone(lines.slice(0, 5));
    await openRelated();
    expect(relatedRow().querySelector('[aria-label="Remove Results row 1"]')).not.toBeNull();
    relatedRow().querySelector<HTMLButtonElement>('[aria-label="Remove Results row 6"]')!.click();
    await vi.waitFor(() => expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' })));
    expect(lines).toEqual(expected); expect(lines[0]).toEqual([relatedId]);
    expect(machine.deleteline).toHaveBeenCalledExactlyOnceWith(6, true); expect(io.run).toHaveBeenCalledTimes(2);
  });

  it.each(['identified', 'anonymous', 'wrapped'] as const)('removes the unchanged current Related occurrence in an %s Classic table on e=T through the production service and receiver', async tableShape => {
    const editUrl = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T';
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(editUrl);
    registerSavedSearchDraftRuntime(document, editUrl, scope);
    const { lines, machine } = fixture(true); const initial = structuredClone(lines.slice(0, 5));
    if (tableShape === 'anonymous') document.getElementById('returnfields_splits')!.removeAttribute('id');
    else if (tableShape === 'wrapped') {
      const table = document.getElementById('returnfields_splits')!; table.removeAttribute('id');
      const wrapper = document.createElement('div'); wrapper.id = 'returnfields_splits';
      table.before(wrapper); wrapper.append(table);
    }
    await openRelated();
    relatedRow().querySelector<HTMLButtonElement>('[aria-label="Remove Results row 6"]')!.click();
    await vi.waitFor(() => expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' })));
    expect(lines).toEqual(initial); expect(machine.deleteline).toHaveBeenCalledExactlyOnceWith(6, true);
    expect(io.run).toHaveBeenCalledTimes(2); expect(io.begin).toHaveBeenCalledOnce();
  });

  it('restores the exact five authored initial rows through Finder after one receiver-confirmed Related addition', async () => {
    const { lines, machine } = fixture(); const before = structuredClone(lines);
    await openRelated();
    root().querySelector<HTMLButtonElement>('[aria-label="Keep Finder open"]')!.click();
    relatedRow().click();
    await vi.waitFor(() => expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' })));
    expect(lines.slice(0, 5)).toEqual(before); expect(lines[5]).toEqual([relatedId]); expect(lines).toHaveLength(6);
    const remove = relatedRow().querySelector<HTMLButtonElement>('[aria-label="Remove Results row 6"]');
    expect(remove, 'Authored hidden native row identity makes the removal control observable').not.toBeNull();
    remove!.click();
    await vi.waitFor(() => expect(io.run.mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(io.run.mock.calls[2][0]).toMatchObject({ kind: 'savedSearchDraftSnapshot', action: 'remove', line: 5 });
    const response = await io.run.mock.results[2].value;
    await vi.waitFor(() => expect(remove!.disabled).toBe(false));
    expect(lines, `Finder removal must restore the initial rows; snapshot diagnostic: ${response.data?.diagnostic ?? 'none'}`).toEqual(before);
    expect(machine.deleteline).toHaveBeenCalledExactlyOnceWith(6, true);
    expect(io.begin).toHaveBeenCalledTimes(2);
    expect((document.getElementById('searchtitle') as HTMLInputElement).value).toBe('Synthetic Account Search');
    expect((document.getElementById('sort1') as HTMLInputElement).value).toBe('Account_NAME');
  });
});

// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import { runAuditedSavedSearchDraft } from '../src/core/write/saved-search-draft';
import lineIdEntry from '../src/modules/line-id-overlay/module.entry';
import inspectorEntry, { mountSavedSearchFieldFinderLauncher } from '../src/modules/field-option-inspector/module.entry';
import * as draftService from '../src/core/write/saved-search-draft';

const io = vi.hoisted(() => ({ run: vi.fn(), begin: vi.fn(), complete: vi.fn(), getLineIds: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: io.run }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: io.begin, completeHighRiskAction: io.complete }));
vi.mock('../src/core/page-bridge/page-bridge', () => ({ getLineIds: io.getLineIds }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: vi.fn() } } } }));

// Real Line ID producer, audited content service and raw production receiver.
// Only native SDK/background/read/audit IO is doubled. No receipt or witness is
// authored by the test. This is source coexistence, not native/browser UAT.
const receiver = readFileSync('public/page-write-runner.js', 'utf8');
const url = 'https://fixture.app.netsuite.com/app/common/search/search.nl?searchtype=Item&rectype=-1&cu=T&e=F';
const page = window as unknown as Record<string, any>;
let scope: LifecycleScope;
const lineContext = () => ({ url, settings: {}, scope });

beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
  scope = new LifecycleScope(); registerSavedSearchDraftRuntime(document, url, scope);
  io.begin.mockResolvedValue({ id: 'fixture-line-coexistence-audit' }); io.complete.mockResolvedValue({});
  io.run.mockImplementation(async operation => {
    const envelope = { correlationId: 'nsp_write_line_coexistence', expiresAt: Date.now() + 5000, operation,
      pageUrl: url, source: 'netsuite-powertoys-background' };
    return await window.eval(`(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${receiver}\n}())`);
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"FIXTURE_SN_DATE","text":"Date"}]'></div>`)));
});
afterEach(async () => {
  await inspectorEntry.onDisable?.({ url });
  await lineIdEntry.onDisable?.(lineContext()); await scope.dispose(); resetObserverBus();
  document.body.replaceChildren(); delete page.dropdowns; delete page.machines; delete page.setRfType;
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

it.each(['without overlay', 'during audit', 'after confirmation', 'native cell clone', 'native row clone', 'unmarked nsp-class text', 'inspector delayed audit'])('real Related receipt and actual Line ID producer: %s', async timing => {
  const labels = ['Name', 'Display Name', 'Description', 'Type', 'Base Price'];
  const fields = ['Item_NAME', 'Item_DISPLAYNAME', 'Item_DESCRIPTION', 'Item_TYPE', 'Item_BASEPRICE'];
  document.body.innerHTML = `<form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value=""><input type="hidden" id="searchtype" name="searchtype" value="Item"><input name="searchtitle" value="Fixture title"></form>
    <form id="returnfields_form" name="returnfields_form"><input id="inpt_rffield_15" name="inpt_rffield" value=""><input type="hidden" id="rffield_hidden" name="rffield" value="">
    <table id="returnfields_splits" class="uir-machine-table"><tbody></tbody></table></form>`;
  const target = document.getElementById('inpt_rffield_15') as HTMLInputElement;
  const hidden = document.getElementById('rffield_hidden') as HTMLInputElement & { machine?: unknown };
  const lines = fields.map(field => [field]);
  const render = () => {
    const template = document.createElement('template');
    template.innerHTML = `<table><tbody>${lines.map((line, index) => {
      const label = labels[fields.indexOf(line[0])] ?? 'Date';
      //207 evidence: grippy TD +10 data-field-name cells. Unobserved account
      // column names and UUIDs are explicit synthetic fixture values.
      const cells = timing === 'inspector delayed audit'
        ? `<td></td><td data-field-name="rffield" style="height:100%">${label}</td>${Array.from({ length: 9 }, (_, column) => `<td data-field-name="fixture_column_${column}" style="height:100%"></td>`).join('')}`
        : `<td></td><td>${label}</td>${'<td></td>'.repeat(8)}`;
      return `<tr id="returnfields_row_${index + 1}" class="uir-machine-row" data-line-number="${index + 1}" data-line-id="00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}">${cells}</tr>`;
    }).join('')}</tbody></table>`;
    document.querySelector('#returnfields_splits tbody')!.replaceChildren(...template.content.querySelectorAll('tr'));
  };
  const machine = { name: 'returnfields', currentRowNum: 6, dataManager: { getLineArray: () => lines }, getLineCount: () => lines.length,
    clearline: vi.fn(), buildtable: vi.fn(render), deleteline: vi.fn(),
    insertdata: vi.fn((field: string, line: number) => { lines.splice(line - 1, 0, [field]); }) };
  const dropdown = { name: 'rffield', inpt: target, hddn: hidden, valueArray: ['Item_NAME', 'SN', 'date'],
    getIndexForValue: (value: string) => dropdown.valueArray.indexOf(value),
    addOption: (_label: string, value: string, index: number) => { dropdown.valueArray.splice(index, 0, value); },
    setAndClose: (index: number) => { hidden.value = dropdown.valueArray[index]; } };
  hidden.machine = machine; page.dropdowns = { rffield: dropdown }; page.machines = { returnfields: machine }; page.setRfType = vi.fn(); render();
  io.getLineIds.mockImplementation(async () => ({ ok: true, data: { returnfields: lines.map(() => 'new') } }));
  const decorate = async () => {
    await lineIdEntry.onEnable?.(lineContext());
    await vi.waitFor(() => expect(document.querySelector('#returnfields_row_6 .nsp-line-id-badge')?.shadowRoot?.textContent).toContain('new'));
  };
  if (timing === 'inspector delayed audit') {
    // Diagnosis-only full composition. Native SDK values remain synthetic;
    // neither this test nor the known UI ID claims the actual account SDK token.
    (document.querySelector('input[name="searchtitle"]') as HTMLInputElement).value = 'Custom Item Search';
    target.type = 'text'; target.placeholder = 'Filter by Name or ID';
    Object.defineProperty(target, 'offsetParent', { value: document.body });
    const catalog = document.createElement('div'); catalog.className = 'ns-dropdown';
    catalog.dataset.name = 'rffield'; catalog.dataset.options = JSON.stringify([{ value: 'SN', text: 'System Notes Fields...' }, { value: 'date', text: 'Date' }]);
    target.after(catalog);
    await lineIdEntry.onEnable?.(lineContext());
    await vi.waitFor(() => expect(document.querySelectorAll('.nsp-line-id-badge')).toHaveLength(5));
    let finishAudit!: () => void;
    io.complete.mockImplementationOnce(() => new Promise<void>(resolve => { finishAudit = resolve; }));
    const service = vi.spyOn(draftService, 'runAuditedSavedSearchDraft');
    mountSavedSearchFieldFinderLauncher({ url, scope });
    const launcher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!;
    launcher.click();
    const host = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!;
    const palette = host.shadowRoot!;
    palette.querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!.click();
    await vi.waitFor(() => expect(palette.querySelector('.nsp-field-finder-related-child')?.textContent).toContain('System Notes: Date'));
    palette.querySelector<HTMLElement>('.nsp-field-finder-related-child')!.click();
    await vi.waitFor(() => expect(finishAudit).toBeDefined());
    expect(lines).toEqual([...fields.map(field => [field]), ['FIXTURE_SN_DATE']]);
    const raw = await io.run.mock.results[1].value;
    expect(raw.data).toMatchObject({ outcome: 'applied', affectedCount: 1, line: 5, receipt: { fieldId: 'FIXTURE_SN_DATE', nativeRow: { id: 'returnfields_row_6' } } });
    expect(host.hidden).toBe(false);
    await vi.waitFor(() => expect(document.querySelector('#returnfields_row_6 .nsp-line-id-badge')?.getAttribute('data-nsp-injected')).toBe('line-id-overlay'));
    finishAudit();
    await vi.waitFor(() => expect(host.hidden).toBe(true));
    const actualExecution = await service.mock.results[0].value;
    expect(actualExecution.occurrence?.isCurrent()).toBe(true);
    expect(actualExecution.diagnostics).toEqual({ observer: 'observing', rawReceipt: 'present', nativeRow: 'present', confirmation: 'confirmed' });
    expect(palette.querySelector('.nsp-field-finder-status')?.textContent).toBe('System Notes: Date added to NetSuite Results row 6.');
    launcher.click();
    expect(palette.querySelector('.nsp-field-finder-related-child [aria-label="Remove Results row 6"]')).not.toBeNull();
    expect(palette.querySelector('.nsp-field-finder-row:not(.nsp-field-finder-related-child) [aria-label="Remove Results row 6"]')).toBeNull();
    palette.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); launcher.click();
    expect(palette.querySelector('.nsp-field-finder-related-child [aria-label="Remove Results row 6"]')).not.toBeNull();
    document.getElementById('returnfields_row_6')!.replaceWith(document.getElementById('returnfields_row_6')!.cloneNode(true));
    palette.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); launcher.click();
    expect(palette.querySelector('.nsp-field-finder-status')?.textContent).toContain('revocation=candidate-history;finder=pruned-stale');
    expect(palette.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('FIXTURE_SN_DATE');
    expect(palette.querySelector('.nsp-field-finder-related-child [aria-label="Remove Results row 6"]')).toBeNull();
    machine.currentRowNum = 7;
    palette.querySelector<HTMLElement>('.nsp-field-finder-related-child')!.click();
    await vi.waitFor(() => expect(palette.querySelector('.nsp-field-finder-status')?.textContent).toBe('System Notes: Date added to NetSuite Results row 7.'));
    expect(palette.querySelector('.nsp-field-finder-related-child [aria-label="Remove Results row 6"]')).toBeNull();
    await inspectorEntry.onDisable?.({ url });
    mountSavedSearchFieldFinderLauncher({ url, scope });
    document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!.click();
    const replacement = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!.shadowRoot!;
    expect(replacement.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('candidate-history');
    expect(replacement.querySelector('.nsp-field-finder-related-child [aria-label="Remove Results row 6"]')).toBeNull();
    // This global assertion exercises the pre-existing ordinary-Date fallback,
    // rather than relying on unexpanded, palette-local Related children.
    expect(replacement.querySelector('[aria-label="Remove Results row 6"]')).toBeNull();
    const standardDate = [...replacement.querySelectorAll<HTMLElement>('.nsp-field-finder-row')]
      .find((row) => !row.classList.contains('nsp-field-finder-related-child') && row.textContent?.includes('Date'));
    expect(standardDate).toBeDefined();
    // This is a fresh, receipt-confirmed own standard add at the exact slot
    // which the stale Related receipt previously made ambiguous. It is not an
    // external same-label reuse: the real service/receiver creates the new
    // occurrence and its currentness is witnessed before owner replacement.
    machine.currentRowNum = 6;
    standardDate!.click();
    await vi.waitFor(() => expect(replacement.querySelector('.nsp-field-finder-status')?.textContent).toBe('Date added to NetSuite Results row 6.'));
    const freshStandardExecution = await service.mock.results[2].value;
    expect(freshStandardExecution.occurrence?.receipt).toMatchObject({ fieldId: 'date', line: 5 });
    expect(freshStandardExecution.occurrence?.isCurrent()).toBe(true);
    await inspectorEntry.onDisable?.({ url });
    mountSavedSearchFieldFinderLauncher({ url, scope });
    document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!.click();
    const freshStandardReplacement = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!.shadowRoot!;
    expect(freshStandardReplacement.querySelector('[aria-label="Remove Results row 6"]')).not.toBeNull();
    machine.currentRowNum = 8;
    [...freshStandardReplacement.querySelectorAll<HTMLElement>('.nsp-field-finder-row')]
      .find((row) => !row.classList.contains('nsp-field-finder-related-child') && row.textContent?.includes('Date'))!.click();
    await vi.waitFor(() => expect(freshStandardReplacement.querySelector('.nsp-field-finder-status')?.textContent).toBe('Date added to NetSuite Results row 8.'));
    await inspectorEntry.onDisable?.({ url });
    mountSavedSearchFieldFinderLauncher({ url, scope });
    document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!.click();
    const standardReplacement = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!.shadowRoot!;
    expect(standardReplacement.querySelector('[aria-label="Remove Results row 8"]')).not.toBeNull();
    // A route retirement must not carry the old document-route negative into
    // the replacement Finder. This observes the real fallback remount; it
    // does not manufacture a receipt or revive the same-route stale row.
    const routeChanged = `${url}&fixtureRoute=next`;
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(routeChanged);
    mountSavedSearchFieldFinderLauncher({ url: routeChanged, scope });
    document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!.click();
    const routeReplacement = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!.shadowRoot!;
    expect(routeReplacement.querySelector('[aria-label="Remove Results row 7"]')).not.toBeNull();
    expect((document.querySelector('input[name="searchtitle"]') as HTMLInputElement).value).toBe('Custom Item Search');
    expect(machine.deleteline).not.toHaveBeenCalled();
    return;
  }
  if (timing === 'during audit') io.complete.mockImplementationOnce(decorate);
  const execution = await runAuditedSavedSearchDraft({ target, isCurrent: () => true,
    request: { action: 'add', dropdownName: 'rffield', inputId: target.id, fieldValues: ['FIXTURE_SN_DATE'], joinId: 'SN', fieldLabel: 'System Notes: Date' } });
  expect(execution, JSON.stringify(execution)).toMatchObject({ outcome: 'applied', affectedCount: 1, line: 5, auditPending: false });
  expect(lines).toEqual([...fields.map(field => [field]), ['FIXTURE_SN_DATE']]);
  if (timing !== 'during audit' && timing !== 'without overlay') {
    expect(execution.occurrence?.isCurrent()).toBe(true);
    await decorate();
  }
  expect(execution.occurrence?.isCurrent()).toBe(true);
  if (timing === 'without overlay') return;
  const badge = document.querySelector('#returnfields_row_6 .nsp-line-id-badge')!;
  expect(badge.getAttribute('title')).toBe('Unsaved line');
  expect(document.querySelectorAll('.nsp-line-id-badge')).toHaveLength(6);
  expect(Array.from(document.querySelectorAll('#returnfields_splits tr td:nth-child(2)'), cell => cell.textContent)).toEqual([...labels, 'Date']);
  expect((document.querySelector('input[name="searchtitle"]') as HTMLInputElement).value).toBe('Fixture title');
  expect(machine.deleteline).not.toHaveBeenCalled();
  if (timing === 'native cell clone') {
    const cell = document.querySelector('#returnfields_row_6 td:nth-child(2)')!; cell.replaceWith(cell.cloneNode(true));
  }
  if (timing === 'native row clone') {
    const row = document.getElementById('returnfields_row_6')!; row.replaceWith(row.cloneNode(true));
  }
  if (timing === 'unmarked nsp-class text') {
    const native = document.createElement('span'); native.className = 'nsp-native-annotation'; native.textContent = 'Changed native value';
    document.querySelector('#returnfields_row_6 td:nth-child(2)')!.append(native);
  }
  const intact = ['during audit', 'after confirmation'].includes(timing);
  expect(execution.occurrence?.isCurrent()).toBe(intact);
  await lineIdEntry.onDisable?.(lineContext());
  expect(execution.occurrence?.isCurrent()).toBe(intact);
  await scope.dispose();
  // A native row clone may contain cloned visual hosts; those are not the
  // producer's owned nodes and disabling it must not remove somebody else's DOM.
  if (timing !== 'native row clone') expect(document.querySelector('.nsp-line-id-badge')).toBeNull();
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
});

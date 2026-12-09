// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Executes the production one-shot MAIN-world receiver. Native machine APIs
// below are fixtures, not evidence of a real NetSuite write or receiver consent.
const source = readFileSync(join('public', 'page-write-runner.js'), 'utf8');
type Request = Record<string, unknown>;
const page = window as unknown as Record<string, any>;
let lifetimeSequence = 0;

function installLifetime(): HTMLSpanElement {
  const marker = document.createElement('span');
  marker.id = `nsp-draft-lifetime-fixture-${++lifetimeSequence}`;
  marker.hidden = true;
  marker.setAttribute('data-nsp-draft-lifetime', '');
  // Fixture only for the owning content listener. The production service and
  // actual runtime grant are exercised together in form-ownership-124 tests.
  const input = document.querySelector('input, select') as HTMLInputElement | HTMLSelectElement;
  const form = input.form;
  const formAttribute = input.getAttribute('form');
  marker.addEventListener('nsp-saved-search-draft-current', (event) => {
    if (input.isConnected && input.form === form && form?.isConnected && input.getAttribute('form') === formAttribute) event.preventDefault();
  });
  document.body.append(marker);
  return marker;
}

function execute(operation: Request, envelopeOverrides: Request = {}, lexicalPrelude = '', lexicalTail = ''): Promise<any> {
  const envelope = {
    correlationId: 'nsp_write_saved_search_draft', expiresAt: Date.now() + 5_000,
    operation, pageUrl: window.location.href, source: 'netsuite-powertoys-background',
    ...envelopeOverrides,
  };
  return window.eval(`(function () { ${lexicalPrelude} const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${source}\n${lexicalTail}\n}())`);
}

function request(action = 'add', extra: Request = {}): Request {
  return {
    kind: 'savedSearchDraftSnapshot', action, dropdownName: 'rffield', inputId: 'inpt_rffield_15',
    ...(action === 'add' || action === 'select' || action === 'selectMany' ? { fieldValues: ['entity'] } : {}),
    url: window.location.href, ...extra,
  };
}

async function freeze(operation: Request): Promise<Request> {
  const response = await execute(operation);
  expect(response).toMatchObject({ ok: true, data: { kind: 'savedSearchDraftSnapshot', action: operation.action } });
  expect(response.data).not.toHaveProperty('rejected');
  expect(response.data.hash).toMatch(/^[a-f0-9]{64}$/);
  return { ...operation, kind: 'savedSearchDraftApply', expectedHash: response.data.hash, auditId: 'fixture-audit', cancelMarkerId: installLifetime().id };
}

function expectSnapshotRejected(result: any, stage?: string): void {
  expect(result).toMatchObject({ ok: true, data: { kind: 'savedSearchDraftSnapshot', rejected: true } });
  expect(Object.keys(result.data).sort()).toEqual(['action', 'diagnostic', 'kind', 'rejected']);
  expect(['receiver-route', 'receiver-target', 'receiver-native-type', 'receiver-new-draft', 'receiver-native-api', 'receiver-native-state', 'receiver-catalogue', 'receiver-continuity', 'receiver-hash', 'receiver-mutation', 'receiver-unknown']).toContain(result.data.diagnostic);
  if (stage) expect(result.data.diagnostic).toBe(stage);
}

function machineFixture(wrapped = false) {
  document.body.innerHTML = `${wrapped ? '<div>' : ''}<form name="returnfields_main_form" id="returnfields_main_form">
    <input id="inpt_rffield_15" name="rffield" value="Field query">
    <input id="rffield_hidden" name="rffield_hidden" value="tranid">
    <input name="searchtype" value="Transaction"><textarea name="formula">formula-before</textarea>
  </form>${wrapped ? '</div>' : ''}`;
  const input = document.getElementById('inpt_rffield_15') as HTMLInputElement;
  const lines: string[][] = [['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']];
  const machine = {
    name: 'returnfields', currentRowNum: 2,
    dataManager: { getLineArray: vi.fn(() => lines) },
    getLineCount: vi.fn(() => lines.length),
    clearline: vi.fn(), buildtable: vi.fn(),
    insertdata: vi.fn((value: string, line: number) => { lines.splice(line - 1, 0, [value]); }),
    deleteline: vi.fn((line: number) => { lines.splice(line - 1, 1); }),
  };
  const hidden = document.getElementById('rffield_hidden') as HTMLInputElement & { machine?: typeof machine };
  hidden.machine = machine;
  const dropdown = {
    name: 'rffield', inpt: input, hddn: hidden,
    valueArray: ['tranid', 'amount', 'memo', 'entity', 'LA'],
    getIndexForValue: vi.fn((value: string) => dropdown.valueArray.indexOf(value)),
    setAndClose: vi.fn((index: number) => { hidden.value = dropdown.valueArray[index]; }),
    addOption: vi.fn((_label: string, value: string, index: number) => { dropdown.valueArray.splice(index, 0, value); }),
  };
  page.dropdowns = { result: dropdown };
  page.machines = { returnfields: machine };
  page.setRfType = vi.fn();
  return { input, lines, machine, dropdown, hidden };
}

function nativeFixture(multiple = false) {
  document.body.innerHTML = `<form name="searchform"><select id="rffield" name="rffield" ${multiple ? 'multiple' : ''}>
    <option value="tranid" selected>Document number</option><option value="entity">Name</option>
    <option value="memo">Memo</option><option value="disabled" disabled>Unavailable</option>
  </select></form>`;
  const select = document.getElementById('rffield') as HTMLSelectElement;
  return { select, operation: request(multiple ? 'selectMany' : 'select', { inputId: select.id, fieldValues: multiple ? ['entity', 'memo'] : ['entity'] }) };
}

function crossFormRelatedFixture() {
  const fixture = machineFixture();
  const type = document.querySelector<HTMLInputElement>('input[name="searchtype"]')!;
  const main = document.createElement('form'); main.id = 'main_form'; main.name = 'main_form';
  document.body.append(main); main.append(type);
  fixture.input.form!.id = 'returnfields_form';
  const operation = request('add', { fieldValues: ['customer.internalid'], joinId: 'LA', fieldLabel: 'Client label' });
  const response = () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"customer.internalid","text":"Internal ID"}]'></div>`);
  return { ...fixture, type, main, operation, response };
}

function newAccountDraftFixture() {
  const fixture = crossFormRelatedFixture();
  window.history.replaceState(null, '', '/app/common/search/search.nl?searchtype=Account&rectype=-1&cu=T&e=F');
  fixture.type.id = 'searchtype'; fixture.type.type = 'hidden'; fixture.type.value = 'Account';
  fixture.input.form!.setAttribute('name', 'returnfields_form');
  const identity = document.createElement('input'); identity.id = 'id'; identity.name = 'id'; identity.type = 'hidden'; identity.value = '';
  fixture.main.append(identity);
  fixture.dropdown.valueArray[4] = 'SN';
  const operation = request('add', { fieldValues: ['SN_SystemNote_DATE'], joinId: 'SN', fieldLabel: 'System Notes: Date' });
  const response = () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"SN_SystemNote_DATE","text":"System Notes: Date"}]'></div>`);
  return { ...fixture, identity, operation, response };
}

function newItemStandardDraftFixture(action: 'add' | 'remove' = 'add', line = 1) {
  const fixture = newAccountDraftFixture();
  window.history.replaceState(null, '', '/app/common/search/search.nl?cu=T&e=F&reload=T&whence=');
  fixture.type.value = 'Item';
  // Existing authored native Formula(Text) catalogue value, not a conjectured
  // native Item Formula(Numeric) token (field-option-inspector.test.ts).
  fixture.dropdown.valueArray.push('formulatext');
  fixture.main.insertAdjacentHTML('beforeend', '<input id="title" name="title" value="Original title"><input id="sort1" name="sort1" value="tranid">');
  const operation = action === 'add' ? request('add', { fieldValues: ['formulatext'] }) : request('remove', { line });
  return { ...fixture, operation };
}

describe('Saved Search draft production receiver', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/app/common/search/search.nl?id=42&e=T');
    page.dropdowns = undefined;
    page.machines = undefined;
    page.setRfType = undefined;
  });
  afterEach(() => {
    document.body.replaceChildren();
    delete page.dropdowns;
    delete page.machines;
    delete page.setRfType;
    delete page.__nspLexicalMachines;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('returns a safe typed target-stage snapshot rejection without reflecting an exception payload', async () => {
    machineFixture();
    page.dropdowns = undefined;
    expect(await execute(request())).toEqual({ ok: true, data: { kind: 'savedSearchDraftSnapshot', action: 'add', rejected: true, diagnostic: 'receiver-target' } });
  });

  it('binds an added occurrence to its full SDK revision and refuses a changed line before removal', async () => {
    const fixture = machineFixture();
    const added = await execute(await freeze(request()));
    expect(added.data.receipt).toEqual({ fieldId: 'entity', dropdownName: 'rffield', line: 1, revision: expect.stringMatching(/^[a-f0-9]{64}$/) });
    const remove = request('remove', { line: 1, expectedOccurrence: added.data.receipt });
    const frozen = await freeze(remove);
    fixture.lines[0][1] = 'external edit to another column';
    expect((await execute(frozen)).data.outcome).toBe('blocked');
    expect(fixture.machine.deleteline).not.toHaveBeenCalled();
    expectSnapshotRejected(await execute(remove));
  });

  it('removes an unchanged receipt-bound SDK occurrence and rejects a forged field receipt', async () => {
    const fixture = machineFixture();
    const added = await execute(await freeze(request()));
    expect(added.data.receipt).toBeDefined();
    const receipt = added.data.receipt;
    expectSnapshotRejected(await execute(request('remove', { line: 1, expectedOccurrence: { ...receipt, fieldId: 'memo' } })));
    expect((await execute(await freeze(request('remove', { line: 1, expectedOccurrence: receipt })))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(fixture.lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
  });
  it.each(['success', 'row clone', 'cell clone', 'nonfield cell clone', 'baseline row clone', 'baseline cell clone', 'target text ABA', 'baseline text ABA', 'table clone', 'SDK edit', 'post survivor clone', 'SDK table reparent', 'SDK table detach reinsert', 'SDK form detach reinsert', 'SDK ancestor detach reinsert', 'SDK owned decoration'])
  ('recertifies native receipt around phase callbacks: %s', async kind => {
    const fixture = machineFixture(kind === 'SDK ancestor detach reinsert');
    const table = document.createElement('table'); table.id = 'returnfields_splits';
    fixture.input.form!.append(table);
    const render = () => {
      table.innerHTML = `<tbody>${fixture.lines.map((line, index) => `<tr id="returnfields_row_${index + 1}" data-line-number="${index + 1}" data-line-id="00000000-0000-4000-8000-${String(['tranid', 'entity', 'amount', 'memo'].indexOf(line[0]) + 1).padStart(12, '0')}"><td></td><td>${line[0]}</td></tr>`).join('')}</tbody>`;
    };
    fixture.machine.buildtable.mockImplementation(render); render();
    const added = await execute(await freeze(request()));
    expect(added.data.receipt.nativeRow).toBeDefined();
    const remove = await freeze(request('remove', { line: 1, expectedOccurrence: added.data.receipt }));
    expect(table.closest('form')).toBe(fixture.input.form);
    document.getElementById(remove.cancelMarkerId as string)!.addEventListener('nsp-saved-search-draft-current', event => {
      const phase = typeof (event as CustomEvent).detail === 'string' ? JSON.parse((event as CustomEvent).detail).phase : undefined;
      const row = document.getElementById('returnfields_row_2')!;
      if (phase === 'before-remove') {
        // Install the effect only after the content phase has drained/armed.
        // The next SDK line read occurs before the final passive certificate.
        if (kind.startsWith('SDK table') || kind === 'SDK form detach reinsert' || kind === 'SDK ancestor detach reinsert' || kind === 'SDK owned decoration') {
          fixture.machine.dataManager.getLineArray.mockImplementationOnce(() => {
            if (kind === 'SDK table reparent') { const other = document.createElement('form'); document.body.append(other); other.append(table); }
            if (kind === 'SDK table detach reinsert') { const parent = table.parentNode!; table.remove(); parent.appendChild(table); }
            if (kind === 'SDK form detach reinsert') { const form = fixture.input.form!; const parent = form.parentNode!; form.remove(); parent.appendChild(form); }
            if (kind === 'SDK ancestor detach reinsert') { const wrapper = fixture.input.form!.parentElement!; const parent = wrapper.parentNode!; wrapper.remove(); parent.appendChild(wrapper); }
            if (kind === 'SDK owned decoration') { const badge = document.createElement('span'); badge.setAttribute('data-nsp-field-id-badge', '1'); badge.textContent = 'Decoration'; row.children[1].append(badge); row.classList.add('native-visual-annotation'); }
            return fixture.lines;
          });
        }
        if (kind === 'row clone') row.replaceWith(row.cloneNode(true));
        if (kind === 'cell clone') row.children[1].replaceWith(row.children[1].cloneNode(true));
        if (kind === 'nonfield cell clone') row.children[0].replaceWith(row.children[0].cloneNode(true));
        if (kind === 'baseline row clone') { const baseline = document.getElementById('returnfields_row_1')!; baseline.replaceWith(baseline.cloneNode(true)); }
        if (kind === 'baseline cell clone') { const cell = document.querySelector('#returnfields_row_1 td')!; cell.replaceWith(cell.cloneNode(true)); }
        if (kind === 'target text ABA') { const text = row.children[1].firstChild!; const old = text.nodeValue; text.nodeValue = 'changed'; text.nodeValue = old; }
        if (kind === 'baseline text ABA') { const text = document.querySelector('#returnfields_row_1 td:nth-child(2)')!.firstChild!; const old = text.nodeValue; text.nodeValue = 'changed'; text.nodeValue = old; }
        if (kind === 'table clone') table.replaceWith(table.cloneNode(true));
        if (kind === 'SDK edit') fixture.lines[0][1] = 'external';
      }
      if (phase === 'after-remove' && kind === 'post survivor clone') row.replaceWith(row.cloneNode(true));
    });
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const removed = await execute(remove);
    expect(removed.data.outcome).toBe(kind === 'success' || kind === 'SDK owned decoration' ? 'applied' : kind === 'post survivor clone' ? 'partial' : 'blocked');
    expect(fixture.machine.deleteline).toHaveBeenCalledTimes(kind === 'success' || kind === 'SDK owned decoration' || kind === 'post survivor clone' ? 1 : 0);
    expect(disconnect, JSON.stringify(removed)).toHaveBeenCalledTimes(1);
  });

  it.each(['route', 'target', 'native-api', 'native-state', 'native-type', 'new-draft', 'catalogue'])
  ('identifies the receiver %s phase without exposing a canary exception or native values', async (stage) => {
    let operation: Request;
    const fixture = newAccountDraftFixture();
    operation = fixture.operation;
    if (stage === 'route') { window.history.replaceState(null, '', '/app/common/search/search.nl?searchtype=Account&e=F&id=42'); operation = { ...operation, url: window.location.href }; }
    if (stage === 'target') page.dropdowns = undefined;
    if (stage === 'native-api') Object.defineProperty(fixture.machine, 'dataManager', { get() { throw new Error('private-canary native data'); } });
    if (stage === 'native-state') fixture.machine.getLineCount.mockReturnValue(999);
    if (stage === 'native-type') fixture.type.value = 'invalid type';
    if (stage === 'new-draft') fixture.identity.value = '42';
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('private-canary catalogue response'); }));
    const result = await execute(operation);
    expectSnapshotRejected(result, `receiver-${stage}`);
    expect(JSON.stringify(result)).not.toContain('private-canary');
    expect(JSON.stringify(result)).not.toContain('formula-before');
    expect(fixture.lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(fixture.machine.insertdata).not.toHaveBeenCalled();
    expect(fixture.dropdown.addOption).not.toHaveBeenCalled();
  });

  it('returns only an opaque bounded digest and performs no draft mutation on snapshot', async () => {
    const { machine, dropdown } = machineFixture();
    const response = await execute(request());
    expect(response.ok).toBe(true);
    expect(Object.keys(response.data).sort()).toEqual(['action', 'hash', 'kind']);
    expect(JSON.stringify(response)).not.toContain('formula-before');
    expect(machine.clearline).not.toHaveBeenCalled();
    expect(machine.insertdata).not.toHaveBeenCalled();
    expect(dropdown.setAndClose).not.toHaveBeenCalled();
  });
  it.each([false, true])('stops native %s selection after input changes its actual form owner', async (multiple) => {
    const { select, operation } = nativeFixture(multiple);
    const apply = await freeze(operation);
    const successor = document.createElement('form');
    document.body.append(successor);
    const change = vi.fn();
    select.addEventListener('change', change);
    select.addEventListener('input', () => successor.append(select));
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
    expect(select.form).toBe(successor);
    expect(change).not.toHaveBeenCalled();
  });
  it.each(['clearline', 'insertdata', 'buildtable', 'deleteline', 'setAndClose'] as const)('stops after %s rebinds the same machine control to a new form', async (method) => {
    const { input, machine, dropdown, lines } = machineFixture();
    const other = document.createElement('form');
    document.body.append(other);
    const action = method === 'deleteline' ? 'removeBelow' : method === 'setAndClose' ? 'select' : 'add';
    if (method === 'deleteline') machine.currentRowNum = 1;
    const apply = await freeze(request(action));
    const owner = method === 'setAndClose' ? dropdown : machine;
    const original = owner[method as keyof typeof owner] as any;
    const implementation = original.getMockImplementation();
    original.mockImplementationOnce((...args: any[]) => {
      implementation?.(...args);
      other.append(input);
    });
    expect((await execute(apply)).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(input.form).toBe(other);
    expect(original).toHaveBeenCalledOnce();
    if (method === 'clearline') expect(machine.insertdata).not.toHaveBeenCalled();
    if (method === 'insertdata' || method === 'deleteline') expect(machine.buildtable).not.toHaveBeenCalled();
    expect(lines.length).toBe(method === 'insertdata' || method === 'buildtable' ? 4 : method === 'deleteline' ? 2 : 3);
  });
  it.each(['add', 'removeBelow'] as const)('never reports %s success after the final native line read changes owner', async (action) => {
    const { input, machine, lines } = machineFixture();
    if (action === 'removeBelow') machine.currentRowNum = 1;
    const apply = await freeze(request(action));
    const other = document.createElement('form');
    document.body.append(other);
    let rebuilt = false;
    machine.buildtable.mockImplementation(() => { rebuilt = true; });
    machine.dataManager.getLineArray.mockImplementation(() => {
      if (rebuilt) other.append(input);
      return lines;
    });
    expect((await execute(apply)).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(machine.buildtable).toHaveBeenCalledOnce();
  });

  it('does not invoke native selection after its option-index read changes the owner', async () => {
    const { input, dropdown } = machineFixture();
    const apply = await freeze(request('select'));
    const other = document.createElement('form');
    document.body.append(other);
    let reads = 0;
    dropdown.getIndexForValue.mockImplementation((value) => {
      if (++reads === 2) other.append(input); // Apply snapshot, then selection lookup.
      return dropdown.valueArray.indexOf(value);
    });
    expect((await execute(apply)).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(dropdown.setAndClose).not.toHaveBeenCalled();
  });

  it('keeps a throwing final read unknown if it also replaces the native owner', async () => {
    const { input, machine, lines } = machineFixture();
    const apply = await freeze(request());
    const other = document.createElement('form');
    document.body.append(other);
    let rebuilt = false;
    machine.buildtable.mockImplementation(() => { rebuilt = true; });
    machine.dataManager.getLineArray.mockImplementation(() => {
      if (rebuilt) { other.append(input); throw new Error('native read failed after changing owner'); }
      return lines;
    });
    expect((await execute(apply)).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
  });

  it.each(['fetch', 'text', 'chunk'] as const)('revalidates original form after the related catalogue %s wait', async (stage) => {
    const { input, machine, dropdown } = machineFixture();
    const html = `<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"customer.internalid","text":"Internal ID"}]'></div>`;
    const mutate = () => {
      const form = input.form!;
      const successor = form.cloneNode(false) as HTMLFormElement;
      successor.append(...Array.from(form.childNodes));
      form.replaceWith(successor);
    };
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(html)).mockImplementationOnce(async () => {
      if (stage === 'fetch') mutate();
      return {
        ok: true, headers: new Headers(),
        ...(stage === 'chunk' ? { body: { getReader: () => ({ read: async () => { mutate(); return { done: true }; }, cancel: vi.fn(), releaseLock: vi.fn() }) } }
          : { body: null, text: async () => { if (stage === 'text') mutate(); return html; } }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    const apply = await freeze(request('add', { fieldValues: ['customer.internalid'], joinId: 'LA', fieldLabel: 'Label' }));
    expect((await execute(apply)).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(machine.clearline).not.toHaveBeenCalled();
    expect(machine.insertdata).not.toHaveBeenCalled();
    expect(dropdown.addOption).not.toHaveBeenCalled();
    expect(page.setRfType).not.toHaveBeenCalled();
  });

  it('adds at the frozen one-based native position and returns its zero-based occurrence index', async () => {
    const { machine, lines } = machineFixture();
    expect(await execute(await freeze(request()))).toEqual({ ok: true, data: {
      kind: 'savedSearchDraftApply', action: 'add', outcome: 'applied', affectedCount: 1, line: 1,
      receipt: { fieldId: 'entity', dropdownName: 'rffield', line: 1, revision: expect.stringMatching(/^[a-f0-9]{64}$/) },
    } });
    expect(lines).toEqual([['tranid', 'label-A'], ['entity'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(machine.insertdata).toHaveBeenCalledWith('entity', 2);
    expect(machine.buildtable).toHaveBeenCalledOnce();
  });

  it.each(['line', 'active', 'form', 'catalogue', 'hidden'] as const)('blocks stale %s state without invoking a native mutator', async (changed) => {
    const { machine, lines, dropdown, hidden } = machineFixture();
    const apply = await freeze(request());
    if (changed === 'line') lines[1][1] = 'formula-changed';
    if (changed === 'active') machine.currentRowNum = 3;
    if (changed === 'form') (document.querySelector('textarea') as HTMLTextAreaElement).value = 'new-formula';
    if (changed === 'catalogue') dropdown.valueArray.push('new-option');
    if (changed === 'hidden') hidden.value = 'amount';
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'blocked', affectedCount: 0 } });
    expect(machine.insertdata).not.toHaveBeenCalled();
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it('refuses a same-ID replacement still bound to the old native dropdown', async () => {
    const { input, machine } = machineFixture();
    const apply = await freeze(request());
    input.replaceWith(input.cloneNode(true));
    expect(await execute(apply)).toMatchObject({ data: { outcome: 'blocked' } });
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it('refuses duplicate input IDs, duplicate dropdown owners and conflicting machines', async () => {
    let fixture = machineFixture();
    fixture.input.after(fixture.input.cloneNode(true));
    expectSnapshotRejected(await execute(request()));
    fixture = machineFixture();
    page.dropdowns.other = { ...fixture.dropdown };
    expectSnapshotRejected(await execute(request()));
    fixture = machineFixture();
    page.machines.returnfields = { ...fixture.machine };
    expectSnapshotRejected(await execute(request()));
  });

  it('accepts aliases of the exact same dropdown, and only a local global machine fallback', async () => {
    const { dropdown, hidden } = machineFixture();
    page.dropdowns.alias = dropdown;
    delete hidden.machine;
    expect((await execute(request())).ok).toBe(true);
    page.dropdowns = {};
    expectSnapshotRejected(await execute(request()));
  });

  it('fails closed without a native full line array, with inconsistent counts, or beyond snapshot bounds', async () => {
    let fixture = machineFixture();
    fixture.machine.dataManager.getLineArray = undefined as any;
    expectSnapshotRejected(await execute(request()));
    fixture = machineFixture();
    fixture.machine.getLineCount.mockReturnValue(7);
    expectSnapshotRejected(await execute(request()));
    fixture = machineFixture();
    fixture.lines.push(...Array.from({ length: 500 }, () => ['overflow']));
    expectSnapshotRejected(await execute(request()));
  });

  it('uses the full native line array when a legacy machine exposes no getLineCount', async () => {
    const { machine } = machineFixture();
    machine.getLineCount = undefined as any;
    expect((await execute(await freeze(request('removeBelow')))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
  });

  it('requires exact editable URL, active control and valid envelope before dispatch', async () => {
    const { input, machine } = machineFixture();
    const apply = await freeze(request());
    input.disabled = true;
    expect((await execute(apply)).data.outcome).toBe('blocked');
    input.disabled = false;
    expect((await execute(apply, { expiresAt: Date.now() - 1 })).ok).toBe(false);
    window.history.replaceState(null, '', '/app/common/search/search.nl?id=99&e=T');
    expect((await execute(apply)).data.outcome).toBe('blocked');
    window.history.replaceState(null, '', '/app/common/search/search.nl?id=42');
    expectSnapshotRejected(await execute(request()));
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it('allows an editable new search without an id, but never an explicit view route', async () => {
    machineFixture();
    window.history.replaceState(null, '', '/app/common/search/search.nl?searchtype=Transaction');
    expect((await execute(request())).ok).toBe(true);
    window.history.replaceState(null, '', '/app/common/search/search.nl?e=F');
    expectSnapshotRejected(await execute(request()));
  });

  it('adds a Related Results field to a verified native new Account draft despite its e=F URL flag', async () => {
    const { operation, response, lines } = newAccountDraftFixture();
    vi.stubGlobal('fetch', vi.fn(response));
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(lines).toEqual([['tranid', 'label-A'], ['SN_SystemNote_DATE'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
  });

  it.each([false, true])('qualifies the main draft independently of another form identity without reading its value (getter trap=%s)', async (trap) => {
    const { operation, response, lines } = newAccountDraftFixture();
    const auxiliary = document.createElement('form'); auxiliary.id = 'audittrailmach_main_form'; auxiliary.name = 'audittrailmach_main_form';
    const search = document.createElement('input'); search.type = 'hidden'; search.id = 'hddn_searchid_39'; search.name = 'searchid'; search.value = 'synthetic-auxiliary-search';
    auxiliary.append(search); document.body.append(auxiliary);
    let reads = 0;
    if (trap) Object.defineProperty(search, 'value', { configurable: true, get() { reads++; throw new Error('auxiliary value must not be read by the receiver'); } });
    vi.stubGlobal('fetch', vi.fn(response));
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(lines).toEqual([['tranid', 'label-A'], ['SN_SystemNote_DATE'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(reads).toBe(0);
    expect(search.form).toBe(auxiliary);
  });

  it('qualifies a new draft through matching native type evidence rather than an Account business allowlist', async () => {
    const { operation, response, type, lines } = newAccountDraftFixture();
    window.history.replaceState(null, '', '/app/common/search/search.nl?searchtype=Item&e=F');
    type.value = 'Item';
    vi.stubGlobal('fetch', vi.fn(response));
    expect((await execute(await freeze({ ...operation, url: window.location.href }))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(lines[1]).toEqual(['SN_SystemNote_DATE']);
  });

  it.each(['Item', 'Account'])('uses certified native %s type on the native create reload route without a query type', async (searchType) => {
    const { operation, response, type, lines } = newAccountDraftFixture();
    window.history.replaceState(null, '', '/app/common/search/search.nl?cu=T&e=F&reload=T&whence=');
    type.value = searchType;
    const catalogueTypes: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { catalogueTypes.push(new URL(url).searchParams.get('searchtype')!); return response(); }));
    expect((await execute(await freeze({ ...operation, url: window.location.href }))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(catalogueTypes).toEqual([searchType, searchType]);
    expect(lines[1]).toEqual(['SN_SystemNote_DATE']);
  });

  it('rejects native type replacement during catalogue await on the typeless create route', async () => {
    const { operation, response, type, machine } = newAccountDraftFixture();
    window.history.replaceState(null, '', '/app/common/search/search.nl?cu=T&e=F&reload=T');
    vi.stubGlobal('fetch', vi.fn(async () => { type.value = 'Item'; return response(); }));
    expectSnapshotRejected(await execute({ ...operation, url: window.location.href }), 'receiver-continuity');
    expect(machine.insertdata).not.toHaveBeenCalled();
  });

  it.each(['missing-type', 'saved-identity', 'wrong-owner'])('still requires native new-draft certification on the typeless route: %s', async (change) => {
    const { operation, response, type, identity, machine } = newAccountDraftFixture();
    window.history.replaceState(null, '', '/app/common/search/search.nl?cu=T&e=F&reload=T');
    if (change === 'missing-type') type.remove();
    if (change === 'saved-identity') identity.value = '42';
    if (change === 'wrong-owner') {
      const other = document.createElement('form'); document.body.append(other); other.append(type);
      expect(type.form).toBe(other);
    }
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute({ ...operation, url: window.location.href }));
    expect(fetch).not.toHaveBeenCalled();
    expect(machine.insertdata).not.toHaveBeenCalled();
  });

  it.each(['cu=T&e=F', 'reload=T&e=F', 'cu=F&e=F&reload=T', 'cu=T&e=F&reload=F',
    'cu=T&cu=T&e=F&reload=T', 'cu=T&e=F&reload=T&reload=T', 'cu=T&e=F&reload=T&searchtype='])
  ('does not infer a typeless native create route from incomplete or ambiguous flags: %s', async (query) => {
    const { operation, response, machine } = newAccountDraftFixture();
    window.history.replaceState(null, '', `/app/common/search/search.nl?${query}`);
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute({ ...operation, url: window.location.href }), 'receiver-route');
    expect(fetch).not.toHaveBeenCalled();
    expect(machine.insertdata).not.toHaveBeenCalled();
  });

  it.each(['id', 'searchid'])('rejects an external %s identity explicitly owned by the main form', async (name) => {
    const { operation, response, lines } = newAccountDraftFixture();
    const extra = document.createElement('input'); extra.type = 'hidden'; extra.id = `external_${name}`; extra.name = name;
    extra.setAttribute('form', 'main_form'); document.body.append(extra);
    expect(extra.form).toBe(document.querySelector('form[id="main_form"]'));
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute(operation), 'receiver-new-draft');
    expect(fetch).not.toHaveBeenCalled();
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
  });

  it.each(['snapshot', 'apply'].flatMap((phase) => ['reparent', 'form-attribute'].map((change) => [phase, change])))
  ('rejects auxiliary identity ownership changes during %s/%s catalogue await', async (phase, change) => {
    const { operation, response, main, lines, machine } = newAccountDraftFixture();
    const auxiliary = document.createElement('form'); auxiliary.id = 'auxiliary_form';
    const extra = document.createElement('input'); extra.type = 'hidden'; extra.name = 'searchid'; extra.value = 'synthetic-auxiliary';
    if (change === 'form-attribute') {
      // Use an external associated control: happy-dom prioritizes an ancestor
      // form over the explicit attribute, unlike the browser's association rule.
      extra.setAttribute('form', 'auxiliary_form'); document.body.append(auxiliary, extra);
    } else { auxiliary.append(extra); document.body.append(auxiliary); }
    expect(extra.form).toBe(auxiliary);
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (++calls === (phase === 'snapshot' ? 1 : 2)) {
        if (change === 'reparent') main.append(extra);
        else extra.setAttribute('form', 'main_form');
        expect(extra.form).toBe(main);
      }
      return response();
    }));
    const result = await execute(phase === 'snapshot' ? operation : await freeze(operation));
    if (phase === 'snapshot') expectSnapshotRejected(result, 'receiver-continuity');
    else expect(result.data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(machine.insertdata).not.toHaveBeenCalled();
    expect(machine.deleteline).not.toHaveBeenCalled();
  });

  it.each(['id=42', 'searchid=42', 'id=', 'searchid=', 'id=42&id=42', 'searchid=&searchid=42'])
  ('never treats a saved/ambiguous %s query as the new-draft e=F exception', async (identityQuery) => {
    const { operation, response, lines } = newAccountDraftFixture();
    window.history.replaceState(null, '', `/app/common/search/search.nl?searchtype=Account&e=F&${identityQuery}`);
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute({ ...operation, url: window.location.href }));
    expect(lines).toHaveLength(3);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['e=F', 'e=F&searchtype=', 'e=F&searchtype=Account%20invalid',
    'e=F&searchtype=Account&searchtype=Account', 'e=F&e=F&searchtype=Account', 'e=F&e=T&searchtype=Account'])
  ('rejects missing or ambiguous new-draft route evidence: %s', async (query) => {
    const { operation, response, lines } = newAccountDraftFixture();
    window.history.replaceState(null, '', `/app/common/search/search.nl?${query}`);
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute({ ...operation, url: window.location.href }));
    expect(fetch).not.toHaveBeenCalled();
    expect(lines).toHaveLength(3);
  });

  it.each(['e=T&e=F', 'e=F&e=T', 'id=42&e=T&e=F', 'id=42&e=F&e=T'])
  ('rejects edit/view query ambiguity in either order before reading the native target: %s', async (flags) => {
    const { operation, response, lines } = newAccountDraftFixture();
    window.history.replaceState(null, '', `/app/common/search/search.nl?searchtype=Account&${flags}`);
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute({ ...operation, url: window.location.href }));
    expect(fetch).not.toHaveBeenCalled();
    expect(lines).toHaveLength(3);
  });

  it.each(['', 'f', 't', 'unknown'])('refuses unsupported edit flag %j instead of entering the no-flag legacy path', async (flag) => {
    const { operation, response, lines } = newAccountDraftFixture();
    window.history.replaceState(null, '', `/app/common/search/search.nl?searchtype=Account&e=${flag}`);
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute({ ...operation, url: window.location.href }));
    expect(fetch).not.toHaveBeenCalled();
    expect(lines).toHaveLength(3);
  });

  it.each(['select', 'selectMany', 'removeBelow'])('does not extend the new-draft exception to %s operations', async (action) => {
    const { response, lines } = newAccountDraftFixture();
    const operation = request(action);
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute(operation));
    expect(fetch).not.toHaveBeenCalled();
    expect(lines).toHaveLength(3);
  });

  it.each(['native-create', 'explicit-type'])('adds one standard Formula(Text) and restores exact original rows on the certified %s route', async (route) => {
    const { operation: initial, lines, machine, dropdown } = newItemStandardDraftFixture();
    if (route === 'explicit-type') window.history.replaceState(null, '', '/app/common/search/search.nl?searchtype=Item&e=F');
    const operation = { ...initial, url: window.location.href };
    const add = await freeze(operation);
    expect((await execute(add)).data).toMatchObject({ outcome: 'applied', affectedCount: 1, line: 1 });
    expect(lines).toEqual([['tranid', 'label-A'], ['formulatext'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(machine.insertdata).toHaveBeenCalledExactlyOnceWith('formulatext', 2);
    expect(machine.buildtable).toHaveBeenCalledOnce();
    expect(dropdown.addOption).not.toHaveBeenCalled(); expect(page.setRfType).not.toHaveBeenCalled();
    // Reusing the same frozen operation is stale, not a duplicate addition.
    expect((await execute(add)).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(machine.insertdata).toHaveBeenCalledOnce();
    const remove = await freeze(request('remove', { line: 1 }));
    expect((await execute(remove)).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(machine.deleteline).toHaveBeenCalledExactlyOnceWith(2, true);
    expect(machine.buildtable).toHaveBeenCalledTimes(2);
    expect((document.getElementById('title') as HTMLInputElement).value).toBe('Original title');
    expect((document.getElementById('sort1') as HTMLInputElement).value).toBe('tranid');
  });

  it.each([0, 1, 2])('removes one existing certified new-draft row at zero-based index %s without remembered-add authority', async (line) => {
    const { operation, lines, machine } = newItemStandardDraftFixture('remove', line);
    const expected = [[['amount', 'formula-B'], ['memo', 'summary-C']], [['tranid', 'label-A'], ['memo', 'summary-C']], [['tranid', 'label-A'], ['amount', 'formula-B']]][line];
    const apply = await freeze(operation);
    expect((await execute(apply)).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(lines).toEqual(expected);
    expect((await execute(apply)).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(machine.deleteline).toHaveBeenCalledExactlyOnceWith(line + 1, true);
    expect(machine.insertdata).not.toHaveBeenCalled();
  });

  it('keeps Related add intact then removes its single Results row without join parameters or another fetch', async () => {
    const { operation, type, lines, machine, response } = newAccountDraftFixture();
    window.history.replaceState(null, '', '/app/common/search/search.nl?cu=T&e=F&reload=T&whence=');
    type.value = 'Item';
    vi.stubGlobal('fetch', vi.fn(response));
    expect((await execute(await freeze({ ...operation, url: location.href }))).data).toMatchObject({ outcome: 'applied', affectedCount: 1, line: 1 });
    expect(lines).toEqual([['tranid', 'label-A'], ['SN_SystemNote_DATE'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect((await execute(await freeze(request('remove', { line: 1 })))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(fetch).toHaveBeenCalledTimes(2); // Add snapshot+Apply catalogue only.
    expect(machine.insertdata).toHaveBeenCalledOnce(); expect(machine.deleteline).toHaveBeenCalledExactlyOnceWith(2, true);
  });

  it.each(['add', 'remove'] as const)('rejects new-draft %s when native rows reorder, catalogue changes or hash is forged after snapshot', async (action) => {
    for (const change of ['reorder', 'catalogue', 'hash'] as const) {
      const { operation, machine, lines, dropdown } = newItemStandardDraftFixture(action);
      const apply = await freeze(operation);
      if (change === 'reorder') [lines[0], lines[1]] = [lines[1], lines[0]];
      if (change === 'catalogue') dropdown.valueArray.push('entity');
      if (change === 'hash') apply.expectedHash = '0'.repeat(64);
      expect((await execute(apply)).data).toMatchObject({ outcome: 'blocked', affectedCount: 0, diagnostic: 'receiver-hash' });
      expect(machine.insertdata).not.toHaveBeenCalled(); expect(machine.deleteline).not.toHaveBeenCalled();
    }
  });

  it.each(['add', 'remove'] as const)('does not extend new-draft %s to a foreign Results dropdown or ambiguous create flags', async (action) => {
    for (const query of ['cu=T&e=F', 'reload=T&e=F', 'cu=T&cu=T&e=F&reload=T', 'cu=T&e=F&reload=T&reload=T',
      'cu=T&e=F&e=T&reload=T', 'cu=T&e=F&reload=T&id=', 'cu=T&e=F&reload=T&searchid=42',
      'cu=T&e=F&reload=T&searchtype=', 'searchtype=Item&searchtype=Item&e=F']) {
      const { machine } = newItemStandardDraftFixture(action);
      window.history.replaceState(null, '', `/app/common/search/search.nl?${query}`);
      expectSnapshotRejected(await execute(action === 'add' ? request('add', { fieldValues: ['formulatext'] }) : request('remove', { line: 1 })), 'receiver-route');
      expect(machine.insertdata).not.toHaveBeenCalled(); expect(machine.deleteline).not.toHaveBeenCalled();
    }
    const { operation } = newItemStandardDraftFixture(action);
    expectSnapshotRejected(await execute({ ...operation, dropdownName: 'dffield' }), 'receiver-route');
  });

  it.each(['add', 'remove'] as const)('recertifies new-draft %s main identity after reentrant native metadata reads', async (action) => {
    for (const change of ['identity', 'type', 'main'] as const) {
      const { operation, identity, type, main, machine } = newItemStandardDraftFixture(action);
      machine.dataManager.getLineArray.mockImplementation(() => {
        const original = change === 'identity' ? identity : change === 'type' ? type : main;
        const replacement = original.cloneNode(change !== 'main') as HTMLElement;
        if (change === 'main') replacement.append(...Array.from(original.childNodes));
        original.replaceWith(replacement);
        return [['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']];
      });
      expectSnapshotRejected(await execute(operation), 'receiver-continuity');
      expect(machine.insertdata).not.toHaveBeenCalled(); expect(machine.deleteline).not.toHaveBeenCalled();
    }
  });

  it.each(['cu=T&cu=T', 'cu=F', 'cu=', 'reload=T&reload=T', 'reload=F', 'reload=']
    .flatMap(flags => ['related', 'standard', 'remove'].map(action => [action, flags])))
  ('refuses ambiguous or unsupported typed-path optional native-create flags for %s: %s', async (action, flags) => {
    const { operation: related, type, response, machine } = newAccountDraftFixture();
    type.value = 'Item';
    window.history.replaceState(null, '', `/app/common/search/search.nl?searchtype=Item&e=F&${flags}`);
    const operation = action === 'related' ? { ...related, url: location.href } : action === 'standard' ? request('add') : request('remove', { line: 1 });
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute(operation), 'receiver-route');
    expect(fetch).not.toHaveBeenCalled();
    expect(machine.insertdata).not.toHaveBeenCalled(); expect(machine.deleteline).not.toHaveBeenCalled();
  });

  it.each(['cu=T', 'reload=T', 'cu=T&reload=T'].flatMap(flags => ['add', 'remove'].map(action => [action, flags])))
  ('retains single supported optional native-create flags for typed-path %s: %s', async (action, flags) => {
    const { operation, machine } = newItemStandardDraftFixture(action as 'add' | 'remove');
    window.history.replaceState(null, '', `/app/common/search/search.nl?searchtype=Item&e=F&${flags}`);
    const result = await execute({ ...operation, url: location.href });
    expect(result).toMatchObject({ ok: true, data: { kind: 'savedSearchDraftSnapshot', hash: expect.stringMatching(/^[a-f0-9]{64}$/) } });
    expect(machine.insertdata).not.toHaveBeenCalled(); expect(machine.deleteline).not.toHaveBeenCalled();
  });

  it.each(['main-missing', 'main-duplicate', 'main-name', 'identity-missing', 'identity-duplicate', 'identity-value',
    'identity-id', 'identity-name', 'identity-owner', 'identity-searchid', 'identity-text', 'type-missing', 'type-duplicate',
    'type-mismatch', 'type-id', 'type-name', 'type-owner', 'type-text', 'results-id', 'results-name', 'disabled', 'readonly']
    .flatMap(change => ['related', 'standard', 'remove'].map(action => [action, change])))
  ('rejects unverifiable new-draft %s native evidence: %s', async (action, change) => {
    const { operation: related, response, identity, type, main, input, lines } = newAccountDraftFixture();
    const operation = action === 'related' ? related : action === 'standard' ? request('add') : request('remove', { line: 1 });
    if (change === 'main-missing') main.remove();
    if (change === 'main-duplicate') document.body.append(main.cloneNode(false));
    if (change === 'main-name') main.setAttribute('name', 'other');
    if (change === 'identity-missing') identity.remove();
    if (change === 'identity-duplicate') main.append(identity.cloneNode(true));
    if (change === 'identity-value') identity.value = '42';
    if (change === 'identity-id') identity.id = 'other';
    if (change === 'identity-name') identity.name = 'other';
    if (change === 'identity-owner') input.form!.append(identity);
    if (change === 'identity-searchid') { const extra = identity.cloneNode(true) as HTMLInputElement; extra.id = 'searchid'; extra.name = 'searchid'; main.append(extra); }
    if (change === 'identity-text') identity.type = 'text';
    if (change === 'type-missing') type.remove();
    if (change === 'type-duplicate') main.append(type.cloneNode(true));
    if (change === 'type-mismatch') type.value = 'Item';
    if (change === 'type-id') type.id = 'other';
    if (change === 'type-name') type.name = 'other';
    if (change === 'type-owner') input.form!.append(type);
    if (change === 'type-text') type.type = 'text';
    if (change === 'results-id') input.form!.setAttribute('id', 'other');
    if (change === 'results-name') input.form!.setAttribute('name', 'other');
    if (change === 'disabled') input.disabled = true;
    if (change === 'readonly') input.readOnly = true;
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute(operation));
    expect(fetch).not.toHaveBeenCalled();
    expect(lines).toHaveLength(3);
  });

  it('never reads a sensitive native identity control while qualifying a new draft', async () => {
    const { operation, response, identity } = newAccountDraftFixture();
    identity.type = 'password';
    let reads = 0;
    Object.defineProperty(identity, 'value', { configurable: true, get() { reads++; return ''; } });
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute(operation));
    expect(reads).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['snapshot', 'apply'].flatMap((phase) => ['identity-replace', 'identity-value', 'identity-owner',
    'identity-form-attribute', 'main-replace', 'main-name', 'main-duplicate', 'type-replace', 'type-value', 'type-owner',
    'results-name'].map((change) => [phase, change])))
  ('rejects new-draft %s/%s invalidation during a catalogue await', async (phase, change) => {
    const { operation, response, identity, type, main, input, lines } = newAccountDraftFixture();
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (++calls === (phase === 'snapshot' ? 1 : 2)) {
        if (change === 'identity-replace') identity.replaceWith(identity.cloneNode(true));
        if (change === 'identity-value') identity.value = '42';
        if (change === 'identity-owner') input.form!.append(identity);
        if (change === 'identity-form-attribute') identity.setAttribute('form', 'main_form');
        if (change === 'main-replace') { const other = main.cloneNode(false) as HTMLFormElement; other.append(...Array.from(main.childNodes)); main.replaceWith(other); }
        if (change === 'main-name') main.setAttribute('name', 'other');
        if (change === 'main-duplicate') document.body.append(main.cloneNode(false));
        if (change === 'type-replace') type.replaceWith(type.cloneNode(true));
        if (change === 'type-value') type.value = 'Item';
        if (change === 'type-owner') input.form!.append(type);
        if (change === 'results-name') input.form!.setAttribute('name', 'other');
      }
      return response();
    }));
    const result = await execute(phase === 'snapshot' ? operation : await freeze(operation));
    if (phase === 'snapshot') expectSnapshotRejected(result, 'receiver-continuity');
    else expect(result.data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
  });

  it.each(['identity-value', 'identity-form-attribute', 'main-name', 'type-value', 'results-name']
    .flatMap(change => ['related', 'standard', 'remove'].map(action => [action, change])))
  ('refuses changed new-draft %s/%s between snapshot and apply', async (action, change) => {
    const { operation: related, response, identity, type, main, input, lines } = newAccountDraftFixture();
    const operation = action === 'related' ? related : action === 'standard' ? request('add') : request('remove', { line: 1 });
    vi.stubGlobal('fetch', vi.fn(response));
    const apply = await freeze(operation);
    if (change === 'identity-value') identity.value = '42';
    if (change === 'identity-form-attribute') identity.setAttribute('form', 'main_form');
    if (change === 'main-name') main.setAttribute('name', 'other');
    if (change === 'type-value') type.value = 'Item';
    if (change === 'results-name') input.form!.setAttribute('name', 'other');
    expect((await execute(apply)).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(lines).toHaveLength(3);
  });

  it('uses form attributes for a new draft even when native identity controls shadow main form properties', async () => {
    const { operation, response, main, identity, lines } = newAccountDraftFixture();
    Object.defineProperty(main, 'id', { configurable: true, value: identity });
    Object.defineProperty(main, 'name', { configurable: true, value: identity });
    vi.stubGlobal('fetch', vi.fn(response));
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(lines[1]).toEqual(['SN_SystemNote_DATE']);
  });

  it('does not treat the savedsearchresults route as a qualified draft editor even with e=T', async () => {
    const { machine } = machineFixture();
    window.history.replaceState(null, '', '/app/common/search/savedsearchresults.nl?id=42&e=T');
    expectSnapshotRejected(await execute(request()));
    expect((await execute({ ...request(), kind: 'savedSearchDraftApply', auditId: 'fixture-audit', expectedHash: '0'.repeat(64), cancelMarkerId: installLifetime().id })).data)
      .toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it.each(['_audit', '.audit', ':audit', '-audit'])('rejects audit identifiers with a non-alphanumeric first character: %s', async (auditId) => {
    const { machine } = machineFixture();
    const apply = await freeze(request());
    expect((await execute({ ...apply, auditId })).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it('never reads credential or secret controls when capturing the draft hash', async () => {
    const { input } = machineFixture();
    const before = await execute(request());
    const readSensitive = vi.fn(() => { throw new Error('A sensitive control must not be read'); });
    for (const name of ['api_secret', 'credentials']) {
      const sensitive = document.createElement('input');
      sensitive.name = name;
      Object.defineProperty(sensitive, 'value', { get: readSensitive });
      input.form!.append(sensitive);
    }
    const after = await execute(request());
    expect(after).toEqual(before);
    expect(readSensitive).not.toHaveBeenCalled();
  });

  it('requires a valid lifetime marker field on Apply, never on the read-only Snapshot', async () => {
    const { machine } = machineFixture();
    const apply = await freeze(request());
    delete apply.cancelMarkerId;
    expect((await execute(apply)).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect((await execute({ ...apply, cancelMarkerId: 'arbitrary-page-id' })).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it.each(['removed', 'attribute', 'duplicate', 'renamed'])('rejects an absent or ambiguous %s lifetime marker before any mutation', async (change) => {
    const { machine } = machineFixture();
    const apply = await freeze(request());
    const marker = document.getElementById(String(apply.cancelMarkerId))!;
    if (change === 'removed') marker.remove();
    if (change === 'attribute') marker.removeAttribute('data-nsp-draft-lifetime');
    if (change === 'duplicate') marker.after(marker.cloneNode(true));
    if (change === 'renamed') marker.id = 'nsp-draft-renamed';
    expect((await execute(apply)).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it('does not turn a present lifetime marker into authority to skip the native snapshot hash', async () => {
    const { machine } = machineFixture();
    const apply = await freeze(request());
    expect((await execute({ ...apply, expectedHash: '0'.repeat(64) })).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it('deletes an exact zero-based row only after proving the full draft, preserving unrelated rows', async () => {
    const { machine, lines } = machineFixture();
    expect((await execute(await freeze(request('remove', { line: 1 })))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(machine.deleteline).toHaveBeenCalledWith(2, true);
    expect(lines).toEqual([['tranid', 'label-A'], ['memo', 'summary-C']]);
  });

  it('removes only the frozen suffix in descending order and preserves the active line', async () => {
    const { machine, lines } = machineFixture();
    machine.currentRowNum = 1;
    expect((await execute(await freeze(request('removeBelow')))).data).toMatchObject({ outcome: 'applied', affectedCount: 2 });
    expect(machine.deleteline.mock.calls).toEqual([[3, true], [2, true]]);
    expect(lines).toEqual([['tranid', 'label-A']]);
  });

  it('does not clear, rebuild or move the cursor for an empty remove-below suffix', async () => {
    const { machine } = machineFixture();
    machine.currentRowNum = 3;
    expect((await execute(await freeze(request('removeBelow')))).data).toMatchObject({ outcome: 'applied', affectedCount: 0 });
    expect(machine.deleteline).not.toHaveBeenCalled();
    expect(machine.clearline).not.toHaveBeenCalled();
    expect(machine.buildtable).not.toHaveBeenCalled();
  });

  it('returns partial with proved count if a later removal fails, with no replay of earlier writes', async () => {
    const { machine, lines } = machineFixture();
    machine.currentRowNum = 1;
    machine.deleteline.mockImplementationOnce((line) => { lines.splice(line - 1, 1); });
    machine.deleteline.mockImplementationOnce(() => { throw new Error('private-native-error'); });
    const result = await execute(await freeze(request('removeBelow')));
    expect(result.data).toMatchObject({ outcome: 'partial', affectedCount: 1 });
    expect(machine.deleteline).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain('private-native-error');
  });

  it('returns unknown after an unobservable native failure, not a safe-to-retry blocked result', async () => {
    const { machine } = machineFixture();
    machine.clearline.mockImplementation(() => { throw new Error('native API may have changed its draft'); });
    expect((await execute(await freeze(request()))).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
  });

  it.each(['mutator', 'read'].flatMap((stage) =>
    ['dropdown', 'machine', 'both', 'marker-attribute', 'marker-duplicate', 'marker-removed', 'control', 'form', 'move', 'form-attribute', 'route'].flatMap((change) =>
      ['error', 'null', 'undefined', 'return'].map((failure) => ({ stage, change, failure }))),
  ))('invalidates earlier proved rows after $stage loses $change with $failure', async ({ stage, change, failure }) => {
    const { input, machine, dropdown, hidden, lines } = machineFixture();
    machine.currentRowNum = 1;
    const apply = await freeze(request('removeBelow'));
    machine.dataManager.getLineArray.mockClear(); // Count Apply reads only.
    const marker = document.getElementById(apply.cancelMarkerId as string)!;
    const successorCall = vi.fn();
    const invalidate = () => {
      if (change === 'dropdown' || change === 'both') page.dropdowns.result = { ...dropdown, setAndClose: successorCall };
      if (change === 'machine' || change === 'both') {
        const successor = { ...machine, clearline: successorCall, deleteline: successorCall };
        hidden.machine = successor; page.machines.returnfields = successor;
      }
      if (change === 'marker-attribute') marker.removeAttribute('data-nsp-draft-lifetime');
      if (change === 'marker-duplicate') document.body.append(marker.cloneNode());
      if (change === 'marker-removed') marker.remove();
      if (change === 'control') input.replaceWith(input.cloneNode());
      if (change === 'form') {
        const form = input.form!; const successor = form.cloneNode(false) as HTMLFormElement;
        successor.append(...Array.from(form.childNodes)); form.replaceWith(successor);
      }
      if (change === 'move' || change === 'form-attribute') {
        const form = document.createElement('form'); form.id = 'successor-form'; document.body.append(form);
        if (change === 'move') form.append(input); else input.setAttribute('form', form.id);
      }
      if (change === 'route') window.history.replaceState(null, '', '/app/common/search/search.nl?id=99&e=T');
      if (failure !== 'return') throw failure === 'error' ? new Error('native-continuity-failure') : failure === 'null' ? null : undefined;
    };
    machine.deleteline.mockImplementationOnce((line) => { lines.splice(line - 1, 1); })
      .mockImplementationOnce((line) => {
        if (stage === 'mutator') invalidate();
        lines.splice(line - 1, 1);
      });
    machine.dataManager.getLineArray.mockImplementation(() => {
      if (stage === 'read' && machine.deleteline.mock.calls.length === 2) invalidate();
      return lines;
    });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
    expect(machine.deleteline).toHaveBeenCalledTimes(2);
    expect(machine.clearline).not.toHaveBeenCalled();
    expect(machine.buildtable).not.toHaveBeenCalled();
    expect(successorCall).not.toHaveBeenCalled();
    expect(machine.dataManager.getLineArray).toHaveBeenCalledTimes(stage === 'read' ? 3 : 2);
  });

  it.each(['throwing-registry', 'throwing-machine', 'moving-registry', 'revoking-catalogue', 'duplicating-catalogue'])(
    'fails closed when passive recovery encounters %s without another native read or probe', async (change) => {
      const { input, machine, dropdown, lines } = machineFixture();
      machine.currentRowNum = 1;
      const apply = await freeze(request('removeBelow'));
      machine.dataManager.getLineArray.mockClear();
      const marker = document.getElementById(apply.cancelMarkerId as string)!;
      const probe = vi.fn(); marker.addEventListener('nsp-saved-search-draft-current', probe);
      let probesAtFailure = 0;
      const values = dropdown.valueArray;
      machine.deleteline.mockImplementationOnce((line) => { lines.splice(line - 1, 1); }).mockImplementationOnce(() => {
        probesAtFailure = probe.mock.calls.length;
        if (change === 'throwing-registry' || change === 'moving-registry') {
          Object.defineProperty(page.dropdowns, 'result', { configurable: true, get: () => {
            if (change === 'throwing-registry') throw new Error('unreadable native binding');
            const form = document.createElement('form'); document.body.append(form); form.append(input);
            return dropdown;
          } });
        } else if (change === 'throwing-machine') {
          Object.defineProperty(machine, 'clearline', { configurable: true, get: () => { throw new Error('unreadable native method'); } });
        } else {
          Object.defineProperty(dropdown, 'valueArray', { configurable: true, get: () => {
            if (change === 'revoking-catalogue') marker.removeAttribute('data-nsp-draft-lifetime');
            else document.body.append(marker.cloneNode());
            return values;
          } });
        }
        throw new Error('second native removal failed');
      });
      expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
      expect(probe).toHaveBeenCalledTimes(probesAtFailure);
      expect(machine.deleteline).toHaveBeenCalledTimes(2);
      expect(machine.dataManager.getLineArray).toHaveBeenCalledTimes(2);
      expect(machine.buildtable).not.toHaveBeenCalled();
    },
  );

  it.each(['valueArray', 'dataManager'].flatMap((getter) => ['stable', 'dropdown', 'machine'].map((change) => ({ getter, change }))))(
    'terminal recovery rejects late $getter/$change binding changes and keeps stable metadata', async ({ getter, change }) => {
      const { input, machine, dropdown, hidden, lines } = machineFixture();
      machine.currentRowNum = 1;
      const apply = await freeze(request('removeBelow'));
      machine.dataManager.getLineArray.mockClear();
      const marker = document.getElementById(apply.cancelMarkerId as string)!;
      const probe = vi.fn(); marker.addEventListener('nsp-saved-search-draft-current', probe);
      const successorCall = vi.fn(); const values = dropdown.valueArray; const manager = machine.dataManager;
      const successorDropdown = { ...dropdown, setAndClose: successorCall };
      const successorMachine = { ...machine, deleteline: successorCall };
      let probesAtFailure = 0;
      const metadata = vi.fn(() => {
        if (change === 'dropdown') page.dropdowns.result = successorDropdown;
        if (change === 'machine') {
          hidden.machine = successorMachine; page.machines.returnfields = successorMachine;
        }
        return getter === 'valueArray' ? values : manager;
      });
      machine.deleteline.mockImplementationOnce((line) => { lines.splice(line - 1, 1); }).mockImplementationOnce(() => {
        probesAtFailure = probe.mock.calls.length;
        Object.defineProperty(getter === 'valueArray' ? dropdown : machine, getter, { configurable: true, get: metadata });
        throw new Error('native second removal failed');
      });
      expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: change === 'stable' ? 'partial' : 'unknown', affectedCount: change === 'stable' ? 1 : 0 } });
      expect(metadata).toHaveBeenCalled();
      expect(probe).toHaveBeenCalledTimes(probesAtFailure);
      expect(machine.deleteline).toHaveBeenCalledTimes(2);
      expect(manager.getLineArray).toHaveBeenCalledTimes(2);
      expect(machine.clearline).not.toHaveBeenCalled(); expect(machine.buildtable).not.toHaveBeenCalled();
      expect(successorCall).not.toHaveBeenCalled(); expect(input.isConnected).toBe(true);
    },
  );

  it.each(['capture', 'before-effect', 'after-reader'].flatMap((stage) =>
    ['dropdown', 'hidden', 'machine', 'local-conflict', 'duplicate', 'prototype-accessor'].map((change) => ({ stage, change }))),
  )('uses the terminal certificate at $stage after metadata changes $change', async ({ stage, change }) => {
    const { machine, dropdown, hidden, lines } = machineFixture(); machine.currentRowNum = 1;
    const apply = await freeze(request('removeBelow')); machine.dataManager.getLineArray.mockClear();
    const values = dropdown.valueArray; const successorCall = vi.fn();
    const successorDropdown = { ...dropdown, setAndClose: successorCall };
    const successorMachine = { ...machine, deleteline: successorCall };
    const successorHidden = hidden.cloneNode() as typeof hidden; successorHidden.machine = machine;
    let metadataReads = 0; let readerFinished = false; let changed = false;
    const carrierGetter = vi.fn(() => hidden);
    Object.defineProperty(dropdown, 'valueArray', { configurable: true, get: () => {
      metadataReads += 1;
      if (!changed && (stage === 'capture' || stage === 'before-effect' && metadataReads === 3 || stage === 'after-reader' && readerFinished)) {
        changed = true;
        if (change === 'dropdown') page.dropdowns = { successor: successorDropdown };
        if (change === 'hidden') { hidden.after(successorHidden); dropdown.hddn = successorHidden; }
        if (change === 'machine') { hidden.machine = successorMachine; page.machines = { returnfields: successorMachine }; }
        if (change === 'local-conflict') page.machines = { returnfields: successorMachine };
        if (change === 'duplicate') page.dropdowns.duplicate = successorDropdown;
        if (change === 'prototype-accessor') {
          const inherited = Object.create(Object.getPrototypeOf(dropdown));
          Object.defineProperty(inherited, 'hddn', { get: carrierGetter });
          delete (dropdown as any).hddn; Object.setPrototypeOf(dropdown, inherited);
        }
      }
      return values;
    } });
    machine.dataManager.getLineArray.mockImplementation(() => { if (machine.deleteline.mock.calls.length) readerFinished = true; return lines; });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: stage === 'after-reader' ? 'unknown' : 'blocked', affectedCount: 0 } });
    expect(changed).toBe(true); expect(carrierGetter).not.toHaveBeenCalled(); expect(successorCall).not.toHaveBeenCalled();
    expect(machine.deleteline).toHaveBeenCalledTimes(stage === 'after-reader' ? 1 : 0);
    expect(machine.dataManager.getLineArray).toHaveBeenCalledTimes(stage === 'after-reader' ? 2 : 1);
    expect(machine.clearline).not.toHaveBeenCalled(); expect(machine.buildtable).not.toHaveBeenCalled();
  });

  it.each(['alias', 'containers', 'inherited', 'lexical'])('keeps partial proof under coherent %s bindings and reads stable metadata once in recovery', async (change) => {
    const { machine, dropdown, hidden, lines } = machineFixture(); machine.currentRowNum = 1;
    const apply = await freeze(request('removeBelow')); const manager = machine.dataManager; manager.getLineArray.mockClear();
    const values = dropdown.valueArray; const catalogueGetter = vi.fn(() => values); const managerGetter = vi.fn(() => manager);
    machine.deleteline.mockImplementationOnce((line) => { lines.splice(line - 1, 1); }).mockImplementationOnce(() => {
      if (change === 'alias') { page.dropdowns.alias = dropdown; delete page.dropdowns.result; }
      if (change === 'containers') { page.dropdowns = { first: dropdown, alias: dropdown }; page.machines = { returnfields: machine }; }
      if (change === 'inherited') {
        const inherit = (object: any, keys: string[]) => {
          const prototype = Object.create(Object.getPrototypeOf(object));
          keys.forEach((key) => { Object.defineProperty(prototype, key, Object.getOwnPropertyDescriptor(object, key)!); delete object[key]; });
          Object.setPrototypeOf(object, prototype);
        };
        inherit(dropdown, ['name', 'inpt', 'hddn', 'getIndexForValue']); inherit(hidden, ['machine']);
        inherit(machine, ['name', 'clearline', 'buildtable', 'deleteline']);
      }
      if (change === 'lexical') { page.machines = null; page.__nspLexicalMachines = { returnfields: machine }; }
      Object.defineProperty(dropdown, 'valueArray', { configurable: true, get: catalogueGetter });
      Object.defineProperty(machine, 'dataManager', { configurable: true, get: managerGetter });
      throw new Error('late native failure');
    });
    if (change === 'lexical') page.__nspLexicalMachines = { returnfields: machine };
    const result = await execute(apply, {}, change === 'lexical' ? 'const machines = window.__nspLexicalMachines;' : '');
    expect(result).toMatchObject({ ok: true, data: { outcome: 'partial', affectedCount: 1 } });
    expect(catalogueGetter).toHaveBeenCalledOnce(); expect(managerGetter).toHaveBeenCalledOnce();
    expect(manager.getLineArray).toHaveBeenCalledTimes(2); expect(machine.deleteline).toHaveBeenCalledTimes(2);
    expect(machine.clearline).not.toHaveBeenCalled(); expect(machine.buildtable).not.toHaveBeenCalled();
  });

  it.each(['registry', 'entry', 'unclassifiable-entry', 'hidden', 'bound-machine', 'machines', 'local-machine', 'machine-name', 'method', 'reader-method', 'prototype-limit'])(
    'never invokes inaccessible %s carriers or methods while recovering a proved row', async (change) => {
      const { machine, dropdown, hidden, lines } = machineFixture(); machine.currentRowNum = 1;
      const apply = await freeze(request('removeBelow')); const manager = machine.dataManager; manager.getLineArray.mockClear();
      const inaccessible = vi.fn(() => { throw new Error('accessor must not be called'); });
      const accessor = (object: any, key: string) => Object.defineProperty(object, key, { configurable: true, enumerable: true, get: inaccessible });
      const deletion = machine.deleteline; const clearline = machine.clearline;
      deletion.mockImplementationOnce((line) => { lines.splice(line - 1, 1); }).mockImplementationOnce(() => {
        if (change === 'registry') accessor(page, 'dropdowns');
        if (change === 'entry') accessor(page.dropdowns, 'result');
        if (change === 'unclassifiable-entry') { page.dropdowns.alias = dropdown; accessor(page.dropdowns, 'unknown'); }
        if (change === 'hidden') accessor(dropdown, 'hddn');
        if (change === 'bound-machine') accessor(hidden, 'machine');
        if (change === 'machines') accessor(page, 'machines');
        if (change === 'local-machine') accessor(page.machines, 'returnfields');
        if (change === 'machine-name') accessor(machine, 'name');
        if (change === 'method') accessor(machine, 'clearline');
        if (change === 'reader-method') accessor(manager, 'getLineArray');
        if (change === 'prototype-limit') {
          let prototype = Object.create(null); Object.defineProperty(prototype, 'name', { value: dropdown.name });
          for (let index = 0; index < 33; index += 1) prototype = Object.create(prototype);
          delete (dropdown as any).name; Object.setPrototypeOf(dropdown, prototype);
        }
        throw new Error('second native removal failed');
      });
      const read = manager.getLineArray;
      expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
      expect(inaccessible).not.toHaveBeenCalled(); expect(deletion).toHaveBeenCalledTimes(2); expect(read).toHaveBeenCalledTimes(2);
      expect(clearline).not.toHaveBeenCalled(); expect(machine.buildtable).not.toHaveBeenCalled();
    },
  );

  it.each(['machine-method', 'reader-method', 'registry', 'machine-conflict'])('terminally rejects %s introduced by the normal ownership probe before any effect', async (change) => {
    const { machine, dropdown } = machineFixture(); const apply = await freeze(request());
    const manager = machine.dataManager; const clearline = machine.clearline; const read = manager.getLineArray; read.mockClear();
    const accessor = vi.fn(() => clearline); const marker = document.getElementById(apply.cancelMarkerId as string)!;
    marker.addEventListener('nsp-saved-search-draft-current', () => {
      if (change === 'machine-method') Object.defineProperty(machine, 'clearline', { configurable: true, get: accessor });
      if (change === 'reader-method') Object.defineProperty(manager, 'getLineArray', { configurable: true, get: accessor });
      if (change === 'registry') Object.defineProperty(page.dropdowns, 'result', { configurable: true, get: accessor });
      if (change === 'machine-conflict') page.machines = { returnfields: { ...machine } };
    });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'blocked', affectedCount: 0 } });
    expect(accessor).not.toHaveBeenCalled(); expect(clearline).not.toHaveBeenCalled(); expect(machine.insertdata).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledOnce(); expect(dropdown.setAndClose).not.toHaveBeenCalled();
  });

  it.each(['stable', 'conflict', 'tdz'])('verifies a current lexical machines fallback with %s state', async (state) => {
    const { machine } = machineFixture(); const apply = await freeze(request());
    page.machines = null; page.__nspLexicalMachines = { returnfields: state === 'conflict' ? { ...machine } : machine };
    const result = await execute(apply, {}, state === 'tdz' ? '' : 'const machines = window.__nspLexicalMachines;', state === 'tdz' ? 'const machines = window.__nspLexicalMachines;' : '');
    expect(result).toMatchObject({ ok: true, data: { outcome: state === 'stable' ? 'applied' : 'blocked', affectedCount: state === 'stable' ? 1 : 0 } });
    if (state !== 'stable') expect(machine.clearline).not.toHaveBeenCalled();
  });

  it('prioritizes a coherent Window machine registry over a conflicting lexical container', async () => {
    const { machine } = machineFixture(); const apply = await freeze(request());
    page.__nspLexicalMachines = { returnfields: { ...machine } };
    expect(await execute(apply, {}, 'const machines = window.__nspLexicalMachines;')).toMatchObject({ ok: true, data: { outcome: 'applied', affectedCount: 1 } });
    expect(machine.insertdata).toHaveBeenCalledOnce();
  });

  it.each(['dropdown', 'machine', 'both'])('does not read %s successors after successful Criteria handoff', async (change) => {
    const { input, dropdown, hidden, machine } = machineFixture();
    input.name = 'filterfilter'; input.id = 'inpt_filterfilter_3'; dropdown.name = 'filterfilter';
    const apply = await freeze(request('select', { dropdownName: 'filterfilter', inputId: input.id, fieldValues: ['LA'] }));
    const successorRead = vi.fn(() => { throw new Error('successor must not be inspected'); });
    const successor = {}; Object.defineProperty(successor, 'name', { get: successorRead });
    Object.defineProperty(successor, 'valueArray', { get: successorRead }); Object.defineProperty(successor, 'dataManager', { get: successorRead });
    dropdown.setAndClose.mockImplementation(() => {
      if (change !== 'machine') page.dropdowns = { result: successor };
      if (change !== 'dropdown') { hidden.machine = successor as typeof machine; page.machines = { returnfields: successor }; }
    });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'delegated', affectedCount: 0 } });
    expect(successorRead).not.toHaveBeenCalled(); expect(dropdown.setAndClose).toHaveBeenCalledOnce();
    expect(machine.clearline).not.toHaveBeenCalled(); expect(machine.insertdata).not.toHaveBeenCalled();
  });

  it('does not invoke SDK nodeType accessors while certifying a non-DOM hidden carrier', async () => {
    const { machine, dropdown, lines } = machineFixture(); machine.currentRowNum = 1;
    const nodeType = vi.fn(() => { throw new Error('SDK nodeType is not a native DOM getter'); });
    const hidden = { machine, value: 'tranid' }; Object.defineProperty(hidden, 'nodeType', { get: nodeType });
    dropdown.hddn = hidden as any;
    const apply = await freeze(request('removeBelow')); machine.dataManager.getLineArray.mockClear();
    machine.deleteline.mockImplementationOnce((line) => { lines.splice(line - 1, 1); }).mockImplementationOnce(() => { throw new Error('late native failure'); });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'partial', affectedCount: 1 } });
    expect(nodeType).not.toHaveBeenCalled(); expect(machine.dataManager.getLineArray).toHaveBeenCalledTimes(2);
    expect(machine.deleteline).toHaveBeenCalledTimes(2); expect(machine.buildtable).not.toHaveBeenCalled();
  });

  it.each(['error', 'null', 'undefined', 'return'])('rejects a detached native hidden control after possible effect even when own connectivity is spoofed (%s)', async (failure) => {
    const { machine, hidden, lines } = machineFixture(); machine.currentRowNum = 1;
    const apply = await freeze(request('removeBelow')); machine.dataManager.getLineArray.mockClear();
    const nodeType = vi.fn(() => 1); const ownerDocument = vi.fn(() => document); const connected = vi.fn(() => true);
    machine.deleteline.mockImplementationOnce((line) => { lines.splice(line - 1, 1); }).mockImplementationOnce(() => {
      hidden.remove();
      Object.defineProperties(hidden, { nodeType: { configurable: true, get: nodeType }, ownerDocument: { configurable: true, get: ownerDocument }, isConnected: { configurable: true, get: connected } });
      if (failure !== 'return') throw failure === 'error' ? new Error('late native detach') : failure === 'null' ? null : undefined;
    });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
    expect(nodeType).not.toHaveBeenCalled(); expect(ownerDocument).not.toHaveBeenCalled(); expect(connected).not.toHaveBeenCalled();
    expect(machine.deleteline).toHaveBeenCalledTimes(2); expect(machine.dataManager.getLineArray).toHaveBeenCalledTimes(2);
    expect(machine.clearline).not.toHaveBeenCalled(); expect(machine.buildtable).not.toHaveBeenCalled();
  });

  it('uses native getters for a current connected hidden node without invoking its own DOM-like accessors', async () => {
    const { hidden, machine } = machineFixture(); const apply = await freeze(request());
    const spoof = vi.fn(() => { throw new Error('own accessor must not run'); });
    Object.defineProperties(hidden, { nodeType: { configurable: true, get: spoof }, ownerDocument: { configurable: true, get: spoof }, isConnected: { configurable: true, get: spoof } });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'applied', affectedCount: 1 } });
    expect(spoof).not.toHaveBeenCalled(); expect(machine.insertdata).toHaveBeenCalledOnce();
  });

  it('rejects a genuine foreign-document hidden control whose own ownerDocument accessor claims the current document', async () => {
    // This is an ordinary separate Document fixture, not a browser realm proof.
    const { dropdown, machine } = machineFixture(); const foreign = document.implementation.createHTMLDocument('foreign fixture');
    const hidden = foreign.createElement('input') as HTMLInputElement & { machine: typeof machine };
    hidden.value = 'tranid'; hidden.machine = machine; foreign.body.append(hidden); dropdown.hddn = hidden;
    const spoof = vi.fn(() => document); Object.defineProperty(hidden, 'ownerDocument', { configurable: true, get: spoof });
    expectSnapshotRejected(await execute(request()), 'receiver-target');
    expect(spoof).not.toHaveBeenCalled(); expect(machine.dataManager.getLineArray).not.toHaveBeenCalled();
    expect(machine.clearline).not.toHaveBeenCalled(); expect(machine.insertdata).not.toHaveBeenCalled();
  });

  it('retains stable partial proof for an ordinary SDK hidden object without invoking any DOM-like getter', async () => {
    const { dropdown, machine, lines } = machineFixture(); machine.currentRowNum = 1;
    const sdk = { machine, value: 'tranid' }; const getter = vi.fn(() => { throw new Error('SDK getter must not run'); });
    for (const name of ['nodeType', 'ownerDocument', 'isConnected']) Object.defineProperty(sdk, name, { get: getter });
    dropdown.hddn = sdk as any; const apply = await freeze(request('removeBelow')); machine.dataManager.getLineArray.mockClear();
    machine.deleteline.mockImplementationOnce((line) => { lines.splice(line - 1, 1); }).mockImplementationOnce(() => { throw new Error('native failure with stable SDK owner'); });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'partial', affectedCount: 1 } });
    expect(getter).not.toHaveBeenCalled(); expect(machine.dataManager.getLineArray).toHaveBeenCalledTimes(2);
    expect(machine.deleteline).toHaveBeenCalledTimes(2); expect(machine.buildtable).not.toHaveBeenCalled();
  });

  it('rejects a detached native hidden node before any possible effect', async () => {
    const { hidden, machine } = machineFixture(); const apply = await freeze(request()); hidden.remove();
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'blocked', affectedCount: 0 } });
    expect(machine.clearline).not.toHaveBeenCalled(); expect(machine.insertdata).not.toHaveBeenCalled();
  });

  it('admits an adopted current-connected hidden node in the local Document fixture', async () => {
    // HappyDOM shares Node classes; actual cross-realm witnesses belong to Root.
    const { dropdown, machine } = machineFixture(); const foreign = document.implementation.createHTMLDocument('adoption fixture');
    const adopted = foreign.createElement('input') as HTMLInputElement & { machine: typeof machine };
    adopted.value = 'tranid'; adopted.machine = machine;
    document.adoptNode(adopted); dropdown.inpt.form!.append(adopted); dropdown.hddn = adopted;
    expect(await execute(await freeze(request()))).toMatchObject({ ok: true, data: { outcome: 'applied', affectedCount: 1 } });
    expect(machine.insertdata).toHaveBeenCalledOnce();
  });

  it.each([null, undefined])('keeps primitive %s exceptions blocked before the first effect', async (failure) => {
    const { machine } = machineFixture();
    const apply = await freeze(request());
    machine.dataManager.getLineArray.mockImplementation(() => { throw failure; });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'blocked', affectedCount: 0 } });
    expect(machine.clearline).not.toHaveBeenCalled();
    expect(machine.insertdata).not.toHaveBeenCalled();
  });

  it.each([null, undefined])('keeps primitive %s mutator exceptions unknown after an effect may have started', async (failure) => {
    const { machine } = machineFixture();
    const apply = await freeze(request());
    machine.clearline.mockImplementation(() => { throw failure; });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
    expect(machine.clearline).toHaveBeenCalledOnce();
    expect(machine.insertdata).not.toHaveBeenCalled();
  });

  it.each([null, undefined])('preserves independently proved partial rows when a later mutator throws primitive %s', async (failure) => {
    const { machine, lines } = machineFixture();
    machine.currentRowNum = 1;
    const apply = await freeze(request('removeBelow'));
    machine.deleteline.mockImplementationOnce((line) => { lines.splice(line - 1, 1); }).mockImplementationOnce(() => { throw failure; });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'partial', affectedCount: 1 } });
    expect(machine.deleteline).toHaveBeenCalledTimes(2);
    expect(machine.buildtable).not.toHaveBeenCalled();
  });

  it.each([null, undefined])('preserves a verified insertion if the final native read throws primitive %s with the owner retained', async (failure) => {
    const { machine, lines } = machineFixture();
    const apply = await freeze(request());
    let rebuilt = false;
    machine.buildtable.mockImplementation(() => { rebuilt = true; });
    machine.dataManager.getLineArray.mockImplementation(() => { if (rebuilt) throw failure; return lines; });
    expect(await execute(apply)).toMatchObject({ ok: true, data: { outcome: 'partial', affectedCount: 1 } });
    expect(lines).toHaveLength(4);
    expect(machine.buildtable).toHaveBeenCalledOnce();
  });

  it('does not claim success if native APIs are no-ops or insert a different value', async () => {
    let fixture = machineFixture();
    fixture.machine.insertdata.mockImplementation(() => {});
    expect((await execute(await freeze(request()))).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    fixture = machineFixture();
    fixture.machine.insertdata.mockImplementation((_value, line) => { fixture.lines.splice(line - 1, 0, ['wrong']); });
    expect((await execute(await freeze(request()))).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
  });

  it('marks a completed observed insertion as partial if final native rebuild fails', async () => {
    const { machine } = machineFixture();
    machine.buildtable.mockImplementation(() => { throw new Error('rebuild failed'); });
    expect((await execute(await freeze(request()))).data).toMatchObject({ outcome: 'partial', affectedCount: 1 });
  });

  it('does not report applied when a rebuild unexpectedly changes the verified rows', async () => {
    const { machine, lines } = machineFixture();
    machine.buildtable.mockImplementation(() => { lines[0][0] = 'unexpected'; });
    expect((await execute(await freeze(request()))).data).toMatchObject({ outcome: 'partial', affectedCount: 1 });
  });

  it('stops a removal sequence when its native callback changes the page identity', async () => {
    const { machine, lines } = machineFixture();
    machine.currentRowNum = 1;
    machine.deleteline.mockImplementationOnce((line) => {
      lines.splice(line - 1, 1);
      window.history.replaceState(null, '', '/app/common/search/search.nl?id=99&e=T');
    });
    expect((await execute(await freeze(request('removeBelow')))).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(machine.deleteline).toHaveBeenCalledTimes(1);
  });

  it('preserves Criteria native delegation without falsely claiming a completed criteria write', async () => {
    const { input, dropdown, hidden } = machineFixture();
    input.name = 'filterfilter'; input.id = 'inpt_filterfilter_3'; dropdown.name = 'filterfilter';
    dropdown.setAndClose.mockImplementation(() => { hidden.value = 'native-dialog-intermediate-value'; });
    const operation = request('select', { dropdownName: 'filterfilter', inputId: input.id, fieldValues: ['LA'] });
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'delegated', affectedCount: 0 });
    expect(dropdown.setAndClose).toHaveBeenCalledWith(4);
  });

  it.each(['dropdown', 'machine', 'both'] as const)('preserves Criteria delegation after a native %s successor retains the original DOM owner', async (successor) => {
    const { input, dropdown, hidden, machine } = machineFixture();
    input.name = 'filterfilter'; input.id = 'inpt_filterfilter_3'; dropdown.name = 'filterfilter';
    const form = input.form;
    const successorCall = vi.fn();
    dropdown.setAndClose.mockImplementation(() => {
      hidden.value = 'native-dialog-intermediate-value';
      if (successor !== 'machine') page.dropdowns.result = { ...dropdown, setAndClose: successorCall };
      if (successor !== 'dropdown') hidden.machine = { ...machine, clearline: successorCall };
    });
    const operation = request('select', { dropdownName: 'filterfilter', inputId: input.id, fieldValues: ['LA'] });
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'delegated', affectedCount: 0 });
    expect(input.form).toBe(form);
    expect(dropdown.setAndClose).toHaveBeenCalledOnce();
    expect(successorCall).not.toHaveBeenCalled();
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it.each(['control', 'form', 'move', 'attribute', 'marker', 'revoke', 'route', 'throw'] as const)('keeps Criteria %s invalidation unknown after native delegation', async (change) => {
    const { input, dropdown } = machineFixture();
    input.name = 'filterfilter'; input.id = 'inpt_filterfilter_3'; dropdown.name = 'filterfilter';
    const operation = request('select', { dropdownName: 'filterfilter', inputId: input.id, fieldValues: ['LA'] });
    const apply = await freeze(operation);
    const marker = document.getElementById(String(apply.cancelMarkerId))!;
    const successorCall = vi.fn();
    dropdown.setAndClose.mockImplementation(() => {
      page.dropdowns.result = { ...dropdown, setAndClose: successorCall };
      if (change === 'control') input.replaceWith(input.cloneNode(true));
      if (change === 'form') {
        const form = input.form!; const successor = form.cloneNode(false) as HTMLFormElement;
        successor.append(...Array.from(form.childNodes)); form.replaceWith(successor);
      }
      if (change === 'move') { const form = document.createElement('form'); document.body.append(form); form.append(input); }
      if (change === 'attribute') input.setAttribute('form', input.form!.id);
      if (change === 'marker') marker.replaceWith(marker.cloneNode(true));
      if (change === 'revoke') marker.remove();
      if (change === 'route') window.history.replaceState(null, '', '/app/common/search/search.nl?id=99&e=T');
      if (change === 'throw') throw new Error('native Criteria callback failed');
    });
    expect((await execute(apply)).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(dropdown.setAndClose).toHaveBeenCalledOnce();
    expect(successorCall).not.toHaveBeenCalled();
  });

  it.each(['form', 'marker', 'route'] as const)('rechecks Criteria %s identity after the post-delegation revocation probe', async (change) => {
    const { input, dropdown } = machineFixture();
    input.name = 'filterfilter'; input.id = 'inpt_filterfilter_3'; dropdown.name = 'filterfilter';
    const apply = await freeze(request('select', { dropdownName: 'filterfilter', inputId: input.id, fieldValues: ['LA'] }));
    const marker = document.getElementById(String(apply.cancelMarkerId))!;
    let delegated = false;
    dropdown.setAndClose.mockImplementation(() => { delegated = true; page.dropdowns.result = { ...dropdown }; });
    marker.addEventListener('nsp-saved-search-draft-current', () => {
      if (!delegated) return;
      if (change === 'form') { const form = document.createElement('form'); document.body.append(form); form.append(input); }
      if (change === 'marker') marker.replaceWith(marker.cloneNode(true));
      if (change === 'route') window.history.replaceState(null, '', '/app/common/search/search.nl?id=99&e=T');
    });
    expect((await execute(apply)).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(dropdown.setAndClose).toHaveBeenCalledOnce();
  });

  it.each([false, true])('routes native select (multiple=%s) through the same snapshot/apply contract', async (multiple) => {
    const { select, operation } = nativeFixture(multiple);
    const input = vi.fn(); const change = vi.fn();
    select.addEventListener('input', input); select.addEventListener('change', change);
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'applied', affectedCount: multiple ? 2 : 1 });
    expect(Array.from(select.selectedOptions).map((option) => option.value)).toEqual(multiple ? ['entity', 'memo'] : ['entity']);
    expect(input).toHaveBeenCalledOnce(); expect(change).toHaveBeenCalledOnce();
  });

  it('does not clear a native multiselect when any requested field is missing or disabled', async () => {
    const { select, operation } = nativeFixture(true);
    expectSnapshotRejected(await execute({ ...operation, fieldValues: ['entity', 'missing'] }), 'receiver-native-state');
    expectSnapshotRejected(await execute({ ...operation, fieldValues: ['disabled'] }), 'receiver-native-state');
    expect(Array.from(select.selectedOptions).map((option) => option.value)).toEqual(['tranid']);
  });

  it('returns unknown when native change handlers detach the selected control', async () => {
    const { select, operation } = nativeFixture();
    select.addEventListener('change', () => select.remove());
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
  });

  it('reads a native related catalogue inertly, uses its label, and revalidates it in both phases', async () => {
    const { dropdown, machine } = machineFixture();
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(`<script>throw new Error('must not execute')</script>
      <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"customer.internalid","text":"Native Internal ID"}]'></div>`));
    vi.stubGlobal('fetch', fetchMock);
    const operation = request('add', { fieldValues: ['customer.internalid'], joinId: 'LA', fieldLabel: 'Untrusted client label' });
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const target = new URL(fetchMock.mock.calls[0][0] as unknown as string);
    expect(target.pathname).toBe('/app/common/search/search.nl');
    expect(target.searchParams.get('searchtype')).toBe('Transaction');
    expect(target.searchParams.get('resultjoin')).toBe('LA');
    expect(dropdown.addOption).toHaveBeenCalledWith('Native Internal ID', 'customer.internalid', 5);
    expect(machine.insertdata).toHaveBeenCalledWith('customer.internalid', 2);
  });

  it('adds a related column when the native search type belongs to the separate main form on an id-only editor URL', async () => {
    const { lines, operation, response } = crossFormRelatedFixture();
    const requestedTypes: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      requestedTypes.push(new URL(url).searchParams.get('searchtype')!);
      return response();
    }));
    expect(new URL(window.location.href).searchParams.get('searchtype')).toBeNull();
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(requestedTypes).toEqual(['Transaction', 'Transaction']);
    expect(lines).toEqual([['tranid', 'label-A'], ['customer.internalid'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
  });

  it.each(['', 'Item invalid', '<Item>', '1Item'])('rejects invalid native related type %j instead of falling back to the URL', async (value) => {
    const { type, operation, lines, response } = crossFormRelatedFixture();
    window.history.replaceState(null, '', '/app/common/search/search.nl?id=42&e=T&searchtype=Transaction');
    type.value = value;
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute({ ...operation, url: window.location.href }));
    expect(lines).toHaveLength(3);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects duplicate native related type controls even when their values agree', async () => {
    const { type, operation, main, lines, response } = crossFormRelatedFixture();
    main.append(type.cloneNode(true));
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute(operation));
    expect(fetch).not.toHaveBeenCalled();
    expect(lines).toHaveLength(3);
  });

  it('rejects an excluded password control masquerading as the native related search type before reading its value', async () => {
    const { type, operation, response } = crossFormRelatedFixture();
    type.type = 'password';
    let reads = 0;
    Object.defineProperty(type, 'value', { configurable: true, get() { reads++; return 'Transaction'; } });
    vi.stubGlobal('fetch', vi.fn(response));
    expectSnapshotRejected(await execute(operation));
    expect(reads).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('retains the URL related type fallback only when no native type control exists', async () => {
    const { type, lines, response } = crossFormRelatedFixture();
    type.remove();
    window.history.replaceState(null, '', '/app/common/search/search.nl?id=42&e=T&searchtype=Item');
    const types: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { types.push(new URL(url).searchParams.get('searchtype')!); return response(); }));
    const operation = request('add', { fieldValues: ['customer.internalid'], joinId: 'LA', fieldLabel: 'Client' });
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(types).toEqual(['Item', 'Item']);
    expect(lines[1]).toEqual(['customer.internalid']);
  });

  it.each(['value', 'form-id', 'form-name'])('binds the external related type %s into the snapshot/apply hash', async (change) => {
    const { type, main, operation, response, lines } = crossFormRelatedFixture();
    vi.stubGlobal('fetch', vi.fn(response));
    const apply = await freeze(operation);
    if (change === 'value') type.value = 'Item';
    if (change === 'form-id') main.setAttribute('id', 'changed_main_form');
    if (change === 'form-name') main.setAttribute('name', 'changed_main_form');
    expect((await execute(apply)).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
  });

  it.each(['snapshot', 'apply'].flatMap((phase) =>
    ['replace', 'value', 'reparent', 'form-replace', 'form-attribute', 'duplicate', 'remove', 'form-id'].map((change) => [phase, change])))
  ('rejects related type %s/%s invalidation during the catalogue wait', async (phase, change) => {
    const { type, main, operation, response, lines } = crossFormRelatedFixture();
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (++calls === (phase === 'snapshot' ? 1 : 2)) {
        if (change === 'replace') type.replaceWith(type.cloneNode(true));
        if (change === 'value') type.value = 'Item';
        if (change === 'reparent') { const other = document.createElement('form'); document.body.append(other); other.append(type); }
        if (change === 'form-replace') { const other = main.cloneNode(false) as HTMLFormElement; other.append(...Array.from(main.childNodes)); main.replaceWith(other); }
        if (change === 'form-attribute') type.setAttribute('form', main.getAttribute('id')!);
        if (change === 'duplicate') main.append(type.cloneNode(true));
        if (change === 'remove') type.remove();
        if (change === 'form-id') main.setAttribute('id', 'new_main_form');
      }
      return response();
    }));
    const result = await execute(phase === 'snapshot' ? operation : await freeze(operation));
    if (phase === 'snapshot') expectSnapshotRejected(result, 'receiver-continuity');
    else expect(result.data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
  });

  it('uses native type owner attributes even when form named controls shadow id and name properties', async () => {
    const { main, operation, response, lines } = crossFormRelatedFixture();
    main.insertAdjacentHTML('beforeend', '<input name="id" value="collision"><input name="name" value="collision">');
    // Reproduce the Window browser's HTMLFormElement named-property behavior;
    // happy-dom otherwise exposes the prototype's string property here.
    Object.defineProperty(main, 'id', { configurable: true, value: main.querySelector('[name="id"]') });
    Object.defineProperty(main, 'name', { configurable: true, value: main.querySelector('[name="name"]') });
    vi.stubGlobal('fetch', vi.fn(response));
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
    expect(lines[1]).toEqual(['customer.internalid']);
  });

  it('blocks related fields absent from the receiver-read catalogue without registering an option', async () => {
    const { dropdown, machine } = machineFixture();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[]'></div>`)));
    const result = await execute({ ...request('add', { fieldValues: ['forged.field'], joinId: 'LA', fieldLabel: 'Forged' }), kind: 'savedSearchDraftApply', expectedHash: '0'.repeat(64), auditId: 'fixture-audit', cancelMarkerId: installLifetime().id });
    expect(result.data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(dropdown.addOption).not.toHaveBeenCalled();
    expect(machine.clearline).not.toHaveBeenCalled();
  });

  it('blocks a draft or input replacement while waiting for the related catalogue', async () => {
    const fixture = machineFixture();
    vi.stubGlobal('fetch', vi.fn(async () => {
      fixture.input.replaceWith(fixture.input.cloneNode(true));
      return new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"customer.internalid","text":"Internal ID"}]'></div>`);
    }));
    expectSnapshotRejected(await execute(request('add', { fieldValues: ['customer.internalid'], joinId: 'LA', fieldLabel: 'Label' })));
    expect(fixture.dropdown.addOption).not.toHaveBeenCalled();
  });

  it.each(['remove', 'replace'])('blocks a related Apply if its captured marker is revoked by %s during the network read', async (revoke) => {
    const { machine, dropdown } = machineFixture();
    const nativeResponse = () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"customer.internalid","text":"Internal ID"}]'></div>`);
    let release!: (response: Response) => void;
    const fetchMock = vi.fn().mockResolvedValueOnce(nativeResponse()).mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    const apply = await freeze(request('add', { fieldValues: ['customer.internalid'], joinId: 'LA', fieldLabel: 'Label' }));
    const marker = document.getElementById(String(apply.cancelMarkerId))!;
    const pending = execute(apply);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    if (revoke === 'remove') marker.remove();
    else marker.replaceWith(marker.cloneNode(true));
    release(nativeResponse());
    expect((await pending).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(machine.clearline).not.toHaveBeenCalled();
    expect(machine.insertdata).not.toHaveBeenCalled();
    expect(dropdown.addOption).not.toHaveBeenCalled();
    expect(page.setRfType).not.toHaveBeenCalled();
  });

  it('reports unknown when native selection revokes the marker after starting its callback', async () => {
    const { dropdown } = machineFixture();
    const apply = await freeze(request('select'));
    dropdown.setAndClose.mockImplementation(() => { document.getElementById(String(apply.cancelMarkerId))!.remove(); });
    expect((await execute(apply)).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(dropdown.setAndClose).toHaveBeenCalledOnce();
  });

  it('reports unknown and stops later native calls when a callback revokes its marker before verification', async () => {
    const { machine, lines } = machineFixture();
    machine.currentRowNum = 1;
    const apply = await freeze(request('removeBelow'));
    machine.deleteline.mockImplementationOnce((line) => {
      lines.splice(line - 1, 1);
      document.getElementById(String(apply.cancelMarkerId))!.remove();
    });
    expect((await execute(apply)).data).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(machine.deleteline).toHaveBeenCalledTimes(1);
    expect(machine.clearline).not.toHaveBeenCalled();
    expect(machine.buildtable).not.toHaveBeenCalled();
  });

  it('binds a related snapshot to the independently re-read native label', async () => {
    const { dropdown } = machineFixture();
    const response = (label: string) => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"customer.internalid","text":"${label}"}]'></div>`);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response('First label')).mockResolvedValueOnce(response('Changed label')));
    const operation = request('add', { fieldValues: ['customer.internalid'], joinId: 'LA', fieldLabel: 'Client' });
    expect((await execute(await freeze(operation))).data).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(dropdown.addOption).not.toHaveBeenCalled();
  });

  it('bounds a related stream and never waits on its cancellation promise', async () => {
    const { dropdown } = machineFixture();
    const reader = { read: vi.fn(async () => ({ done: false, value: new Uint8Array(1_500_001) })), cancel: vi.fn(() => new Promise(() => {})), releaseLock: vi.fn() };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, headers: new Headers(), body: { getReader: () => reader } })));
    expectSnapshotRejected(await execute(request('add', { fieldValues: ['customer.internalid'], joinId: 'LA', fieldLabel: 'Label' })));
    expect(reader.read).toHaveBeenCalledOnce();
    expect(reader.cancel).toHaveBeenCalledOnce();
    expect(dropdown.addOption).not.toHaveBeenCalled();
  });

  it('times out a related read even if its reader ignores the abort signal', async () => {
    vi.useFakeTimers();
    const { dropdown } = machineFixture();
    const reader = { read: vi.fn(() => new Promise(() => {})), cancel: vi.fn(() => new Promise(() => {})), releaseLock: vi.fn() };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, headers: new Headers(), body: { getReader: () => reader } })));
    const result = execute(request('add', { fieldValues: ['customer.internalid'], joinId: 'LA', fieldLabel: 'Label' }), { expiresAt: Date.now() + 20 });
    const assertion = result.then((response) => expectSnapshotRejected(response, 'receiver-catalogue'));
    await vi.advanceTimersByTimeAsync(30);
    await assertion;
    expect(reader.cancel).toHaveBeenCalledOnce();
    expect(dropdown.addOption).not.toHaveBeenCalled();
  });

  it.each(['savedSearchSelectField', 'savedSearchToggleResultField', 'savedSearchAddResultField', 'savedSearchDeleteResultFieldLine', 'savedSearchDeleteResultFieldLinesBelow'])('rejects the legacy %s entry point', async (kind) => {
    const { machine, dropdown } = machineFixture();
    expect((await execute({ kind, dropdownName: 'rffield', inputId: 'inpt_rffield_15', fieldValue: 'entity', line: 0, url: window.location.href })).ok).toBe(false);
    expect(machine.clearline).not.toHaveBeenCalled(); expect(dropdown.setAndClose).not.toHaveBeenCalled();
  });
});

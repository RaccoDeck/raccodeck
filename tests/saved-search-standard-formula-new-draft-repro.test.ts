// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const io = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn(), begin: vi.fn(), complete: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { id: 'extension-id', sendMessage: io.send },
  storage: { local: { get: io.get } },
} }));
vi.mock('../src/core/storage/write-power-mode', async importOriginal => ({
  ...await importOriginal<typeof import('../src/core/storage/write-power-mode')>(),
  beginHighRiskAction: io.begin, completeHighRiskAction: io.complete,
}));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import { PAGE_WRITE_OPERATION_RESPONSE, type PageWriteOperationRequest } from '../src/core/messaging/page-write-operations';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { runAuditedSavedSearchDraft } from '../src/core/write/saved-search-draft';
import inspector, { mountSavedSearchFieldFinderLauncher } from '../src/modules/field-option-inspector/module.entry';

// Source-bound composition of existing authored fixtures, not a native capture:
// - Formula (Text)/formulatext: field-option-inspector.test.ts catalogue fixture.
// - Classic Results picker: that file's "adds a Classic Results field" fixture.
// - Machine/three rows/main hidden identity: saved-search-draft-receiver.test.ts
//   machineFixture/newAccountDraftFixture (including its Item type variant).
// Numeric's native dropdown value and the real draft's five default rows are
// NOT established here. Text isolates the same standard (no joinId) route gate.
const receiverSource = readFileSync('public/page-write-runner.js', 'utf8');
const origin = 'https://12345.app.netsuite.com';
const createRoute = '/app/common/search/search.nl?cu=T&e=F&reload=T&whence=';
const page = window as unknown as Record<string, any>;
let scope: LifecycleScope;
let responses: Array<{ request: PageWriteOperationRequest; result: any }>;
let storageState: Record<string, unknown>;

async function execute(operation: Record<string, unknown>, correlationId = 'nsp_write_standard_formula_repro'): Promise<any> {
  const envelope = {
    correlationId, expiresAt: Date.now() + 5_000, operation,
    pageUrl: location.href, source: 'netsuite-powertoys-background',
  };
  // Exactly the public production one-shot receiver; no extracted substitute.
  return window.eval(`(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${receiverSource}\n}())`);
}

function fixture() {
  document.body.innerHTML = `<form id="main_form" name="main_form">
    <input id="id" name="id" type="hidden" value="">
    <input id="searchtype" name="searchtype" type="hidden" value="Item">
  </form><form id="returnfields_form" name="returnfields_form">
    <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
      <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"formulatext","text":"Formula (Text)"}]'></div>
    </span><input id="rffield_hidden" name="rffield_hidden" value="tranid">
    <textarea name="formula">formula-before</textarea>
  </form>`;
  const input = document.getElementById('inpt_rffield_15') as HTMLInputElement;
  Object.defineProperty(input, 'offsetParent', { value: document.body });
  const lines = [['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']];
  const machine = {
    name: 'returnfields', currentRowNum: 2,
    dataManager: { getLineArray: vi.fn(() => lines) },
    getLineCount: vi.fn(() => lines.length), clearline: vi.fn(), buildtable: vi.fn(),
    insertdata: vi.fn((value: string, line: number) => lines.splice(line - 1, 0, [value])),
    deleteline: vi.fn((line: number) => lines.splice(line - 1, 1)),
  };
  const hidden = document.getElementById('rffield_hidden') as HTMLInputElement & { machine?: typeof machine };
  hidden.machine = machine;
  const dropdown = {
    name: 'rffield', inpt: input, hddn: hidden,
    valueArray: ['tranid', 'amount', 'memo', 'formulatext'],
    getIndexForValue: vi.fn((value: string) => dropdown.valueArray.indexOf(value)),
  };
  page.dropdowns = { result: dropdown };
  page.machines = { returnfields: machine };
  return { input, lines, machine };
}

beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(origin + createRoute);
  responses = [];
  scope = new LifecycleScope();
  storageState = { featureToggles: { 'saved-search-draft-editor': true, 'field-option-inspector': true } };
  io.get.mockImplementation(async () => storageState);
  // Admission-only repro: deliberately stop before a durable intent or Apply if
  // the snapshot becomes supported. Never fabricate a successful audit/write.
  io.begin.mockRejectedValue(new Error('Snapshot-only reproduction: no audit/Apply fixture.'));
  io.send.mockImplementation(async (request: PageWriteOperationRequest) => {
    const result = await execute(request.operation as unknown as Record<string, unknown>, request.correlationId);
    responses.push({ request, result });
    return { correlationId: request.correlationId, source: PAGE_WRITE_OPERATION_RESPONSE, result };
  });
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('No network permitted in this reproduction.'); }));
});

afterEach(async () => {
  await inspector.onDisable?.({ url: location.href });
  await scope.dispose();
  document.body.replaceChildren();
  delete page.dropdowns;
  delete page.machines;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SS-04 source-bound standard Formula admission', () => {
  it('accepts the authored Formula (Text) machine fixture on the existing e=T route without mutation', async () => {
    window.history.replaceState(null, '', '/app/common/search/search.nl?id=42&e=T');
    const { lines, machine } = fixture();
    const result = await execute({
      kind: 'savedSearchDraftSnapshot', action: 'add', dropdownName: 'rffield',
      inputId: 'inpt_rffield_15', fieldValues: ['formulatext'], url: location.href,
    });
    expect(result).toMatchObject({ ok: true, data: { kind: 'savedSearchDraftSnapshot', action: 'add', hash: expect.stringMatching(/^[a-f0-9]{64}$/) } });
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(machine.insertdata).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('admits the real Finder standard Formula (Text) snapshot on the native new Item route', async () => {
    const { lines, machine } = fixture();
    registerSavedSearchDraftRuntime(document, location.href, scope);
    mountSavedSearchFieldFinderLauncher({ url: location.href });
    const launcher = document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher');
    expect(launcher).toBeTruthy();
    launcher!.click();
    const root = document.querySelector('[data-nsp-field-finder-palette="1"]')?.shadowRoot;
    const row = Array.from(root?.querySelectorAll<HTMLElement>('.nsp-field-finder-row') ?? [])
      .find(candidate => candidate.textContent?.includes('Formula (Text)'));
    expect(row).toBeTruthy();
    row!.click();
    await vi.waitFor(() => expect(responses).toHaveLength(1));

    // Real Finder producer -> real service -> real schema/runtime/storage
    // authorization -> IO stand-in -> full public receiver. No facade mock.
    expect(responses[0].request.operation).toEqual({
      kind: 'savedSearchDraftSnapshot', action: 'add', dropdownName: 'rffield',
      inputId: 'inpt_rffield_15', fieldValues: ['formulatext'], url: origin + createRoute,
    });
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(machine.insertdata).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    // Originally RED at receiver-route on base c1c02a29. This asks only for
    // snapshot admission; adding one real Numeric column still needs evidence.
    expect(responses[0].result, JSON.stringify(responses[0].result)).toMatchObject({
      ok: true, data: { kind: 'savedSearchDraftSnapshot', action: 'add', hash: expect.stringMatching(/^[a-f0-9]{64}$/) },
    });
  });

  it('adds exactly one Formula(Text) from the real Finder with a matching storage audit and no automatic retry', async () => {
    const { lines, machine } = fixture();
    io.begin.mockImplementation(async input => {
      const entry = createHighRiskAuditEntryV2({ ...input, id: 'formula-draft-audit', status: 'intent-recorded', result: 'Intent recorded; execution outcome pending.' });
      storageState.highRiskAuditLog = [entry];
      return entry;
    });
    io.complete.mockResolvedValue({});
    registerSavedSearchDraftRuntime(document, location.href, scope);
    mountSavedSearchFieldFinderLauncher({ url: location.href });
    document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher')!.click();
    const host = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!;
    const row = Array.from(host.shadowRoot!.querySelectorAll<HTMLElement>('.nsp-field-finder-row'))
      .find(candidate => candidate.textContent?.includes('Formula (Text)'))!;
    row.click();
    await vi.waitFor(() => expect(responses).toHaveLength(2));
    await vi.waitFor(() => expect(io.complete).toHaveBeenCalled());
    expect(responses[1].result).toMatchObject({ ok: true, data: { kind: 'savedSearchDraftApply', outcome: 'applied', affectedCount: 1, line: 1 } });
    expect(lines).toEqual([['tranid', 'label-A'], ['formulatext'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
    expect(machine.insertdata).toHaveBeenCalledExactlyOnceWith('formulatext', 2);
    expect(machine.deleteline).not.toHaveBeenCalled();
    expect(io.send).toHaveBeenCalledTimes(2); // Snapshot then Apply, no retry.
    expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['snapshot', 'intent'].flatMap(wait => ['main_form', 'searchtype', 'id'].map(id => [wait, id])))
  ('blocks an identical native %s/%s replacement across real service and receiver calls', async (wait, id) => {
    const { input, lines, machine } = fixture();
    const replace = () => {
      const original = document.getElementById(id)!;
      const replacement = original.cloneNode(id !== 'main_form') as HTMLElement;
      if (id === 'main_form') replacement.append(...Array.from(original.childNodes));
      original.replaceWith(replacement);
    };
    if (wait === 'snapshot') io.send.mockImplementation(async (request: PageWriteOperationRequest) => {
      const result = await execute(request.operation as unknown as Record<string, unknown>, request.correlationId);
      responses.push({ request, result }); replace();
      return { correlationId: request.correlationId, source: PAGE_WRITE_OPERATION_RESPONSE, result };
    });
    else io.begin.mockImplementation(async auditInput => {
      const entry = createHighRiskAuditEntryV2({ ...auditInput, id: 'identity-draft-audit', status: 'intent-recorded', result: 'Intent recorded; execution outcome pending.' });
      storageState.highRiskAuditLog = [entry]; replace(); return entry;
    });
    io.complete.mockResolvedValue({});
    registerSavedSearchDraftRuntime(document, location.href, scope);
    expect(await runAuditedSavedSearchDraft({ target: input, isCurrent: () => true,
      request: { action: 'add', dropdownName: 'rffield', inputId: input.id, fieldValues: ['formulatext'] },
    })).toMatchObject({ outcome: 'blocked', affectedCount: 0, diagnostic: `content-stale-after-${wait}` });
    expect(responses).toHaveLength(1);
    expect(responses[0].result.data.hash).toMatch(/^[a-f0-9]{64}$/); // Actual receiver snapshot.
    expect(machine.insertdata).not.toHaveBeenCalled(); expect(machine.deleteline).not.toHaveBeenCalled();
    expect(lines).toEqual([['tranid', 'label-A'], ['amount', 'formula-B'], ['memo', 'summary-C']]);
  });
});

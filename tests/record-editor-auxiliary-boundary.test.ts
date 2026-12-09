// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext, FeaturePanelHelpers } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import type { BridgeResult, RecordObjectSnapshot } from '../src/core/page-bridge/page-bridge';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { beginHighRiskAction, getHighRiskAuditLog, getRecordValueTemplates, type RecordValueTemplate } from '../src/core/storage/write-power-mode';
import entry, { renderRecordEditorPowerModePanel } from '../src/modules/record-editor-power-mode/module.entry';

const seams = vi.hoisted(() => ({
  read: vi.fn<(...args: unknown[]) => Promise<BridgeResult<RecordObjectSnapshot>>>(),
  storage: new Map<string, unknown>(),
  failWrites: false,
  templateWrite: undefined as Promise<void> | undefined,
}));
vi.mock('../src/core/page-bridge/page-bridge', async (original) => ({ ...await original<object>(), readRecordObjectSnapshot: seams.read }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { getURL: (path: string) => `chrome-extension://test${path}`, sendMessage: vi.fn() }, storage: { local: {
  get: async () => Object.fromEntries(seams.storage),
  set: async (values: Record<string, unknown>) => { if (seams.failWrites) throw new Error('storage unavailable'); for (const [key, value] of Object.entries(values)) seams.storage.set(key, structuredClone(value)); },
} } } }));

const storage = { get: async () => Object.fromEntries(seams.storage), set: async (values: Record<string, unknown>) => {
  if (seams.failWrites) throw new Error('storage unavailable');
  if ('recordValueTemplates' in values && seams.templateWrite) await seams.templateWrite;
  for (const [key, value] of Object.entries(values)) seams.storage.set(key, structuredClone(value));
} };
const executor = new AuditStorageMutationExecutor(storage);
installLocalAuditStorageMutationExecutor((mutation) => executor.execute(mutation));
const snapshot: RecordObjectSnapshot = { id: '123', type: 'salesorder', fields: [{ id: 'memo', value: 'before', text: '' }, { id: 'entity', value: '456', text: 'Acme' }], metadata: { source: 'xml', suiteScript1Enriched: true, usedEditMode: false }, sublists: [{ id: 'item', fields: ['quantity'], fieldLimit: 40, lineCount: 2, lineLimit: 100, rows: [{ line: 0, values: { quantity: { text: '', value: '2' } } }, { line: 1, values: { quantity: { text: '', value: '4' } } }], source: 'xml', truncated: false, warnings: [] }], warnings: [] };
const template: RecordValueTemplate = { id: 'template-1', name: 'Synthetic', recordType: 'salesorder', createdAt: new Date().toISOString(), fields: [{ fieldId: 'memo', afterValue: 'after' }, { fieldId: 'entity', afterValue: '999' }] };
function gate() { let release!: () => void; const promise = new Promise<void>((resolve) => { release = resolve; }); return { promise, release }; }
async function settle() { await new Promise((resolve) => setTimeout(resolve, 0)); await new Promise((resolve) => setTimeout(resolve, 0)); }
type Run = NonNullable<NonNullable<Parameters<typeof renderRecordEditorPowerModePanel>[4]>['onRunOperation']>;
function success(operation: Parameters<Run>[0]): Awaited<ReturnType<Run>> {
  if (operation.kind !== 'bodyField' && operation.kind !== 'sublistField') return { ok: false, error: 'Outside the declared synthetic record fixture.' };
  return { ok: true, data: { ...operation, capabilityPath: '2.x' } };
}
function mount(kind: 'template' | 'batch' | 'object', options: NonNullable<Parameters<typeof renderRecordEditorPowerModePanel>[4]> = {}, contextOverrides: Partial<FeatureContext> = {}) {
  const container = document.createElement('div'); document.body.append(container);
  const scope = new LifecycleScope(); const context: FeatureContext = { url: location.href, scope, ...contextOverrides };
  renderRecordEditorPowerModePanel(container, { ok: true, data: snapshot }, context, { selectedTemplateId: template.id, batchSublistId: 'item', batchFieldId: 'quantity', batchLinesText: '1=3\n2=5', recordObjectJson: '{"fields":{"memo":"after","entity":"999"}}', recordObjectReviewed: true }, { recordEditorEnabled: true, templates: [template], ...options });
  return { container, scope, context, button: container.querySelector<HTMLButtonElement>(`[data-testid="record-${kind === 'object' ? 'object' : kind}-apply"]`)!, input: container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-testid="${kind === 'template' ? 'record-template-name' : kind === 'batch' ? 'record-batch-lines' : 'record-object-json'}"]`)! };
}

function embeddedTarget() {
  const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
  document.body.dataset.pageTheme = 'next';
  // Real iframe Document/adapter/frame ownership with a synthetic URL read seam; no navigation or fetch.
  Object.defineProperty(frame.contentDocument!, 'location', { configurable: true, value: new URL(location.href) });
  frame.contentDocument!.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span>';
  return { frame, uiAdapter: resolveNetSuiteUiAdapter(document) };
}

describe('Record Editor real auxiliary ownership', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123');
    document.documentElement.innerHTML = '<head></head><body><span id="spn_cRR_d1">Administrator</span></body>';
    seams.storage.clear(); seams.failWrites = false; seams.templateWrite = undefined; seams.read.mockReset(); seams.read.mockResolvedValue({ ok: true, data: snapshot });
  });
  afterEach(() => { seams.failWrites = false; vi.restoreAllMocks(); document.body.replaceChildren(); });

  it.each(['record-template-name', 'record-template-value', 'record-template-fields', 'record-batch-lines', 'record-object-json'])('keeps actual %s node/focus/caret and composition while typing', (id) => {
    const panel = mount('batch'); const input = panel.container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-testid="${id}"]`)!;
    input.focus(); input.value = 'Nouveau 漢 draft'; input.setSelectionRange(2, 7);
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
    expect(panel.container.querySelector(`[data-testid="${id}"]`)).toBe(input);
    expect(document.activeElement).toBe(input); expect(input.selectionStart).toBe(2); expect(input.selectionEnd).toBe(7);
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(panel.container.querySelector(`[data-testid="${id}"]`)).toBe(input);
  });

  it.each(['template', 'batch', 'object'] as const)('blocks %s after held real intent crosses role, root, or scope', async (kind) => {
    for (const change of ['role', 'root', 'scope'] as const) {
      document.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span>';
      const hold = gate(); const begin = vi.fn<typeof beginHighRiskAction>(async (input) => { await hold.promise; return beginHighRiskAction(input); });
      const run = vi.fn<Run>(async (operation) => success(operation));
      const panel = mount(kind, { beginHighRiskAction: begin, onRunOperation: run }); panel.button.click();
      await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce());
      if (change === 'role') document.querySelector('#spn_cRR_d1')!.textContent = 'New Role';
      if (change === 'root') { const replacement = document.createElement('html'); replacement.innerHTML = '<head></head><body><span id="spn_cRR_d1">Administrator</span></body>'; document.documentElement.remove(); document.append(replacement); replacement.querySelector('body')!.append(panel.container); }
      if (change === 'scope') await panel.scope.dispose();
      hold.release(); await settle();
      expect(run).not.toHaveBeenCalled();
      expect((await getHighRiskAuditLog()).at(0)?.status).toBe('blocked');
      seams.storage.clear();
    }
  });

  it.each(['template', 'batch', 'object'] as const)('preserves newer %s draft and stops the next captured native operation', async (kind) => {
    const hold = gate(); const run = vi.fn<Run>(async (operation) => { await hold.promise; return success(operation); });
    const refresh = vi.fn(async () => ({ ok: true as const, data: snapshot })); const panel = mount(kind, { onRunOperation: run, onSnapshotRefresh: refresh }); panel.button.click();
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
    panel.input.focus(); panel.input.value = 'Newest draft'; panel.input.setSelectionRange(1, 5); panel.input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    hold.release(); await settle();
    expect(run).toHaveBeenCalledOnce(); expect(refresh).not.toHaveBeenCalled(); expect(panel.container.contains(panel.input)).toBe(true);
    expect(panel.input.value).toBe('Newest draft'); expect(panel.input.selectionStart).toBe(1); expect(panel.input.selectionEnd).toBe(5);
    expect(panel.container.textContent).toContain('1/2'); expect(panel.container.querySelector('[aria-busy="true"]')).toBeNull();
    expect((await getHighRiskAuditLog()).at(0)?.status).toBe('error');
  });

  it.each(['template', 'batch', 'object'] as const)('stops %s before the next request after a real route change', async (kind) => {
    const hold = gate(); const run = vi.fn<Run>(async (operation) => { await hold.promise; return success(operation); });
    const refresh = vi.fn(async () => ({ ok: true as const, data: snapshot })); const panel = mount(kind, { onRunOperation: run, onSnapshotRefresh: refresh }); panel.button.click();
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
    history.replaceState(null, '', '/app/accounting/transactions/salesord.nl?id=999');
    hold.release(); await settle(); expect(run).toHaveBeenCalledOnce(); expect(refresh).not.toHaveBeenCalled();
    expect((await getHighRiskAuditLog()).at(0)?.status).toBe('error');
  });

  it.each(['template', 'batch', 'object'] as const)('keeps %s newer text and caret after held refresh', async (kind) => {
    const hold = gate(); const refresh = vi.fn(async () => { await hold.promise; return { ok: true as const, data: snapshot }; });
    const run = vi.fn<Run>(async (operation) => success(operation)); const panel = mount(kind, { onRunOperation: run, onSnapshotRefresh: refresh }); panel.button.click();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce()); panel.input.value = 'Next draft'; panel.input.focus(); panel.input.setSelectionRange(1, 4); panel.input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    hold.release(); await settle(); expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Next draft'); expect(panel.input.selectionEnd).toBe(4);
    expect(panel.container.querySelector('[aria-busy="true"]')).toBeNull(); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('success');
  });

  it('does not unlock or replace successor B when previous native request A finishes', async () => {
    const old = gate(); const newer = gate(); const runA = vi.fn<Run>(async operation => { await old.promise; return success(operation); });
    const panelA = mount('template', { onRunOperation: runA }); panelA.button.click(); await vi.waitFor(() => expect(runA).toHaveBeenCalledOnce());
    const runB = vi.fn<Run>(async operation => { await newer.promise; return success(operation); });
    renderRecordEditorPowerModePanel(panelA.container, { ok: true, data: snapshot }, panelA.context, { selectedTemplateId: template.id }, { templates: [template], onRunOperation: runB });
    const buttonB = panelA.container.querySelector<HTMLButtonElement>('[data-testid="record-template-apply"]')!; buttonB.click(); await vi.waitFor(() => expect(runB).toHaveBeenCalledOnce());
    old.release(); await settle(); expect(runA).toHaveBeenCalledOnce(); expect(panelA.container.contains(buttonB)).toBe(true); expect(buttonB.getAttribute('aria-busy')).toBe('true'); expect(buttonB.disabled).toBe(true);
    newer.release(); await settle();
  });

  it('blocks template Apply during actual composition without audit or write', async () => {
    const run = vi.fn<Run>(async operation => success(operation)); const panel = mount('template', { onRunOperation: run });
    panel.input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); panel.button.click(); await settle();
    expect(run).not.toHaveBeenCalled(); expect(await getHighRiskAuditLog()).toHaveLength(0);
    panel.input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  });

  it.each(['template', 'batch', 'object'] as const)('stops %s after the actual embedded content iframe is replaced', async kind => {
    const target = embeddedTarget(); const hold = gate(); const run = vi.fn<Run>(async operation => { await hold.promise; return success(operation); });
    const panel = mount(kind, { onRunOperation: run }, { uiAdapter: target.uiAdapter }); panel.button.click();
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
    target.frame.remove(); const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; document.body.append(replacement);
    hold.release(); await settle(); expect(run).toHaveBeenCalledOnce(); expect(panel.container.querySelector('.nsp-record-editor')).toBeNull();
    expect((await getHighRiskAuditLog()).at(0)?.status).toBe('error');
  });

  it.each(['typing', 'scope'] as const)('finishes captured local save without publishing after %s changes', async change => {
    const hold = gate(); seams.templateWrite = hold.promise; const panel = mount('template');
    panel.input.value = 'Captured local name'; panel.input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    panel.container.querySelector<HTMLButtonElement>('[data-testid="record-template-save"]')!.click(); await settle();
    if (change === 'typing') { panel.input.value = 'Newest local draft'; panel.input.dispatchEvent(new InputEvent('input', { bubbles: true })); }
    else await panel.scope.dispose();
    hold.release(); await settle();
    expect((await getRecordValueTemplates()).some(item => item.name === 'Captured local name')).toBe(true);
    expect(panel.container.textContent).not.toContain('Local template saved.');
    if (change === 'typing') { expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Newest local draft'); }
  });

  it.each(['template', 'batch', 'object'] as const)('reports %s applied effects honestly when refresh fails and preserves draft', async (kind) => {
    const run = vi.fn<Run>(async (operation) => success(operation));
    const panel = mount(kind, { onRunOperation: run, onSnapshotRefresh: vi.fn(async () => { throw new Error('refresh unavailable'); }) }); const original = panel.input.value;
    panel.button.click(); await vi.waitFor(() => expect(panel.container.textContent).toContain('Snapshot refresh failed'));
    expect(run).toHaveBeenCalledTimes(2); expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe(original);
    expect(panel.container.textContent).toContain('2/2'); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('success');
  });

  it.each(['template', 'batch', 'object'] as const)('does not publish a refreshed %s snapshot belonging to another record', async kind => {
    const run = vi.fn<Run>(async operation => success(operation));
    const panel = mount(kind, { onRunOperation: run, onSnapshotRefresh: vi.fn(async () => ({ ok: true as const, data: { ...snapshot, id: '999' } })) });
    const value = panel.input.value; panel.button.click(); await vi.waitFor(() => expect(panel.container.textContent).toContain('Snapshot refresh failed'));
    expect(run).toHaveBeenCalledTimes(2); expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe(value);
    expect(panel.container.textContent).not.toContain('salesorder 999'); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('success');
  });

  it.each(['template', 'batch', 'object'] as const)('retains %s effects and shows audit pending on actual terminal storage failure', async (kind) => {
    let requests = 0;
    const run = vi.fn<Run>(async (operation) => { const result = success(operation); if (++requests === 2) seams.failWrites = true; return result; });
    const panel = mount(kind, { onRunOperation: run }); panel.button.click();
    await vi.waitFor(() => expect(panel.container.textContent).toContain('audit pending'));
    expect(run).toHaveBeenCalledTimes(2); expect(panel.container.textContent).toContain('2/2');
    seams.failWrites = false; expect((await getHighRiskAuditLog()).at(0)?.status).toBe('intent-recorded');
  });

  it.each(['scope', 'role', 'replacement', 'root', 'route', 'frame'] as const)('does not publish initial async snapshot after actual %s owner change', async (change) => {
    const hold = gate(); seams.read.mockImplementation(async () => { await hold.promise; return { ok: true, data: snapshot }; });
    const container = document.createElement('div'); document.body.append(container); const scope = new LifecycleScope();
    const target = change === 'frame' ? embeddedTarget() : undefined;
    const helpers: FeaturePanelHelpers = { close: vi.fn(), openFeature: vi.fn(async () => undefined), setBusy: vi.fn(), setStatus: vi.fn() };
    const pending = entry.renderPanel!(container, { url: location.href, scope, uiAdapter: target?.uiAdapter }, helpers); await vi.waitFor(() => expect(seams.read).toHaveBeenCalledOnce());
    if (change === 'scope') await scope.dispose();
    if (change === 'role') document.querySelector('#spn_cRR_d1')!.textContent = 'New Role';
    if (change === 'replacement') { container.textContent = 'Successor owner'; }
    if (change === 'root') { const replacement = document.createElement('html'); replacement.innerHTML = '<head></head><body><span id="spn_cRR_d1">Administrator</span></body>'; document.documentElement.remove(); document.append(replacement); replacement.querySelector('body')!.append(container); }
    if (change === 'route') history.replaceState(null, '', '/app/accounting/transactions/salesord.nl?id=999');
    if (change === 'frame') target!.frame.remove();
    hold.release(); await pending;
    expect(container.querySelector('.nsp-record-editor')).toBeNull();
    if (change === 'replacement') expect(container.textContent).toBe('Successor owner');
  });
});

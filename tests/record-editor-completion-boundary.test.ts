// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import type { RecordObjectSnapshot } from '../src/core/page-bridge/page-bridge';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { beginHighRiskAction, completeHighRiskAction, getHighRiskAuditLog } from '../src/core/storage/write-power-mode';
import { renderRecordEditorPowerModePanel } from '../src/modules/record-editor-power-mode/module.entry';

const fixture = vi.hoisted(() => ({ storage: new Map<string, unknown>(), failTerminal: false, failLegacy: false, failIntent: false }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { getURL: (path: string) => `chrome-extension://test${path}`, sendMessage: vi.fn() }, storage: { local: {
  get: async () => Object.fromEntries(fixture.storage), set: async (values: Record<string, unknown>) => { for (const [key, value] of Object.entries(values)) fixture.storage.set(key, structuredClone(value)); },
} } } }));
const storage = { get: async () => Object.fromEntries(fixture.storage), set: async (values: Record<string, unknown>) => {
  const audits = values.highRiskAuditLog;
  if (fixture.failIntent || fixture.failTerminal && Array.isArray(audits) && audits.some(entry => entry.status !== 'intent-recorded') || fixture.failLegacy && 'writeAuditLog' in values) throw new Error('Synthetic storage rejection');
  for (const [key, value] of Object.entries(values)) fixture.storage.set(key, structuredClone(value));
} };
const executor = new AuditStorageMutationExecutor(storage);
installLocalAuditStorageMutationExecutor(mutation => executor.execute(mutation));
const snapshot: RecordObjectSnapshot = { id: '123', type: 'salesorder', fields: [{ id: 'memo', text: '', value: 'Before' }], sublists: [], metadata: { source: 'xml', suiteScript1Enriched: true, usedEditMode: false }, warnings: [] };
type Options = NonNullable<Parameters<typeof renderRecordEditorPowerModePanel>[4]>;
type Run = NonNullable<Options['onRunOperation']>;
function response(operation: Parameters<Run>[0]): Awaited<ReturnType<Run>> {
  if (operation.kind !== 'bodyField' && operation.kind !== 'recordDelete') return { ok: false, error: 'Outside declared synthetic fixture.' };
  return { ok: true, data: { kind: operation.kind, recordId: operation.recordId, recordType: operation.recordType, fieldId: operation.kind === 'bodyField' ? operation.fieldId : '', beforeValue: operation.kind === 'bodyField' ? operation.beforeValue : '', afterValue: operation.kind === 'bodyField' ? operation.afterValue : '', capabilityPath: '2.x' } };
}
function gate() { let release!: () => void; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; }
async function settle() { await new Promise(resolve => setTimeout(resolve, 0)); await new Promise(resolve => setTimeout(resolve, 0)); }
function mount(options: Options = {}, overrides: Partial<FeatureContext> = {}, disposable = false) {
  const container = document.createElement('div'); document.body.append(container); const scope = new LifecycleScope(); const context: FeatureContext = { url: location.href, scope, ...overrides };
  const current = disposable ? { ...snapshot, fields: [{ id: 'memo', value: 'NSP-UAT-20261001-2008-demo', text: '' }] } : snapshot;
  const run = vi.fn<Run>(async operation => response(operation)); const refresh = vi.fn<NonNullable<Options['onSnapshotRefresh']>>(async () => ({ ok: true, data: current }));
  renderRecordEditorPowerModePanel(container, { ok: true, data: current }, context, { bodyFieldId: 'memo', afterValue: 'Reviewed' }, { recordEditorEnabled: true, templates: [], onRunOperation: run, onSnapshotRefresh: refresh, ...options });
  return { container, scope, context, run, refresh, input: container.querySelector<HTMLInputElement>('[data-testid="record-editor-after-value"]')!, apply: container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!, cancel: container.querySelector<HTMLButtonElement>('[data-testid="record-editor-cancel"]')!, cleanup: container.querySelector<HTMLButtonElement>('[data-testid="record-delete-apply"]')! };
}
function type(input: HTMLInputElement, value = 'Newest draft') { input.focus(); input.value = value; input.setSelectionRange(1, 5); input.dispatchEvent(new InputEvent('input', { bubbles: true })); }
function replaceRoot(container: HTMLElement) { const replacement = document.createElement('html'); replacement.innerHTML = '<head></head><body><span id="spn_cRR_d1">Administrator</span></body>'; document.documentElement.remove(); document.append(replacement); replacement.querySelector('body')!.append(container); }
function iframeTarget() { const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame); document.body.dataset.pageTheme = 'next'; Object.defineProperty(frame.contentDocument!, 'location', { configurable: true, value: new URL(location.href) }); frame.contentDocument!.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span>'; return { frame, uiAdapter: resolveNetSuiteUiAdapter(document) }; }

describe('Record Editor actual completion ownership', () => {
  beforeEach(() => { (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123'); document.documentElement.innerHTML = '<head></head><body><span id="spn_cRR_d1">Administrator</span></body>'; fixture.storage.clear(); fixture.failTerminal = fixture.failLegacy = fixture.failIntent = false; });
  afterEach(() => { fixture.failTerminal = fixture.failLegacy = fixture.failIntent = false; vi.restoreAllMocks(); document.body.replaceChildren(); });
  it.each(['terminal', 'legacy'] as const)('keeps applied effect/draft and reports real %s audit rejection', async fault => {
    fixture.failTerminal = fault === 'terminal'; fixture.failLegacy = fault === 'legacy'; const panel = mount(); panel.apply.click(); await vi.waitFor(() => expect(panel.container.textContent).toContain('audit pending'));
    expect(panel.run).toHaveBeenCalledOnce(); expect(panel.refresh).not.toHaveBeenCalled(); expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Reviewed'); expect(panel.container.textContent).toContain('Change applied'); expect(panel.apply.hasAttribute('aria-busy')).toBe(false); expect((await getHighRiskAuditLog()).at(0)?.status).toBe(fault === 'terminal' ? 'intent-recorded' : 'success');
  });
  it.each(['throw', 'failed', 'id', 'type'] as const)('retains effect and draft after %s snapshot refresh', async fault => {
    const refresh = vi.fn<NonNullable<Options['onSnapshotRefresh']>>(async () => { if (fault === 'throw') throw new Error('Refresh failed'); return fault === 'failed' ? { ok: false, error: 'Refresh unavailable' } : { ok: true, data: { ...snapshot, id: fault === 'id' ? '999' : '123', type: fault === 'type' ? 'invoice' : 'salesorder' } }; }); const panel = mount({ onSnapshotRefresh: refresh }); panel.apply.click();
    await vi.waitFor(() => expect(panel.container.textContent).toContain('Snapshot refresh failed')); expect(panel.run).toHaveBeenCalledOnce(); expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Reviewed'); expect(panel.container.textContent).toContain('Change applied'); expect(panel.container.textContent).not.toContain('Snapshot refreshed.'); expect(panel.apply.hasAttribute('aria-busy')).toBe(false); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('success');
  });
  it.each(['draft', 'root', 'iframe'] as const)('blocks main Apply after held real intent crosses %s', async change => {
    const hold = gate(); const begin = vi.fn<typeof beginHighRiskAction>(async input => { await hold.promise; return beginHighRiskAction(input); }); const target = change === 'iframe' ? iframeTarget() : undefined; const panel = mount({ beginHighRiskAction: begin }, target ? { uiAdapter: target.uiAdapter } : {}); panel.apply.click(); await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce());
    if (change === 'draft') type(panel.input); if (change === 'root') replaceRoot(panel.container); if (target) { target.frame.remove(); const next = document.createElement('iframe'); next.id = 'classicIframe'; document.body.append(next); } hold.release(); await settle(); expect(panel.run).not.toHaveBeenCalled(); expect(panel.refresh).not.toHaveBeenCalled(); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('blocked'); if (change === 'draft') { expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Newest draft'); expect(panel.input.selectionEnd).toBe(5); }
  });
  it('keeps newer typing with pending audit after an already dispatched native request', async () => {
    const hold = gate(); const run = vi.fn<Run>(async operation => { await hold.promise; return response(operation); }); const panel = mount({ onRunOperation: run }); panel.apply.click(); await vi.waitFor(() => expect(run).toHaveBeenCalledOnce()); type(panel.input); fixture.failTerminal = true; hold.release(); await vi.waitFor(() => expect(panel.container.textContent).toContain('audit pending')); expect(panel.refresh).not.toHaveBeenCalled(); expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Newest draft'); expect(panel.input.selectionEnd).toBe(5); expect(panel.apply.hasAttribute('aria-busy')).toBe(false);
  });
  it('does not replace successor B after A final audit completes', async () => {
    const hold = gate(); const complete = vi.fn<typeof completeHighRiskAction>(async (intent, outcome) => { await hold.promise; return completeHighRiskAction(intent, outcome); }); const panel = mount({ completeHighRiskAction: complete }); panel.apply.click(); await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce()); renderRecordEditorPowerModePanel(panel.container, { ok: true, data: snapshot }, panel.context, { afterValue: 'B draft' }, { templates: [] }); const inputB = panel.container.querySelector('[data-testid="record-editor-after-value"]'); hold.release(); await settle(); expect(panel.container.contains(inputB)).toBe(true); expect(panel.refresh).not.toHaveBeenCalled();
  });
  it('keeps newer typing and caret after held refresh', async () => {
    const hold = gate(); const refresh = vi.fn<NonNullable<Options['onSnapshotRefresh']>>(async () => { await hold.promise; return { ok: true, data: snapshot }; }); const panel = mount({ onSnapshotRefresh: refresh }); panel.apply.click(); await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce()); type(panel.input); hold.release(); await settle(); expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Newest draft'); expect(panel.input.selectionEnd).toBe(5);
  });
  it('retains normal Apply/refresh and genuine terminal audit', async () => { const panel = mount(); panel.apply.click(); await vi.waitFor(() => expect(panel.container.textContent).toContain('Change applied. Snapshot refreshed.')); expect(panel.run).toHaveBeenCalledOnce(); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('success'); });
  it('reports Cancel audit pending without inventing a native write', async () => { fixture.failTerminal = true; const panel = mount(); panel.cancel.click(); await vi.waitFor(() => expect(panel.container.textContent).toContain('audit pending')); expect(panel.run).not.toHaveBeenCalled(); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('intent-recorded'); });
  it('does not describe Cancel as cancelling a previously dispatched native request', async () => {
    const hold = gate(); const run = vi.fn<Run>(async operation => { await hold.promise; return response(operation); }); const panel = mount({ onRunOperation: run }); panel.apply.click(); await vi.waitFor(() => expect(run).toHaveBeenCalledOnce()); panel.cancel.click(); await vi.waitFor(() => expect(panel.container.textContent).toContain('was not cancelled or rolled back')); hold.release(); await settle(); expect(run).toHaveBeenCalledOnce(); expect(panel.container.textContent).not.toContain('Snapshot refreshed.');
  });
  it.each(['scope', 'role', 'root', 'route', 'draft'] as const)('blocks disposable delete after held intent crosses %s', async change => {
    const hold = gate(); const begin = vi.fn<typeof beginHighRiskAction>(async input => { await hold.promise; return beginHighRiskAction(input); }); const panel = mount({ beginHighRiskAction: begin }, {}, true); panel.cleanup.click(); await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce()); if (change === 'scope') await panel.scope.dispose(); if (change === 'role') document.querySelector('#spn_cRR_d1')!.textContent = 'New Role'; if (change === 'root') replaceRoot(panel.container); if (change === 'route') history.replaceState(null, '', '/app/accounting/transactions/salesord.nl?id=999'); if (change === 'draft') type(panel.input); hold.release(); await settle(); expect(panel.run).not.toHaveBeenCalled(); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('blocked');
  });
  it('never republishes disposable delete A into successor B after dispatch', async () => {
    const hold = gate(); const run = vi.fn<Run>(async operation => { await hold.promise; return response(operation); }); const panel = mount({ onRunOperation: run }, {}, true); panel.cleanup.click(); await vi.waitFor(() => expect(run).toHaveBeenCalledOnce()); renderRecordEditorPowerModePanel(panel.container, { ok: true, data: snapshot }, panel.context, { afterValue: 'B draft' }, { templates: [] }); const inputB = panel.container.querySelector('[data-testid="record-editor-after-value"]'); hold.release(); await settle(); expect(panel.container.contains(inputB)).toBe(true); expect(panel.container.textContent).not.toContain('Disposable record deleted.'); expect(run).toHaveBeenCalledOnce();
  });
  it('reports disposable completion with terminal audit pending', async () => { fixture.failTerminal = true; const panel = mount({}, {}, true); panel.cleanup.click(); await vi.waitFor(() => expect(panel.container.textContent).toContain('audit pending')); expect(panel.run).toHaveBeenCalledOnce(); expect(panel.container.textContent).toContain('Disposable record deleted.'); });
  it.each(['main', 'cleanup', 'cancel'] as const)('handles real %s intent rejection without native effect', async action => {
    fixture.failIntent = true; const panel = mount({}, {}, true); (action === 'main' ? panel.apply : action === 'cleanup' ? panel.cleanup : panel.cancel).click();
    await vi.waitFor(() => expect(panel.container.textContent).toContain('could not be stored')); expect(panel.run).not.toHaveBeenCalled(); expect(panel.refresh).not.toHaveBeenCalled(); expect(await getHighRiskAuditLog()).toHaveLength(0); if (action !== 'cancel') { expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Reviewed'); }
  });
  it.each(['scope', 'role', 'root'] as const)('keeps captured result but stops main refresh after native await crosses %s', async change => {
    const hold = gate(); const run = vi.fn<Run>(async operation => { await hold.promise; return response(operation); }); const panel = mount({ onRunOperation: run }); panel.apply.click(); await vi.waitFor(() => expect(run).toHaveBeenCalledOnce()); if (change === 'scope') await panel.scope.dispose(); if (change === 'role') document.querySelector('#spn_cRR_d1')!.textContent = 'New Role'; if (change === 'root') replaceRoot(panel.container); hold.release(); await settle(); expect(run).toHaveBeenCalledOnce(); expect(panel.refresh).not.toHaveBeenCalled(); expect(panel.container.querySelector('.nsp-record-editor')).toBeNull(); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('success');
  });
  it('preserves current input and partial-effect warning after a failed native response', async () => {
    const run = vi.fn<Run>(async () => ({ ok: false, error: 'Synthetic native outcome unknown' })); const panel = mount({ onRunOperation: run }); panel.apply.click(); await vi.waitFor(() => expect(panel.container.textContent).toContain('may have partial effects')); expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Reviewed'); expect(panel.refresh).not.toHaveBeenCalled(); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('error');
  });
  it('retains newer Cancel text and reports rejected audit after a held intent', async () => {
    const hold = gate(); const begin = vi.fn<typeof beginHighRiskAction>(async input => { await hold.promise; return beginHighRiskAction(input); }); const panel = mount({ beginHighRiskAction: begin }); panel.cancel.click(); await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce()); type(panel.input); fixture.failTerminal = true; hold.release(); await vi.waitFor(() => expect(panel.container.textContent).toContain('audit pending')); expect(panel.container.contains(panel.input)).toBe(true); expect(panel.input.value).toBe('Newest draft'); expect(panel.input.selectionEnd).toBe(5); expect(panel.run).not.toHaveBeenCalled();
  });
  it('prevents disposable cleanup dispatch when the real target iframe is replaced during intent', async () => {
    const target = iframeTarget(); const hold = gate(); const begin = vi.fn<typeof beginHighRiskAction>(async input => { await hold.promise; return beginHighRiskAction(input); }); const panel = mount({ beginHighRiskAction: begin }, { uiAdapter: target.uiAdapter }, true); panel.cleanup.click(); await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce()); target.frame.remove(); const next = document.createElement('iframe'); next.id = 'classicIframe'; document.body.append(next); hold.release(); await settle(); expect(panel.run).not.toHaveBeenCalled(); expect((await getHighRiskAuditLog()).at(0)?.status).toBe('blocked');
  });
  it('does not unlock successor B main Apply when native A finishes', async () => {
    const old = gate(); const next = gate(); const runA = vi.fn<Run>(async operation => { await old.promise; return response(operation); }); const panel = mount({ onRunOperation: runA }); panel.apply.click(); await vi.waitFor(() => expect(runA).toHaveBeenCalledOnce());
    const runB = vi.fn<Run>(async operation => { await next.promise; return response(operation); }); renderRecordEditorPowerModePanel(panel.container, { ok: true, data: snapshot }, panel.context, { afterValue: 'B draft' }, { templates: [], onRunOperation: runB, onSnapshotRefresh: panel.refresh }); const buttonB = panel.container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!; buttonB.click(); await vi.waitFor(() => expect(runB).toHaveBeenCalledOnce()); old.release(); await settle(); expect(panel.container.contains(buttonB)).toBe(true); expect(buttonB.hasAttribute('aria-busy')).toBe(true); expect(buttonB.disabled).toBe(true); next.release(); await settle();
  });
});

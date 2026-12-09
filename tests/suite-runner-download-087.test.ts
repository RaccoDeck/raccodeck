// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/write-power-mode';
import type { runRecordWriteOperation, SuiteRunnerResult } from '../src/core/page-bridge/page-write-runner';
import { buildSuiteRunnerResultExport, renderSuiteRunnerTabShell } from '../src/modules/suite-runner-gated/module.entry';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { runtime: { getURL: (path: string) => path } } }));
const boundary = vi.hoisted(() => ({ download: vi.fn() }));
// Only the browser download boundary is observed; renderer/audit service are real.
vi.mock('../src/core/export/download', () => ({ downloadTextFile: boundary.download }));
const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/crm/support/case.nl?id=42';
const scopes: LifecycleScope[] = [];
async function flush(): Promise<void> { for (let index = 0; index < 12; index++) await Promise.resolve(); }
async function completedPanel(ownerDocument: Document = document, abortDuringActions = false) {
  const container = ownerDocument.createElement('div'); ownerDocument.body.append(container);
  const scope = new LifecycleScope(); scopes.push(scope);
  let result: SuiteRunnerResult | undefined;
  // Public executor boundary returns an anonymous local result, not a page receiver.
  const run = vi.fn(async (operation: Parameters<typeof runRecordWriteOperation>[0]) => {
    if (operation.kind !== 'suiteRunner') throw new Error('Unexpected operation');
    result = { kind: 'suiteRunner', codeHash: operation.codeHash, executionType: operation.executionType,
      detectedApis: ['N/query'], elapsedMs: 1, mutationDetected: false,
      resultPreview: '[{"id":"42"}]', columns: ['id'], rows: [{ id: '42' }] };
    return { ok: true as const, data: result };
  });
  renderSuiteRunnerTabShell(container, { scope, url: NETSUITE_URL }, {
    suiteRunnerEnabled: true, auditEntries: [], onRunOperation: run,
    onBeginAuditEntry: async input => createHighRiskAuditEntryV2({ ...input, result: 'Local fixture intent', status: 'intent-recorded' }),
    onCompleteAuditEntry: async () => undefined,
  });
  let createSpy: ReturnType<typeof vi.spyOn> | undefined;
  if (abortDuringActions) {
    const create = ownerDocument.createElement.bind(ownerDocument);
    // Narrow synchronous DOM edge: disposal during real result-action construction
    // gives the action helper an already-aborted real owner signal.
    createSpy = vi.spyOn(ownerDocument, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      const element = create(tag, options);
      if (tag === 'button' && container.querySelector('[data-testid="suite-runner-row-count"]') && !scope.signal.aborted) void scope.dispose();
      return element;
    });
  }
  container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click(); await flush(); createSpy?.mockRestore();
  const download = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-download-result"]');
  const copy = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-copy-result"]');
  expect(download).not.toBeNull(); expect(copy).not.toBeNull();
  return { container, scope, run, download: download!, copy: copy!, result: result! };
}
function staleClick(button: HTMLButtonElement): void { button.dispatchEvent(new Event('click')); }

describe('Runner Download reflects real result ownership (0.4.87)', () => {
  beforeEach(() => {
    document.body.replaceChildren(); window.history.replaceState(null, '', '/app/crm/support/case.nl?id=42');
    window.localStorage.removeItem('nspSuiteConsoleTabs'); boundary.download.mockClear(); setTestLocale('en');
  });
  afterEach(async () => {
    for (const scope of scopes.splice(0)) await scope.dispose();
    disposeLocaleRuntime(); vi.restoreAllMocks();
  });

  it('downloads the current exact result through its own Document and retains snapshot semantics after editor/type edits', async () => {
    const frame = document.createElement('iframe'); document.body.append(frame);
    const ownerDocument = frame.contentDocument!;
    const { container, download, copy, result, run } = await completedPanel(ownerDocument);
    const exportData = buildSuiteRunnerResultExport(result);
    expect(download.disabled).toBe(false); expect(copy.disabled).toBe(false);
    download.click();
    expect(boundary.download).toHaveBeenLastCalledWith(exportData.filename, exportData.content, exportData.mimeType, ownerDocument);
    const source = container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')!;
    source.value = 'SELECT 2 AS edited'; source.dispatchEvent(new Event('input', { bubbles: true }));
    const type = container.querySelector<HTMLSelectElement>('[data-testid="suite-runner-type"]')!;
    type.value = 'suitescript1'; type.dispatchEvent(new Event('change', { bubbles: true }));
    expect(download.disabled).toBe(copy.disabled); expect(download.disabled).toBe(false);
    download.click(); expect(boundary.download).toHaveBeenCalledTimes(2);
    expect(boundary.download).toHaveBeenLastCalledWith(exportData.filename, exportData.content, exportData.mimeType, ownerDocument);
    expect(run).toHaveBeenCalledOnce();
  });

  it.each(['tab-hide-return', 'scope', 'route', 'result-replacement', 'panel-removal'] as const)(
    'disables obsolete Download consistently with Copy after %s and never revives it on locale refresh', async invalidation => {
      const { container, download, copy, scope, run } = await completedPanel();
      if (invalidation === 'tab-hide-return') {
        container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-add-tab"]')!.click();
        container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-tab"]')!.click();
      } else if (invalidation === 'scope') await scope.dispose();
      else if (invalidation === 'route') window.history.replaceState(null, '', '/app/crm/support/case.nl?id=43');
      else if (invalidation === 'panel-removal') { container.remove(); await scope.dispose(); }
      else {
        container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click(); await flush();
        const replacement = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-download-result"]')!;
        expect(replacement).not.toBe(download); expect(replacement.disabled).toBe(false);
        replacement.click(); expect(boundary.download).toHaveBeenCalledOnce(); boundary.download.mockClear();
      }
      // Route changes have no new observer contract: existing locale refresh is the
      // same current-predicate synchronization point already used by Copy.
      setTestLocale('fr'); await flush();
      expect(copy.disabled).toBe(true); expect(download.disabled).toBe(true);
      staleClick(download); expect(boundary.download).not.toHaveBeenCalled();
      setTestLocale('en'); await flush(); expect(download.disabled).toBe(true);
      expect(run).toHaveBeenCalledTimes(invalidation === 'result-replacement' ? 2 : 1);
    },
  );

  it('initializes both actions disabled if the real scope aborts synchronously during result construction', async () => {
    const { download, copy, scope, run } = await completedPanel(document, true);
    expect(scope.signal.aborted).toBe(true); expect(copy.disabled).toBe(true); expect(download.disabled).toBe(true);
    staleClick(download); expect(boundary.download).not.toHaveBeenCalled(); expect(run).toHaveBeenCalledOnce();
  });
});

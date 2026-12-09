// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/write-power-mode';
import type { runRecordWriteOperation, SuiteRunnerResult } from '../src/core/page-bridge/page-write-runner';
import { buildSuiteRunnerResultExport, renderSuiteRunnerTabShell } from '../src/modules/suite-runner-gated/module.entry';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { runtime: { getURL: (path: string) => path } } }));

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/crm/support/case.nl?id=42';
const scopes: LifecycleScope[] = [];
const clipboardDescriptors = new Map<Navigator, PropertyDescriptor | undefined>();

function clipboardOn(owner: Navigator, writeText?: (text: string) => Promise<void>): void {
  if (!clipboardDescriptors.has(owner)) clipboardDescriptors.set(owner, Object.getOwnPropertyDescriptor(owner, 'clipboard'));
  Object.defineProperty(owner, 'clipboard', { configurable: true, value: writeText ? { writeText } : undefined });
}

async function flush(): Promise<void> {
  for (let index = 0; index < 12; index++) await Promise.resolve();
}

async function completedPanel(ownerDocument: Document = document) {
  const container = ownerDocument.createElement('div');
  ownerDocument.body.append(container);
  const scope = new LifecycleScope(); scopes.push(scope);
  let result: SuiteRunnerResult | undefined;
  // Inject only the public execution boundary. The renderer and audited service are real;
  // this is a local result fixture, never a fabricated page receiver or account proof.
  const run = vi.fn(async (operation: Parameters<typeof runRecordWriteOperation>[0]) => {
    if (operation.kind !== 'suiteRunner') throw new Error('Unexpected operation');
    result = {
      kind: 'suiteRunner', codeHash: operation.codeHash, executionType: operation.executionType,
      detectedApis: ['N/query'], elapsedMs: 1, mutationDetected: false,
      resultPreview: '[{"id":"42"}]', columns: ['id'], rows: [{ id: '42' }],
    };
    return { ok: true as const, data: result };
  });
  renderSuiteRunnerTabShell(container, { scope, url: NETSUITE_URL }, {
    suiteRunnerEnabled: true, auditEntries: [], onRunOperation: run,
    onBeginAuditEntry: async input => createHighRiskAuditEntryV2({ ...input, result: 'Local fixture intent', status: 'intent-recorded' }),
    onCompleteAuditEntry: async () => undefined,
  });
  container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
  await flush();
  const copy = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-copy-result"]')!;
  expect(copy).not.toBeNull();
  return { container, scope, run, copy, result: result! };
}

describe('Runner result clipboard confirmation (RU01)', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    window.history.replaceState(null, '', '/app/crm/support/case.nl?id=42');
    window.localStorage.removeItem('nspSuiteConsoleTabs');
    setTestLocale('en');
  });
  afterEach(async () => {
    for (const scope of scopes.splice(0)) await scope.dispose();
    for (const [owner, descriptor] of clipboardDescriptors) {
      if (descriptor) Object.defineProperty(owner, 'clipboard', descriptor);
      else Reflect.deleteProperty(owner, 'clipboard');
    }
    clipboardDescriptors.clear();
    disposeLocaleRuntime(); vi.useRealTimers(); vi.restoreAllMocks();
  });

  it('uses the result owner window, copies exact JSON once and confirms only after resolution without moving focus', async () => {
    const frame = document.createElement('iframe'); document.body.append(frame);
    const ownerDocument = frame.contentDocument!;
    expect(ownerDocument.defaultView).not.toBe(window);
    expect(ownerDocument.defaultView!.navigator).not.toBe(window.navigator);
    const hostWrite = vi.fn(async () => undefined);
    let resolve: () => void = () => undefined;
    const ownerWrite = vi.fn(() => new Promise<void>(done => { resolve = done; }));
    clipboardOn(window.navigator, hostWrite);
    clipboardOn(ownerDocument.defaultView!.navigator, ownerWrite);
    const { container, copy, run, result } = await completedPanel(ownerDocument);
    const source = container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')!;
    source.focus(); source.setSelectionRange(2, 7);
    copy.click(); copy.dispatchEvent(new Event('click'));
    const status = container.querySelector<HTMLElement>('[data-testid="suite-runner-copy-status"]');
    expect(status).not.toBeNull();
    expect(status!.getAttribute('role')).toBe('status');
    expect(status!.getAttribute('aria-live')).toBe('polite');
    expect(status!.getAttribute('aria-atomic')).toBe('true');
    expect(copy.disabled).toBe(true); expect(copy.getAttribute('aria-busy')).toBe('true');
    expect(status!.textContent).toBe('Copying result JSON...');
    expect(ownerWrite).toHaveBeenCalledExactlyOnceWith(buildSuiteRunnerResultExport(result).content);
    expect(hostWrite).not.toHaveBeenCalled(); expect(run).toHaveBeenCalledOnce();
    resolve(); await flush();
    expect(status!.textContent).toBe('Result JSON copied.');
    expect(copy.disabled).toBe(false); expect(copy.hasAttribute('aria-busy')).toBe(false);
    expect(ownerDocument.activeElement).toBe(source);
    expect(source.selectionStart).toBe(2); expect(source.selectionEnd).toBe(7);
    expect(run).toHaveBeenCalledOnce();
  });

  it.each(['denied', 'unavailable'] as const)('reports %s honestly without a fallback or a Runner operation', async outcome => {
    clipboardOn(window.navigator, outcome === 'denied' ? vi.fn(async () => { throw new DOMException('private browser detail', 'NotAllowedError'); }) : undefined);
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    const { container, copy, run } = await completedPanel();
    const textareaCount = container.querySelectorAll('textarea').length;
    copy.click(); await flush();
    const status = container.querySelector('[data-testid="suite-runner-copy-status"]')!;
    expect(status.textContent).toBe(outcome === 'denied'
      ? 'Result JSON could not be copied. Try again.'
      : 'Clipboard is unavailable in this document.');
    expect(status.textContent).not.toContain('private browser detail');
    expect(status.textContent).not.toContain('Result JSON copied.');
    expect(copy.disabled).toBe(false); expect(copy.hasAttribute('aria-busy')).toBe(false);
    expect(execCommand).not.toHaveBeenCalled();
    expect(container.querySelectorAll('textarea')).toHaveLength(textareaCount);
    expect(run).toHaveBeenCalledOnce();
    Reflect.deleteProperty(document, 'execCommand');
  });

  it('bounds the wait at 5000 ms and never converts a late browser resolution into success', async () => {
    let resolve: () => void = () => undefined;
    const write = vi.fn(() => new Promise<void>(done => { resolve = done; }));
    clipboardOn(window.navigator, write);
    const { container, copy, run } = await completedPanel();
    vi.useFakeTimers();
    copy.click(); await flush();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(4999);
    expect(copy.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    const status = container.querySelector('[data-testid="suite-runner-copy-status"]')!;
    expect(status.textContent).toBe('Clipboard confirmation timed out. The browser may still finish copying.');
    expect(copy.disabled).toBe(false); expect(vi.getTimerCount()).toBe(0);
    resolve(); await flush();
    expect(status.textContent).toBe('Clipboard confirmation timed out. The browser may still finish copying.');
    expect(run).toHaveBeenCalledOnce();
  });

  it.each(['hide-return', 'dispose', 'route', 'replace-result', 'replace-panel'] as const)(
    'suppresses both late resolution and rejection after %s', async invalidation => {
      let resolve: () => void = () => undefined;
      let reject: (error: Error) => void = () => undefined;
      clipboardOn(window.navigator, vi.fn(() => new Promise<void>((done, fail) => { resolve = done; reject = fail; })));
      const { container, copy, run, scope } = await completedPanel();
      copy.click(); await flush();
      const status = container.querySelector('[data-testid="suite-runner-copy-status"]')!;
      expect(status).not.toBeNull();
      if (invalidation === 'hide-return') {
        container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-add-tab"]')!.click();
        container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-tab"]')!.click();
      } else if (invalidation === 'dispose') await scope.dispose();
      else if (invalidation === 'route') window.history.replaceState(null, '', '/app/crm/support/case.nl?id=43');
      else if (invalidation === 'replace-panel') container.replaceChildren();
      else {
        container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
        await flush();
      }
      const retainedStatus = status.textContent;
      const visibleText = container.textContent;
      if (invalidation === 'route' || invalidation === 'replace-panel') reject(new Error('late rejection'));
      else resolve();
      await flush();
      expect(status.textContent).toBe(retainedStatus);
      expect(container.textContent).toBe(visibleText);
      expect(container.textContent).not.toContain('Result JSON copied.');
      expect(run).toHaveBeenCalledTimes(invalidation === 'replace-result' ? 2 : 1);
    },
  );

  it('releases its bounded wait on scope disposal and tab hide without claiming browser cancellation', async () => {
    clipboardOn(window.navigator, vi.fn(() => new Promise<void>(() => undefined)));
    const { container, copy, scope } = await completedPanel();
    vi.useFakeTimers(); copy.click(); await flush();
    expect(vi.getTimerCount()).toBe(1);
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-add-tab"]')!.click();
    await flush(); expect(vi.getTimerCount()).toBe(0);
    expect(copy.disabled).toBe(true); expect(copy.hasAttribute('aria-busy')).toBe(false);
    expect(container.textContent).not.toContain('cancelled');
    await scope.dispose(); expect(vi.getTimerCount()).toBe(0);
  });
});

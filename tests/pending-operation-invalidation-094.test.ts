// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('wxt/browser', () => ({ browser: { storage: { local: {} } } }));
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { FeatureContext } from '../src/core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../src/core/storage/write-power-mode';
import { cleanupSummaryMassSetterToolbar, entry, runAuditedSummaryApply } from '../src/modules/saved-search-summary-mass-setter/module.entry';

const PAGE = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42';
// Explicit row-SELECT compatibility path with the real Results ownership
// structure; this does not simulate the unsupported shared rfsummary INPUT.
const ROWS = '<form id="returnfields_form"><div id="returnfields_splits"><table><tbody>' + [1, 2].map(index =>
  `<tr id="returnfields_row_${index}"><td><select name="returnfields_summarytype_${index}"><option value="">None</option><option value="SUM">Sum</option></select></td></tr>`,
).join('') + '</tbody></table></div></form>';

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

describe('0.4.94 real Saved Search toolbar pending-operation invalidation', () => {
  let state: Record<string, unknown>;
  let holdRead: (() => Promise<void>) | undefined;
  let uninstall: () => void;
  let scope: LifecycleScope;
  let context: FeatureContext;
  let content: Document;
  let reads: number;

  beforeEach(() => {
    (window as any).happyDOM.setURL(PAGE);
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><span data-role-name="Administrator"></span><iframe id="classicIframe"></iframe></body>';
    content = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    content.body.innerHTML = ROWS;
    scope = new LifecycleScope();
    context = { scope, uiAdapter: resolveNetSuiteUiAdapter(document), url: PAGE };
    state = {};
    reads = 0;
    holdRead = undefined;
    // Exercise the real audit producer, validator, serialized executor and
    // transition contract. Only the browser storage I/O is replaced in memory.
    const executor = new AuditStorageMutationExecutor({
      async get() {
        reads += 1;
        await holdRead?.();
        return structuredClone(state);
      },
      async set(values) { Object.assign(state, structuredClone(values)); },
    });
    uninstall = installLocalAuditStorageMutationExecutor(mutation => executor.execute(mutation));
    entry.onEnable?.(context);
  });

  afterEach(async () => {
    await scope.dispose();
    entry.onDisable?.(context);
    cleanupSummaryMassSetterToolbar(content);
    uninstall();
    document.body.replaceChildren();
  });

  function clickApply() {
    content.querySelector<HTMLSelectElement>('[data-testid="summary-mass-select"]')!.value = 'SUM';
    content.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!.click();
  }

  function invalidate(kind: string) {
    if (kind === 'disable') void scope.dispose();
    if (kind === 'route') (window as any).happyDOM.setURL(PAGE.replace('id=42', 'id=43'));
    if (kind === 'content-root' || kind === 'host-root') {
      const target = kind === 'content-root' ? content : document;
      const replacement = target.documentElement.cloneNode(true);
      target.documentElement.remove(); target.appendChild(replacement);
    }
    if (kind === 'iframe') document.querySelector('#classicIframe')!.replaceWith(document.createElement('iframe'));
    if (kind === 'host-role') document.querySelector('[data-role-name]')!.setAttribute('data-role-name', 'Viewer');
    if (kind === 'host-role-unknown') document.querySelector('[data-role-name]')!.remove();
    if (kind === 'row') {
      const last = content.querySelectorAll<HTMLSelectElement>('select[name*="summarytype"]')[1];
      last.replaceWith(last.cloneNode(true));
    }
  }

  it.each(['disable', 'route', 'content-root', 'host-root', 'iframe', 'host-role', 'host-role-unknown'])('blocks actual mounted controls when %s changes during audit intent storage', async kind => {
    const gate = deferred();
    holdRead = () => gate.promise;
    const fields = Array.from(content.querySelectorAll<HTMLSelectElement>('select[name*="summarytype"]'));
    const events = vi.fn(); fields.forEach(field => field.addEventListener('change', events));
    const toolbar = content.querySelector<HTMLElement>('[data-testid="summary-mass-toolbar"]')!;
    clickApply();
    await vi.waitFor(() => expect(reads).toBe(1));
    invalidate(kind);
    holdRead = undefined; gate.release();
    await vi.waitFor(() => expect((state[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as any[])?.[0]?.status).toBe('blocked'));
    expect(fields.map(field => field.value)).toEqual(['', '']);
    expect(events).not.toHaveBeenCalled();
    expect(toolbar.querySelector('[data-testid="summary-mass-status"]')?.textContent ?? '').not.toContain('Applied to');
  });

  it.each(['input', 'change'])('stops further native dispatch after a %s handler invalidates the mounted owner', async event => {
    const fields = Array.from(content.querySelectorAll<HTMLSelectElement>('select[name*="summarytype"]'));
    const secondEvents = vi.fn();
    fields[1].addEventListener('input', secondEvents); fields[1].addEventListener('change', secondEvents);
    const firstChange = vi.fn(); fields[0].addEventListener('change', firstChange);
    fields[0].addEventListener(event, () => invalidate('disable'));
    clickApply();
    await vi.waitFor(() => expect((state[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as any[])?.[0]?.status).toBe('blocked'));
    expect(fields[0].value).toBe('SUM'); // A dispatched effect is retained, never rolled back.
    expect(fields[1].value).toBe('');
    expect(secondEvents).not.toHaveBeenCalled();
    if (event === 'input') expect(firstChange).not.toHaveBeenCalled();
    expect((state[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as any[])[0].resultPreview).toMatch(/already|stopped/i);
  });

  it.each(['route', 'host-role', 'row'])('stops the remaining rows when a native change handler invalidates %s', async kind => {
    const fields = Array.from(content.querySelectorAll<HTMLSelectElement>('select[name*="summarytype"]'));
    fields[0].addEventListener('change', () => invalidate(kind));
    const secondEvents = vi.fn(); fields[1].addEventListener('change', secondEvents);
    clickApply();
    await vi.waitFor(() => expect((state[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as any[])?.[0]?.status).toBe('blocked'));
    expect(fields[0].value).toBe('SUM');
    expect(fields[1].value).toBe('');
    expect(secondEvents).not.toHaveBeenCalled();
  });

  it.each(['resolve', 'reject'])('does not return current success if its completion wait becomes stale and then %ss', async outcome => {
    const gate = deferred();
    holdRead = async () => { if (reads === 2) { await gate.promise; if (outcome === 'reject') throw new Error('completion unavailable'); } };
    const pending = runAuditedSummaryApply('SUM', content, PAGE, {}, () => !scope.signal.aborted);
    await vi.waitFor(() => expect(reads).toBe(2));
    expect(content.querySelector<HTMLSelectElement>('select[name*="summarytype"]')!.value).toBe('SUM');
    void scope.dispose(); gate.release();
    expect(await pending).toMatchObject({ count: 2, ok: false, error: expect.stringMatching(/already|changed|stale|current/i) });
  });
});

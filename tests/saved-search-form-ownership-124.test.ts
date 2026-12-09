// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
const io = vi.hoisted(() => ({ run: vi.fn(), begin: vi.fn(), complete: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: io.run }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: io.begin, completeHighRiskAction: io.complete }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: vi.fn() } } } }));
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import { runAuditedSavedSearchDraft } from '../src/core/write/saved-search-draft';

// Real runtime grant, content service and production MAIN receiver; IO alone is
// mocked. This does not prove browser transport, native SDK or server Save.
const source = readFileSync('public/page-write-runner.js', 'utf8');
const url = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T';
let scope: LifecycleScope;
let beforeMain: (() => void) | undefined;
let marker: HTMLElement | undefined;
function execute(operation: Record<string, unknown>): Promise<any> {
  const envelope = { correlationId: 'nsp_write_form_ownership', expiresAt: Date.now() + 5000, operation, pageUrl: window.location.href, source: 'netsuite-powertoys-background' };
  return window.eval(`(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${source}\n}())`);
}
function fixture(multiple = false) {
  document.body.innerHTML = `<form id="searchform" name="searchform"><select id="rffield" name="rffield" ${multiple ? 'multiple' : ''}><option value="tranid" selected>Document number</option><option value="entity">Name</option><option value="memo">Memo</option></select><input id="title" value="original"></form><form id="otherform"></form>`;
  const select = document.getElementById('rffield') as HTMLSelectElement;
  return {
    select,
    form: select.form!,
    other: document.getElementById('otherform') as HTMLFormElement,
    input: {
      request: { action: multiple ? 'selectMany' as const : 'select' as const, dropdownName: 'rffield' as const, inputId: 'rffield', fieldValues: multiple ? ['entity', 'memo'] : ['entity'] },
      target: select, isCurrent: () => true,
    },
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
  scope = new LifecycleScope();
  registerSavedSearchDraftRuntime(document, url, scope);
  beforeMain = undefined;
  marker = undefined;
  io.begin.mockResolvedValue({ id: 'form-ownership-audit', status: 'intent-recorded' });
  io.complete.mockResolvedValue({});
  io.run.mockImplementation(async (operation) => {
    if (operation.kind === 'savedSearchDraftApply') {
      marker = document.getElementById(operation.cancelMarkerId) as HTMLElement;
      beforeMain?.();
    }
    return await execute(operation);
  });
});
afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('original native form ownership across the content-to-MAIN boundary', () => {
  it.each([false, true])('preserves native selection for multiple=%s and removes the original probe listener', async (multiple) => {
    const { input, select } = fixture(multiple);
    const inputEvent = vi.fn();
    const changeEvent = vi.fn();
    select.addEventListener('input', inputEvent);
    select.addEventListener('change', changeEvent);
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'applied', affectedCount: multiple ? 2 : 1 });
    expect(inputEvent).toHaveBeenCalledOnce();
    expect(changeEvent).toHaveBeenCalledOnce();
    expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
    expect(marker?.isConnected).toBe(false);
    // Reconnecting the old marker cannot resurrect its completed listener.
    document.body.append(marker!);
    const probe = new Event('nsp-saved-search-draft-current', { cancelable: true });
    expect(marker!.dispatchEvent(probe)).toBe(true);
    expect(probe.defaultPrevented).toBe(false);
  });

  it.each(['move', 'explicit', 'attribute-only', 'form-clone', 'markup-clone', 'remove', 'field-clone'] as const)('blocks %s in the actual dispatch gap before any event', async (change) => {
    const { input, select, form, other } = fixture();
    const inputEvent = vi.fn();
    const changeEvent = vi.fn();
    select.addEventListener('input', inputEvent);
    select.addEventListener('change', changeEvent);
    beforeMain = () => {
      if (change === 'move') other.append(select);
      if (change === 'explicit') select.setAttribute('form', other.id);
      if (change === 'attribute-only') select.setAttribute('form', form.id);
      if (change === 'remove') form.remove();
      if (change === 'field-clone') select.replaceWith(select.cloneNode(true));
      if (change === 'form-clone' || change === 'markup-clone') {
        const successor = form.cloneNode(change === 'markup-clone') as HTMLFormElement;
        if (change === 'form-clone') successor.append(...Array.from(form.childNodes));
        else {
          // Keep the exact field; only the form and marker are markup clones.
          successor.querySelector('select')!.replaceWith(select);
        }
        form.replaceWith(successor);
      }
    };
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(inputEvent).not.toHaveBeenCalled();
    expect(changeEvent).not.toHaveBeenCalled();
    expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
    expect(io.run).toHaveBeenCalledTimes(2);
  });
  it.each(['snapshot', 'intent'] as const)('checks form and its explicit association after every content %s wait', async (wait) => {
    const { input, select, form } = fixture();
    const mutate = () => { select.setAttribute('form', form.id); };
    if (wait === 'snapshot') io.run.mockImplementation(async (operation) => { const result = await execute(operation); mutate(); return result; });
    else io.begin.mockImplementation(async () => { mutate(); return { id: 'form-ownership-audit', status: 'intent-recorded' }; });
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(io.run).toHaveBeenCalledTimes(1);
    if (wait === 'snapshot') expect(io.begin).not.toHaveBeenCalled();
    else expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });

  it('does not convert a completed result into success when the content owner changes during response delivery', async () => {
    const { input, select, other } = fixture();
    io.run.mockImplementation(async (operation) => {
      const result = await execute(operation);
      if (operation.kind === 'savedSearchDraftApply') other.append(select);
      return result;
    });
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'delegated-unobservable' }));
    expect(io.run).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])('interrupts multiple=%s after a reentrant input callback moves the same control', async (multiple) => {
    const { input, select, other } = fixture(multiple);
    const changeEvent = vi.fn();
    select.addEventListener('change', changeEvent);
    select.addEventListener('input', () => {
      other.append(select);
      (document.getElementById('title') as HTMLInputElement).value = 'newer text';
    });
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(changeEvent).not.toHaveBeenCalled();
    expect((document.getElementById('title') as HTMLInputElement).value).toBe('newer text');
    expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'delegated-unobservable' }));
    expect(io.run).toHaveBeenCalledTimes(2);
  });

  it.each(['explicit', 'attribute-only', 'form-clone', 'remove', 'change-callback'] as const)('never announces success after %s changes a native callback owner', async (change) => {
    const { input, select, form, other } = fixture();
    const changeEvent = vi.fn();
    select.addEventListener('change', changeEvent);
    const mutate = () => {
      if (change === 'explicit') select.setAttribute('form', other.id);
      if (change === 'attribute-only') select.setAttribute('form', form.id);
      if (change === 'remove') form.remove();
      if (change === 'form-clone') {
        const successor = form.cloneNode(false) as HTMLFormElement;
        successor.append(...Array.from(form.childNodes));
        form.replaceWith(successor);
      }
      if (change === 'change-callback') other.append(select);
    };
    select.addEventListener(change === 'change-callback' ? 'change' : 'input', mutate);
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(changeEvent).toHaveBeenCalledTimes(change === 'change-callback' ? 1 : 0);
    expect(io.complete).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
  });

  it.each(['move', 'root', 'marker-clone'] as const)('rechecks identities after a synchronous %s probe callback', async (change) => {
    const { input, select, other } = fixture();
    const inputEvent = vi.fn();
    select.addEventListener('input', inputEvent);
    beforeMain = () => {
      marker!.addEventListener('nsp-saved-search-draft-current', () => {
        if (change === 'move') other.append(select);
        if (change === 'root') document.documentElement.replaceWith(document.documentElement.cloneNode(true));
        if (change === 'marker-clone') marker!.replaceWith(marker!.cloneNode(true));
      }, { once: true });
    };
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(inputEvent).not.toHaveBeenCalled();
  });

  it('keeps an unrelated native form change inert', async () => {
    const { input, other } = fixture();
    beforeMain = () => { other.id = 'unrelated-renamed'; };
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'applied', affectedCount: 1 });
  });
  it.each([false, true])('keeps native multiple=%s dispatch exceptions unknown and never sends change', async (multiple) => {
    const { input, select } = fixture(multiple);
    const change = vi.fn();
    select.addEventListener('change', change);
    vi.spyOn(select, 'dispatchEvent').mockImplementationOnce(() => { throw new Error('synthetic native dispatch exception'); });
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'unknown', affectedCount: 0 });
    expect(change).not.toHaveBeenCalled();
    expect(io.run).toHaveBeenCalledTimes(2);
    expect(io.complete).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
  });

  it('removes the listener immediately on real runtime disposal and never retries', async () => {
    const { input } = fixture();
    beforeMain = () => {
      void scope.dispose();
      const probe = new Event('nsp-saved-search-draft-current', { cancelable: true });
      expect(marker!.dispatchEvent(probe)).toBe(true);
      expect(probe.defaultPrevented).toBe(false);
    };
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(io.run).toHaveBeenCalledTimes(2);
    expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });
});

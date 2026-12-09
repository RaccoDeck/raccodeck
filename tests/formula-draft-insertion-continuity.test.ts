// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAuditedFormulaDraftInsertion } from '../src/core/write/formula-draft-insertion';

const URL = 'https://sample.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&reload=T';
function fixture() {
  document.body.innerHTML = '<form id="returnfields_form"><table id="returnfields_splits"><tbody><tr><td><input id="rfformula" name="rfformula"></td><td></td></tr></tbody></table></form>';
  const target = document.querySelector<HTMLInputElement>('#rfformula')!;
  target.value = 'NVL({quantity'; target.setSelectionRange(target.value.length, target.value.length);
  return target;
}
function request(target: HTMLInputElement) {
  return { actionId: 'formula-autocomplete.insert', featureId: 'search-formula-autocomplete', pageUrl: URL, targetUrl: URL, target, text: '{quantityonhand}', getCurrentTargetUrl: () => document.location.href };
}
function audit(input: unknown) { return { ...(input as object), id: 'local-intent' } as any; }
function moveForm(target: HTMLInputElement) {
  const old = target.form!; const next = document.createElement('form'); next.id = old.id;
  old.replaceWith(next); next.append(old.querySelector('table')!);
}
beforeEach(() => { (window as any).happyDOM.setURL(URL); });
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

describe('Formula insertion lifetime and replacement range', () => {
  it('replaces the fragment only after intent without pre-audit selection changes', async () => {
    const target = fixture(); const originalCursor = target.selectionStart;
    let resolveIntent!: (value: any) => void;
    const begin = vi.fn((input) => new Promise<any>(resolve => { resolveIntent = () => resolve(audit(input)); }));
    const pending = runAuditedFormulaDraftInsertion({ ...request(target), replacementRange: { start: 4, end: target.value.length } }, { begin, complete: vi.fn(async () => undefined as any) });
    await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce());
    expect(target.selectionStart).toBe(originalCursor); expect(target.value).toBe('NVL({quantity');
    resolveIntent(undefined); const result = await pending;
    expect(result.ok).toBe(true); expect(target.value).toBe('NVL({quantityonhand}');
  });

  it('rejects an invalid replacement range before starting audit', async () => {
    const target = fixture(); const begin = vi.fn();
    const result = await runAuditedFormulaDraftInsertion({ ...request(target), replacementRange: { start: -1, end: 2 } }, { begin });
    expect(result.ok).toBe(false); expect(begin).not.toHaveBeenCalled(); expect(target.value).toBe('NVL({quantity');
  });

  it('rejects a revoked feature owner before audit', async () => {
    const target = fixture(); const begin = vi.fn();
    const result = await runAuditedFormulaDraftInsertion({ ...request(target), isCurrent: () => false }, { begin });
    expect(result.ok).toBe(false); expect(begin).not.toHaveBeenCalled();
  });

  it.each(['cached', 'wrong-form', 'duplicate'] as const)('rejects %s Results controls before audit', async kind => {
    const target = fixture(); const begin = vi.fn();
    if (kind === 'cached') target.form!.append(target);
    if (kind === 'wrong-form') target.form!.id = 'other';
    if (kind === 'duplicate') document.body.insertAdjacentHTML('beforeend', '<textarea id="formula">second</textarea>');
    const result = await runAuditedFormulaDraftInsertion(request(target), { begin });
    expect(result.ok).toBe(false); expect(begin).not.toHaveBeenCalled();
  });

  for (const change of ['form', 'cell', 'identity', 'body', 'url', 'selection', 'hidden', 'owner'] as const) {
    it(`blocks ${change} change while intent is pending`, async () => {
      const target = fixture(); let current = true; let resolveIntent!: (value: any) => void;
      const begin = vi.fn((input) => new Promise<any>(resolve => { resolveIntent = () => resolve(audit(input)); }));
      const complete = vi.fn(async () => undefined as any);
      const pending = runAuditedFormulaDraftInsertion({ ...request(target), isCurrent: () => current }, { begin, complete });
      await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce());
      if (change === 'form') moveForm(target);
      if (change === 'cell') target.closest('tr')!.cells[1].append(target);
      if (change === 'identity') target.name = 'formulatext';
      if (change === 'body') { const next = document.createElement('body'); next.append(target.form!); document.body.replaceWith(next); }
      if (change === 'url') (window as any).happyDOM.setURL(URL + '&changed=T');
      if (change === 'selection') target.setSelectionRange(0, 0);
      if (change === 'hidden') target.style.display = 'none';
      if (change === 'owner') current = false;
      resolveIntent(undefined); const result = await pending;
      expect(result.ok).toBe(false); expect(target.value).toBe('NVL({quantity');
      expect(complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
    });
  }

  it('stops change/focus after a native input listener moves the field', async () => {
    const target = fixture(); const change = vi.fn(); const focus = vi.spyOn(target, 'focus');
    target.addEventListener('input', () => moveForm(target)); target.addEventListener('change', change);
    const result = await runAuditedFormulaDraftInsertion(request(target), { begin: vi.fn(async input => audit(input)), complete: vi.fn(async () => undefined as any) });
    expect(result.ok).toBe(false); expect(result.partial).toBe(true);
    expect(change).not.toHaveBeenCalled(); expect(focus).not.toHaveBeenCalled();
  });

  it('does not adopt a retained value after its form changes during final audit', async () => {
    const target = fixture(); let release!: () => void;
    const complete = vi.fn(() => new Promise<any>(resolve => { release = () => resolve(undefined); }));
    const pending = runAuditedFormulaDraftInsertion(request(target), { begin: vi.fn(async input => audit(input)), complete });
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    moveForm(target); const changed = target.value; release(); const result = await pending;
    expect(result.ok).toBe(false); expect(result.inserted).toBe(false); expect(result.resultChanged).toBe(true); expect(target.value).toBe(changed);
  });

  it('preserves a newer native value during final audit', async () => {
    const target = fixture(); let release!: () => void;
    const complete = vi.fn(() => new Promise<any>(resolve => { release = () => resolve(undefined); }));
    const pending = runAuditedFormulaDraftInsertion(request(target), { begin: vi.fn(async input => audit(input)), complete });
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    target.value = 'newer draft'; release(); const result = await pending;
    expect(result.resultChanged).toBe(true); expect(result.ok).toBe(false); expect(target.value).toBe('newer draft');
  });

  it('uses the control owner realm and invalidates replacement of its frame', async () => {
    document.body.innerHTML = '<iframe id="native-frame"></iframe>';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const content = frame.contentDocument!;
    Object.defineProperty(content, 'location', { configurable: true, value: new globalThis.URL(URL) });
    content.body.innerHTML = '<textarea id="formulatext">native</textarea>';
    const target = content.querySelector<HTMLTextAreaElement>('textarea')!;
    const input = vi.fn(); const change = vi.fn();
    target.addEventListener('input', input); target.addEventListener('change', change);
    target.setSelectionRange(target.value.length, target.value.length);
    let release!: (value: any) => void;
    const begin = vi.fn(input => new Promise<any>(resolve => { release = () => resolve(audit(input)); }));
    const pending = runAuditedFormulaDraftInsertion({ ...request(target as any), getCurrentTargetUrl: () => content.location.href }, { begin, complete: vi.fn(async () => undefined as any) });
    await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce());
    frame.replaceWith(document.createElement('iframe'));
    // A discarded browsing context can clear its old textarea itself.
    const afterFrameReplacement = target.value;
    release(undefined); const result = await pending;
    expect(result.ok).toBe(false); expect(target.value).toBe(afterFrameReplacement);
    expect(input).not.toHaveBeenCalled(); expect(change).not.toHaveBeenCalled();
  });
});

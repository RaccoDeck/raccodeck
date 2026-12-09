// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isAuditableFormulaDraftTarget,
  runAuditedFormulaDraftInsertion,
} from '../src/core/write/formula-draft-insertion';

const PAGE_URL = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79&e=T';

function installTarget(value = 'NVL({amount}, 0)'): HTMLTextAreaElement {
  document.body.innerHTML = `
    <div class="uir-field-wrapper" data-field-name="formulatext">
      <label for="formulatext">Formula (Text)</label>
      <textarea id="formulatext" name="formulatext"></textarea>
    </div>
  `;
  const target = document.getElementById('formulatext') as HTMLTextAreaElement;
  target.value = value;
  target.setSelectionRange(value.length, value.length);
  return target;
}

function intent(input: Record<string, unknown>) {
  return {
    ...input,
    account: '3050000',
    environment: 'test-drive',
    id: 'formula-intent-1',
    profile: 'classic',
    resultPreview: 'Intent recorded.',
    role: 'Administrator',
    schemaVersion: 2,
    status: 'intent-recorded',
    targetLabel: input.target,
    timestamp: new Date().toISOString(),
  } as any;
}

function request(target: HTMLTextAreaElement, text = ' || {entity}') {
  return {
    actionId: 'formula-library.insert',
    featureId: 'formula-helper-documenter',
    getCurrentTargetUrl: () => PAGE_URL,
    pageUrl: PAGE_URL,
    target,
    targetUrl: PAGE_URL,
    text,
  };
}

describe('audited Formula draft insertion', () => {
  beforeEach(() => { (window as any).happyDOM.setURL(PAGE_URL); });
  afterEach(() => {
    document.documentElement.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('accepts only connected writable non-sensitive Formula text targets', () => {
    const target = installTarget();
    expect(isAuditableFormulaDraftTarget(target)).toBe(true);
    target.readOnly = true;
    expect(isAuditableFormulaDraftTarget(target)).toBe(false);
    target.readOnly = false;
    target.name = 'secret_formula_token';
    expect(isAuditableFormulaDraftTarget(target)).toBe(false);
    target.remove();
    expect(isAuditableFormulaDraftTarget(target)).toBe(false);
  });

  it('fails closed before mutation when the durable intent cannot be stored', async () => {
    const target = installTarget();
    const before = target.value;
    const begin = vi.fn(async () => { throw new Error('storage unavailable'); });
    const complete = vi.fn();

    const result = await runAuditedFormulaDraftInsertion(request(target), { begin, complete, role: 'Administrator' });

    expect(result).toEqual(expect.objectContaining({ auditPending: false, inserted: false, ok: false }));
    expect(result.error).toContain('audit intent');
    expect(target.value).toBe(before);
    expect(complete).not.toHaveBeenCalled();
  });

  it('revalidates route, value, selection, signal, and target after the intent is durable', async () => {
    const target = installTarget();
    let resolveIntent!: (value: any) => void;
    const begin = vi.fn((input) => new Promise<any>((resolve) => {
      resolveIntent = () => resolve(intent(input));
    }));
    const complete = vi.fn(async () => undefined as any);
    const pending = runAuditedFormulaDraftInsertion(request(target), { begin, complete, role: 'Administrator' });
    await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce());
    target.value = 'ROUND({amount})';
    resolveIntent(undefined);

    const result = await pending;

    expect(result).toEqual(expect.objectContaining({ inserted: false, ok: false }));
    expect(target.value).toBe('ROUND({amount})');
    expect(complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });

  it('inserts only after audit, emits native draft events, and stores hashes rather than formula text', async () => {
    const target = installTarget('CASE WHEN {amount} > 0 THEN 1 ELSE 0 END');
    const text = ' || NVL({entity}, 0)';
    target.setSelectionRange(4, 9);
    const input = vi.fn();
    const change = vi.fn();
    target.addEventListener('input', input);
    target.addEventListener('change', change);
    const begin = vi.fn(async (auditInput) => intent(auditInput));
    const complete = vi.fn(async () => undefined as any);

    const result = await runAuditedFormulaDraftInsertion(request(target, text), { begin, complete, role: 'Administrator' });

    expect(result).toEqual({ auditPending: false, inserted: true, ok: true });
    expect(target.value).toBe(`CASE${text} {amount} > 0 THEN 1 ELSE 0 END`);
    expect(target.selectionStart).toBe(4 + text.length);
    expect(input).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledOnce();
    expect(begin).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'formula-library.insert',
      featureId: 'formula-helper-documenter',
      operation: 'formulaDraftInsert',
      riskLevel: 'write',
      role: 'Administrator',
    }));
    expect(JSON.stringify(begin.mock.calls[0][0])).not.toContain('CASE WHEN');
    expect(JSON.stringify(begin.mock.calls[0][0])).not.toContain('NVL({entity}');
    expect(begin.mock.calls[0][0].safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
  });

  it('reports a pending terminal audit without retrying or hiding a successful insertion', async () => {
    const target = installTarget();
    const begin = vi.fn(async (auditInput) => intent(auditInput));
    const complete = vi.fn(async () => { throw new Error('finalization unavailable'); });

    const result = await runAuditedFormulaDraftInsertion(request(target), { begin, complete, role: 'Administrator' });

    expect(result).toEqual({ auditPending: true, inserted: true, ok: true });
    expect(target.value).toContain('{entity}');
    expect(complete).toHaveBeenCalledOnce();
  });

  it('blocks duplicate and aborted insertions while the first intent is pending', async () => {
    const target = installTarget();
    const controller = new AbortController();
    let resolveIntent!: (value: any) => void;
    const begin = vi.fn((auditInput) => new Promise<any>((resolve) => {
      resolveIntent = () => resolve(intent(auditInput));
    }));
    const complete = vi.fn(async () => undefined as any);
    const first = runAuditedFormulaDraftInsertion({ ...request(target), signal: controller.signal }, { begin, complete });
    await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce());

    const duplicate = await runAuditedFormulaDraftInsertion(request(target), { begin, complete });
    expect(duplicate.error).toContain('already in progress');
    controller.abort();
    resolveIntent(undefined);
    const result = await first;

    expect(result).toEqual(expect.objectContaining({ inserted: false, ok: false }));
    expect(complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });
});

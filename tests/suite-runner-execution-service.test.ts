// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSuiteRunnerOperation,
  executeAuditedSuiteRunnerOperation,
} from '../src/core/suite-runner/execution-service';

const NETSUITE_URL = 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';

describe('audited SuiteRunner execution service', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body><span id="spn_cRR_d1">Administrator</span></body>';
  });

  it('records intent, uses the typed one-shot transport, validates the result, and finalizes the audit', async () => {
    const events: string[] = [];
    const operation = buildSuiteRunnerOperation('suitescript2', 'return { answer: 42 };', NETSUITE_URL);
    const beginAudit = vi.fn(async (input) => {
      events.push('intent');
      return { ...input, id: 'intent-1', status: 'intent-recorded' } as any;
    });
    const runOperation = vi.fn(async () => {
      events.push('transport');
      return {
        ok: true as const,
        data: {
          codeHash: operation.codeHash,
          detectedApis: [],
          elapsedMs: 4,
          executionType: 'suitescript2' as const,
          kind: 'suiteRunner' as const,
          mutationDetected: false,
          resultPreview: '{"answer":42}',
          value: { answer: 42 },
        },
      };
    });
    const completeAudit = vi.fn(async () => {
      events.push('complete');
    });

    const outcome = await executeAuditedSuiteRunnerOperation({
      contextUrl: NETSUITE_URL,
      featureId: 'suitescript-repl-studio',
      operation,
      pageRoot: document,
      timeoutMs: 12_000,
    }, { beginAudit, completeAudit, runOperation });

    expect(outcome).toMatchObject({
      auditFinalized: true,
      intentRecorded: true,
      ok: true,
      reason: 'success',
      status: 'success',
    });
    expect(events).toEqual(['intent', 'transport', 'complete']);
    expect(beginAudit).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'suitescript2.execute',
      featureId: 'suitescript-repl-studio',
      operation: 'suitescript2Execute',
      riskLevel: 'debug',
      role: 'Administrator',
    }));
    expect(runOperation).toHaveBeenCalledWith(operation, 12_000);
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'intent-1' }),
      expect.objectContaining({ status: 'success' }),
    );
  });

  it('never launches the transport when durable intent recording fails', async () => {
    const operation = buildSuiteRunnerOperation('suitescript1', 'return nlapiGetContext().getRole();', NETSUITE_URL);
    const runOperation = vi.fn();

    const outcome = await executeAuditedSuiteRunnerOperation({
      contextUrl: NETSUITE_URL,
      featureId: 'suitescript-repl-studio',
      operation,
      pageRoot: document,
    }, {
      beginAudit: vi.fn(async () => { throw new Error('storage unavailable'); }),
      runOperation,
    });

    expect(runOperation).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      intentRecorded: false,
      ok: false,
      reason: 'audit-intent-unavailable',
      status: 'not-started',
    });
  });

  it('revalidates the active editor after the asynchronous intent write', async () => {
    const operation = buildSuiteRunnerOperation('suitescript2', 'return 1;', NETSUITE_URL);
    let current = true;
    const completeAudit = vi.fn(async () => undefined);
    const runOperation = vi.fn();
    const outcome = await executeAuditedSuiteRunnerOperation({
      contextUrl: NETSUITE_URL,
      featureId: 'suitescript-repl-studio',
      operation,
      pageRoot: document,
      validateBeforeExecution: () => current,
    }, {
      beginAudit: vi.fn(async (input) => {
        current = false;
        return { ...input, id: 'intent-stale', status: 'intent-recorded' } as any;
      }),
      completeAudit,
      runOperation,
    });

    expect(runOperation).not.toHaveBeenCalled();
    expect(outcome.reason).toBe('cancelled-before-execution');
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'intent-stale' }),
      expect.objectContaining({ status: 'cancelled' }),
    );
  });

  it('rejects an uncorrelated transport result and records an error outcome', async () => {
    const operation = buildSuiteRunnerOperation('suitescript2', 'return 1;', NETSUITE_URL);
    const completeAudit = vi.fn(async () => undefined);
    const outcome = await executeAuditedSuiteRunnerOperation({
      contextUrl: NETSUITE_URL,
      featureId: 'suitescript-repl-studio',
      operation,
      pageRoot: document,
    }, {
      beginAudit: vi.fn(async (input) => ({ ...input, id: 'intent-invalid', status: 'intent-recorded' } as any)),
      completeAudit,
      runOperation: vi.fn(async () => ({
        ok: true as const,
        data: {
          codeHash: 'tampered',
          detectedApis: [],
          elapsedMs: 2,
          executionType: 'suitescript2' as const,
          kind: 'suiteRunner' as const,
          mutationDetected: false,
          resultPreview: '1',
          value: 1,
        },
      })),
    });

    expect(outcome).toMatchObject({
      error: 'Unexpected SuiteRunner result.',
      ok: false,
      reason: 'invalid-result',
      status: 'error',
    });
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'intent-invalid' }),
      expect.objectContaining({ status: 'error' }),
    );
  });
});

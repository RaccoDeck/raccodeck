import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { completeBrowserSmokeRun, finalizeBrowserSmoke } from '../tools/browser-smoke-finalization.mjs';

const primaryFailure = new Error('navigation timed out');
const never = () => new Promise(() => {});

function createReport() {
  return { checks: [], result: 'failed' };
}

describe('browser smoke finalization', () => {
  it('executes the real runner composition after a never-settling diagnostic', async () => {
    const report = createReport();
    const exitCodes = [];
    let closed = false;
    let wrote = false;
    const outcome = await completeBrowserSmokeRun({
      report,
      primaryFailure,
      failureOccurred: true,
      harness: { evaluate: never, screenshot: async () => undefined, close: async () => { closed = true; } },
      writeReport: async () => { wrote = true; },
      timeoutMs: 5,
      logError: () => undefined,
      setExitCode: (code) => exitCodes.push(code),
    });

    expect(outcome.primaryFailure).toBe(primaryFailure);
    expect(exitCodes).toEqual([1]);
    expect(report.result).toBe('failed');
    expect(report.finalization.diagnosticEvaluate.status).toBe('timedout');
    expect(closed).toBe(true);
    expect(wrote).toBe(true);
  });

  it.each([undefined, null, 0, '', false])('preserves caught %j as a real failure', async (thrownValue) => {
    let primaryFailure;
    let failureOccurred = false;
    try {
      throw thrownValue;
    } catch (error) {
      primaryFailure = error;
      failureOccurred = true;
    }
    const report = { checks: [{ result: 'failed' }] };
    const exitCodes = [];
    let closed = false;
    let wrote = false;
    const outcome = await completeBrowserSmokeRun({
      report,
      primaryFailure,
      failureOccurred,
      harness: { evaluate: async () => undefined, screenshot: async () => undefined, close: async () => { closed = true; } },
      writeReport: async () => { wrote = true; },
      timeoutMs: 5,
      logError: () => undefined,
      setExitCode: (code) => exitCodes.push(code),
    });

    expect(outcome.primaryFailure).toBe(thrownValue);
    expect(outcome.failureOccurred).toBe(true);
    expect(report.result).toBe('failed');
    expect(exitCodes).toEqual([1]);
    expect(closed).toBe(true);
    expect(wrote).toBe(true);
  });

  it('preserves the primary failure when a diagnostic never settles and still writes the receipt', async () => {
    const report = createReport();
    let wrote = false;
    const outcome = await finalizeBrowserSmoke({
      report,
      primaryFailure,
      failureOccurred: true,
      harness: { evaluate: never, screenshot: async () => undefined, close: async () => undefined },
      writeReport: async () => { wrote = true; },
      timeoutMs: 5,
    });

    expect(outcome.primaryFailure).toBe(primaryFailure);
    expect(report.finalization.diagnosticEvaluate.status).toBe('timedout');
    expect(report.cleanup.status).toBe('closed');
    expect(wrote).toBe(true);
  });

  it('contains late diagnostic rejections after the deadline', async () => {
    const report = createReport();
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      await finalizeBrowserSmoke({
        report,
        primaryFailure,
        failureOccurred: true,
        harness: {
          evaluate: () => new Promise((resolve, reject) => setTimeout(() => reject(new Error('late diagnostic rejection')), 15)),
          screenshot: async () => undefined,
          close: async () => undefined,
        },
        writeReport: async () => undefined,
        timeoutMs: 5,
      });
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(report.finalization.diagnosticEvaluate.status).toBe('timedout');
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('records diagnostic throws and screenshot timeouts without replacing the primary failure', async () => {
    const report = createReport();
    const outcome = await finalizeBrowserSmoke({
      report,
      primaryFailure,
      failureOccurred: true,
      harness: { evaluate: () => { throw new Error('diagnostic failed'); }, screenshot: never, close: async () => undefined },
      writeReport: async () => undefined,
      timeoutMs: 5,
    });

    expect(outcome.primaryFailure).toBe(primaryFailure);
    expect(report.finalization.diagnosticEvaluate).toMatchObject({ status: 'failed', message: 'diagnostic failed' });
    expect(report.finalization.screenshot.status).toBe('timedout');
  });

  it.each([
    ['closed', async () => undefined],
    ['failed', async () => { throw new Error('close failed'); }],
    ['timedout', never],
  ])('reports cleanup as %s without claiming closure', async (status, close) => {
    const report = createReport();
    await finalizeBrowserSmoke({ report, harness: { close }, writeReport: async () => undefined, timeoutMs: 5 });
    expect(report.cleanup.status).toBe(status);
  });

  it('reports a write failure and fails an otherwise successful run when close fails', async () => {
    const report = { checks: [], result: 'passed' };
    const outcome = await finalizeBrowserSmoke({
      report,
      harness: { close: async () => { throw new Error('close failed'); } },
      writeReport: async () => { throw new Error('receipt failed'); },
      timeoutMs: 5,
    });

    expect(report.result).toBe('failed');
    expect(outcome.primaryFailure).toBeUndefined();
    expect(outcome.finalizationFailure.message).toContain('close failed');
    expect(report.finalization.reportWrite).toMatchObject({ status: 'failed', message: 'receipt failed' });
  });

  it('keeps a clean successful path successful', async () => {
    const report = { checks: [], result: 'passed' };
    const exitCodes = [];
    const outcome = await completeBrowserSmokeRun({
      report,
      harness: { close: async () => undefined },
      writeReport: async () => undefined,
      timeoutMs: 5,
      logError: () => undefined,
      setExitCode: (code) => exitCodes.push(code),
    });

    expect(outcome.finalizationFailure).toBeUndefined();
    expect(report.result).toBe('passed');
    expect(report.cleanup.status).toBe('closed');
    expect(exitCodes).toEqual([]);
  });

  it('is wired into the real smoke runner final path, in addition to exercising the helper behavior', () => {
    const source = readFileSync(new URL('../tools/browser-smoke.mjs', import.meta.url), 'utf8');
    expect(source).toContain("import { completeBrowserSmokeRun } from './browser-smoke-finalization.mjs'");
    expect(source).toMatch(/finally\s*\{[\s\S]*await completeBrowserSmokeRun\(/);
    expect(source).toMatch(/catch \(error\) \{\s*primaryFailure = error;\s*failureOccurred = true;/);
    expect(source).not.toContain('await harness?.close()');
    expect(source).not.toContain('report.surfaceFailure = await harness.evaluate');
  });
});

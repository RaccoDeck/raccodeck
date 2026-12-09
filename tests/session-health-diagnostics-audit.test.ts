// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  begin: vi.fn(async (input: Record<string, unknown>) => ({
    ...input,
    id: 'audit-1',
    schemaVersion: 2,
    status: 'intent-recorded',
    timestamp: '2026-08-10T12:00:00.000Z',
  })),
  complete: vi.fn(async (entry: Record<string, unknown>, outcome: Record<string, unknown>) => ({
    ...entry,
    ...outcome,
  })),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    runtime: { id: 'test-extension-id' },
    storage: { local: { get: vi.fn(async () => ({})) } },
  },
}));

vi.mock('../src/core/storage/feature-toggles', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/core/storage/feature-toggles')>(),
  getFeatureToggles: vi.fn(async () => ({ 'session-browser-studio': true })),
}));

vi.mock('../src/core/storage/write-power-mode', () => ({
  authorizeHighRiskDelegation: vi.fn(),
  beginHighRiskAction: mocks.begin,
  completeHighRiskAction: mocks.complete,
  getHighRiskAuditLog: vi.fn(async () => []),
}));

import { runAuditedSessionHealthCheck } from '../src/modules/session-health-diagnostics/module.entry';

describe('session health diagnostics audit', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div data-ns-role="Administrator">Administrator</div>';
    vi.clearAllMocks();
  });

  it('records the explicit check with a typed operation and query-free audit URLs', async () => {
    const secret = 'do-not-store-this';
    const report = await runAuditedSessionHealthCheck(
      `https://td3050000.app.netsuite.com/app/center/card.nl?token=${secret}#mfa`,
      document,
    );

    expect(report.state).toBe('ready');
    expect(mocks.begin).toHaveBeenCalledTimes(1);
    const input = mocks.begin.mock.calls[0]?.[0];
    expect(input).toMatchObject({
      actionId: 'session-diagnostics.run',
      featureId: 'session-health-diagnostics',
      operation: 'sessionDiagnostics',
      pageUrl: 'https://td3050000.app.netsuite.com/app/center/card.nl',
      targetUrl: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    expect(JSON.stringify(input)).not.toContain(secret);
    expect(JSON.stringify(input)).not.toContain('token=');
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'audit-1' }),
      expect.objectContaining({ status: 'success' }),
    );
  });
});

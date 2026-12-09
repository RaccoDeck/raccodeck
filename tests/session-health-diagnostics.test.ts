// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  runtime: { id: 'test-extension-id', sendMessage: vi.fn() },
  storage: { local: { get: vi.fn(async () => ({})) } },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import type { FeaturePanelHelpers } from '../src/core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import type { HighRiskAuditRecord } from '../src/core/storage/write-power-mode';
import entry, {
  buildSessionHealthSnapshot,
  renderSessionHealthDiagnosticsPanel,
  sanitizeSessionDiagnosticUrl,
  type SessionHealthSnapshot,
} from '../src/modules/session-health-diagnostics/module.entry';
import { sessionHealthDiagnosticsManifest } from '../src/modules/session-health-diagnostics/module.manifest';

function audit(
  timestamp: string,
  status: HighRiskAuditRecord['status'],
  operation: HighRiskAuditRecord['operation'] = 'sessionAutomation',
): HighRiskAuditRecord {
  return {
    id: `${timestamp}:${status}`,
    operation,
    riskLevel: 'session',
    status,
    timestamp,
  };
}

function makeHelpers(): FeaturePanelHelpers {
  return {
    close: vi.fn(),
    openFeature: vi.fn(async () => undefined),
    setBusy: vi.fn(),
    setStatus: vi.fn(),
  };
}

describe('session health diagnostics', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  it('sanitizes diagnostic URLs without retaining credentials, ports, queries, or fragments', () => {
    expect(sessionHealthDiagnosticsManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(sessionHealthDiagnosticsManifest.requiredUiCapabilities).toEqual(['content-document', 'host-document']);
    expect(sanitizeSessionDiagnosticUrl('https://td3050000.app.netsuite.com/app/center/card.nl?c=secret#token'))
      .toBe('https://td3050000.app.netsuite.com/app/center/card.nl');
    expect(sanitizeSessionDiagnosticUrl('https://user:pass@td3050000.app.netsuite.com/app/center/card.nl'))
      .toBe('(unavailable)');
    expect(sanitizeSessionDiagnosticUrl('https://td3050000.app.netsuite.com:444/app/center/card.nl'))
      .toBe('(unavailable)');
  });

  it('reports a ready state from passive local signals', () => {
    const snapshot = buildSessionHealthSnapshot({
      auditLog: [audit('2026-08-10T11:50:00.000Z', 'success')],
      extensionRuntimeResponsive: true,
      now: new Date('2026-08-10T12:00:00.000Z'),
      root: document,
      storageResponsive: true,
      toggles: { 'session-browser-studio': true },
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl?whence=secret',
    });

    expect(snapshot.state).toBe('ready');
    expect(snapshot.accountId).toBe('TD3050000');
    expect(snapshot.currentUrl).not.toContain('secret');
    expect(snapshot.recentFailedSessionActions).toBe(0);
    expect(snapshot.staleSessionActions).toBe(0);
    expect(snapshot.sessionModules).toContainEqual({
      enabled: true,
      id: 'session-browser-studio',
      label: 'Session Browser Studio',
    });
  });

  it('explains visible sign-in, timeout, recent failure, and stale-audit remediation', () => {
    document.body.innerHTML = `
      <input type="password">
      <div id="timeoutpopup">Your session timed out</div>
    `;
    const snapshot = buildSessionHealthSnapshot({
      auditLog: [
        audit('2026-08-10T11:55:00.000Z', 'error'),
        audit('2026-08-10T11:00:00.000Z', 'intent-recorded'),
        audit('2026-08-10T11:55:00.000Z', 'error', 'settingsImport'),
      ],
      extensionRuntimeResponsive: true,
      now: new Date('2026-08-10T12:00:00.000Z'),
      root: document,
      storageResponsive: true,
      toggles: {},
      url: 'https://system.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl',
    });

    expect(snapshot.state).toBe('sign-in-required');
    expect(snapshot.recentFailedSessionActions).toBe(1);
    expect(snapshot.staleSessionActions).toBe(1);
    expect(snapshot.findings.map((finding) => finding.code)).toEqual([
      'login-visible',
      'timeout-visible',
      'recent-session-failures',
      'stale-session-actions',
    ]);
    expect(snapshot.remediations.join(' ')).toContain('never enters credentials');
    expect(JSON.stringify(snapshot)).not.toContain('redirect=');
  });

  it('does not inspect anything until the user explicitly starts the check and exposes local busy state', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = makeHelpers();
    let resolveCheck!: (snapshot: SessionHealthSnapshot) => void;
    const runCheck = vi.fn(() => new Promise<SessionHealthSnapshot>((resolve) => {
      resolveCheck = resolve;
    }));
    renderSessionHealthDiagnosticsPanel(
      container,
      { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
      helpers,
      { runCheck },
    );

    expect(runCheck).not.toHaveBeenCalled();
    expect(entry.onEnable).toBeUndefined();
    expect(entry.onPageLoad).toBeUndefined();
    const run = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Run health check');
    expect(run).toBeDefined();
    run?.click();
    expect(runCheck).toHaveBeenCalledTimes(1);
    expect(run?.disabled).toBe(true);
    expect(run?.getAttribute('aria-busy')).toBe('true');
    expect(run?.textContent).toBe('Checking...');

    resolveCheck(buildSessionHealthSnapshot({
      auditLog: [],
      extensionRuntimeResponsive: true,
      now: new Date('2026-08-10T12:00:00.000Z'),
      root: document,
      storageResponsive: true,
      toggles: {},
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    }));
    await Promise.resolve();
    await Promise.resolve();

    expect(container.querySelector('[data-session-health-state="ready"]')).not.toBeNull();
    expect(container.textContent).toContain('No warning detected');
    expect(container.textContent).toContain('does not keep sessions alive');
    expect(helpers.setBusy).toHaveBeenNthCalledWith(1, true);
    expect(helpers.setBusy).toHaveBeenLastCalledWith(false);
  });

  it('renders in its owning panel document and checks embedded Classic content on Next', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<input type="password">';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);
    const snapshot = buildSessionHealthSnapshot({
      auditLog: [],
      contextRoot: document,
      extensionRuntimeResponsive: true,
      now: new Date('2026-08-10T12:00:00.000Z'),
      root: contentDocument,
      storageResponsive: true,
      toggles: {},
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });
    const runCheck = vi.fn().mockResolvedValue(snapshot);
    const context = {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    };

    renderSessionHealthDiagnosticsPanel(container, context, makeHelpers(), { runCheck });
    const run = [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Run health check');
    run?.click();

    await vi.waitFor(() => expect(runCheck).toHaveBeenCalledOnce());
    expect(runCheck).toHaveBeenCalledWith(context.url, contentDocument, document);
    await vi.waitFor(() => expect(container.querySelector('[data-session-health-state]')).not.toBeNull());
    expect(snapshot.uiMode).toBe('next');
    expect(container.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(document.querySelector('[data-session-health-state]')).toBeNull();
  });
});

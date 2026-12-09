// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createAuditStorageMutationRequest } from '../src/core/messaging/audit-storage-mutations';

const storageState = vi.hoisted(() => ({
  featureSettings: {} as Record<string, Record<string, unknown>>,
  featureToggles: { 'session-browser-studio': true } as Record<string, boolean>,
  highRiskAuditLog: [] as unknown[],
  writePowerModeEnabled: true,
}));

const browserMock = vi.hoisted(() => ({
  runtime: {
    id: 'test-extension-id',
    sendMessage: vi.fn(),
  },
  storage: {
    local: {
      get: vi.fn(async (keys?: string | string[]) => {
        if (Array.isArray(keys)) {
          return Object.fromEntries(keys.map((key) => [key, (storageState as any)[key]]));
        }
        if (typeof keys === 'string') return { [keys]: (storageState as any)[keys] };
        return { ...storageState };
      }),
      set: vi.fn(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      }),
    },
  },
  tabs: {
    get: vi.fn(),
    query: vi.fn(),
    sendMessage: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  DASHBOARD_REFRESH_FRAME_SCOPE,
  DASHBOARD_REFRESH_MESSAGE,
  DASHBOARD_REFRESH_SCHEMA_VERSION,
  DASHBOARD_REFRESH_SOURCE,
} from '../src/core/messaging/dashboard-refresh';
import {
  SESSION_BROWSER_ACTION_RESPONSE,
  SESSION_BROWSER_ACTION_SCHEMA_VERSION,
  SESSION_BROWSER_ACTION_TIMEOUT_MS,
  SESSION_BROWSER_ACTION_SOURCE,
  SESSION_BROWSER_SOURCE_CHALLENGE_MESSAGE,
  SESSION_BROWSER_SOURCE_CHALLENGE_RESPONSE,
  SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION,
  isSessionBrowserActionRequest,
  type SessionBrowserActionRequest,
} from '../src/core/messaging/session-browser-actions';
import {
  exportRaccoDeckSettingsTransfer,
  importRaccoDeckSettingsTransfer,
  parseRaccoDeckSettingsTransfer,
  serializeSettingsTransferBundle,
  SETTINGS_TRANSFER_MAX_BYTES,
} from '../src/core/storage/settings-transfer';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/write-power-mode';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

import {
  buildSessionBrowserAuditEntry,
  getSessionBrowserHostname,
  runSessionBrowserBackgroundAction,
} from '../src/modules/session-browser-studio/background-actions';
import { buildSessionHighRiskAuditContext } from '../src/modules/session-browser-studio/audit-context';
import {
  buildSessionRecoveryAuditEntry,
  recoverLoginTabsForHost,
} from '../src/modules/session-redirect-recovery/module.entry';
import sessionBrowserEntry, {
  buildSessionStudioAuditEntry,
} from '../src/modules/session-browser-studio/module.entry';
import { sessionBrowserStudioManifest } from '../src/modules/session-browser-studio/module.manifest';

const auditStorageExecutor = new AuditStorageMutationExecutor(browserMock.storage.local);
installLocalAuditStorageMutationExecutor((mutation) => auditStorageExecutor.execute(mutation));
const featureStorageExecutor = new FeatureStorageMutationExecutor(browserMock.storage.local);
installLocalFeatureStorageMutationExecutor((mutation) => featureStorageExecutor.execute(mutation));

const HOSTNAME = 'td3050000.app.netsuite.com';
const PAGE_URL = `https://${HOSTNAME}/app/center/card.nl`;
const DOCUMENT_NONCE = `nsp_document_${'a'.repeat(64)}`;
const SENDER = {
  documentId: 'document-1',
  frameId: 0,
  id: 'test-extension-id',
  tab: { id: 42, url: PAGE_URL },
  url: PAGE_URL,
};

function makeRequest(
  kind: SessionBrowserActionRequest['kind'],
  overrides: Partial<SessionBrowserActionRequest> = {},
): SessionBrowserActionRequest {
  return {
    correlationId: `nsp_session_${kind.replace(/-/g, '_')}`,
    documentNonce: DOCUMENT_NONCE,
    hostname: HOSTNAME,
    kind,
    pageUrl: PAGE_URL,
    role: 'Example Company - Administrator',
    schemaVersion: SESSION_BROWSER_ACTION_SCHEMA_VERSION,
    source: SESSION_BROWSER_ACTION_SOURCE,
    type: 'nsp:session-browser-action',
    ...overrides,
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function getButton(container: HTMLElement, text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === text);
  if (!button) throw new Error(`Button not found: ${text}`);
  return button as HTMLButtonElement;
}

// Happy DOM only: simulate the browser-owned flag for handler/lifecycle unit tests.
// The real browser fixture separately verifies trusted and synthetic events.
function trustedClick(button: HTMLButtonElement): void {
  const event = new MouseEvent('click', { bubbles: true });
  Object.defineProperty(event, 'isTrusted', { value: true });
  button.dispatchEvent(event);
}

function livePanelContext(container: HTMLElement, url = PAGE_URL): { scope: LifecycleScope; url: string } {
  if (!container.isConnected) document.body.append(container);
  return { scope: new LifecycleScope(), url };
}

function installTabMessageMock(
  targetHandler?: (tabId: number, message: any) => Promise<unknown> | unknown,
  challengeHandler?: (tabId: number, message: any) => Promise<unknown> | unknown,
): void {
  browserMock.tabs.sendMessage.mockImplementation(async (tabId: number, message: any) => {
    if (message?.type === SESSION_BROWSER_SOURCE_CHALLENGE_MESSAGE) {
      if (challengeHandler) return challengeHandler(tabId, message);
      return {
        correlationId: message.correlationId,
        documentNonce: DOCUMENT_NONCE,
        ok: true,
        pageUrl: PAGE_URL,
        role: 'Example Company - Administrator',
        schemaVersion: SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION,
        source: SESSION_BROWSER_SOURCE_CHALLENGE_RESPONSE,
      };
    }
    if (targetHandler) return targetHandler(tabId, message);
    return {
      correlationId: message.correlationId,
      frameScope: DASHBOARD_REFRESH_FRAME_SCOPE,
      ok: true,
      refreshed: 1,
      schemaVersion: DASHBOARD_REFRESH_SCHEMA_VERSION,
      source: DASHBOARD_REFRESH_SOURCE,
    };
  });
}

describe('session browser studio', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.stubGlobal('location', {
      href: PAGE_URL,
      hostname: HOSTNAME,
      origin: `https://${HOSTNAME}`,
      search: '',
    });
    document.body.innerHTML = '<span id="spn_cRR_d1">Example Company - Administrator</span>';
    storageState.featureSettings = {};
    storageState.featureToggles = { 'session-browser-studio': true };
    storageState.highRiskAuditLog = [];
    storageState.writePowerModeEnabled = true;
    browserMock.runtime.sendMessage.mockReset();
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    browserMock.tabs.query.mockReset();
    browserMock.tabs.get.mockReset();
    browserMock.tabs.sendMessage.mockReset();
    browserMock.tabs.update.mockReset();
    browserMock.tabs.query.mockResolvedValue([]);
    browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      if (tabId === SENDER.tab.id) return { id: tabId, url: PAGE_URL };
      const latestQuery = browserMock.tabs.query.mock.results.at(-1)?.value as Promise<Array<{ id?: number; url?: string }>> | undefined;
      const tabs = latestQuery ? await latestQuery : [];
      const tab = tabs.find((candidate) => candidate.id === tabId);
      if (!tab) throw new Error(`Unknown tab ${tabId}`);
      return tab;
    });
    installTabMessageMock();
    browserMock.tabs.update.mockResolvedValue({});
  });

  it('accepts only the strict versioned request schema without operational confirmation fields', () => {
    expect(sessionBrowserStudioManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(sessionBrowserStudioManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
    ]);
    const request = makeRequest('refresh-dashboard-tabs');
    expect(isSessionBrowserActionRequest(request)).toBe(true);
    expect(isSessionBrowserActionRequest({ ...request, confirmationPhrase: 'SESSION REFRESH host' })).toBe(false);
    expect(isSessionBrowserActionRequest({ ...request, source: 'forged' })).toBe(false);
    expect(isSessionBrowserActionRequest({ ...request, pageUrl: 'https://example.com/' })).toBe(false);
    expect(isSessionBrowserActionRequest({ ...request, pageUrl: `https://user:secret@${HOSTNAME}/app/center/card.nl` })).toBe(false);
    expect(isSessionBrowserActionRequest({ ...request, pageUrl: `https://${HOSTNAME}:8443/app/center/card.nl` })).toBe(false);
    expect(isSessionBrowserActionRequest({ ...request, role: 'x'.repeat(121) })).toBe(false);
    expect(isSessionBrowserActionRequest({ ...request, role: 'Administrator\u0000forged' })).toBe(false);
    expect(getSessionBrowserHostname(PAGE_URL)).toBe(HOSTNAME);
    expect(getSessionBrowserHostname(`http://${HOSTNAME}/app/center/card.nl`)).toBeUndefined();
    expect(getSessionBrowserHostname(`https://${HOSTNAME}:443/app/center/card.nl`)).toBeUndefined();
  });

  it('builds bounded session audit context with account, role, profile, and the sanitized real page URL', () => {
    const auditContext = buildSessionHighRiskAuditContext(
      `${PAGE_URL}?id=104&ns-at=session-secret&token=credential-secret`,
      '  Example Company - Administrator\n',
    );
    expect(auditContext).toEqual({
      account: 'TD3050000',
      environment: 'test-drive',
      hostname: HOSTNAME,
      pageUrl: `${PAGE_URL}?id=104`,
      profile: 'production',
      role: 'Example Company - Administrator',
    });

    for (const input of [
      buildSessionBrowserAuditEntry('refresh-dashboard-tabs', auditContext, 'success', 'refreshed'),
      buildSessionStudioAuditEntry('settingsExport', 'success', auditContext, 'exported'),
    ]) {
      const entry = createHighRiskAuditEntryV2(input);
      expect(entry).toMatchObject({
        account: 'TD3050000',
        environment: 'test-drive',
        pageUrl: PAGE_URL,
        profile: 'production',
        role: 'Example Company - Administrator',
        schemaVersion: 2,
      });
      expect(entry.safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(JSON.stringify(entry)).not.toContain('session-secret');
      expect(JSON.stringify(entry)).not.toContain('credential-secret');
      expect(() => createAuditStorageMutationRequest({
        entry,
        type: 'audit.append-high-risk-v2',
      })).not.toThrow();
    }

    const importInput = buildSessionStudioAuditEntry(
      'settingsImport',
      'success',
      auditContext,
      'imported',
      undefined,
      {
        actionId: 'settings.import',
        backupState: 'not-created',
        marker: 'settings-import:v1',
        payload: '{"featureToggles":{"after":true}}',
        target: 'RaccoDeck feature settings',
      },
    );
    expect(importInput.safeguards.backup).toEqual({
      hash: 'not-applicable',
      state: 'not-created',
    });
    const failedImportInput = buildSessionStudioAuditEntry(
      'settingsImport',
      'error',
      auditContext,
      undefined,
      'Invalid setting for alice@example.com',
    );
    expect(failedImportInput.result).toMatch(/errorHash=sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(failedImportInput)).not.toContain('alice');
    const recoveryInput = buildSessionRecoveryAuditEntry(
      HOSTNAME,
      `${PAGE_URL}?email=alice%40example.com&sc=-29`,
      'error',
      'Customer alice@example.com failed',
      { sourcePageUrl: `${PAGE_URL}?email=alice%40example.com` },
    );
    expect(recoveryInput.pageUrl).toBe(PAGE_URL);
    expect(recoveryInput.targetUrl).toBe(PAGE_URL);
    expect(recoveryInput.target).toMatch(/^same-host-login-recovery:[a-f0-9]{32}$/);
    expect(recoveryInput.result).toMatch(/errorHash=sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(recoveryInput)).not.toContain('alice');

    expect(() => buildSessionBrowserAuditEntry(
      'refresh-dashboard-tabs',
      { ...auditContext, pageUrl: `https://user:secret@${HOSTNAME}/app/center/card.nl` },
      'error',
    )).toThrow(/standard-port NetSuite HTTPS authority/);
    expect(() => buildSessionBrowserAuditEntry(
      'refresh-dashboard-tabs',
      { ...auditContext, pageUrl: `https://${HOSTNAME}:443/app/center/card.nl` },
      'error',
    )).toThrow(/standard-port NetSuite HTTPS authority/);
  });
  it('runs a click-scoped cross-tab session action without a phrase or global privilege mode', async () => {
    storageState.writePowerModeEnabled = false;
    browserMock.tabs.query.mockResolvedValue([]);

    const result = await runSessionBrowserBackgroundAction(makeRequest('refresh-dashboard-tabs'), SENDER);

    expect(result.ok).toBe(true);
    expect(result.source).toBe(SESSION_BROWSER_ACTION_RESPONSE);
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        documentNonce: DOCUMENT_NONCE,
        type: SESSION_BROWSER_SOURCE_CHALLENGE_MESSAGE,
      }),
      { documentId: 'document-1' },
    );
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({
        account: 'TD3050000',
        environment: 'test-drive',
        operation: 'sessionAutomation',
        pageUrl: PAGE_URL,
        profile: 'production',
        riskLevel: 'session',
        role: 'Example Company - Administrator',
        status: 'success',
      }),
    ]);
    expect(storageState.highRiskAuditLog[0]).not.toHaveProperty('confirmationPhrase');
  });

  it('rejects forged senders and disabled feature toggles before cross-tab work', async () => {
    expect(SESSION_BROWSER_ACTION_SOURCE).toBe('netsuite-powertoys-session-studio');
    expect(isSessionBrowserActionRequest({
      ...makeRequest('refresh-dashboard-tabs'),
      source: 'raccodeck-session-studio',
    })).toBe(false);
    const forged = await runSessionBrowserBackgroundAction(
      makeRequest('refresh-dashboard-tabs'),
      { ...SENDER, id: 'other-extension' },
    );
    expect(forged).toMatchObject({ ok: false, error: 'Session action source extension did not match.' });
    expect(browserMock.tabs.query).not.toHaveBeenCalled();

    storageState.featureToggles = { 'session-browser-studio': false };
    const disabled = await runSessionBrowserBackgroundAction(makeRequest('refresh-dashboard-tabs'), SENDER);
    expect(disabled.ok).toBe(false);
    expect(disabled.error).toContain('Enable Session Browser Studio');
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
  });

  it('fails closed when sender URL credentials or feature storage prevent source verification', async () => {
    const credentialedSender = await runSessionBrowserBackgroundAction(
      makeRequest('refresh-dashboard-tabs'),
      { ...SENDER, url: `https://user:secret@${HOSTNAME}/app/center/card.nl` },
    );
    expect(credentialedSender).toMatchObject({
      error: 'Session actions are restricted to approved NetSuite HTTPS pages.',
      ok: false,
    });

    browserMock.storage.local.get.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(runSessionBrowserBackgroundAction(makeRequest('refresh-dashboard-tabs'), SENDER))
      .resolves.toMatchObject({
        error: expect.stringMatching(/^(Session Browser Studio enablement could not be verified\.|Enable Session Browser Studio explicitly before running session actions\.)$/),
        ok: false,
      });
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
  });

  it('rejects an explicit default port before recording an audit or starting an effect', async () => {
    const explicitPortUrl = `https://${HOSTNAME}:443/app/center/card.nl`;
    const result = await runSessionBrowserBackgroundAction(
      makeRequest('refresh-dashboard-tabs'),
      {
        ...SENDER,
        tab: { ...SENDER.tab, url: explicitPortUrl },
        url: explicitPortUrl,
      },
    );

    expect(result).toMatchObject({
      error: 'Session actions are restricted to approved NetSuite HTTPS pages.',
      ok: false,
    });
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
    expect(storageState.highRiskAuditLog).toEqual([]);
  });

  it('cancels when the same tab and URL now answer as a different document', async () => {
    let releaseIntent: () => void = () => undefined;
    browserMock.storage.local.set.mockImplementationOnce((value: Record<string, unknown>) => new Promise<void>((resolve) => {
      releaseIntent = () => {
        Object.assign(storageState, value);
        resolve();
      };
    }));
    let challengeCount = 0;
    installTabMessageMock(undefined, (_tabId, message) => ({
      correlationId: message.correlationId,
      documentNonce: challengeCount++ === 0 ? DOCUMENT_NONCE : `nsp_document_${'b'.repeat(64)}`,
      ok: true,
      pageUrl: PAGE_URL,
      role: 'Example Company - Administrator',
      schemaVersion: SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION,
      source: SESSION_BROWSER_SOURCE_CHALLENGE_RESPONSE,
    }));

    const pending = runSessionBrowserBackgroundAction(makeRequest('refresh-dashboard-tabs'), SENDER);
    await vi.waitFor(() => expect(browserMock.storage.local.set).toHaveBeenCalledOnce());
    releaseIntent();
    await expect(pending).resolves.toMatchObject({
      error: 'Session action source document challenge failed.',
      ok: false,
    });
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
    expect(storageState.highRiskAuditLog).toEqual([expect.objectContaining({ status: 'cancelled' })]);
  });

  it('revalidates the feature toggle immediately after intent storage', async () => {
    let releaseIntent: () => void = () => undefined;
    browserMock.storage.local.set.mockImplementationOnce((value: Record<string, unknown>) => new Promise<void>((resolve) => {
      releaseIntent = () => {
        Object.assign(storageState, value);
        resolve();
      };
    }));

    const pending = runSessionBrowserBackgroundAction(makeRequest('refresh-dashboard-tabs'), SENDER);
    await vi.waitFor(() => expect(browserMock.storage.local.set).toHaveBeenCalledOnce());
    storageState.featureToggles['session-browser-studio'] = false;
    releaseIntent();
    await expect(pending).resolves.toMatchObject({
      error: expect.stringContaining('Enable Session Browser Studio'),
      ok: false,
    });
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
    expect(storageState.highRiskAuditLog).toEqual([expect.objectContaining({ status: 'cancelled' })]);
  });

  it('refreshes dashboard tabs through a typed, audited background action', async () => {
    const firstUrl = `${PAGE_URL}?sc=-29`;
    const secondUrl = `${PAGE_URL}?sc=-30`;
    browserMock.tabs.query.mockResolvedValue([
      { id: 10, url: firstUrl },
      { id: 11, url: secondUrl },
      { id: undefined, url: PAGE_URL },
    ]);
    installTabMessageMock(async (tabId, message) => ({
        correlationId: message.correlationId,
        frameScope: DASHBOARD_REFRESH_FRAME_SCOPE,
        ok: true,
        refreshed: tabId === 10 ? 3 : 2,
        schemaVersion: DASHBOARD_REFRESH_SCHEMA_VERSION,
        source: DASHBOARD_REFRESH_SOURCE,
      }));

    const result = await runSessionBrowserBackgroundAction(makeRequest('refresh-dashboard-tabs'), SENDER);

    expect(result.ok).toBe(true);
    expect(result.resultPreview).toContain('refresh controls clicked: 5');
    expect(browserMock.tabs.query).toHaveBeenCalledWith({ url: `https://${HOSTNAME}/app/center/card.nl*` });
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(
      10,
      expect.objectContaining({
        expectedUrl: firstUrl,
        frameScope: DASHBOARD_REFRESH_FRAME_SCOPE,
        schemaVersion: DASHBOARD_REFRESH_SCHEMA_VERSION,
        source: DASHBOARD_REFRESH_SOURCE,
        type: DASHBOARD_REFRESH_MESSAGE,
      }),
      { frameId: 0 },
    );
    expect(storageState.highRiskAuditLog[0]).toMatchObject({
      operation: 'sessionAutomation',
      status: 'success',
      targetLabel: expect.stringMatching(/^refresh-dashboard-tabs:[a-f0-9]{32}$/),
    });
  });

  it('recovers same-host login redirects only after the explicit module action', async () => {
    browserMock.tabs.query.mockResolvedValue([
      {
        id: 20,
        url: `https://${HOSTNAME}/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl%3Fsc%3D-29`,
      },
      {
        id: 21,
        url: `https://${HOSTNAME}/app/center/card.nl`,
      },
    ]);

    const result = await runSessionBrowserBackgroundAction(makeRequest('recover-login-redirects'), SENDER);

    expect(result.ok).toBe(true);
    expect(result.resultPreview).toContain('recovered: 1');
    expect(browserMock.tabs.update).toHaveBeenCalledWith(20, {
      url: `https://${HOSTNAME}/app/center/card.nl?sc=-29`,
    });
    expect(storageState.highRiskAuditLog).toHaveLength(1);
    expect(storageState.highRiskAuditLog[0]).toMatchObject({
      featureId: 'session-browser-studio',
      status: 'delegated-unobservable',
    });
  });

  it('persists one correlated intent before redirect navigation and does not emit per-tab N+1 audits', async () => {
    const events: string[] = [];
    browserMock.storage.local.set.mockImplementation(async (value: Record<string, unknown>) => {
      const auditLog = value.highRiskAuditLog as Array<{ status?: string }> | undefined;
      if (auditLog?.[0]?.status) events.push(auditLog[0].status);
      Object.assign(storageState, value);
    });
    browserMock.tabs.query.mockResolvedValue([{
      id: 220,
      url: `https://${HOSTNAME}/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl%3Fsc%3D-220`,
    }]);
    browserMock.tabs.update.mockImplementationOnce(async () => {
      events.push('navigate');
      return {};
    });

    const result = await runSessionBrowserBackgroundAction(
      makeRequest('recover-login-redirects', { correlationId: 'nsp_session_order_220' }),
      SENDER,
    );

    expect(result.ok).toBe(true);
    expect(events).toEqual([
      'intent-recorded',
      'delegation-authorized',
      'navigate',
      'delegated-unobservable',
    ]);
    expect(storageState.highRiskAuditLog).toHaveLength(1);
    expect((storageState.highRiskAuditLog[0] as any).safeguards.payload.marker)
      .toMatch(/^session-action:recover-login-redirects:[a-f0-9]{16}$/);
  });

  it('records an error outcome when a dashboard refresh batch is only partially successful', async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 310, url: `${PAGE_URL}?sc=-310` },
      { id: 311, url: `${PAGE_URL}?sc=-311` },
    ]);
    installTabMessageMock(async (tabId, message) => {
      if (tabId === 311) throw new Error('tab disappeared');
      return {
        correlationId: message.correlationId,
        frameScope: DASHBOARD_REFRESH_FRAME_SCOPE,
        ok: true,
        refreshed: 1,
        schemaVersion: DASHBOARD_REFRESH_SCHEMA_VERSION,
        source: DASHBOARD_REFRESH_SOURCE,
      };
    });

    const result = await runSessionBrowserBackgroundAction(makeRequest('refresh-dashboard-tabs'), SENDER);

    expect(result.ok).toBe(true);
    expect(result.resultPreview).toContain('failed tabs: 1');
    expect(storageState.highRiskAuditLog).toHaveLength(1);
    expect(storageState.highRiskAuditLog[0]).toMatchObject({
      resultPreview: expect.stringContaining('outcome=partial'),
      status: 'error',
    });
  });

  it('cancels a background action when the sender tab navigates during intent storage', async () => {
    let sourceUrl = PAGE_URL;
    browserMock.tabs.get.mockImplementation(async (tabId: number) => ({ id: tabId, url: sourceUrl }));
    let releaseIntent: () => void = () => undefined;
    browserMock.storage.local.set.mockImplementationOnce((value: Record<string, unknown>) => new Promise<void>((resolve) => {
      releaseIntent = () => {
        Object.assign(storageState, value);
        resolve();
      };
    }));

    const pending = runSessionBrowserBackgroundAction(makeRequest('refresh-dashboard-tabs'), SENDER);
    await vi.waitFor(() => expect(browserMock.storage.local.set).toHaveBeenCalledOnce());
    sourceUrl = `https://${HOSTNAME}/app/common/search/savedsearchlist.nl`;
    releaseIntent();
    const result = await pending;

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('navigated') });
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
    expect(browserMock.tabs.sendMessage.mock.calls.filter(([, message]) => message?.type === DASHBOARD_REFRESH_MESSAGE)).toHaveLength(0);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ status: 'cancelled' }),
    ]);
  });

  it('rechecks a login tab after beforeEffect and does not redirect a tab that changed meanwhile', async () => {
    const loginUrl = `https://${HOSTNAME}/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl%3Fsc%3D-404`;
    let liveTargetUrl = loginUrl;
    browserMock.tabs.query.mockResolvedValue([{ id: 404, url: loginUrl }]);
    browserMock.tabs.get.mockImplementation(async (tabId: number) => ({ id: tabId, url: liveTargetUrl }));

    const recovery = await recoverLoginTabsForHost(HOSTNAME, {
      beforeEffect: async () => { liveTargetUrl = `${PAGE_URL}?sc=-changed`; },
      bypassEnabled: true,
      sourcePageUrl: PAGE_URL,
    });

    expect(recovery).toMatchObject({ recovered: 0, scanned: 1, skipped: 1 });
    expect(browserMock.tabs.get).toHaveBeenCalledTimes(2);
    expect(browserMock.tabs.update).not.toHaveBeenCalled();
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ status: 'cancelled' }),
    ]);
  });

  it('does not delegate an aggregate login recovery when authorization storage fails', async () => {
    let storageWriteCount = 0;
    browserMock.storage.local.set.mockImplementation(async (value: Record<string, unknown>) => {
      storageWriteCount += 1;
      if (storageWriteCount === 2) throw new Error('authorization unavailable');
      Object.assign(storageState, value);
    });
    browserMock.tabs.query.mockResolvedValue([{
      id: 510,
      url: `https://${HOSTNAME}/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl%3Fsc%3D-510`,
    }]);

    const result = await runSessionBrowserBackgroundAction(
      makeRequest('recover-login-redirects', { correlationId: 'nsp_session_auth_failure_510' }),
      SENDER,
    );

    expect(result).toMatchObject({
      error: 'authorization unavailable',
      ok: false,
    });
    expect(browserMock.tabs.update).not.toHaveBeenCalled();
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ status: 'error' }),
    ]);
  });

  it('cancels after authorization when a dashboard target changes before the final revalidation', async () => {
    const targetUrl = `${PAGE_URL}?sc=-610`;
    let targetReadCount = 0;
    browserMock.tabs.query.mockResolvedValue([{ id: 610, url: targetUrl }]);
    browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      if (tabId === SENDER.tab.id) return { id: tabId, url: PAGE_URL };
      if (tabId === 610) {
        targetReadCount += 1;
        return {
          id: tabId,
          url: targetReadCount === 1 ? targetUrl : `${PAGE_URL}?sc=-changed`,
        };
      }
      throw new Error(`Unknown tab ${tabId}`);
    });

    const result = await runSessionBrowserBackgroundAction(
      makeRequest('refresh-dashboard-tabs', { correlationId: 'nsp_session_stale_target_610' }),
      SENDER,
    );

    expect(result).toMatchObject({
      error: 'Dashboard refresh target changed after delegation authorization.',
      ok: false,
    });
    expect(browserMock.tabs.sendMessage.mock.calls.filter(([, message]) =>
      message?.type === DASHBOARD_REFRESH_MESSAGE)).toHaveLength(0);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ status: 'cancelled' }),
    ]);
  });

  it('records an explicit partial error when a later dashboard tab changes after an earlier effect', async () => {
    const statuses: string[] = [];
    const firstUrl = `${PAGE_URL}?sc=-710`;
    const secondUrl = `${PAGE_URL}?sc=-711`;
    browserMock.storage.local.set.mockImplementation(async (value: Record<string, unknown>) => {
      const auditLog = value.highRiskAuditLog as Array<{ status?: string }> | undefined;
      if (auditLog?.[0]?.status) statuses.push(auditLog[0].status);
      Object.assign(storageState, value);
    });
    browserMock.tabs.query.mockResolvedValue([
      { id: 710, url: firstUrl },
      { id: 711, url: secondUrl },
    ]);
    browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      if (tabId === SENDER.tab.id) return { id: tabId, url: PAGE_URL };
      if (tabId === 710) return { id: tabId, url: firstUrl };
      if (tabId === 711) return { id: tabId, url: `${PAGE_URL}?sc=-changed` };
      throw new Error(`Unknown tab ${tabId}`);
    });
    installTabMessageMock(async (_tabId, message) => ({
      correlationId: message.correlationId,
      frameScope: DASHBOARD_REFRESH_FRAME_SCOPE,
      ok: true,
      refreshed: 1,
      schemaVersion: DASHBOARD_REFRESH_SCHEMA_VERSION,
      source: DASHBOARD_REFRESH_SOURCE,
    }));

    const result = await runSessionBrowserBackgroundAction(
      makeRequest('refresh-dashboard-tabs', { correlationId: 'nsp_session_partial_dashboard_710' }),
      SENDER,
    );

    expect(result).toMatchObject({
      error: expect.stringContaining('partially executed before context changed'),
      ok: false,
    });
    expect(browserMock.tabs.sendMessage.mock.calls.filter(([, message]) =>
      message?.type === DASHBOARD_REFRESH_MESSAGE)).toHaveLength(1);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({
        resultPreview: expect.stringContaining('outcome=partial; effectsStarted=1; effectsSucceeded=1'),
        status: 'error',
      }),
    ]);
    expect(statuses).toEqual([
      'intent-recorded',
      'delegation-authorized',
      'error',
    ]);
  });

  it('records an explicit partial error when a later login tab is stale on its first re-read', async () => {
    const statuses: string[] = [];
    const firstLoginUrl = `https://${HOSTNAME}/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl%3Fsc%3D-720`;
    const secondLoginUrl = `https://${HOSTNAME}/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl%3Fsc%3D-721`;
    browserMock.storage.local.set.mockImplementation(async (value: Record<string, unknown>) => {
      const auditLog = value.highRiskAuditLog as Array<{ status?: string }> | undefined;
      if (auditLog?.[0]?.status) statuses.push(auditLog[0].status);
      Object.assign(storageState, value);
    });
    browserMock.tabs.query.mockResolvedValue([
      { id: 720, url: firstLoginUrl },
      { id: 721, url: secondLoginUrl },
    ]);
    browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      if (tabId === SENDER.tab.id) return { id: tabId, url: PAGE_URL };
      if (tabId === 720) return { id: tabId, url: firstLoginUrl };
      if (tabId === 721) return { id: tabId, url: `${PAGE_URL}?sc=-changed` };
      throw new Error(`Unknown tab ${tabId}`);
    });

    const result = await runSessionBrowserBackgroundAction(
      makeRequest('recover-login-redirects', { correlationId: 'nsp_session_partial_login_720' }),
      SENDER,
    );

    expect(result).toMatchObject({
      error: expect.stringContaining('partially executed before context changed'),
      ok: false,
    });
    expect(browserMock.tabs.update).toHaveBeenCalledTimes(1);
    expect(browserMock.tabs.update).toHaveBeenCalledWith(720, {
      url: `${PAGE_URL}?sc=-720`,
    });
    expect(browserMock.tabs.get.mock.calls.filter(([tabId]) => tabId === 721)).toHaveLength(1);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({
        resultPreview: expect.stringContaining('outcome=partial; effectsStarted=1; effectsSucceeded=1'),
        status: 'error',
      }),
    ]);
    expect(statuses).toEqual([
      'intent-recorded',
      'delegation-authorized',
      'error',
    ]);
  });

  it('records exactly one terminal error when delegated navigation throws', async () => {
    const statuses: string[] = [];
    browserMock.storage.local.set.mockImplementation(async (value: Record<string, unknown>) => {
      const auditLog = value.highRiskAuditLog as Array<{ status?: string }> | undefined;
      if (auditLog?.[0]?.status) statuses.push(auditLog[0].status);
      Object.assign(storageState, value);
    });
    browserMock.tabs.query.mockResolvedValue([{
      id: 620,
      url: `https://${HOSTNAME}/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl%3Fsc%3D-620`,
    }]);
    browserMock.tabs.update.mockRejectedValueOnce(new Error('navigation rejected'));

    const result = await runSessionBrowserBackgroundAction(
      makeRequest('recover-login-redirects', { correlationId: 'nsp_session_navigation_error_620' }),
      SENDER,
    );

    expect(result).toMatchObject({ ok: true });
    expect(result.resultPreview).toContain('failed: 1');
    expect(statuses).toEqual([
      'intent-recorded',
      'delegation-authorized',
      'error',
    ]);
    expect(statuses.filter((status) => ['blocked', 'cancelled', 'delegated-unobservable', 'error', 'success'].includes(status)))
      .toHaveLength(1);
  });

  it('does not start a browser action when its durable intent cannot be stored', async () => {
    browserMock.storage.local.set.mockRejectedValueOnce(new Error('audit unavailable'));

    const result = await runSessionBrowserBackgroundAction(makeRequest('refresh-dashboard-tabs'), SENDER);

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining('audit intent could not be recorded'),
    });
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
    expect(browserMock.tabs.sendMessage.mock.calls.filter(([, message]) => message?.type === DASHBOARD_REFRESH_MESSAGE)).toHaveLength(0);
  });

  it('exports, parses, and imports extension settings without carrying Power Mode', async () => {
    storageState.featureToggles = { 'field-id-overlay': true, 'record-editor-power-mode': false };
    storageState.featureSettings = {
      'color-theme': { themeMode: 'dark', ignored: { nested: true } },
    };
    (storageState as any).recentNetSuitePages = [{ title: 'Customer', url: `https://${HOSTNAME}/app/common/entity/custjob.nl?id=1` }];
    (storageState as any).suiteQlScratchpadHistory = [{ query: 'select id from customer' }];
    (storageState as any).writeAuditLog = [{ fieldId: 'memo' }];
    (storageState as any).highRiskAuditLog = [{ id: 'audit' }];
    (storageState as any).recordValueTemplates = [{ id: 'template' }];

    const exported = await exportRaccoDeckSettingsTransfer(new Date('2026-05-23T00:00:00Z'));
    const text = serializeSettingsTransferBundle(exported.bundle);
    const parsed = parseRaccoDeckSettingsTransfer(text);

    expect(parsed.hash).toBe(exported.hash);
    expect(parsed.bundle).toMatchObject({
      featureSettings: { 'color-theme': { themeMode: 'dark' } },
      featureToggles: { 'field-id-overlay': true, 'record-editor-power-mode': false },
      product: 'raccodeck',
    });
    expect(text).not.toContain('recentNetSuitePages');
    expect(text).not.toContain('suiteQlScratchpadHistory');
    expect(text).not.toContain('writeAuditLog');
    expect(text).not.toContain('highRiskAuditLog');
    expect(text).not.toContain('recordValueTemplates');
    expect(text).not.toContain('writePowerModeEnabled');

    storageState.featureToggles = {};
    storageState.featureSettings = {};
    storageState.writePowerModeEnabled = false;
    await importRaccoDeckSettingsTransfer(parsed.bundle);

    expect(storageState.featureToggles['field-id-overlay']).toBe(true);
    expect(storageState.featureSettings['color-theme'].themeMode).toBe('dark');
    expect(storageState.writePowerModeEnabled).toBe(false);
  });

  it('imports a historical settings backup without changing its canonical checksum or granting high-risk activation', async () => {
    // Property order and indentation match a pre-rebrand schema-v1 export.
    const legacyText = JSON.stringify({
      exportedAt: '2026-05-23T00:00:00.000Z',
      featureSettings: { 'color-theme': { themeMode: 'dark' } },
      featureToggles: { 'field-id-overlay': true, 'record-editor-power-mode': false },
      product: 'netsuite-powertoys',
      schemaVersion: 1,
    }, null, 2);
    const parsed = parseRaccoDeckSettingsTransfer(legacyText);

    expect(serializeSettingsTransferBundle(parsed.bundle)).toBe(legacyText);
    expect(parsed.hash).toBe(createHash('sha256').update(legacyText).digest('hex').slice(0, 16));
    expect(parseRaccoDeckSettingsTransfer(JSON.stringify(JSON.parse(legacyText))).hash).toBe(parsed.hash);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    storageState.featureToggles = {};
    storageState.featureSettings = {};
    await importRaccoDeckSettingsTransfer(parsed.bundle);

    expect(storageState.featureToggles['field-id-overlay']).toBe(true);
    expect(storageState.featureToggles['record-editor-power-mode']).not.toBe(true);
    expect(storageState.featureSettings['color-theme'].themeMode).toBe('dark');
    expect((await exportRaccoDeckSettingsTransfer()).bundle.product).toBe('raccodeck');

    const privileged = parseRaccoDeckSettingsTransfer(JSON.stringify({
      ...parsed.bundle,
      featureToggles: { 'record-editor-power-mode': true },
    }));
    browserMock.storage.local.set.mockClear();
    await expect(importRaccoDeckSettingsTransfer(privileged.bundle)).rejects.toMatchObject({
      code: 'ACTIVATION_CONSENT_REQUIRED',
    });
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(storageState.featureToggles['record-editor-power-mode']).not.toBe(true);
  });

  it.each(['raccodeck', 'netsuite-powertoys'])('rejects invalid %s settings bundles before storage import', (product) => {
    const invalidToggles = JSON.stringify({
      exportedAt: '2026-05-23T00:00:00.000Z',
      featureSettings: {},
      featureToggles: { 'field-id-overlay': 'yes' },
      product,
      schemaVersion: 1,
    });
    const invalidSettings = JSON.stringify({
      exportedAt: '2026-05-23T00:00:00.000Z',
      featureSettings: { 'color-theme': { nested: { value: true } } },
      featureToggles: {},
      product,
      schemaVersion: 1,
    });

    expect(() => parseRaccoDeckSettingsTransfer(invalidToggles)).toThrow('featureToggles.field-id-overlay must be a boolean');
    expect(() => parseRaccoDeckSettingsTransfer(invalidSettings)).toThrow(
      'featureSettings.color-theme.nested must be a string, number, or boolean',
    );
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(() => parseRaccoDeckSettingsTransfer('x'.repeat(SETTINGS_TRANSFER_MAX_BYTES + 1))).toThrow('Settings import exceeds');
  });

  it.each(['other-tool', 'RaccoDeck', 'raccodeck-other', '', null])('rejects an unsupported settings product %s without touching storage', (product) => {
    const payload = JSON.stringify({
      exportedAt: '2026-05-23T00:00:00.000Z',
      featureSettings: {},
      featureToggles: {},
      product,
      schemaVersion: 1,
    });
    expect(() => parseRaccoDeckSettingsTransfer(payload)).toThrow('Settings import product must be');
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it.each(['raccodeck', 'netsuite-powertoys'])('rejects an unsupported schema for %s settings without touching storage', (product) => {
    expect(() => parseRaccoDeckSettingsTransfer(JSON.stringify({
      exportedAt: '2026-05-23T00:00:00.000Z',
      featureSettings: {},
      featureToggles: {},
      product,
      schemaVersion: 2,
    }))).toThrow('Settings import schemaVersion must be 1.');
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('renders schema validation, copy, and file fallback controls for settings transfer', async () => {
    const container = document.createElement('div');

    await sessionBrowserEntry.renderPanel?.(container, livePanelContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(container.textContent).toContain('schema v1');
    expect(container.textContent).toContain('feature toggles and feature settings');
    expect(container.textContent).toContain('Histories, audit logs, and recent pages are not included.');
    expect(container.textContent).toContain('Copy export JSON');
    expect(container.textContent).toContain('Validate settings JSON');
    expect(container.textContent).toContain('Load settings file');
    expect(container.querySelector('input[type="file"]')?.getAttribute('accept')).toBe('.json,application/json,text/json');
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(fileInput, 'files', {
      configurable: true,
      value: [new File(['x'.repeat(SETTINGS_TRANSFER_MAX_BYTES + 1)], 'settings.json', { type: 'application/json' })],
    });
    fileInput.dispatchEvent(new Event('change'));
    await flush();
    await flush();
    expect(container.textContent).toContain(`Settings file exceeds ${SETTINGS_TRANSFER_MAX_BYTES} bytes.`);
  });

  it('rejects page-generated clicks before reading settings, auditing or messaging', async () => {
    const container = document.createElement('div');
    await sessionBrowserEntry.renderPanel?.(container, livePanelContext(container), {
      close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn(),
    });
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    for (const text of ['Refresh dashboard tabs', 'Recover login redirects', 'Export settings', 'Apply meeting mode']) {
      getButton(container, text).click();
      getButton(container, text).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
    await flush();
    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
    expect(browserMock.storage.local.get).not.toHaveBeenCalled();
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(container.querySelector('textarea')?.value).toBe('');
  });

  it('runs after simulated trusted clicks and exposes no operational confirmation input', async () => {
    const container = document.createElement('div');
    browserMock.runtime.sendMessage.mockImplementation(async (message: SessionBrowserActionRequest) => ({
      correlationId: message.correlationId,
      ok: true,
      resultPreview: 'Dashboard tabs contacted: 1; refresh controls clicked: 1; failed tabs: 0.',
      source: SESSION_BROWSER_ACTION_RESPONSE,
    }));

    await sessionBrowserEntry.renderPanel?.(container, livePanelContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(container.querySelector('input[type="text"]')).toBeNull();
    expect(container.textContent).not.toContain('Type SESSION');
    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
    trustedClick(getButton(container, 'Refresh dashboard tabs'));
    await flush();
    await flush();

    const request = browserMock.runtime.sendMessage.mock.calls[0]?.[0];
    expect(request).toMatchObject({
      hostname: HOSTNAME,
      documentNonce: expect.stringMatching(/^nsp_document_[a-f0-9]{64}$/),
      kind: 'refresh-dashboard-tabs',
      pageUrl: PAGE_URL,
      role: 'Example Company - Administrator',
      schemaVersion: SESSION_BROWSER_ACTION_SCHEMA_VERSION,
      source: SESSION_BROWSER_ACTION_SOURCE,
    });
    expect(request).not.toHaveProperty('confirmationPhrase');
    expect(isSessionBrowserActionRequest(request)).toBe(true);

    trustedClick(getButton(container, 'Export settings'));
    await flush();
    await flush();

    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({
        account: 'TD3050000',
        operation: 'settingsExport',
        pageUrl: PAGE_URL,
        profile: 'production',
        role: 'Example Company - Administrator',
        status: 'success',
      }),
    ]);
    expect((storageState.highRiskAuditLog[0] as any).safeguards).toMatchObject({
      backup: { hash: 'not-applicable', state: 'not-applicable' },
      dryRun: false,
      payload: { hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/) },
    });
    expect(storageState.highRiskAuditLog[0]).not.toHaveProperty('confirmationPhrase');
  });

  it('cancels meeting mode when the visible NetSuite role changes while its intent is being recorded', async () => {
    const container = document.createElement('div');
    let releaseIntent: (() => void) | undefined;
    browserMock.storage.local.set.mockImplementationOnce(async (value: Record<string, unknown>) => {
      await new Promise<void>((resolve) => {
        releaseIntent = resolve;
      });
      Object.assign(storageState, value);
    });

    document.documentElement.removeAttribute('data-nsp-focus-demo-mode');
    document.documentElement.removeAttribute('data-nsp-ui-noise-reduced');
    document.documentElement.removeAttribute('data-nsp-focus-mode-active');
    await sessionBrowserEntry.renderPanel?.(container, livePanelContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    trustedClick(getButton(container, 'Apply meeting mode'));
    await flush();
    await flush();
    expect(releaseIntent).toBeTypeOf('function');
    document.querySelector('#spn_cRR_d1')!.textContent = 'Example Company - Employee';
    releaseIntent?.();
    await flush();
    await flush();

    expect(document.documentElement.hasAttribute('data-nsp-focus-demo-mode')).toBe(false);
    expect(document.documentElement.hasAttribute('data-nsp-ui-noise-reduced')).toBe(false);
    expect(document.documentElement.hasAttribute('data-nsp-focus-mode-active')).toBe(false);
    expect(container.textContent).toContain('Session UI changed before meeting mode could be applied.');
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({
        operation: 'sessionAutomation',
        role: 'Example Company - Administrator',
        status: 'cancelled',
      }),
    ]);
  });

  it('rejects a background response with the wrong correlation id', async () => {
    const container = document.createElement('div');
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    browserMock.runtime.sendMessage.mockResolvedValue({
      correlationId: 'nsp_session_wrong_correlation',
      ok: true,
      resultPreview: 'forged result',
      source: SESSION_BROWSER_ACTION_RESPONSE,
    });

    await sessionBrowserEntry.renderPanel?.(container, livePanelContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    trustedClick(getButton(container, 'Refresh dashboard tabs'));
    await flush();
    await flush();

    expect(container.textContent).toContain('Session action returned an invalid response.');
    expect(clearTimeoutSpy).toHaveBeenCalled();
    clearTimeoutSpy.mockRestore();
  });

  it('rejects a malformed or extended background response envelope', async () => {
    const container = document.createElement('div');
    browserMock.runtime.sendMessage.mockImplementation(async (message: SessionBrowserActionRequest) => ({
      correlationId: message.correlationId,
      extra: 'not allowed',
      ok: true,
      resultPreview: { forged: true },
      source: SESSION_BROWSER_ACTION_RESPONSE,
    }));

    await sessionBrowserEntry.renderPanel?.(container, livePanelContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    trustedClick(getButton(container, 'Refresh dashboard tabs'));
    await flush();
    await flush();

    expect(container.textContent).toContain('Session action returned an invalid response.');
  });

  it('times out a stalled background action and releases its timer', async () => {
    vi.useFakeTimers();
    try {
      const container = document.createElement('div');
      browserMock.runtime.sendMessage.mockReturnValue(new Promise(() => undefined));

      await sessionBrowserEntry.renderPanel?.(container, livePanelContext(container), {
        close: vi.fn(),
        openFeature: vi.fn(),
        setBusy: vi.fn(),
        setStatus: vi.fn(),
      });

      trustedClick(getButton(container, 'Refresh dashboard tabs'));
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(SESSION_BROWSER_ACTION_TIMEOUT_MS);
      await Promise.resolve();

      expect(container.textContent).toContain('Session action timed out.');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders the studio locked when the explicit session module toggle is off', async () => {
    storageState.featureToggles = { 'session-browser-studio': false };
    const container = document.createElement('div');

    await sessionBrowserEntry.renderPanel?.(container, livePanelContext(container), {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(container.textContent).toContain('Session Browser Studio unavailable');
    expect(container.textContent).toContain('Module toggle: off');
  });

  it('separates Next host routing, embedded content actions, and panel rendering', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <header id="ns_header"></header>
      <span id="spn_cRR_d1">Example Company - Administrator</span>
      <div data-nsp-demo-sensitive>Customer Name</div>`;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);
    const scope = new LifecycleScope();
    const context = {
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: PAGE_URL,
    };

    await sessionBrowserEntry.renderPanel?.(container, context, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(container.querySelector('textarea')?.ownerDocument).toBe(panelDocument);
    expect(document.querySelector('textarea')).toBeNull();
    trustedClick(getButton(container, 'Apply meeting mode'));
    await flush(); await flush(); await flush();

    expect(contentDocument.documentElement.hasAttribute('data-nsp-focus-demo-mode')).toBe(true);
    expect(contentDocument.documentElement.hasAttribute('data-nsp-ui-noise-reduced')).toBe(true);
    expect(contentDocument.documentElement.hasAttribute('data-nsp-focus-mode-active')).toBe(true);
    expect(document.documentElement.hasAttribute('data-nsp-focus-demo-mode')).toBe(false);
    expect(panelDocument.documentElement.hasAttribute('data-nsp-focus-demo-mode')).toBe(false);

    trustedClick(getButton(container, 'Restore local UI'));
    await flush(); await flush(); await flush();
    expect(contentDocument.documentElement.hasAttribute('data-nsp-focus-demo-mode')).toBe(false);
    await scope.dispose();
  });
});

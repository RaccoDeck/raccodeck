import { browser } from 'wxt/browser';
import { runDashboardRefreshInTarget } from '../../core/messaging/dashboard-refresh';
import type { SessionBrowserActionKind, SessionBrowserActionRequest, SessionBrowserActionResponse } from '../../core/messaging/session-browser-actions';
import {
  SESSION_BROWSER_ACTION_RESPONSE,
  SESSION_BROWSER_ACTION_SOURCE,
  SESSION_BROWSER_SOURCE_CHALLENGE_MESSAGE,
  SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION,
  isSessionBrowserSourceChallengeResponse,
  isSessionBrowserActionRequest,
} from '../../core/messaging/session-browser-actions';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { sha256Hex } from '../../core/security/hash';
import { getFeatureToggles } from '../../core/storage/feature-toggles';
import {
  authorizeHighRiskDelegation,
  beginHighRiskAction,
  completeHighRiskAction,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
  type HighRiskAuditStatusV2,
} from '../../core/storage/write-power-mode';
import {
  recoverLoginTabsForHost,
  SessionRecoveryContextChangedError,
} from '../session-redirect-recovery/module.entry';
import {
  buildSessionHighRiskAuditContext,
  type SessionHighRiskAuditContext,
} from './audit-context';

const FEATURE_ID = 'session-browser-studio';

export interface SessionBrowserMessageSender {
  documentId?: string;
  frameId?: number;
  id?: string;
  tab?: {
    id?: number;
    url?: string;
  };
  url?: string;
}

interface SessionActionSourceSnapshot {
  documentId?: string;
  documentNonce: string;
  extensionId: string;
  frameId: number;
  hostname: string;
  pageUrl: string;
  role?: string;
  tabId: number;
}

class SessionActionSourceChangedError extends Error {
  constructor(
    message: string,
    readonly effectsStarted = 0,
    readonly effectsSucceeded = 0,
  ) {
    super(message);
    this.name = 'SessionActionSourceChangedError';
  }
}

class SessionActionTargetChangedError extends Error {
  constructor(
    message: string,
    readonly effectsStarted = 0,
    readonly effectsSucceeded = 0,
  ) {
    super(message);
    this.name = 'SessionActionTargetChangedError';
  }
}

function hasExplicitSessionUrlPort(urlLike: string): boolean {
  const authority = /^(?:https:)?\/\/([^/?#]+)/i.exec(urlLike.trim())?.[1];
  if (!authority) return false;
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  return host.startsWith('[') ? /\]:\d+$/.test(host) : /:\d+$/.test(host);
}

function hasUnsafeSessionUrlAuthority(urlLike: string, parsed: URL): boolean {
  return Boolean(parsed.username || parsed.password || parsed.port) || hasExplicitSessionUrlPort(urlLike);
}

export function getSessionBrowserHostname(urlLike: string | undefined | null): string | undefined {
  if (!urlLike) return undefined;
  try {
    const parsed = new URL(urlLike);
    return parsed.protocol === 'https:' &&
      !hasUnsafeSessionUrlAuthority(urlLike, parsed) &&
      isNetSuiteHostname(parsed.hostname)
      ? parsed.hostname.toLowerCase()
      : undefined;
  } catch {
    return undefined;
  }
}

export function buildSessionBrowserAuditEntry(
  kind: SessionBrowserActionKind,
  context: SessionHighRiskAuditContext,
  status: HighRiskAuditStatusV2,
  resultPreview?: string,
  error?: string,
  correlationId = '',
): CreateHighRiskAuditEntryV2Input {
  const parsedPageUrl = new URL(context.pageUrl);
  if (
    parsedPageUrl.protocol !== 'https:' ||
    hasUnsafeSessionUrlAuthority(context.pageUrl, parsedPageUrl) ||
    !isNetSuiteHostname(parsedPageUrl.hostname) ||
    parsedPageUrl.hostname.toLowerCase() !== context.hostname.trim().toLowerCase()
  ) {
    throw new Error('Session browser audit URLs require a standard-port NetSuite HTTPS authority.');
  }
  parsedPageUrl.search = '';
  parsedPageUrl.hash = '';
  const auditPageUrl = parsedPageUrl.toString();
  const targetUrl = new URL(
    kind === 'refresh-dashboard-tabs'
      ? '/app/center/card.nl'
      : '/app/login/secure/enterpriselogin.nl',
    context.pageUrl,
  ).href;
  const payload = JSON.stringify({ correlationId, hostname: context.hostname, kind });
  const correlationMarker = sha256Hex(correlationId || `${kind}:${context.pageUrl}`).slice(0, 16);
  return {
    actionId: kind,
    featureId: FEATURE_ID,
    operation: 'sessionAutomation',
    pageUrl: auditPageUrl,
    result: error
      ? `${kind} failed; errorHash=sha256:${sha256Hex(error)}`
      : resultPreview
        ? `${kind} ${status}; summaryHash=sha256:${sha256Hex(resultPreview)}`
        : `${kind} ${status}`,
    riskLevel: 'session',
    role: context.role,
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-applicable' },
      dryRun: false,
      payload: {
        hash: `sha256:${sha256Hex(payload)}`,
        marker: `session-action:${kind}:${correlationMarker}`,
      },
    },
    status,
    target: `${kind}:${sha256Hex(context.hostname).slice(0, 32)}`,
    targetUrl,
  };
}

async function beginSessionAudit(
  kind: SessionBrowserActionKind,
  context: SessionHighRiskAuditContext,
  correlationId: string,
): Promise<HighRiskAuditEntryV2> {
  const entry = buildSessionBrowserAuditEntry(
    kind,
    context,
    'intent-recorded',
    'Intent recorded; session action outcome pending.',
    undefined,
    correlationId,
  );
  const { result, status: _status, ...input } = entry;
  return beginHighRiskAction({ ...input, result });
}

async function completeSessionAudit(
  intent: HighRiskAuditEntryV2,
  status: HighRiskAuditFinalStatusV2,
  resultPreview?: string,
  error?: string,
  outcome: 'complete' | 'delegated' | 'failed' | 'no-op' | 'partial' = 'complete',
): Promise<void> {
  await completeHighRiskAction(intent, {
    result: error
      ? `${intent.actionId} failed; outcome=${outcome}${
        outcome === 'partial' && resultPreview ? `; ${resultPreview}` : ''
      }; errorHash=sha256:${sha256Hex(error)}`
      : resultPreview
        ? `${intent.actionId} ${status}; outcome=${outcome}; summaryHash=sha256:${sha256Hex(resultPreview)}`
        : `${intent.actionId} ${status}; outcome=${outcome}`,
    status,
  });
}

function failure(correlationId: string, error: string): SessionBrowserActionResponse {
  return { correlationId, error, ok: false, source: SESSION_BROWSER_ACTION_RESPONSE };
}

function getCorrelationId(request: unknown): string {
  if (request && typeof request === 'object' && typeof (request as { correlationId?: unknown }).correlationId === 'string') {
    return (request as { correlationId: string }).correlationId;
  }
  return 'nsp_session_invalid';
}

function validateSender(request: SessionBrowserActionRequest, sender: SessionBrowserMessageSender): string | undefined {
  if (!browser.runtime.id || sender.id !== browser.runtime.id) {
    return 'Session action source extension did not match.';
  }
  if (!Number.isInteger(sender.tab?.id) || Number(sender.frameId ?? 0) !== 0) {
    return 'Session actions require a top-level NetSuite tab.';
  }
  if (sender.documentId !== undefined && (
    typeof sender.documentId !== 'string' ||
    !sender.documentId.trim() ||
    sender.documentId.length > 256
  )) return 'Session action source document identifier is invalid.';

  let senderUrl: URL;
  let pageUrl: URL;
  const senderUrlLike = sender.url ?? sender.tab?.url ?? '';
  try {
    senderUrl = new URL(senderUrlLike);
    pageUrl = new URL(request.pageUrl);
  } catch {
    return 'Session action page URL is invalid.';
  }
  if (
    senderUrl.protocol !== 'https:' ||
    pageUrl.protocol !== 'https:' ||
    hasUnsafeSessionUrlAuthority(senderUrlLike, senderUrl) ||
    hasUnsafeSessionUrlAuthority(request.pageUrl, pageUrl) ||
    !isNetSuiteHostname(senderUrl.hostname) ||
    !isNetSuiteHostname(pageUrl.hostname)
  ) {
    return 'Session actions are restricted to approved NetSuite HTTPS pages.';
  }
  if (
    senderUrl.href !== pageUrl.href ||
    pageUrl.hostname.toLowerCase() !== request.hostname.trim().toLowerCase()
  ) {
    return 'Session action target no longer matches the requesting NetSuite page.';
  }
  return undefined;
}

function captureSessionActionSource(
  request: SessionBrowserActionRequest,
  sender: SessionBrowserMessageSender,
): SessionActionSourceSnapshot {
  return {
    documentId: sender.documentId,
    documentNonce: request.documentNonce,
    extensionId: sender.id ?? '',
    frameId: Number(sender.frameId ?? 0),
    hostname: request.hostname.trim().toLowerCase(),
    pageUrl: request.pageUrl,
    role: request.role,
    tabId: Number(sender.tab?.id),
  };
}

async function revalidateSessionActionSource(
  snapshot: SessionActionSourceSnapshot,
  request: SessionBrowserActionRequest,
  sender: SessionBrowserMessageSender,
): Promise<string | undefined> {
  const staticError = validateSender(request, sender);
  if (staticError) return staticError;
  if (
    sender.id !== snapshot.extensionId ||
    Number(sender.frameId ?? 0) !== snapshot.frameId ||
    Number(sender.tab?.id) !== snapshot.tabId ||
    sender.documentId !== snapshot.documentId ||
    request.documentNonce !== snapshot.documentNonce ||
    request.hostname.trim().toLowerCase() !== snapshot.hostname ||
    request.pageUrl !== snapshot.pageUrl ||
    request.role !== snapshot.role
  ) return 'Session action source snapshot changed while authorization was pending.';
  try {
    const liveTab = await browser.tabs.get(snapshot.tabId);
    if (liveTab.url !== snapshot.pageUrl) {
      return 'Session action source tab navigated while authorization was pending.';
    }
    if (getSessionBrowserHostname(liveTab.url) !== snapshot.hostname) {
      return 'Session action source host changed.';
    }
  } catch {
    return 'Session action source tab is no longer available.';
  }
  const gateError = await ensureSessionFeatureEnabled();
  if (gateError) return gateError;
  try {
    const challenge = {
      correlationId: request.correlationId,
      documentNonce: snapshot.documentNonce,
      expectedPageUrl: snapshot.pageUrl,
      ...(snapshot.role ? { expectedRole: snapshot.role } : {}),
      schemaVersion: SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION,
      source: SESSION_BROWSER_ACTION_SOURCE,
      type: SESSION_BROWSER_SOURCE_CHALLENGE_MESSAGE,
    } as const;
    const response = await browser.tabs.sendMessage(
      snapshot.tabId,
      challenge,
      snapshot.documentId
        ? { documentId: snapshot.documentId }
        : { frameId: snapshot.frameId },
    );
    if (
      !isSessionBrowserSourceChallengeResponse(response) ||
      !response.ok ||
      response.correlationId !== request.correlationId ||
      response.documentNonce !== snapshot.documentNonce ||
      response.pageUrl !== snapshot.pageUrl ||
      response.role !== snapshot.role
    ) return 'Session action source document challenge failed.';
  } catch {
    return 'Session action source document is no longer available.';
  }
  return undefined;
}

async function ensureSessionFeatureEnabled(): Promise<string | undefined> {
  try {
    const toggles = await getFeatureToggles();
    if (toggles[FEATURE_ID] !== true) return 'Enable Session Browser Studio explicitly before running session actions.';
    return undefined;
  } catch {
    return 'Session Browser Studio enablement could not be verified.';
  }
}

interface DashboardRefreshResult {
  failed: number;
  refreshed: number;
  resultPreview: string;
  sent: number;
}

async function isDashboardTargetCurrent(
  tabId: number,
  expectedUrl: string,
  hostname: string,
): Promise<boolean> {
  try {
    const liveTab = await browser.tabs.get(tabId);
    if (liveTab.url !== expectedUrl) return false;
    const parsed = new URL(liveTab.url);
    return parsed.protocol === 'https:' &&
      !hasUnsafeSessionUrlAuthority(liveTab.url, parsed) &&
      parsed.hostname.toLowerCase() === hostname &&
      isNetSuiteHostname(parsed.hostname) &&
      parsed.pathname.toLowerCase() === '/app/center/card.nl' &&
      !hasExplicitSessionUrlPort(expectedUrl);
  } catch {
    return false;
  }
}

async function refreshDashboardTabs(
  hostname: string,
  authorizeBeforeFirstEffect: () => Promise<void>,
  beforeEffect?: () => Promise<void>,
): Promise<DashboardRefreshResult> {
  const tabs = await browser.tabs.query({ url: `https://${hostname}/app/center/card.nl*` });
  let sent = 0;
  let refreshed = 0;
  let failed = 0;
  let effectsStarted = 0;
  let effectsSucceeded = 0;

  for (const tab of tabs) {
    if (tab.id == null) continue;
    sent += 1;
    if (!tab.url) {
      failed += 1;
      continue;
    }

    if (!await isDashboardTargetCurrent(tab.id, tab.url, hostname)) {
      throw new SessionActionTargetChangedError(
        'Dashboard refresh target changed before delegation authorization.',
        effectsStarted,
        effectsSucceeded,
      );
    }
    await authorizeBeforeFirstEffect();
    try {
      await beforeEffect?.();
    } catch (error) {
      if (error instanceof SessionActionSourceChangedError) {
        throw new SessionActionSourceChangedError(
          error.message,
          effectsStarted,
          effectsSucceeded,
        );
      }
      throw error;
    }
    if (!await isDashboardTargetCurrent(tab.id, tab.url, hostname)) {
      throw new SessionActionTargetChangedError(
        'Dashboard refresh target changed after delegation authorization.',
        effectsStarted,
        effectsSucceeded,
      );
    }
    try {
      effectsStarted += 1;
      const response = await runDashboardRefreshInTarget({
        tabId: tab.id,
        url: tab.url,
      });
      if (response.ok) {
        effectsSucceeded += 1;
        refreshed += response.refreshed;
      } else {
        failed += 1;
      }
    } catch {
      failed += 1;
    }
  }

  return {
    failed,
    refreshed,
    resultPreview: `Dashboard tabs contacted: ${sent}; refresh controls clicked: ${refreshed}; failed tabs: ${failed}.`,
    sent,
  };
}

export async function runSessionBrowserBackgroundAction(
  message: unknown,
  sender: SessionBrowserMessageSender,
): Promise<SessionBrowserActionResponse> {
  const correlationId = getCorrelationId(message);
  if (!isSessionBrowserActionRequest(message)) return failure(correlationId, 'Invalid session browser action schema.');
  const request = message;

  const hostname = request.hostname.trim().toLowerCase();
  if (!isNetSuiteHostname(hostname)) {
    return failure(request.correlationId, 'Session actions only support NetSuite hosts.');
  }

  const senderError = validateSender(request, sender);
  if (senderError) {
    return failure(request.correlationId, senderError);
  }
  const sourceSnapshot = captureSessionActionSource(request, sender);
  const auditContext = buildSessionHighRiskAuditContext(request.pageUrl, request.role);

  const gateError = await ensureSessionFeatureEnabled();
  if (gateError) {
    try {
      const intent = await beginSessionAudit(request.kind, auditContext, request.correlationId);
      await completeSessionAudit(intent, 'blocked', undefined, gateError);
    } catch {
      // The gate result remains authoritative when local audit storage is unavailable.
    }
    return failure(request.correlationId, gateError);
  }

  const sourceErrorAfterGate = await revalidateSessionActionSource(sourceSnapshot, request, sender);
  if (sourceErrorAfterGate) return failure(request.correlationId, sourceErrorAfterGate);

  let intent: HighRiskAuditEntryV2;
  try {
    intent = await beginSessionAudit(request.kind, auditContext, request.correlationId);
  } catch {
    return failure(
      request.correlationId,
      'Session action was not started because its local audit intent could not be recorded.',
    );
  }

  const sourceErrorAfterIntent = await revalidateSessionActionSource(sourceSnapshot, request, sender);
  if (sourceErrorAfterIntent) {
    try {
      await completeSessionAudit(intent, 'cancelled', undefined, sourceErrorAfterIntent, 'failed');
    } catch {
      // The durable intent remains pending.
    }
    return failure(request.correlationId, sourceErrorAfterIntent);
  }

  const assertSourceBeforeEffect = async (): Promise<void> => {
    const sourceError = await revalidateSessionActionSource(sourceSnapshot, request, sender);
    if (sourceError) throw new SessionActionSourceChangedError(sourceError);
  };

  let currentAudit = intent;
  let delegationAuthorized = false;
  const authorizeBeforeFirstEffect = async (): Promise<void> => {
    if (delegationAuthorized) return;
    await assertSourceBeforeEffect();
    currentAudit = await authorizeHighRiskDelegation(currentAudit, {
      result: `${request.kind} delegation authorized; final source and target validation pending.`,
    });
    delegationAuthorized = true;
  };

  try {
    let finalStatus: HighRiskAuditStatusV2 = 'success';
    let finalPreview: string;
    let finalOutcome: 'complete' | 'delegated' | 'failed' | 'no-op' | 'partial' = 'complete';
    if (request.kind === 'refresh-dashboard-tabs') {
      const refresh = await refreshDashboardTabs(
        hostname,
        authorizeBeforeFirstEffect,
        assertSourceBeforeEffect,
      );
      finalPreview = refresh.resultPreview;
      if (refresh.failed > 0) {
        finalStatus = 'error';
        finalOutcome = refresh.refreshed > 0 ? 'partial' : 'failed';
      } else if (refresh.sent === 0) finalOutcome = 'no-op';
    } else {
      const recovery = await recoverLoginTabsForHost(hostname, {
        auditPerTab: false,
        authorizeBeforeFirstEffect,
        beforeEffect: assertSourceBeforeEffect,
        bypassEnabled: true,
        role: auditContext.role,
        sourcePageUrl: auditContext.pageUrl,
      });
      finalPreview = `Login tabs scanned: ${recovery.scanned}; recovered: ${recovery.recovered}; skipped: ${recovery.skipped}; failed: ${recovery.failed}.`;
      if (recovery.failed > 0) {
        finalStatus = 'error';
        finalOutcome = recovery.recovered > 0 ? 'partial' : 'failed';
      } else if (recovery.recovered > 0) {
        finalStatus = 'delegated-unobservable';
        finalOutcome = 'delegated';
      } else finalOutcome = 'no-op';
    }

    try {
      await completeSessionAudit(
        currentAudit,
        finalStatus as HighRiskAuditFinalStatusV2,
        finalPreview,
        undefined,
        finalOutcome,
      );
    } catch {
      // Do not turn a completed browser action into a business failure. The
      // durable intent deliberately remains pending for later reconciliation.
    }
    return {
      correlationId: request.correlationId,
      ok: true,
      resultPreview: finalPreview,
      source: SESSION_BROWSER_ACTION_RESPONSE,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const contextChangeError = error instanceof SessionActionSourceChangedError
      ? error
      : error instanceof SessionActionTargetChangedError
        ? error
        : error instanceof SessionRecoveryContextChangedError
          ? error
          : undefined;
    const effectsStarted = contextChangeError?.effectsStarted ?? 0;
    const effectsSucceeded = contextChangeError?.effectsSucceeded ?? 0;
    const partial = Boolean(contextChangeError) && effectsStarted > 0;
    const progress = partial
      ? `effectsStarted=${effectsStarted}; effectsSucceeded=${effectsSucceeded}`
      : undefined;
    try {
      await completeSessionAudit(
        currentAudit,
        contextChangeError && !partial ? 'cancelled' : 'error',
        progress,
        message,
        partial ? 'partial' : 'failed',
      );
    } catch {
      // Preserve the actual browser-action failure as the response.
    }
    return failure(
      request.correlationId,
      partial
        ? `Session action partially executed before context changed: ${message}`
        : message,
    );
  }
}

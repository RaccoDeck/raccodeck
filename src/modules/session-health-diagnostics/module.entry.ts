import { browser } from 'wxt/browser';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { appendText as appendCoreText } from '../../core/ui-kit/content';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { sha256Hex } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { getFeatureToggles, type FeatureToggles } from '../../core/storage/feature-toggles';
import {
  beginHighRiskAction,
  completeHighRiskAction,
  getHighRiskAuditLog,
  type HighRiskAuditRecord,
} from '../../core/storage/write-power-mode';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { isNetSuiteLoginUrl } from '../session-redirect-recovery/module.entry';
import { hasSessionTimeoutNoticeTarget } from '../session-timeout-notice/module.entry';
import { SESSION_HEALTH_DIAGNOSTICS_ID } from './module.manifest';

const RECENT_FAILURE_WINDOW_MS = 24 * 60 * 60 * 1_000;
const STALE_AUDIT_THRESHOLD_MS = 10 * 60 * 1_000;
const SESSION_FEATURES = [
  ['session-browser-studio', 'Session Browser Studio'],
  ['session-redirect-recovery', 'Session Redirect Recovery'],
  ['session-timeout-notice', 'Session Timeout Notice'],
] as const;
const FAILED_AUDIT_STATUSES = new Set(['blocked', 'cancelled', 'error', 'timeout']);
const NONTERMINAL_AUDIT_STATUSES = new Set(['delegation-authorized', 'intent-recorded']);

export type SessionHealthState = 'attention' | 'ready' | 'sign-in-required';

export interface SessionHealthFinding {
  code: string;
  message: string;
  tone: 'info' | 'warning';
}

export interface SessionHealthModuleState {
  enabled: boolean;
  id: string;
  label: string;
}

export interface SessionHealthSnapshot {
  accountId?: string;
  checkedAt: string;
  currentUrl: string;
  environment: string;
  extensionRuntimeResponsive: boolean;
  findings: SessionHealthFinding[];
  hostname: string;
  lastSessionAuditAt?: string;
  pageType: string;
  recentFailedSessionActions: number;
  remediations: string[];
  role?: string;
  sessionModules: SessionHealthModuleState[];
  staleSessionActions: number;
  state: SessionHealthState;
  storageResponsive: boolean;
  timeoutNoticeVisible: boolean;
  uiMode: string;
  visibleLoginForm: boolean;
}

export interface SessionHealthSnapshotInput {
  auditLog: readonly HighRiskAuditRecord[];
  contextRoot?: ParentNode;
  extensionRuntimeResponsive: boolean;
  now?: Date;
  root: ParentNode;
  storageResponsive: boolean;
  toggles: FeatureToggles;
  url: string;
}

interface SessionHealthPanelDependencies {
  runCheck: (url: string, root: ParentNode, contextRoot?: ParentNode) => Promise<SessionHealthSnapshot>;
}

function cleanDate(value: string): number | undefined {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

export function sanitizeSessionDiagnosticUrl(urlLike: string): string {
  try {
    const parsed = new URL(urlLike);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return '(unavailable)';
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '(unavailable)';
  }
}

export function hasVisibleNetSuiteLoginForm(root: ParentNode): boolean {
  const passwordFields = root.querySelectorAll<HTMLInputElement>('input[type="password"]');
  return [...passwordFields].some((field) => {
    const style = field.ownerDocument.defaultView?.getComputedStyle(field);
    return !field.hidden
      && field.getAttribute('aria-hidden') !== 'true'
      && style?.display !== 'none'
      && style?.visibility !== 'hidden';
  });
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

export function buildSessionHealthSnapshot(input: SessionHealthSnapshotInput): SessionHealthSnapshot {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const context = getNetSuiteUrlContext(input.url, input.contextRoot ?? input.root);
  const exclusionContext = buildFeatureExclusionContext(input.url, input.root, context);
  const visibleLoginForm = hasVisibleNetSuiteLoginForm(input.root) || isNetSuiteLoginUrl(input.url);
  const timeoutNoticeVisible = hasSessionTimeoutNoticeTarget(input.root);
  const sessionAudits = input.auditLog.filter((entry) => entry.operation === 'sessionAutomation');
  const recentFailedSessionActions = sessionAudits.filter((entry) => {
    const timestamp = cleanDate(entry.timestamp);
    return timestamp !== undefined
      && nowMs - timestamp <= RECENT_FAILURE_WINDOW_MS
      && nowMs >= timestamp
      && FAILED_AUDIT_STATUSES.has(entry.status);
  }).length;
  const staleSessionActions = sessionAudits.filter((entry) => {
    const timestamp = cleanDate(entry.timestamp);
    return timestamp !== undefined
      && nowMs - timestamp > STALE_AUDIT_THRESHOLD_MS
      && NONTERMINAL_AUDIT_STATUSES.has(entry.status);
  }).length;
  const lastSessionAuditAt = sessionAudits
    .map((entry) => entry.timestamp)
    .filter((value) => cleanDate(value) !== undefined)
    .sort((left, right) => right.localeCompare(left))[0];

  const findings: SessionHealthFinding[] = [];
  const remediations: string[] = [];
  if (visibleLoginForm) {
    findings.push({ code: 'login-visible', message: 'A NetSuite sign-in page or visible password form is present.', tone: 'warning' });
    remediations.push('Sign in through the visible NetSuite page. RaccoDeck never enters credentials or completes MFA.');
  }
  if (timeoutNoticeVisible) {
    findings.push({ code: 'timeout-visible', message: 'NetSuite is displaying a session timeout notice.', tone: 'warning' });
    remediations.push('Complete NetSuite sign-in when requested, then run this health check again.');
  }
  if (!input.extensionRuntimeResponsive) {
    findings.push({ code: 'runtime-unavailable', message: 'The extension runtime did not identify itself to this page.', tone: 'warning' });
    remediations.push('Reload the extension and this NetSuite tab, then run the health check again.');
  }
  if (!input.storageResponsive) {
    findings.push({ code: 'storage-unavailable', message: 'Extension local storage did not respond to the diagnostic probe.', tone: 'warning' });
    remediations.push('Reload the extension before changing session-related settings.');
  }
  if (recentFailedSessionActions > 0) {
    findings.push({
      code: 'recent-session-failures',
      message: `${recentFailedSessionActions} failed, blocked, cancelled, or timed-out session action(s) were recorded in the last 24 hours.`,
      tone: 'warning',
    });
    remediations.push('Review the affected tabs before retrying an explicit recovery action in Session Browser Studio.');
  }
  if (staleSessionActions > 0) {
    findings.push({
      code: 'stale-session-actions',
      message: `${staleSessionActions} session action(s) have had no terminal audit outcome for more than 10 minutes.`,
      tone: 'warning',
    });
    remediations.push('Treat stale audit entries as unknown outcomes; verify the target tabs before retrying.');
  }
  if (!findings.length) {
    findings.push({ code: 'no-warning-signals', message: 'No local sign-in, timeout, storage, runtime, or recent audit warning was detected.', tone: 'info' });
  }

  const state: SessionHealthState = visibleLoginForm || timeoutNoticeVisible
    ? 'sign-in-required'
    : findings.some((finding) => finding.tone === 'warning')
      ? 'attention'
      : 'ready';

  return {
    accountId: context.accountId,
    checkedAt: now.toISOString(),
    currentUrl: sanitizeSessionDiagnosticUrl(input.url),
    environment: context.environment,
    extensionRuntimeResponsive: input.extensionRuntimeResponsive,
    findings,
    hostname: context.hostname,
    lastSessionAuditAt,
    pageType: context.pageType,
    recentFailedSessionActions,
    remediations: unique(remediations),
    role: exclusionContext.role,
    sessionModules: SESSION_FEATURES.map(([id, label]) => ({ enabled: input.toggles[id] === true, id, label })),
    staleSessionActions,
    state,
    storageResponsive: input.storageResponsive,
    timeoutNoticeVisible,
    uiMode: context.uiMode,
    visibleLoginForm,
  };
}

async function probeStorage(): Promise<boolean> {
  try {
    await browser.storage.local.get([]);
    return true;
  } catch {
    return false;
  }
}

export async function collectSessionHealthSnapshot(
  url: string,
  root: ParentNode = document,
  now = new Date(),
  contextRoot: ParentNode = root,
): Promise<SessionHealthSnapshot> {
  const [auditLog, toggles, storageResponsive] = await Promise.all([
    getHighRiskAuditLog(),
    getFeatureToggles(),
    probeStorage(),
  ]);
  return buildSessionHealthSnapshot({
    auditLog,
    contextRoot,
    extensionRuntimeResponsive: Boolean(browser.runtime?.id),
    now,
    root,
    storageResponsive,
    toggles,
    url,
  });
}

function auditPageUrl(urlLike: string): string {
  const sanitized = sanitizeSessionDiagnosticUrl(urlLike);
  if (sanitized === '(unavailable)') throw new Error('Session diagnostics require a standard-port NetSuite HTTPS page.');
  return sanitized;
}

export async function runAuditedSessionHealthCheck(
  url: string,
  root: ParentNode = document,
  contextRoot: ParentNode = root,
): Promise<SessionHealthSnapshot> {
  const pageUrl = auditPageUrl(url);
  const role = buildFeatureExclusionContext(url, root).role;
  const intent = await beginHighRiskAction({
    actionId: 'session-diagnostics.run',
    featureId: SESSION_HEALTH_DIAGNOSTICS_ID,
    operation: 'sessionDiagnostics',
    pageUrl,
    result: 'Intent recorded; explicit local session health check pending.',
    riskLevel: 'session',
    role,
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-applicable' },
      dryRun: true,
      payload: { hash: `sha256:${sha256Hex(pageUrl)}`, marker: 'session-diagnostics:local-read' },
    },
    target: `session-health:${sha256Hex(new URL(pageUrl).hostname).slice(0, 32)}`,
    targetUrl: pageUrl,
  });

  try {
    const snapshot = await collectSessionHealthSnapshot(url, root, new Date(), contextRoot);
    await completeHighRiskAction(intent, {
      result: `Local session health check completed; state=${snapshot.state}; warningCount=${snapshot.findings.filter((finding) => finding.tone === 'warning').length}.`,
      status: 'success',
    });
    return snapshot;
  } catch (error) {
    await completeHighRiskAction(intent, {
      result: `Local session health check failed; errorHash=sha256:${sha256Hex(error instanceof Error ? error.message : String(error))}`,
      status: 'error',
    });
    throw error;
  }
}

const appendText = appendCoreText;

function appendDefinition(list: HTMLDListElement, label: string, value: string): void {
  const panelDocument = list.ownerDocument;
  const wrapper = panelDocument.createElement('div');
  wrapper.style.border = '1px solid #d8dee9';
  wrapper.style.borderRadius = '6px';
  wrapper.style.padding = '8px';
  const term = panelDocument.createElement('dt');
  term.className = 'muted';
  term.textContent = label;
  const description = panelDocument.createElement('dd');
  description.style.margin = '2px 0 0';
  description.textContent = value;
  wrapper.append(term, description);
  list.append(wrapper);
}

function stateLabel(state: SessionHealthState): string {
  if (state === 'sign-in-required') return 'Sign-in required';
  return state === 'attention' ? 'Attention recommended' : 'No warning detected';
}

export function renderSessionHealthReport(
  container: HTMLElement,
  snapshot: SessionHealthSnapshot,
  helpers?: FeaturePanelHelpers,
  onRunAgain?: () => void,
): void {
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('section');
  root.dataset.sessionHealthState = snapshot.state;
  appendText(root, 'h3', 'Session health diagnostics');
  const summary = appendText(root, 'p', stateLabel(snapshot.state));
  summary.setAttribute('role', 'status');
  summary.setAttribute('aria-live', 'polite');

  const actions = panelDocument.createElement('div');
  actions.style.display = 'flex';
  actions.style.flexWrap = 'wrap';
  actions.style.gap = '8px';
  if (onRunAgain) {
    const rerun = panelDocument.createElement('button');
    rerun.type = 'button';
    rerun.textContent = 'Run again';
    rerun.addEventListener('click', onRunAgain);
    actions.append(rerun);
  }
  const copy = panelDocument.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy sanitized JSON';
  copy.addEventListener('click', async () => {
    copy.disabled = true;
    copy.setAttribute('aria-busy', 'true');
    copy.textContent = 'Copying...';
    try {
      const clipboard = panelDocument.defaultView?.navigator.clipboard;
      if (!clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
      await clipboard.writeText(JSON.stringify(snapshot, null, 2));
      helpers?.setStatus({ text: 'Sanitized session health report copied.', tone: 'success' });
    } catch (error) {
      helpers?.setStatus({ text: error instanceof Error ? error.message : 'Unable to copy the session health report.', tone: 'error' });
    } finally {
      copy.disabled = false;
      copy.removeAttribute('aria-busy');
      copy.textContent = 'Copy sanitized JSON';
    }
  });
  actions.append(copy);
  if (snapshot.state !== 'ready' && helpers) {
    const studio = panelDocument.createElement('button');
    studio.type = 'button';
    studio.textContent = 'Open Session Browser Studio';
    studio.addEventListener('click', async () => {
      studio.disabled = true;
      studio.setAttribute('aria-busy', 'true');
      try {
        await helpers.openFeature('session-browser-studio');
      } finally {
        studio.disabled = false;
        studio.removeAttribute('aria-busy');
      }
    });
    actions.append(studio);
  }

  const facts = panelDocument.createElement('dl');
  facts.style.display = 'grid';
  facts.style.gap = '8px';
  facts.style.gridTemplateColumns = 'repeat(auto-fit, minmax(150px, 1fr))';
  appendDefinition(facts, 'Checked', snapshot.checkedAt);
  appendDefinition(facts, 'Account', snapshot.accountId ?? '(unknown)');
  appendDefinition(facts, 'Environment', snapshot.environment);
  appendDefinition(facts, 'Page / UI', `${snapshot.pageType} / ${snapshot.uiMode}`);
  appendDefinition(facts, 'Extension runtime', snapshot.extensionRuntimeResponsive ? 'Responsive' : 'Unavailable');
  appendDefinition(facts, 'Local storage', snapshot.storageResponsive ? 'Responsive' : 'Unavailable');
  appendDefinition(facts, 'Current page', snapshot.currentUrl);

  root.append(actions, facts);
  appendText(root, 'h4', 'Signals');
  const findings = panelDocument.createElement('ul');
  for (const finding of snapshot.findings) {
    const item = panelDocument.createElement('li');
    item.dataset.tone = finding.tone;
    item.textContent = finding.message;
    findings.append(item);
  }
  root.append(findings);
  appendText(root, 'h4', 'Session modules');
  const modules = panelDocument.createElement('ul');
  for (const moduleState of snapshot.sessionModules) {
    appendText(modules, 'li', `${moduleState.label}: ${moduleState.enabled ? 'enabled' : 'off'}`);
  }
  root.append(modules);
  if (snapshot.remediations.length) {
    appendText(root, 'h4', 'Recommended next steps');
    const remediations = panelDocument.createElement('ol');
    for (const remediation of snapshot.remediations) appendText(remediations, 'li', remediation);
    root.append(remediations);
  }
  appendText(root, 'p', 'This report is local and passive. It does not inspect credentials, MFA values, cookies, or tokens, and it does not keep sessions alive.', 'muted');
  container.replaceChildren(root);
}

export function renderSessionHealthDiagnosticsPanel(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
  dependencies: SessionHealthPanelDependencies = { runCheck: runAuditedSessionHealthCheck },
): void {
  const panelDocument = container.ownerDocument;
  const contentDocument = context.uiAdapter?.contentDocument ?? panelDocument;
  const hostDocument = context.uiAdapter?.hostDocument ?? panelDocument;
  const renderInitial = (): void => {
    const root = panelDocument.createElement('section');
    appendText(root, 'h3', 'Session health diagnostics');
    appendText(root, 'p', 'Nothing is checked automatically. Run a local health check to review visible sign-in signals, session-module settings, and recent session audit outcomes.');
    const privacy = appendText(root, 'p', 'Credentials, MFA values, cookies, and tokens are never inspected. The check does not refresh a page, keep a session alive, or automate sign-in.', 'muted');
    privacy.id = 'nsp-session-health-privacy';
    const status = appendText(root, 'p', 'Ready for an explicit health check.', 'muted');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const run = panelDocument.createElement('button');
    run.type = 'button';
    run.textContent = 'Run health check';
    run.setAttribute('aria-describedby', privacy.id);
    run.addEventListener('click', async () => {
      run.disabled = true;
      run.setAttribute('aria-busy', 'true');
      run.textContent = 'Checking...';
      status.textContent = 'Checking local extension and visible NetSuite session signals...';
      helpers?.setBusy(true);
      helpers?.setStatus({ text: 'Running explicit local session health check...', tone: 'neutral' });
      try {
        const snapshot = await dependencies.runCheck(
          context.url || contentDocument.location.href,
          contentDocument,
          hostDocument,
        );
        renderSessionHealthReport(container, snapshot, helpers, renderInitial);
        helpers?.setStatus({
          text: snapshot.state === 'ready' ? 'No local session warning detected.' : stateLabel(snapshot.state),
          tone: snapshot.state === 'ready' ? 'success' : 'warning',
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to run the session health check.';
        status.textContent = message;
        helpers?.setStatus({ text: message, tone: 'error' });
      } finally {
        if (run.isConnected) {
          run.disabled = false;
          run.removeAttribute('aria-busy');
          run.textContent = 'Run health check';
        }
        helpers?.setBusy(false);
      }
    });
    root.append(run);
    container.replaceChildren(root);
  };
  renderInitial();
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: SESSION_HEALTH_DIAGNOSTICS_ID, context });
  },
  renderPanel(container, context, helpers) {
    renderSessionHealthDiagnosticsPanel(container, context, helpers);
  },
};

export default entry;

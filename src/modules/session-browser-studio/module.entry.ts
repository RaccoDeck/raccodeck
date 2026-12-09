import { browser } from 'wxt/browser';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { appendText as appendCoreText } from '../../core/ui-kit/content';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  SESSION_BROWSER_ACTION_MESSAGE,
  SESSION_BROWSER_ACTION_RESPONSE,
  SESSION_BROWSER_ACTION_SCHEMA_VERSION,
  SESSION_BROWSER_ACTION_TIMEOUT_MS,
  SESSION_BROWSER_ACTION_SOURCE,
  getSessionBrowserDocumentNonce,
  type SessionBrowserActionKind,
  type SessionBrowserActionResponse,
} from '../../core/messaging/session-browser-actions';
import {
  getFeatureToggles,
  isFeatureEnabled,
} from '../../core/storage/feature-toggles';
import {
  exportRaccoDeckSettingsTransfer,
  importRaccoDeckSettingsTransfer,
  parseRaccoDeckSettingsTransfer,
  SETTINGS_TRANSFER_SCHEMA,
  SETTINGS_TRANSFER_MAX_BYTES,
  serializeSettingsTransferBundle,
} from '../../core/storage/settings-transfer';
import { sha256Hex } from '../../core/security/hash';
import {
  beginHighRiskAction,
  completeHighRiskAction,
  getHighRiskAuditLog,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
  type HighRiskAuditRecord,
  type HighRiskAuditStatusV2,
} from '../../core/storage/write-power-mode';
import {
  setDemoPrivacyModeEnabled,
  setFocusChromeHidden,
  setUiNoiseReductionEnabled,
} from '../focus-mode/module.entry';
import { getSessionBrowserHostname } from './background-actions';
import {
  buildSessionHighRiskAuditContext,
  type SessionHighRiskAuditContext,
} from './audit-context';
import { sessionBrowserStudioManifest } from './module.manifest';

type SettingsAuditOperation = 'settingsExport' | 'settingsImport' | 'sessionAutomation';

interface SessionStudioAuditOptions {
  actionId: string;
  backupState?: 'not-created' | 'not-applicable';
  dryRun?: boolean;
  marker: string;
  payload: string;
  target?: string;
  targetUrl?: string;
}

interface SessionStudioActionContext extends SessionHighRiskAuditContext {
  sourcePageUrl: string;
}

const appendText = appendCoreText;


export function buildSessionStudioAuditEntry(
  operation: SettingsAuditOperation,
  status: HighRiskAuditStatusV2,
  context: SessionHighRiskAuditContext,
  resultPreview?: string,
  error?: string,
  options: SessionStudioAuditOptions = {
    actionId: `${operation}.action`,
    marker: `session-studio:${operation}`,
    payload: operation,
  },
): CreateHighRiskAuditEntryV2Input {
  const auditPageUrl = (() => {
    const parsed = new URL(context.pageUrl);
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  })();
  const backup = {
    hash: 'not-applicable' as const,
    state: options.backupState ?? 'not-applicable' as const,
  };
  return {
    actionId: options.actionId,
    featureId: 'session-browser-studio',
    operation,
    pageUrl: auditPageUrl,
    result: error
      ? `${operation} failed; errorHash=sha256:${sha256Hex(error)}`
      : resultPreview
        ? `${operation} ${status}; summaryHash=sha256:${sha256Hex(resultPreview)}`
        : `${operation} ${status}`,
    riskLevel: 'session',
    role: context.role,
    safeguards: {
      backup,
      dryRun: options.dryRun ?? false,
      payload: {
        hash: `sha256:${sha256Hex(options.payload)}`,
        marker: options.marker,
      },
    },
    status,
    target: `session-studio:${sha256Hex(`${options.actionId}\n${options.target ?? operation}`).slice(0, 32)}`,
    targetUrl: options.targetUrl ?? auditPageUrl,
  };
}

async function beginStudioAudit(
  operation: SettingsAuditOperation,
  context: SessionHighRiskAuditContext,
  options?: SessionStudioAuditOptions,
): Promise<HighRiskAuditEntryV2> {
  const entry = buildSessionStudioAuditEntry(
    operation,
    'intent-recorded',
    context,
    'Intent recorded; local session/settings action outcome pending.',
    undefined,
    options,
  );
  const { result, status: _status, ...input } = entry;
  return beginHighRiskAction({ ...input, result });
}

async function completeStudioAudit(
  intent: HighRiskAuditEntryV2,
  operation: SettingsAuditOperation,
  status: HighRiskAuditFinalStatusV2,
  context: SessionHighRiskAuditContext,
  resultPreview?: string,
  error?: string,
  options?: SessionStudioAuditOptions,
): Promise<void> {
  const entry = buildSessionStudioAuditEntry(
    operation,
    status,
    context,
    resultPreview,
    error,
    options,
  );
  await completeHighRiskAction(intent, {
    result: entry.result,
    safeguards: entry.safeguards,
    status,
  });
}

async function recordStudioOutcome(
  operation: SettingsAuditOperation,
  status: HighRiskAuditFinalStatusV2,
  context: SessionHighRiskAuditContext,
  resultPreview?: string,
  error?: string,
  options?: SessionStudioAuditOptions,
): Promise<void> {
  const intent = await beginStudioAudit(operation, context, options);
  await completeStudioAudit(intent, operation, status, context, resultPreview, error, options);
}

function renderLocked(container: HTMLElement, moduleEnabled: boolean): void {
  container.textContent = '';
  const section = container.ownerDocument.createElement('section');
  appendText(section, 'h3', 'Session Browser Studio unavailable');
  appendText(section, 'p', 'Enable the Session Browser Studio module to use its session and settings actions.', 'warning');
  appendText(section, 'p', `Module toggle: ${moduleEnabled ? 'enabled' : 'off'}.`, 'muted');
  container.appendChild(section);
}

function renderAudit(parent: HTMLElement, entries: readonly HighRiskAuditRecord[]): void {
  const panelDocument = parent.ownerDocument;
  const section = panelDocument.createElement('section');
  appendText(section, 'h3', 'Recent session/settings audit');
  const list = panelDocument.createElement('ul');
  for (const entry of entries.slice(0, 8)) {
    const item = panelDocument.createElement('li');
    item.textContent = `${entry.timestamp} ${entry.status} ${entry.operation} ${entry.targetLabel ?? ''}`;
    list.appendChild(item);
  }
  if (!list.children.length) appendText(section, 'p', 'No session/settings audit entries yet.', 'muted');
  section.appendChild(list);
  parent.appendChild(section);
}

function createSessionCorrelationId(): string {
  const random = typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  return `nsp_session_${random}`;
}

function isExpectedSessionResponse(
  value: unknown,
  correlationId: string,
): value is SessionBrowserActionResponse {
  if (!value || typeof value !== 'object') return false;
  const response = value as Partial<SessionBrowserActionResponse>;
  const allowedKeys = new Set(['correlationId', 'error', 'ok', 'resultPreview', 'source']);
  if (Object.keys(response).some((key) => !allowedKeys.has(key))) return false;
  if (
    response.source !== SESSION_BROWSER_ACTION_RESPONSE ||
    response.correlationId !== correlationId ||
    correlationId.length > 128 ||
    typeof response.ok !== 'boolean'
  ) {
    return false;
  }

  if (response.ok) {
    return (
      response.error === undefined &&
      (
        response.resultPreview === undefined ||
        (typeof response.resultPreview === 'string' && response.resultPreview.length <= 4_000)
      )
    );
  }

  return (
    typeof response.error === 'string' &&
    response.error.length > 0 &&
    response.error.length <= 2_000 &&
    response.resultPreview === undefined
  );
}

function withSessionActionTimeout<T>(promise: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('Session action timed out.')),
      SESSION_BROWSER_ACTION_TIMEOUT_MS,
    );
    promise.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

async function runBackgroundAction(
  kind: SessionBrowserActionKind,
  hostname: string,
  pageUrl: string,
  role?: string,
): Promise<string> {
  const correlationId = createSessionCorrelationId();
  const response = await withSessionActionTimeout(browser.runtime.sendMessage({
    correlationId,
    documentNonce: getSessionBrowserDocumentNonce(),
    hostname,
    kind,
    pageUrl,
    ...(role ? { role } : {}),
    schemaVersion: SESSION_BROWSER_ACTION_SCHEMA_VERSION,
    source: SESSION_BROWSER_ACTION_SOURCE,
    type: SESSION_BROWSER_ACTION_MESSAGE,
  }));
  if (!isExpectedSessionResponse(response, correlationId)) throw new Error('Session action returned an invalid response.');
  if (!response?.ok) throw new Error(response?.error ?? 'Session action failed.');
  return response.resultPreview ?? 'Session action completed.';
}

async function renderSessionBrowserStudio(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: { setBusy?: (busy: boolean) => void; setStatus?: (status: string) => void },
): Promise<void> {
  helpers?.setStatus?.('Checking module toggle and session audit ledger...');
  const [toggles, auditEntries] = await Promise.all([
    getFeatureToggles(),
    getHighRiskAuditLog(),
  ]);
  const moduleEnabled = isFeatureEnabled(sessionBrowserStudioManifest as any, toggles);
  if (!moduleEnabled) {
    renderLocked(container, moduleEnabled);
    return;
  }
  const panelDocument = container.ownerDocument;
  const pageDocument = context.uiAdapter?.contentDocument ?? panelDocument;
  const hostDocument = context.uiAdapter?.hostDocument ?? panelDocument;
  const hostWindow = hostDocument.defaultView ?? window;
  const pageUrl = context.url || hostWindow.location.href;
  const hostname = getSessionBrowserHostname(pageUrl);
  container.textContent = '';
  if (!hostname) {
    appendText(container, 'p', 'Open this studio from a NetSuite tab to derive the current account host.', 'warning');
    return;
  }
  const captureAuditContext = (): SessionStudioActionContext => {
    const liveUrl = hostWindow.location.href;
    if (getSessionBrowserHostname(liveUrl) !== hostname) {
      throw new Error('Session Studio source page is no longer the original NetSuite host.');
    }
    const liveVisibleContext = buildFeatureExclusionContext(liveUrl, pageDocument);
    return {
      ...buildSessionHighRiskAuditContext(liveUrl, liveVisibleContext.role),
      sourcePageUrl: liveUrl,
    };
  };
  const isActionScopeCurrent = (
    ownedElement: Node,
    actionContext: SessionStudioActionContext,
  ): boolean => {
    if (
      !context.scope ||
      context.scope.signal.aborted ||
      !container.isConnected ||
      !ownedElement.isConnected ||
      !container.contains(ownedElement) ||
      hostWindow.location.href !== actionContext.sourcePageUrl
    ) return false;
    try {
      const current = captureAuditContext();
      return current.pageUrl === actionContext.pageUrl &&
        current.hostname === actionContext.hostname &&
        current.role === actionContext.role;
    } catch {
      return false;
    }
  };

  const output = panelDocument.createElement('textarea');
  output.rows = 10;
  output.placeholder = 'Settings export JSON or settings import JSON.';

  const status = panelDocument.createElement('p');
  status.setAttribute('aria-live', 'polite');

  const setStatus = (message: string) => {
    status.textContent = message;
    helpers?.setStatus?.(message);
  };

  const runAction = async (label: string, action: () => Promise<string>) => {
    helpers?.setBusy?.(true);
    setStatus(`${label} running...`);
    try {
      setStatus(await action());
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      helpers?.setBusy?.(false);
    }
  };

  const validateSettingsPayload = (): string => {
    const transfer = parseRaccoDeckSettingsTransfer(output.value);
    output.value = serializeSettingsTransferBundle(transfer.bundle);
    return `Settings JSON valid. Schema v${SETTINGS_TRANSFER_SCHEMA}. Hash: ${transfer.hash}.`;
  };

  appendText(container, 'h3', 'Session Browser Studio');
  appendText(container, 'p', `Current NetSuite host: ${hostname}`, 'muted');


  const sessionSection = panelDocument.createElement('section');
  appendText(sessionSection, 'h4', 'Cross-tab session actions');

  const refreshButton = panelDocument.createElement('button');
  refreshButton.type = 'button';
  refreshButton.textContent = 'Refresh dashboard tabs';
  refreshButton.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    void runAction('Dashboard refresh', () => {
      const actionContext = captureAuditContext();
      if (!isActionScopeCurrent(refreshButton, actionContext)) {
        throw new Error('Session Studio panel lifecycle ended before dashboard refresh.');
      }
      return runBackgroundAction('refresh-dashboard-tabs', hostname, actionContext.sourcePageUrl, actionContext.role);
    });
  });
  sessionSection.appendChild(refreshButton);

  const recoverButton = panelDocument.createElement('button');
  recoverButton.type = 'button';
  recoverButton.textContent = 'Recover login redirects';
  recoverButton.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    void runAction('Login redirect recovery', () => {
      const actionContext = captureAuditContext();
      if (!isActionScopeCurrent(recoverButton, actionContext)) {
        throw new Error('Session Studio panel lifecycle ended before login recovery.');
      }
      return runBackgroundAction('recover-login-redirects', hostname, actionContext.sourcePageUrl, actionContext.role);
    });
  });
  sessionSection.appendChild(recoverButton);
  container.appendChild(sessionSection);

  const meetingSection = panelDocument.createElement('section');
  appendText(meetingSection, 'h4', 'Privacy / meeting mode');
  appendText(meetingSection, 'p', 'Applies reversible local UI masking after this explicit click.', 'muted');
  const meetingButton = panelDocument.createElement('button');
  meetingButton.type = 'button';
  meetingButton.textContent = 'Apply meeting mode';
  meetingButton.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    void runAction('Meeting mode', async () => {
      const actionContext = captureAuditContext();
      const auditOptions: SessionStudioAuditOptions = {
        actionId: 'session-ui.meeting-mode.apply',
        backupState: 'not-created',
        marker: 'meeting-mode.apply',
        payload: 'enable-local-meeting-mode',
        target: 'local NetSuite meeting mode UI',
        targetUrl: 'not-applicable',
      };
      const intent = await beginStudioAudit('sessionAutomation', actionContext, auditOptions);
      if (!isActionScopeCurrent(meetingButton, actionContext)) {
        try {
          await completeStudioAudit(intent, 'sessionAutomation', 'cancelled', actionContext, undefined, 'Session UI changed before meeting mode could be applied.', auditOptions);
        } catch {
          // The durable intent remains pending.
        }
        throw new Error('Session UI changed before meeting mode could be applied.');
      }
      try {
        const sensitive = setDemoPrivacyModeEnabled(true, pageDocument);
        const hiddenNoise = setUiNoiseReductionEnabled(true, pageDocument);
        const hiddenChrome = setFocusChromeHidden(true, pageDocument);
        const result = `Meeting mode applied: ${sensitive} sensitive target(s), ${hiddenNoise} noise target(s), ${hiddenChrome} chrome target(s).`;
        const completedOptions = {
          ...auditOptions,
          payload: JSON.stringify({ hiddenChrome, hiddenNoise, sensitive }),
        };
        try {
          await completeStudioAudit(intent, 'sessionAutomation', 'success', actionContext, result, undefined, completedOptions);
          return result;
        } catch {
          return `${result} Audit outcome remains pending.`;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        try {
          await completeStudioAudit(intent, 'sessionAutomation', 'error', actionContext, undefined, message, auditOptions);
        } catch {
          // Preserve the local UI failure.
        }
        throw error;
      }
    });
  });
  meetingSection.appendChild(meetingButton);

  const restoreButton = panelDocument.createElement('button');
  restoreButton.type = 'button';
  restoreButton.textContent = 'Restore local UI';
  restoreButton.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    void runAction('Restore local UI', async () => {
      const actionContext = captureAuditContext();
      const auditOptions: SessionStudioAuditOptions = {
        actionId: 'session-ui.local.restore',
        backupState: 'not-created',
        marker: 'local-ui.restore',
        payload: 'restore-local-ui',
        target: 'local NetSuite meeting mode UI',
        targetUrl: 'not-applicable',
      };
      const intent = await beginStudioAudit('sessionAutomation', actionContext, auditOptions);
      if (!isActionScopeCurrent(restoreButton, actionContext)) {
        try {
          await completeStudioAudit(intent, 'sessionAutomation', 'cancelled', actionContext, undefined, 'Session UI changed before local UI could be restored.', auditOptions);
        } catch {
          // The durable intent remains pending.
        }
        throw new Error('Session UI changed before local UI could be restored.');
      }
      try {
        setDemoPrivacyModeEnabled(false, pageDocument);
        setUiNoiseReductionEnabled(false, pageDocument);
        setFocusChromeHidden(false, pageDocument);
        const result = 'Local meeting/privacy UI restored.';
        try {
          await completeStudioAudit(intent, 'sessionAutomation', 'success', actionContext, result, undefined, auditOptions);
          return result;
        } catch {
          return `${result} Audit outcome remains pending.`;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        try {
          await completeStudioAudit(intent, 'sessionAutomation', 'error', actionContext, undefined, message, auditOptions);
        } catch {
          // Preserve the local UI failure.
        }
        throw error;
      }
    });
  });
  meetingSection.appendChild(restoreButton);
  container.appendChild(meetingSection);

  const transferSection = panelDocument.createElement('section');
  appendText(transferSection, 'h4', 'Settings import / export');
  appendText(
    transferSection,
    'p',
    `Bundles must be RaccoDeck settings schema v${SETTINGS_TRANSFER_SCHEMA}. Use the file input if browser paste is blocked; invalid JSON is rejected before any settings are applied.`,
    'muted',
  );
  appendText(
    transferSection,
    'p',
    'Privacy note: settings exports contain only feature toggles and feature settings, but they can reveal enabled modules or custom labels. Histories, audit logs, and recent pages are not included.',
    'muted',
  );
  transferSection.appendChild(output);

  const exportButton = panelDocument.createElement('button');
  exportButton.type = 'button';
  exportButton.textContent = 'Export settings';
  exportButton.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    void runAction('Settings export', async () => {
      const actionContext = captureAuditContext();
      const auditOptions: SessionStudioAuditOptions = {
        actionId: 'settings.export',
        marker: `settings-export:v${SETTINGS_TRANSFER_SCHEMA}`,
        payload: `settings-export:v${SETTINGS_TRANSFER_SCHEMA}:pending`,
        target: 'RaccoDeck feature settings',
        targetUrl: 'not-applicable',
      };
      const intent = await beginStudioAudit('settingsExport', actionContext, auditOptions);
      let transfer: Awaited<ReturnType<typeof exportRaccoDeckSettingsTransfer>>;
      try {
        transfer = await exportRaccoDeckSettingsTransfer();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        try {
          await completeStudioAudit(intent, 'settingsExport', 'error', actionContext, undefined, message, auditOptions);
        } catch {
          // Preserve the settings export failure.
        }
        throw error;
      }
      const serialized = serializeSettingsTransferBundle(transfer.bundle);
      if (!isActionScopeCurrent(output, actionContext)) {
        try {
          await completeStudioAudit(intent, 'settingsExport', 'cancelled', actionContext, undefined, 'Settings export target changed before the result could be displayed.', {
            ...auditOptions,
            payload: serialized,
          });
        } catch {
          // The durable intent remains pending.
        }
        throw new Error('Settings export target changed before the result could be displayed.');
      }
      output.value = serialized;
      const result = `Settings export ready. Schema v${SETTINGS_TRANSFER_SCHEMA}. Hash: ${transfer.hash}.`;
      try {
        await completeStudioAudit(intent, 'settingsExport', 'success', actionContext, result, undefined, {
          ...auditOptions,
          payload: serialized,
        });
        return result;
      } catch {
        return `${result} Audit outcome remains pending.`;
      }
    });
  });
  transferSection.appendChild(exportButton);

  const copyExportButton = panelDocument.createElement('button');
  copyExportButton.type = 'button';
  copyExportButton.textContent = 'Copy export JSON';
  copyExportButton.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    void runAction('Copy settings JSON', async () => {
      if (!output.value.trim()) throw new Error('No settings JSON available to copy.');
      await panelDocument.defaultView?.navigator.clipboard?.writeText(output.value);
      return 'Settings JSON copied.';
    });
  });
  transferSection.appendChild(copyExportButton);

  const validateButton = panelDocument.createElement('button');
  validateButton.type = 'button';
  validateButton.textContent = 'Validate settings JSON';
  validateButton.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    void runAction('Settings validation', async () => validateSettingsPayload());
  });
  transferSection.appendChild(validateButton);

  const fileLabel = panelDocument.createElement('label');
  fileLabel.textContent = 'Load settings file';
  const fileInput = panelDocument.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json,text/json';
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    void runAction('Settings file validation', async () => {
      if (file.size > SETTINGS_TRANSFER_MAX_BYTES) throw new Error(`Settings file exceeds ${SETTINGS_TRANSFER_MAX_BYTES} bytes.`);
      output.value = await file.text();
      return validateSettingsPayload();
    });
  });
  fileLabel.appendChild(fileInput);
  transferSection.appendChild(fileLabel);

  const importButton = panelDocument.createElement('button');
  importButton.type = 'button';
  importButton.textContent = 'Import settings';
  importButton.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    void runAction('Settings import', async () => {
      let transfer: ReturnType<typeof parseRaccoDeckSettingsTransfer>;
      try {
        transfer = parseRaccoDeckSettingsTransfer(output.value);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const blockedContext = captureAuditContext();
        try {
          await recordStudioOutcome('settingsImport', 'blocked', blockedContext, undefined, message, {
            actionId: 'settings.import',
            backupState: 'not-created',
            marker: `settings-import:v${SETTINGS_TRANSFER_SCHEMA}`,
            payload: output.value,
            target: 'RaccoDeck feature settings',
            targetUrl: 'not-applicable',
          });
        } catch {
          // Parsing remains blocked even when the local audit ledger is unavailable.
        }
        throw error;
      }
      const canonicalPayload = serializeSettingsTransferBundle(transfer.bundle);
      const actionContext = captureAuditContext();
      const auditOptions: SessionStudioAuditOptions = {
        actionId: 'settings.import',
        backupState: 'not-created',
        marker: `settings-import:v${SETTINGS_TRANSFER_SCHEMA}`,
        payload: canonicalPayload,
        target: 'RaccoDeck feature settings',
        targetUrl: 'not-applicable',
      };
      const intent = await beginStudioAudit('settingsImport', actionContext, auditOptions);
      if (!isActionScopeCurrent(importButton, actionContext)) {
        try {
          await completeStudioAudit(intent, 'settingsImport', 'cancelled', actionContext, undefined, 'Settings import target changed before settings could be applied.', auditOptions);
        } catch {
          // The durable intent remains pending.
        }
        throw new Error('Settings import target changed before settings could be applied.');
      }

      let activation: Awaited<ReturnType<typeof importRaccoDeckSettingsTransfer>>;
      try {
        activation = await importRaccoDeckSettingsTransfer(transfer.bundle, {
          beforeCommit: () => {
            if (!isActionScopeCurrent(importButton, actionContext)) {
              throw new Error('Settings import target changed before settings could be committed.');
            }
          },
          confirmActivation: (message) => hostWindow.confirm(message),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        try {
          await completeStudioAudit(intent, 'settingsImport', 'error', actionContext, undefined, message, auditOptions);
        } catch {
          // Preserve the storage/import failure.
        }
        throw error;
      }
      if (activation.status === 'cancelled') {
        const message = 'Settings import cancelled because high-risk feature activation was not accepted.';
        try {
          await completeStudioAudit(intent, 'settingsImport', 'cancelled', actionContext, undefined, message, auditOptions);
        } catch {
          // The durable intent remains pending.
        }
        throw new Error(message);
      }
      const result = `Imported ${Object.keys(transfer.bundle.featureToggles).length} toggles and ${Object.keys(transfer.bundle.featureSettings).length} settings groups.`;
      try {
        await completeStudioAudit(intent, 'settingsImport', 'success', actionContext, result, undefined, auditOptions);
        return result;
      } catch {
        return `${result} Audit outcome remains pending.`;
      }
    });
  });
  transferSection.appendChild(importButton);
  container.appendChild(transferSection);

  container.appendChild(status);
  renderAudit(container, auditEntries.filter((entry) =>
    entry.operation === 'sessionAutomation' ||
    entry.operation === 'settingsExport' ||
    entry.operation === 'settingsImport',
  ));
}

const entry: FeatureEntry = {
  renderPanel(container, context, helpers) {
    return renderSessionBrowserStudio(container, context, helpers);
  },
};

export default entry;

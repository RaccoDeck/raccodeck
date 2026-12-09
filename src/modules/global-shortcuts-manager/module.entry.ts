import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { appendText } from '../../core/ui-kit/content';
import { createDataTable } from '../../core/ui-kit/data-table';
import { sha256Hex } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { getFeatureSettings } from '../../core/storage/feature-toggles';
import {
  authorizeHighRiskDelegation,
  beginHighRiskAction,
  completeHighRiskAction,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
  type HighRiskAuditStatusV2,
} from '../../core/storage/write-power-mode';
import { t } from '../../ui/i18n';
import {
  DEFAULT_GLOBAL_SHORTCUTS_JSON,
  GLOBAL_SHORTCUTS_MANAGER_ID,
  GLOBAL_SHORTCUTS_SETTING_KEY,
  parseGlobalShortcutsJson,
  type SanitizedGlobalShortcut,
} from './shortcuts';

async function recordShortcutOutcome(
  shortcut: SanitizedGlobalShortcut,
  pageUrl: string,
  role: string | undefined,
  status: HighRiskAuditFinalStatusV2,
  error?: string,
): Promise<void> {
  const entry = buildShortcutAuditEntry(shortcut, pageUrl, role, status, error);
  const { result, status: _status, ...input } = entry;
  const intent = await beginHighRiskAction({ ...input, result });
  await completeHighRiskAction(intent, { result: entry.result, status });
}

export function buildShortcutAuditEntry(
  shortcut: SanitizedGlobalShortcut,
  pageUrl: string,
  role: string | undefined,
  status: HighRiskAuditStatusV2,
  error?: string,
): CreateHighRiskAuditEntryV2Input {
  const auditPageUrl = (() => {
    const parsed = new URL(pageUrl);
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  })();
  const auditTargetUrl = (() => {
    const parsed = new URL(shortcut.url);
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  })();
  return {
    actionId: 'shortcut.open',
    featureId: GLOBAL_SHORTCUTS_MANAGER_ID,
    operation: 'sessionAutomation',
    pageUrl: auditPageUrl,
    result: error
      ? `Shortcut delegation failed; errorHash=sha256:${sha256Hex(error)}`
      : 'Shortcut navigation delegation recorded.',
    riskLevel: 'session',
    role,
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-applicable' },
      dryRun: false,
      payload: {
        hash: `sha256:${sha256Hex(shortcut.url)}`,
        marker: `shortcut:${sha256Hex(shortcut.id).slice(0, 32)}`,
      },
    },
    status,
    target: `global-shortcut:${sha256Hex(shortcut.id).slice(0, 32)}`,
    targetUrl: auditTargetUrl,
  };
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return location.hostname;
  }
}

async function getStoredShortcutsJson(context: FeatureContext): Promise<string> {
  if (typeof context.settings?.[GLOBAL_SHORTCUTS_SETTING_KEY] === 'string') {
    return context.settings[GLOBAL_SHORTCUTS_SETTING_KEY];
  }
  const settings = await getFeatureSettings();
  const value = settings[GLOBAL_SHORTCUTS_MANAGER_ID]?.[GLOBAL_SHORTCUTS_SETTING_KEY];
  return typeof value === 'string' ? value : DEFAULT_GLOBAL_SHORTCUTS_JSON;
}

async function openShortcut(
  shortcut: SanitizedGlobalShortcut,
  pageUrl: string,
  role: string | undefined,
  sourceWindow: Window,
  pageRoot: ParentNode,
  ownerRoot: HTMLElement,
  trigger: HTMLButtonElement,
  signal: AbortSignal | undefined,
  helpers?: FeaturePanelHelpers,
): Promise<void> {
  const targetUrl = shortcut.url;
  const targetId = shortcut.id;
  const isOwnerScopeCurrent = (): boolean => Boolean(
    signal &&
    !signal.aborted &&
    ownerRoot.isConnected &&
    trigger.isConnected &&
    ownerRoot.contains(trigger)
  );
  if (!isOwnerScopeCurrent()) {
    helpers?.setStatus({ text: t('globalShortcutsManagerContextChanged', 'The shortcut was cancelled because its panel lifecycle ended.'), tone: 'warning' });
    return;
  }
  helpers?.setBusy(true);
  helpers?.setStatus(t('globalShortcutsManagerOpeningStatus', 'Opening shortcut...'));
  let reservedWindow: Window | null = null;
  try {
    // Reserve the browsing context synchronously while the click still carries
    // user activation. The audited target is never loaded before durable intent.
    reservedWindow = sourceWindow.open('about:blank', '_blank');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      await recordShortcutOutcome(shortcut, pageUrl, role, 'error', message);
    } catch {
      // Preserve the original browser error if the audit ledger is also unavailable.
    }
    helpers?.setStatus({ text: message, tone: 'error' });
    helpers?.setBusy(false);
    return;
  }

  if (!reservedWindow) {
    const message = t(
      'globalShortcutsManagerPopupBlocked',
      'The shortcut was not opened because the browser blocked the new tab.',
    );
    try {
      await recordShortcutOutcome(shortcut, pageUrl, role, 'blocked', message);
    } catch {
      // A blocked popup has no target-side effect; preserve the browser result.
    }
    helpers?.setStatus({ text: message, tone: 'error' });
    helpers?.setBusy(false);
    return;
  }

  try {
    reservedWindow.opener = null;
  } catch {
    // Best effort: some browser implementations expose a read-only opener.
  }

  let intent: HighRiskAuditEntryV2;
  try {
    const { status: _status, ...auditInput } = buildShortcutAuditEntry(
      shortcut,
      pageUrl,
      role,
      'delegated-unobservable',
    );
    intent = await beginHighRiskAction(auditInput);
  } catch {
    try {
      reservedWindow.close();
    } catch {
      // Best effort: the target remains about:blank and contains no NetSuite URL.
    }
    helpers?.setStatus({
      text: t(
        'globalShortcutsManagerIntentFailed',
        'The shortcut was not opened because its local audit intent could not be recorded.',
      ),
      tone: 'error',
    });
    helpers?.setBusy(false);
    return;
  }

  const shortcutScopeMatches = (): boolean =>
    !reservedWindow.closed &&
    isOwnerScopeCurrent() &&
    sourceWindow.location.href === pageUrl &&
    buildFeatureExclusionContext(sourceWindow.location.href, pageRoot).role === role &&
    shortcut.id === targetId &&
    shortcut.url === targetUrl;
  const cancelStaleShortcut = async (audit: HighRiskAuditEntryV2): Promise<void> => {
    const wasClosed = reservedWindow.closed;
    try {
      await completeHighRiskAction(audit, {
        result: wasClosed
          ? 'Reserved shortcut tab was closed before navigation.'
          : 'Shortcut navigation cancelled because the source page context changed.',
        status: 'cancelled',
      });
    } catch {
      // The durable intent intentionally remains pending when completion fails.
    }
    try {
      reservedWindow.close();
    } catch {
      // Best effort cleanup of the still-neutral browsing context.
    }
    helpers?.setStatus({
      text: wasClosed
        ? t('globalShortcutsManagerWindowClosed', 'The reserved shortcut tab was closed before navigation.')
        : t('globalShortcutsManagerContextChanged', 'The shortcut was cancelled because the NetSuite page context changed.'),
      tone: 'warning',
    });
    helpers?.setBusy(false);
  };

  if (!shortcutScopeMatches()) {
    await cancelStaleShortcut(intent);
    return;
  }

  let authorized: HighRiskAuditEntryV2;
  try {
    authorized = await authorizeHighRiskDelegation(intent, {
      result: 'Shortcut navigation delegation authorized; final continuity is pending.',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      await completeHighRiskAction(intent, {
        result: `Shortcut navigation authorization failed; errorHash=sha256:${sha256Hex(message)}`,
        status: 'error',
      });
    } catch {
      // The durable intent remains pending when authorization and completion storage fail.
    }
    try {
      reservedWindow.close();
    } catch {
      // Best effort cleanup of the still-neutral browsing context.
    }
    helpers?.setStatus({
      text: t(
        'globalShortcutsManagerAuthorizationFailed',
        'The shortcut was not opened because its delegation authorization could not be recorded.',
      ),
      tone: 'error',
    });
    helpers?.setBusy(false);
    return;
  }

  // No await may occur between this final continuity check and the navigation.
  if (!shortcutScopeMatches()) {
    await cancelStaleShortcut(authorized);
    return;
  }

  try {
    reservedWindow.location.replace(targetUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      await completeHighRiskAction(authorized, {
        result: `Shortcut navigation failed; errorHash=sha256:${sha256Hex(message)}`,
        status: 'error',
      });
    } catch {
      // The intent remains durable with an unknown outcome.
    }
    try {
      reservedWindow.close();
    } catch {
      // Best effort cleanup only.
    }
    helpers?.setStatus({ text: message, tone: 'error' });
    helpers?.setBusy(false);
    return;
  }

  try {
    await completeHighRiskAction(authorized, {
      result: 'Shortcut navigation delegated; page load completion is not observed.',
      status: 'delegated-unobservable',
    });
    helpers?.setStatus({ text: t('globalShortcutsManagerOpenedStatus', 'Shortcut opened.'), tone: 'success' });
  } catch {
    helpers?.setStatus({
      text: t(
        'globalShortcutsManagerOpenedAuditFailed',
        'Shortcut opened; its durable audit outcome remains pending.',
      ),
      tone: 'warning',
    });
  } finally {
    helpers?.setBusy(false);
  }
}

function renderShortcutsTable(
  container: HTMLElement,
  shortcuts: readonly SanitizedGlobalShortcut[],
  pageUrl: string,
  role: string | undefined,
  sourceWindow: Window,
  pageRoot: ParentNode,
  ownerRoot: HTMLElement,
  signal: AbortSignal | undefined,
  helpers?: FeaturePanelHelpers,
): void {
  const { table, body } = createDataTable(
    [
      t('globalShortcutsManagerShortcutLabel', 'Shortcut'),
      t('globalShortcutsManagerTargetLabel', 'Target'),
      t('globalShortcutsManagerActionsLabel', 'Actions'),
    ],
    {
      caption: t('globalShortcutsManagerTableCaption', 'Global shortcuts for this NetSuite host'),
      document: container.ownerDocument,
    },
  );
  const panelDocument = container.ownerDocument;

  for (const shortcut of shortcuts) {
    const row = panelDocument.createElement('tr');

    const label = panelDocument.createElement('th');
    label.scope = 'row';
    label.textContent = shortcut.label;
    if (shortcut.description) {
      const description = panelDocument.createElement('small');
      description.className = 'muted';
      description.textContent = ` ${shortcut.description}`;
      label.append(panelDocument.createElement('br'), description);
    }

    const target = panelDocument.createElement('td');
    const code = panelDocument.createElement('code');
    code.textContent = shortcut.url;
    target.append(code);

    const actions = panelDocument.createElement('td');
    const open = panelDocument.createElement('button');
    open.type = 'button';
    open.textContent = t('globalShortcutsManagerOpenButton', 'Open');
    open.addEventListener('click', () => {
      void openShortcut(shortcut, pageUrl, role, sourceWindow, pageRoot, ownerRoot, open, signal, helpers);
    });
    const copy = panelDocument.createElement('button');
    copy.type = 'button';
    copy.textContent = t('globalShortcutsManagerCopyUrlButton', 'Copy URL');
    copy.addEventListener('click', () => {
      if (!signal || signal.aborted || !ownerRoot.isConnected || !copy.isConnected || !ownerRoot.contains(copy)) return;
      void panelDocument.defaultView?.navigator.clipboard?.writeText(shortcut.url);
      helpers?.setStatus({ text: t('globalShortcutsManagerCopiedStatus', 'Shortcut URL copied.'), tone: 'success' });
    });
    actions.append(open, copy);

    row.append(label, target, actions);
    body.append(row);
  }

  container.append(table);
}

async function renderGlobalShortcutsManager(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
): Promise<void> {
  helpers?.setStatus?.(t('globalShortcutsManagerCheckingStatus', 'Loading shortcut policy...'));
  const shortcutsJson = await getStoredShortcutsJson(context);

  const panelDocument = container.ownerDocument;
  const pageRoot = context.uiAdapter?.contentDocument ?? panelDocument;
  const hostDocument = context.uiAdapter?.hostDocument ?? panelDocument;
  const sourceWindow = hostDocument.defaultView ?? window;
  const url = context.url || sourceWindow.location.href;
  const visibleContext = buildFeatureExclusionContext(url, pageRoot);
  const parsed = parseGlobalShortcutsJson(shortcutsJson, url);
  const root = panelDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  appendText(root, 'h3', t('featureGlobalShortcutsManagerName', 'Global Shortcuts Manager'));
  appendText(root, 'p', `${t('globalShortcutsManagerCurrentHostLabel', 'Current host')}: ${getHostname(url)}.`, 'muted');
  appendText(
    root,
    'p',
    t(
      'globalShortcutsManagerScopeMessage',
      'Only sanitized same-host NetSuite HTTPS shortcuts are shown. Edit-mode URLs and volatile session parameters are rejected or removed.',
    ),
    'muted',
  );

  if (parsed.errors.length) {
    const errors = panelDocument.createElement('pre');
    errors.style.whiteSpace = 'pre-wrap';
    errors.style.overflowWrap = 'anywhere';
    errors.textContent = parsed.errors.join('\n');
    root.append(errors);
  }

  if (!parsed.shortcuts.length) {
    appendText(root, 'p', t('globalShortcutsManagerEmptyMessage', 'No usable shortcuts are configured yet.'), 'muted');
  } else {
    renderShortcutsTable(
      root,
      parsed.shortcuts,
      url,
      visibleContext.role,
      sourceWindow,
      pageRoot,
      root,
      context.scope?.signal,
      helpers,
    );
  }

  container.textContent = '';
  container.append(root);
  helpers?.setStatus({
    text: parsed.errors.length
      ? t('globalShortcutsManagerInvalidStatus')
      : t('globalShortcutsManagerLoadedStatus'),
    tone: parsed.errors.length ? 'warning' : 'success',
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    import('../../core/ui-kit/workbench').then(({ openWorkbench }) => {
      openWorkbench({ initialFeatureId: GLOBAL_SHORTCUTS_MANAGER_ID, context });
    }).catch(() => undefined);
  },
  renderPanel(container, context, helpers) {
    return renderGlobalShortcutsManager(container, context, helpers);
  },
};

export default entry;

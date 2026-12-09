import { browser } from 'wxt/browser';
import { t } from '../../ui/i18n';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../../core/storage/feature-storage-keys';
import { sha256Hex } from '../../core/security/hash';
import { beginHighRiskAction, authorizeHighRiskDelegation, completeHighRiskAction, type HighRiskAuditEntryV2 } from '../../core/storage/write-power-mode';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getActiveDocument as resolveActiveDocument, getActiveWindow as resolveActiveWindow } from '../../core/dom/document';
import { runFeatureStorageMutation } from '../../core/storage/feature-storage-client';
import { runCollectionStorageMutation } from '../../core/storage/collection-storage-client';
import { createAccountSwitcherDetectedGroupBatches } from '../../core/messaging/collection-storage-mutations';
import { purgeRetiredRoleMenuArtifacts } from '../../core/netsuite/retired-role-menu-artifacts';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  OVERLAY_TOP_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import {
  getCurrentHostAccountCandidate,
  isMyRolesPage,
  isRoleMenuTrigger,
  isRoleSwitcherPopover,
  normalizeText,
  ROLE_ACCOUNT_SWITCHER_OWNER_ATTRIBUTE,
} from '../account-switcher-shared';
import {
  createDefaultAccountSwitcherGroupingConfig,
  parseAccountSwitcherGroupingConfigJson,
  serializeAccountSwitcherGroupingConfig,
  toDetectedAccountSwitcherGroup,
  type AccountSwitcherGroupingConfigV1,
} from '../account-switcher-grouping/config';
import {
  clearRoleAccountSnapshotCache,
  getCachedRoleAccountSnapshot,
  setCachedRoleAccountSnapshot,
} from './cache';
import {
  captureRoleAccountSnapshot,
  createRoleAccountPrincipalFingerprint,
  extractRoleAccountPrincipalLabel,
  sanitizeRoleAccountHref,
  type RoleAccountSwitcherEntryV2,
  type RoleAccountSwitcherSnapshotV3,
} from './model';
import { createRoleAccountSwitcherAccountCatalog } from './account-catalog';
import { RoleAccountSwitcherView } from './view';
import { resolveAccountSwitcherCollapsePolicy } from '../account-switcher-collapse/config';
import accountSwitcherCollapseEntry from '../account-switcher-collapse/module.entry';
import {
  cleanupNextProfileAdapter,
  enhanceNextProfileDialog,
  findNextProfileDialog,
  isNextProfileTrigger,
  NEXT_PROFILE_TRIGGER_SELECTOR,
  type NextProfilePresentation,
} from './next-profile-adapter';

const FEATURE_ID = 'role-account-switcher';
const STYLE_ID = 'nsp-role-account-switcher-capture-style';
const CAPTURE_ATTRIBUTE = 'data-nsp-role-account-capture';
const TRIGGER_SELECTOR = "[data-automation-id='RoleMenuItem'], button[aria-label='Change Role']";
const POPOVER_SELECTOR = "div[data-widget='Popover'], [role='dialog']";
const CAPTURE_TIMEOUT_MS = 3_000;
const STABLE_FOR_MS = 140;
const POSITION_GAP_PX = 8;
const NEXT_PROFILE_DIALOG_CONTENT_SELECTOR = [
  '[data-testid="role-account-switcher-item"]',
  '[aria-label="Roles and accounts selector"]',
].join(', ');

const CAPTURE_STYLE = `
html[${CAPTURE_ATTRIBUTE}="1"] div[data-widget="Popover"]:has(a[href*="/app/login/secure/changerole.nl"]),
html[${CAPTURE_ATTRIBUTE}="1"] div[data-widget="Popover"]:has(a[href*="/app/login/secure/changeaccount.nl"]),
html[${CAPTURE_ATTRIBUTE}="1"] [role="dialog"]:has(a[href*="/app/login/secure/changerole.nl"]),
html[${CAPTURE_ATTRIBUTE}="1"] [role="dialog"]:has(a[href*="/app/login/secure/changeaccount.nl"]) {
  visibility: hidden !important;
  pointer-events: none !important;
}
`;

type RuntimeState = {
  generation: number;
  groupingConfig: AccountSwitcherGroupingConfigV1 | null;
  lease: OverlayLease | null;
  nativePopover: HTMLElement | null;
  positionFrame: number | null;
  preferredWidth: number;
  triggerResizeObserver: ResizeObserver | null;
  trigger: HTMLElement | null;
  view: RoleAccountSwitcherView | null;
};

let enabled = false;
let contextSettings: Record<string, string | number | boolean> = {};
let installed = false;
let observer: MutationObserver | null = null;
let suppressTrigger = false;
let legacyMyRolesWired = false;
let activePageUrl = '';
let runtimeSignal: AbortSignal | null = null;
let runtimeScope: FeatureContext['scope'];
let runtimeUiAdapter: FeatureContext['uiAdapter'];
let activeDocument: Document | null = null;
let pendingNextSwitch: AbortController | null = null;
function cancelNextSwitch(): void {
  const pending = pendingNextSwitch; pendingNextSwitch = null; pending?.abort();
}
let nextPresentation: NextProfilePresentation = {
  colorBadges: true,
  showAccountIds: true,
  showEnvironmentBadges: true,
};
let nextReconcileFrame: number | null = null;
const state: RuntimeState = {
  generation: 0,
  groupingConfig: null,
  lease: null,
  nativePopover: null,
  positionFrame: null,
  preferredWidth: 440,
  triggerResizeObserver: null,
  trigger: null,
  view: null,
};

const getActiveDocument = (): Document => resolveActiveDocument(activeDocument);
const getActiveWindow = (): Window & typeof globalThis => resolveActiveWindow(activeDocument, window);

function ensureCaptureStyle(): void {
  const root = getActiveDocument();
  if (root.getElementById(STYLE_ID)) return;
  const style = root.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CAPTURE_STYLE;
  (root.head ?? root.documentElement).append(style);
}

function findRolePopover(): HTMLElement | null {
  return (Array.from(getActiveDocument().querySelectorAll<HTMLElement>(POPOVER_SELECTOR))
    .find((candidate) => isRoleSwitcherPopover(candidate)) ?? null);
}

function dismissExistingNativeRolePopover(): void {
  const popover = findRolePopover();
  if (!popover) return;
  const trigger = getActiveDocument().querySelector<HTMLElement>(TRIGGER_SELECTOR);
  if (!trigger || !isRoleMenuTrigger(trigger)) return;

  suppressTrigger = true;
  try {
    trigger.click();
  } finally {
    queueMicrotask(() => { suppressTrigger = false; });
  }
}

function findPrincipalElement(trigger: HTMLElement): Element {
  return trigger.querySelector(
    '[data-nsp-principal], [data-header="user-name"], [data-automation-id*="UserName"], [data-automation-id*="userName"]',
  ) ?? trigger;
}

function positionHost(host: HTMLElement, trigger: HTMLElement, preferredWidth = 440): void {
  const targetWindow = getActiveWindow();
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(preferredWidth, Math.max(320, targetWindow.innerWidth - 16));
  const left = Math.max(8, Math.min(targetWindow.innerWidth - width - 8, rect.right - width));
  const preferredTop = rect.bottom + POSITION_GAP_PX;
  const maxTop = Math.max(8, targetWindow.innerHeight - 120);
  const top = Math.min(preferredTop, maxTop);
  Object.assign(host.style, {
    left: `${left}px`,
    position: 'fixed',
    top: `${top}px`,
    width: `${width}px`,
  });
  host.style.setProperty('--switcher-available-height', `${Math.max(104, targetWindow.innerHeight - top - 8)}px`);
}

function cancelPositionTracking(): void {
  if (state.positionFrame !== null) {
    getActiveWindow().cancelAnimationFrame(state.positionFrame);
    state.positionFrame = null;
  }
  state.triggerResizeObserver?.disconnect();
  state.triggerResizeObserver = null;
}

function schedulePositionHost(): void {
  if (state.positionFrame !== null || !state.lease || !state.trigger?.isConnected) return;
  state.positionFrame = getActiveWindow().requestAnimationFrame(() => {
    state.positionFrame = null;
    if (state.lease?.host.isConnected && state.trigger?.isConnected) {
      positionHost(state.lease.host, state.trigger, state.preferredWidth);
    }
  });
}

function observeTriggerGeometry(trigger: HTMLElement): void {
  state.triggerResizeObserver?.disconnect();
  state.triggerResizeObserver = null;
  const Observer = getActiveWindow().ResizeObserver;
  if (typeof Observer !== 'function') return;
  const resizeObserver = new Observer(() => schedulePositionHost());
  state.triggerResizeObserver = resizeObserver;
  resizeObserver.observe(trigger);
}

function closeNativePopover(): void {
  const popover = state.nativePopover ?? findRolePopover();
  if (!popover?.isConnected || !state.trigger?.isConnected) return;
  suppressTrigger = true;
  try {
    state.trigger.click();
  } finally {
    queueMicrotask(() => { suppressTrigger = false; });
  }
}

function restoreNativeVisibility(): void {
  getActiveDocument().documentElement.removeAttribute(CAPTURE_ATTRIBUTE);
  state.nativePopover = null;
}

function disposePopover(options: { focusTrigger?: boolean; preserveNative?: boolean } = {}): void {
  cancelNextSwitch();
  state.generation += 1;
  cancelPositionTracking();
  if (!options.preserveNative) closeNativePopover();
  state.view?.dispose();
  state.view = null;
  state.lease?.release();
  state.lease = null;
  restoreNativeVisibility();
  const trigger = state.trigger;
  state.trigger = null;
  state.preferredWidth = 440;
  if (options.focusTrigger !== false && trigger?.isConnected) {
    trigger.focus({ preventScroll: true });
  }
}

function revealNativeFallback(): void {
  const trigger = state.trigger;
  disposePopover({ focusTrigger: false, preserveNative: true });
  getActiveWindow().setTimeout(() => {
    if (findRolePopover() || !trigger?.isConnected) return;
    suppressTrigger = true;
    try { trigger.click(); } finally { queueMicrotask(() => { suppressTrigger = false; }); }
  }, 0);
}

async function loadPresentation(): Promise<{
  colorBadges: boolean;
  showAccountIds: boolean;
  showEnvironmentBadges: boolean;
}> {
  try {
    const stored = await browser.storage.local.get('featureToggles' as any);
    const toggles = (stored as { featureToggles?: Record<string, boolean> }).featureToggles ?? {};
    return {
      colorBadges: toggles['account-badge-colors'] !== false,
      showAccountIds: toggles['account-id-display'] !== false,
      showEnvironmentBadges: toggles['account-badges'] !== false,
    };
  } catch {
    return { colorBadges: true, showAccountIds: true, showEnvironmentBadges: true };
  }
}

function reconcileNextProfileAdapter(): void {
  if (!enabled) return;
  const root = getActiveDocument();
  const dialog = findNextProfileDialog(root);
  if (!dialog) return;
  enhanceNextProfileDialog(root, dialog, nextPresentation, activePageUrl || root.location.href);
}

function scheduleNextProfileReconciliation(): void {
  if (nextReconcileFrame !== null) return;
  nextReconcileFrame = getActiveWindow().requestAnimationFrame(() => {
    nextReconcileFrame = null;
    reconcileNextProfileAdapter();
  });
}

function nodeMayContainNextProfileSurface(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const element = node as Element;
  return element.matches(NEXT_PROFILE_TRIGGER_SELECTOR)
    || element.matches(NEXT_PROFILE_DIALOG_CONTENT_SELECTOR)
    || element.querySelector(NEXT_PROFILE_TRIGGER_SELECTOR) !== null
    || element.querySelector(NEXT_PROFILE_DIALOG_CONTENT_SELECTOR) !== null;
}

export function mutationMayAffectNextProfileAdapter(record: MutationRecord): boolean {
  const target = record.target.nodeType === Node.ELEMENT_NODE
    ? record.target as Element
    : record.target.parentElement;
  const dialog = target?.closest<HTMLElement>('[role="dialog"]');
  return Boolean(
    target?.matches(NEXT_PROFILE_TRIGGER_SELECTOR)
    || target?.matches(NEXT_PROFILE_DIALOG_CONTENT_SELECTOR)
    || dialog?.querySelector(NEXT_PROFILE_DIALOG_CONTENT_SELECTOR)
    || [...record.addedNodes, ...record.removedNodes].some(nodeMayContainNextProfileSurface),
  );
}

function refreshNextPresentation(): void {
  void loadPresentation().then((presentation) => {
    if (!enabled) return;
    nextPresentation = presentation;
    scheduleNextProfileReconciliation();
  });
}

function resolveGroupingConfig(): AccountSwitcherGroupingConfigV1 | null {
  const raw = contextSettings.configJson;
  return parseAccountSwitcherGroupingConfigJson(typeof raw === 'string' ? raw : '');
}

async function toggleFavorite(groupKey: string): Promise<void> {
  if (!groupKey) return;
  const currentConfig = state.groupingConfig ?? resolveGroupingConfig() ?? createDefaultAccountSwitcherGroupingConfig();
  const favorites = new Set(currentConfig.favorites);
  if (favorites.has(groupKey)) favorites.delete(groupKey); else favorites.add(groupKey);
  const nextConfig = { ...currentConfig, favorites: Array.from(favorites) };
  state.groupingConfig = nextConfig;
  state.view?.updateGroupingConfig(nextConfig);
  const fallbackConfig = serializeAccountSwitcherGroupingConfig(nextConfig);
  await runFeatureStorageMutation({
    fallbackConfig,
    groupKey,
    type: 'account-grouping.favorite-toggle',
  });
}

async function moveGroup(groupKey: string, bucketKey: string): Promise<void> {
  if (!groupKey || !bucketKey) return;
  const currentConfig = state.groupingConfig ?? resolveGroupingConfig() ?? createDefaultAccountSwitcherGroupingConfig();
  const nextConfig = {
    ...currentConfig,
    bucketAssignments: {
      ...currentConfig.bucketAssignments,
      [groupKey]: bucketKey,
    },
  };
  state.groupingConfig = nextConfig;
  state.view?.updateGroupingConfig(nextConfig);
  await runFeatureStorageMutation({
    bucketKey,
    fallbackConfig: serializeAccountSwitcherGroupingConfig(nextConfig),
    groupKey,
    type: 'account-grouping.bucket-assign',
  });
}

async function navigate(entry: RoleAccountSwitcherEntryV2 | { href: string; kind: 'logout' | 'my-roles' }): Promise<void> {
  const targetWindow = getActiveWindow();
  const href = sanitizeRoleAccountHref(entry.href, targetWindow.location.href, entry.kind);
  if (!href) {
    state.view?.setStatus('warning', 'This NetSuite destination is not allowed.');
    return;
  }
  disposePopover({ focusTrigger: false });
  if (entry.kind === 'logout') await clearRoleAccountSnapshotCache();
  targetWindow.location.assign(href);
}

export function handleLaunchAskOracle(): void {
  disposePopover({ focusTrigger: true });
  const targetWindow = getActiveWindow();
  targetWindow.open('/app/askoracle.nl', '_blank');
}

export async function handleSwitchToNetSuiteNext(): Promise<void> {
  if (!enabled || runtimeSignal?.aborted || pendingNextSwitch) return;
  const root = getActiveDocument(), targetWindow = getActiveWindow();
  const sourceUrl = targetWindow.location.href;
  const endpoint = resolveSameOriginNetSuiteHttpsUrl('/api/internal/services/netsuitenext/switch', sourceUrl);
  const trigger = state.trigger ?? root.querySelector<HTMLElement>(TRIGGER_SELECTOR);
  const roleLabel = () => {
    const explicit = root.querySelector<HTMLElement>('[data-role-name], [data-ns-role]');
    return normalizeText(explicit?.getAttribute('data-role-name') ?? explicit?.getAttribute('data-ns-role')
      ?? trigger?.textContent?.split(/\s+[–—-]\s+/).slice(1).join(' — '));
  };
  const role = roleLabel();
  if (!endpoint || !trigger?.isConnected || !role) {
    state.view?.setStatus('warning', t('nextSwitchUnavailable', 'The current session could not be verified. Use the native NetSuite menu.'));
    return;
  }
  const controller = new AbortController(); pendingNextSwitch = controller;
  const signal = runtimeSignal, generation = state.generation, view = state.view;
  const documentRoot = root.documentElement, body = root.body;
  let frame: Element | null;
  try { frame = targetWindow.frameElement; }
  catch { pendingNextSwitch = null; return; }
  const parentDocument = frame?.ownerDocument, parentRoot = parentDocument?.documentElement;
  const parentBody = parentDocument?.body;
  const parentUrl = parentDocument?.defaultView?.location.href;
  const expiresAt = Date.now() + 8_000;
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = targetWindow.setTimeout(abort, 8_000);
  const ownsView = (): boolean => {
    try { return enabled && pendingNextSwitch === controller && !signal?.aborted
      && state.generation === generation && getActiveDocument() === root
      && targetWindow.document === root && targetWindow.location.href === sourceUrl
      && root.documentElement === documentRoot && root.body === body && Boolean(body?.isConnected)
      && trigger.isConnected && trigger.ownerDocument === root && roleLabel() === role
      && (!frame || (frame.isConnected && targetWindow.frameElement === frame
        && (frame as HTMLIFrameElement).contentDocument === root
        && parentDocument?.documentElement === parentRoot && parentDocument?.body === parentBody
        && parentDocument?.defaultView?.location.href === parentUrl));
    } catch { return false; }
  };
  const current = () => ownsView() && !controller.signal.aborted && Date.now() < expiresAt;
  const ready = async (): Promise<boolean> => {
    if (!current()) return false;
    const stored = await browser.storage.local.get(FEATURE_TOGGLES_STORAGE_KEY);
    const toggles = stored?.[FEATURE_TOGGLES_STORAGE_KEY] as Record<string, unknown> | undefined;
    return current() && Boolean(toggles && Object.hasOwn(toggles, FEATURE_ID) && toggles[FEATURE_ID] === true);
  };
  const notice = (key: string, fallback: string) => {
    if (ownsView()) view?.setStatus('warning', t(key, fallback));
  };
  let audit: HighRiskAuditEntryV2 | undefined;
  let requestSent = false;
  const finish = async (status: 'cancelled' | 'error' | 'delegated-unobservable', result: string) => {
    if (!audit) return;
    try { await completeHighRiskAction(audit, { status, result }); }
    catch { notice('nextSwitchAuditPending', 'The session result could not be recorded. Its audit remains pending; no page load is confirmed.'); }
  };
  try {
    if (!await ready()) return;
    view?.setStatus('loading', t('nextSwitchLoading', 'Switching to NetSuite Next…'));
    audit = await beginHighRiskAction({ featureId: FEATURE_ID, actionId: 'switch-to-netsuite-next',
      operation: 'sessionAutomation', riskLevel: 'session', role, pageUrl: sourceUrl,
      targetUrl: endpoint.href, target: 'NetSuite Next session preference',
      safeguards: { backup: { hash: 'not-applicable', state: 'not-applicable' }, dryRun: false,
        payload: { hash: `sha256:${sha256Hex('{"state":true}')}`, marker: 'netsuite-next-switch' } } });
    if (!await ready()) { await finish('cancelled', 'Session owner changed before request.'); return; }
    audit = await authorizeHighRiskDelegation(audit);
    if (!await ready()) { await finish('cancelled', 'Session owner changed before request.'); return; }
    requestSent = true;
    const response = await targetWindow.fetch(endpoint.pathname, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'NSXMLHttpRequest': 'true' },
      body: JSON.stringify({ state: true }),
      signal: controller.signal, redirect: 'error', credentials: 'same-origin',
    });
    if (!response.ok || response.redirected) {
      await finish('error', 'The Next switch endpoint did not acknowledge success; session effects are unconfirmed.');
      notice('nextSwitchHttpFailure', 'NetSuite did not confirm the switch. The current page and cache were retained.');
      return;
    }
    if (!await ready()) { await finish('delegated-unobservable', 'Switch request acknowledged after owner changed; no navigation was delegated.'); return; }
    await finish('delegated-unobservable', 'Switch endpoint acknowledged; Next page load and effective mode remain unobserved.');
    if (!await ready()) return;
    try { targetWindow.localStorage.removeItem('ns-ui-query-cache'); } catch { /* Optional cache; a confirmed HTTP result is retained. */ }
    const loc = new URL(sourceUrl);
    const nextPath = /^\/next(?:\/|$)/.test(loc.pathname) ? loc.pathname : `/next${loc.pathname}`;
    disposePopover({ focusTrigger: false });
    targetWindow.location.assign(`${nextPath}${loc.search}${loc.hash}`);
  } catch {
    await finish(requestSent ? 'delegated-unobservable' : 'error', requestSent
      ? 'Switch transport interrupted; the server may have processed it. No navigation or effective mode is confirmed.'
      : 'Switch was not dispatched because activation or durable audit was unavailable.');
    notice('nextSwitchTransportFailure', 'The switch could not be confirmed. Keep the current page or check the native NetSuite menu.');
  } finally {
    targetWindow.clearTimeout(timer); signal?.removeEventListener('abort', abort);
    if (pendingNextSwitch === controller) pendingNextSwitch = null;
  }
}

function mountPopover(trigger: HTMLElement): number | null {
  if (!enabled || runtimeSignal?.aborted) return null;
  disposePopover({ focusTrigger: false });
  state.trigger = trigger;
  state.preferredWidth = 440;
  const root = getActiveDocument();
  root.documentElement.setAttribute(CAPTURE_ATTRIBUTE, '1');
  try {
    state.lease = claimOverlay({
      document: root,
      owner: FEATURE_ID,
      slot: 'role-account-popover',
      layer: OVERLAY_LAYER.overlay,
      lane: OVERLAY_LANE.free,
      topLayer: OVERLAY_TOP_LAYER.manualPopover,
      onRequestClose: () => disposePopover(),
    });
  } catch {
    state.lease = null;
    restoreNativeVisibility();
    state.trigger = null;
    return null;
  }
  positionHost(state.lease.host, trigger);
  observeTriggerGeometry(trigger);
  state.groupingConfig = resolveGroupingConfig();
  state.view = new RoleAccountSwitcherView(state.lease.host, {
    collapsePolicy: resolveAccountSwitcherCollapsePolicy(contextSettings),
    groupingConfig: state.groupingConfig,
    onClose: () => disposePopover(),
    onFavoriteToggle: (groupKey) => { void toggleFavorite(groupKey); },
    onGroupMove: (groupKey, bucketKey) => { void moveGroup(groupKey, bucketKey); },
    onLaunchAskOracle: handleLaunchAskOracle,
    onNavigate: (entry) => { void navigate(entry); },
    onPreferredWidth: (width) => {
      state.preferredWidth = width;
      if (state.lease?.host.isConnected && state.trigger?.isConnected) {
        positionHost(state.lease.host, state.trigger, width);
      }
    },
    onSwitchToNetSuiteNext: () => { void handleSwitchToNetSuiteNext(); },
    optionsHref: browser.runtime.getURL('/options.html#modules'),
    onUseNative: revealNativeFallback,
    presentation: { colorBadges: true, showAccountIds: true, showEnvironmentBadges: true },
  });
  const generation = ++state.generation;
  void loadPresentation().then((presentation) => {
    if (generation === state.generation) state.view?.updatePresentation(presentation);
  });
  getActiveWindow().requestAnimationFrame(() => state.view?.focus());
  return generation;
}

function maybeExpandAccounts(popover: HTMLElement): void {
  const control = Array.from(popover.querySelectorAll<HTMLElement>('button, [role="button"]'))
    .find((candidate) => /switch to another account/i.test(normalizeText(candidate.textContent)));
  if (!control || control.dataset.nspRoleAccountExpanded === '1') return;
  if (control.getAttribute('aria-expanded') === 'true') return;
  control.dataset.nspRoleAccountExpanded = '1';
  control.click();
}

function waitForStablePopover(generation: number): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    const root = getActiveDocument();
    const targetWindow = getActiveWindow();
    const clock = targetWindow.performance;
    const startedAt = clock.now();
    let lastMutationAt = startedAt;
    let lastEntryCount = -1;
    let expanded = false;
    const Observer = targetWindow.MutationObserver;
    const captureObserver = new Observer(() => { lastMutationAt = clock.now(); });
    captureObserver.observe(root.documentElement, { childList: true, subtree: true });

    const finish = (value: HTMLElement | null) => {
      captureObserver.disconnect();
      resolve(value);
    };
    const poll = () => {
      if (!enabled || generation !== state.generation) { finish(null); return; }
      const popover = findRolePopover();
      if (popover) {
        state.nativePopover = popover;
        if (!expanded) { maybeExpandAccounts(popover); expanded = true; lastMutationAt = clock.now(); }
        const count = popover.querySelectorAll(
          'a[href*="/app/login/secure/changerole.nl"], a[href*="/app/login/secure/changeaccount.nl"]',
        ).length;
        if (count !== lastEntryCount) { lastEntryCount = count; lastMutationAt = clock.now(); }
        if (count > 0 && clock.now() - lastMutationAt >= STABLE_FOR_MS) { finish(popover); return; }
      }
      if (clock.now() - startedAt >= CAPTURE_TIMEOUT_MS) { finish(null); return; }
      targetWindow.setTimeout(poll, 35);
    };
    poll();
  });
}

async function captureAndRender(trigger: HTMLElement): Promise<void> {
  const generation = mountPopover(trigger);
  if (generation === null || !state.view || generation !== state.generation) return;
  const principalLabel = extractRoleAccountPrincipalLabel(findPrincipalElement(trigger));
  const principalFingerprint = await createRoleAccountPrincipalFingerprint(principalLabel);
  const targetWindow = getActiveWindow();
  const accountKey = getCurrentHostAccountCandidate(targetWindow.location.hostname);
  const cached = await getCachedRoleAccountSnapshot({ accountKey, principalFingerprint });
  if (generation !== state.generation || !state.view) return;
  if (cached) state.view.update(cached, 'refreshing');

  const nativePopover = await waitForStablePopover(generation);
  if (generation !== state.generation || !state.view) return;
  if (!nativePopover) {
    if (cached) state.view.update(cached, 'warning'); else revealNativeFallback();
    return;
  }

  const snapshot = captureRoleAccountSnapshot(nativePopover, {
    currentUrl: targetWindow.location.href,
    principalFingerprint,
    principalLabel,
  });
  if (!snapshot) {
    if (cached) state.view.update(cached, 'warning'); else revealNativeFallback();
    return;
  }
  await setCachedRoleAccountSnapshot(snapshot, accountKey);
  void publishCapturedAccounts(snapshot);
  if (generation !== state.generation || !state.view) return;
  state.view.update(snapshot, 'ready');
  closeNativePopover();
  // Keep the native selector hidden while our popover owns the interaction.
  // Redwood can immediately recreate its hover popover while the pointer is
  // still over the trigger; restoring this attribute here would show both.
}

async function publishCapturedAccounts(snapshot: RoleAccountSwitcherSnapshotV3): Promise<void> {
  const catalog = createRoleAccountSwitcherAccountCatalog(snapshot);
  if (!catalog.length) return;
  try {
    await runCollectionStorageMutation({
      entries: catalog,
      type: 'account-grouping.account-catalog-replace',
    });
    const bestByGroup = new Map<string, (typeof catalog)[number]>();
    for (const account of catalog) {
      const current = bestByGroup.get(account.groupKey);
      if (!current || account.sortPriority < current.sortPriority) {
        bestByGroup.set(account.groupKey, account);
      }
    }
    const groups = Array.from(bestByGroup.values()).map((account) =>
      toDetectedAccountSwitcherGroup(
        { key: account.groupKey, label: account.groupLabel },
        account.accountId,
      ),
    );
    for (const batch of createAccountSwitcherDetectedGroupBatches(groups)) {
      await runCollectionStorageMutation({
        groups: batch,
        type: 'account-grouping.detected-groups-merge',
      });
    }
  } catch {
    // The live popup remains usable; importing is a secondary convenience path.
  }
}

function onDocumentClick(event: MouseEvent): void {
  if (!enabled) return;
  const target = event.target as Element | null;
  const nextTrigger = target?.closest<HTMLElement>(NEXT_PROFILE_TRIGGER_SELECTOR);
  if (isNextProfileTrigger(nextTrigger ?? null)) {
    // NetSuite Next exposes role changes as native Oracle actions without safe
    // changerole/changeaccount URLs. Preserve that menu and enhance it in place.
    scheduleNextProfileReconciliation();
    getActiveWindow().setTimeout(() => scheduleNextProfileReconciliation(), 80);
    return;
  }
  const trigger = target?.closest<HTMLElement>(TRIGGER_SELECTOR);
  if (trigger && isRoleMenuTrigger(trigger)) {
    if (suppressTrigger) return;
    if (state.view) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    ensureCaptureStyle();
    getActiveDocument().documentElement.setAttribute(CAPTURE_ATTRIBUTE, '1');
    void captureAndRender(trigger);
    return;
  }
  const insideCustomPopover = state.lease
    ? event.composedPath().includes(state.lease.host) || (target ? state.lease.host.contains(target) : false)
    : false;
  const nativePopover = target?.closest<HTMLElement>(POPOVER_SELECTOR);
  const insideNativeRolePopover = Boolean(nativePopover && isRoleSwitcherPopover(nativePopover));
  // Native account expansion is deliberately invoked during capture. It is
  // source-data activity, not an outside click that should dismiss our owner.
  if (state.view && insideNativeRolePopover) return;
  if (state.view && state.lease && !insideCustomPopover) {
    disposePopover({ focusTrigger: false });
  }
}

function onDocumentPointerOver(event: PointerEvent): void {
  if (!enabled || state.view || suppressTrigger) return;
  const target = event.target as Element | null;
  const trigger = target?.closest<HTMLElement>(TRIGGER_SELECTOR);
  if (!trigger || !isRoleMenuTrigger(trigger)) return;
  ensureCaptureStyle();
  getActiveDocument().documentElement.setAttribute(CAPTURE_ATTRIBUTE, '1');
  void captureAndRender(trigger);
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && state.view) disposePopover();
}

function reconcileTriggerAfterMutation(): void {
  if (!state.trigger || state.trigger.isConnected) return;
  const replacement = getActiveDocument().querySelector<HTMLElement>(TRIGGER_SELECTOR);
  if (replacement && isRoleMenuTrigger(replacement)) {
    state.trigger = replacement;
    observeTriggerGeometry(replacement);
    schedulePositionHost();
    return;
  }
  disposePopover({ focusTrigger: false });
}

function install(): void {
  if (installed) return;
  const root = getActiveDocument();
  const targetWindow = getActiveWindow();
  root.documentElement.setAttribute(ROLE_ACCOUNT_SWITCHER_OWNER_ATTRIBUTE, '1');
  // A previous content-script realm may have left an annotated native menu open.
  // Close it through NetSuite's own trigger so the fallback is recreated pristine.
  dismissExistingNativeRolePopover();
  ensureCaptureStyle();
  root.addEventListener('click', onDocumentClick, true);
  root.addEventListener('pointerover', onDocumentPointerOver, true);
  root.addEventListener('keydown', onDocumentKeyDown, true);
  targetWindow.addEventListener('resize', onViewportChange);
  targetWindow.addEventListener('scroll', onViewportChange, true);
  const Observer = targetWindow.MutationObserver;
  const documentObserver = new Observer((records) => {
    const triggerWasRemoved = Boolean(state.trigger && !state.trigger.isConnected);
    const overlayWasRemoved = Boolean(state.lease && !state.lease.host.isConnected);
    const nextProfileChanged = records.some(mutationMayAffectNextProfileAdapter);
    const hasOpenCustomPopover = Boolean(state.lease?.host.isConnected && state.trigger?.isConnected);
    if (!triggerWasRemoved && !overlayWasRemoved && !nextProfileChanged && !hasOpenCustomPopover) return;

    if (triggerWasRemoved) reconcileTriggerAfterMutation();
    if (overlayWasRemoved) disposePopover({ focusTrigger: false });
    if (hasOpenCustomPopover) schedulePositionHost();
    if (nextProfileChanged) scheduleNextProfileReconciliation();
  });
  observer = documentObserver;
  documentObserver.observe(root.documentElement, { childList: true, subtree: true });
  installed = true;
}

function onViewportChange(): void {
  schedulePositionHost();
}

function uninstall(): void {
  if (!installed) return;
  const root = getActiveDocument();
  const targetWindow = getActiveWindow();
  root.removeEventListener('click', onDocumentClick, true);
  root.removeEventListener('pointerover', onDocumentPointerOver, true);
  root.removeEventListener('keydown', onDocumentKeyDown, true);
  targetWindow.removeEventListener('resize', onViewportChange);
  targetWindow.removeEventListener('scroll', onViewportChange, true);
  observer?.disconnect();
  observer = null;
  if (nextReconcileFrame !== null) {
    targetWindow.cancelAnimationFrame(nextReconcileFrame);
    nextReconcileFrame = null;
  }
  cleanupNextProfileAdapter(root);
  cancelPositionTracking();
  root.getElementById(STYLE_ID)?.remove();
  installed = false;
}

function invalidateRuntimeBindings(): void {
  cancelNextSwitch();
  enabled = false;
  state.generation += 1;
  const root = getActiveDocument();
  const targetWindow = getActiveWindow();
  root.removeEventListener('click', onDocumentClick, true);
  root.removeEventListener('pointerover', onDocumentPointerOver, true);
  root.removeEventListener('keydown', onDocumentKeyDown, true);
  targetWindow.removeEventListener('resize', onViewportChange);
  targetWindow.removeEventListener('scroll', onViewportChange, true);
  observer?.disconnect();
  observer = null;
  if (nextReconcileFrame !== null) {
    targetWindow.cancelAnimationFrame(nextReconcileFrame);
    nextReconcileFrame = null;
  }
  cleanupNextProfileAdapter(root);
  cancelPositionTracking();
  root.documentElement.removeAttribute(CAPTURE_ATTRIBUTE);
  root.documentElement.removeAttribute(ROLE_ACCOUNT_SWITCHER_OWNER_ATTRIBUTE);
  root.getElementById(STYLE_ID)?.remove();
  installed = false;
  state.view?.dispose();
  state.view = null;
  state.lease?.release();
  state.lease = null;
  state.nativePopover = null;
  state.trigger = null;
  state.preferredWidth = 440;
  runtimeSignal = null;
  runtimeScope = undefined;
  runtimeUiAdapter = undefined;
}

function wireMyRolesPage(): void {
  const root = getActiveDocument();
  if (legacyMyRolesWired || !isMyRolesPage(root.location.pathname)) return;
  legacyMyRolesWired = true;
  purgeRetiredRoleMenuArtifacts(root);
  const context: FeatureContext = {
    scope: runtimeScope,
    settings: { ...contextSettings, __canonicalMyRolesOnly: true },
    uiAdapter: runtimeUiAdapter,
    url: root.location.href,
  };
  // Collapse is the sole native My Roles renderer. It already owns grouping,
  // favorites, badges and collapse policy; running the three retired entries
  // together produced duplicate headers and competing row visibility.
  void accountSwitcherCollapseEntry.onEnable?.(context);
}

function unwireMyRolesPage(): void {
  if (!legacyMyRolesWired) return;
  legacyMyRolesWired = false;
  const root = getActiveDocument();
  const context: FeatureContext = {
    settings: { ...contextSettings, __canonicalMyRolesOnly: true },
    uiAdapter: runtimeUiAdapter,
    url: root.location.href,
  };
  void accountSwitcherCollapseEntry.onDisable?.(context);
}

const entry: FeatureEntry = {
  onEnable(context: FeatureContext) {
    if (installed || activeDocument) invalidateRuntimeBindings();
    activeDocument = context.uiAdapter?.hostDocument ?? document;
    enabled = true;
    runtimeSignal = context.scope?.signal ?? null;
    runtimeScope = context.scope;
    runtimeUiAdapter = context.uiAdapter;
    contextSettings = context.settings ?? {};
    activePageUrl = context.url;
    getActiveDocument().documentElement.removeAttribute(CAPTURE_ATTRIBUTE);
    install();
    refreshNextPresentation();
    context.scope?.add(() => {
      unwireMyRolesPage();
      invalidateRuntimeBindings();
    });
    if (isMyRolesPage(getActiveDocument().location.pathname)) wireMyRolesPage();
  },
  onDisable() {
    enabled = false;
    unwireMyRolesPage();
    disposePopover({ focusTrigger: false });
    uninstall();
    contextSettings = {};
    state.groupingConfig = null;
    getActiveDocument().documentElement.removeAttribute(ROLE_ACCOUNT_SWITCHER_OWNER_ATTRIBUTE);
    activePageUrl = '';
    runtimeSignal = null;
    runtimeScope = undefined;
    runtimeUiAdapter = undefined;
    activeDocument = null;
  },
  onPageLoad(context: FeatureContext) {
    const nextDocument = context.uiAdapter?.hostDocument ?? document;
    if (activeDocument && activeDocument !== nextDocument) {
      unwireMyRolesPage();
      invalidateRuntimeBindings();
      activeDocument = nextDocument;
      enabled = true;
      runtimeSignal = context.scope?.signal ?? null;
      runtimeScope = context.scope;
      install();
    } else {
      activeDocument = nextDocument;
    }
    runtimeUiAdapter = context.uiAdapter;
    const pageChanged = Boolean(activePageUrl && activePageUrl !== context.url);
    activePageUrl = context.url;
    contextSettings = context.settings ?? {};
    refreshNextPresentation();
    state.groupingConfig = resolveGroupingConfig();
    if (pageChanged) disposePopover({ focusTrigger: false });
    else if (state.groupingConfig) state.view?.updateGroupingConfig(state.groupingConfig);
    if (isMyRolesPage(getActiveDocument().location.pathname)) {
      if (legacyMyRolesWired) {
        void accountSwitcherCollapseEntry.onPageLoad?.({
          ...context,
          settings: { ...context.settings, __canonicalMyRolesOnly: true },
        });
      } else wireMyRolesPage();
    } else unwireMyRolesPage();
  },
};

export default entry;

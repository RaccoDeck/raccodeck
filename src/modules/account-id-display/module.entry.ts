import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getActiveDocument as resolveActiveDocument, getActiveWindow as resolveActiveWindow } from '../../core/dom/document';
import { runRegisteredCleanup } from '../../core/lifecycle-scope-utils';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import {
  extractAccountGroupCandidateFromHref,
  findVisibleRoleSwitcherPopovers,
  getCurrentHostAccountCandidate,
  getMyRolesAccountId,
  getMyRolesAccountRows,
  getMyRolesRowAccountLabel,
  getMyRolesRowEnvironmentLabel,
  getRoleAccountItems,
  isMyRolesPage,
  isRoleMenuTrigger,
  isRoleAccountSwitcherOwnerActive,
  mutationIncludesAccountSwitcherNode,
  parseAccountEnvironment,
  normalizeText,
  createAnimationFramePassScheduler,
  createAccountSwitcherObserverBurst,
  requestAccountSwitcherPasses,
} from '../account-switcher-shared';

const BADGE_SELECTOR = '[data-nsp-account-id-badge="1"]';
const COPY_SELECTOR = '[data-nsp-account-id-copy="1"]';
const DEFAULT_SETTINGS = {
  detachedCopyButton: true,
};

let enabled = false;
let documentObserver: MutationObserver | null = null;
const observerBurst = createAccountSwitcherObserverBurst();
let detachedCopyButtonEnabled = DEFAULT_SETTINGS.detachedCopyButton;
let activeDocument: Document | null = null;
let activeBridge: NativeStyleBridge | null = null;
const getActiveDocument = (): Document => resolveActiveDocument(activeDocument);
const getActiveWindow = (): Window => resolveActiveWindow(activeDocument, window);

function isSwitchAccountLink(link: HTMLAnchorElement | null): boolean {
  if (!link) return false;
  const href = link.getAttribute('href') ?? '';
  return href.includes('/app/login/secure/changeaccount.nl');
}

function isRoleSwitchLink(link: HTMLAnchorElement | null): boolean {
  if (!link) return false;
  const href = link.getAttribute('href') ?? '';
  return href.includes('/app/login/secure/changerole.nl');
}

function extractCompanyIdFromHref(href: string): string | null {
  try {
    const url = new URL(href, getActiveDocument().location.origin);
    const company = url.searchParams.get('company');
    return company && company.trim().length > 0 ? company.trim() : null;
  } catch {
    const match = href.match(/[?&]company=([^&#]+)/i);
    return match ? decodeURIComponent(match[1]) : null;
  }
}

function extractLeadingAccountId(label: string): string | null {
  const match = normalizeText(label).match(/(\d{5,})/);
  return match ? match[1] : null;
}

async function copyAccountId(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    return;
  } catch {
    const root = getActiveDocument();
    const textarea = root.createElement('textarea');
    textarea.value = value;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    root.body.appendChild(textarea);
    textarea.select();
    root.execCommand('copy');
    textarea.remove();
  }
}

function getCopyActionLabel(accountId?: string): string {
  return accountId ? `Copy Account ${accountId}` : 'Copy Account ID';
}

function getCopiedActionLabel(accountId?: string): string {
  return accountId ? `Copied Account ${accountId}` : 'Copied Account ID';
}

function createCopyButtonLabel(accountId?: string): HTMLSpanElement {
  const label = getActiveDocument().createElement('span');
  activeBridge?.mark(label);
  label.setAttribute('data-nsp-account-id-copy-label', '1');
  label.textContent = getCopyActionLabel(accountId);
  return label;
}

function decorateCopyButton(button: HTMLButtonElement, accountId?: string): HTMLButtonElement {
  const label = getCopyActionLabel(accountId);
  button.setAttribute('data-nsp-account-id-copy', '1');
  button.setAttribute('aria-label', label);
  button.title = label;
  button.replaceChildren(createCopyButtonLabel(accountId));
  return button;
}

function showCopyFeedback(button: HTMLButtonElement, accountId: string): void {
  const existingTimer = Number.parseInt(button.dataset.nspCopyResetTimer ?? '', 10);
  const targetWindow = button.ownerDocument.defaultView ?? getActiveWindow();
  if (Number.isFinite(existingTimer)) targetWindow.clearTimeout(existingTimer);

  button.setAttribute('data-nsp-copy-state', 'copied');
  button.setAttribute('aria-label', getCopiedActionLabel(accountId));
  button.title = getCopiedActionLabel(accountId);

  const resetTimer = targetWindow.setTimeout(() => {
    const label = getCopyActionLabel(accountId);
    button.removeAttribute('data-nsp-copy-state');
    button.setAttribute('aria-label', label);
    button.title = label;
    delete button.dataset.nspCopyResetTimer;
  }, 1400);
  button.dataset.nspCopyResetTimer = String(resetTimer);
}

function ensureAccountIdDisplayStyles(root: Document = getActiveDocument()): void {
  if (activeBridge) return;
  activeBridge = createNativeStyleBridge({
    moduleId: 'account-id-display',
    document: root,
    css: `
[data-nsp-account-id-display][data-nsp-account-id-badge="1"] {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid rgba(59, 130, 246, 0.3);
  background: rgba(59, 130, 246, 0.08);
  color: #1e3a8a;
  font-size: 11px;
  line-height: 14px;
  font-weight: 600;
}

[data-nsp-account-id-display][data-nsp-account-id-copy="1"] {
  align-items: center;
  background: #ffffff;
  border: 1px solid rgba(59, 130, 246, 0.32);
  border-radius: 999px;
  box-sizing: border-box;
  color: #1d4ed8;
  cursor: pointer;
  display: inline-flex;
  flex: 0 0 auto;
  height: 18px;
  justify-content: center;
  padding: 0;
  position: relative;
  width: 18px;
}

[data-nsp-account-id-display][data-nsp-account-id-copy="1"]:hover {
  background: rgba(59, 130, 246, 0.08);
  border-color: rgba(37, 99, 235, 0.5);
  color: #1e40af;
}

[data-nsp-account-id-display][data-nsp-account-id-copy="1"]::before,
[data-nsp-account-id-display][data-nsp-account-id-copy="1"]::after {
  border: 1.5px solid currentColor;
  border-radius: 2px;
  box-sizing: border-box;
  content: "";
  height: 8px;
  position: absolute;
  width: 8px;
}

[data-nsp-account-id-display][data-nsp-account-id-copy="1"]::before {
  transform: translate(-1px, -1px);
}

[data-nsp-account-id-display][data-nsp-account-id-copy="1"]::after {
  background: #ffffff;
  transform: translate(2px, 2px);
}

[data-nsp-account-id-display][data-nsp-account-id-copy="1"]:hover::after {
  background: #eff6ff;
}

[data-nsp-account-id-display][data-nsp-account-id-copy="1"][data-nsp-copy-state="copied"] {
  background: #188038;
  border-color: #188038;
  color: #ffffff;
}

[data-nsp-account-id-display][data-nsp-account-id-copy="1"][data-nsp-copy-state="copied"]::before {
  border-color: currentColor;
  border-style: solid;
  border-width: 0 2px 2px 0;
  height: 9px;
  transform: rotate(45deg) translate(-1px, -1px);
  width: 5px;
}

[data-nsp-account-id-display][data-nsp-account-id-copy="1"][data-nsp-copy-state="copied"]::after {
  display: none;
}

[data-nsp-account-id-display][data-nsp-current-account-copy-row="1"] {
  align-items: center;
  box-sizing: border-box;
  display: flex;
  gap: 8px;
  min-width: 0;
  padding-right: 34px !important;
  position: relative;
}

[data-nsp-account-id-display][data-nsp-current-account-copy-row="1"] > button[data-nsp-account-id-copy="1"] {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
}

[data-nsp-account-id-display][data-nsp-account-id-copy-label="1"] {
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  height: 1px;
  overflow: hidden;
  position: absolute;
  white-space: nowrap;
  width: 1px;
}

div[data-widget="GridRowSegment"] [data-nsp-account-id-display][data-nsp-account-id-badge="1"] {
  margin-left: 6px;
}
`,
  });
}

function makeBadge(accountId: string, includeCopyButton = true): HTMLSpanElement {
  const root = getActiveDocument();
  const badge = root.createElement('span');
  activeBridge?.mark(badge);
  badge.setAttribute('data-nsp-account-id-badge', '1');
  badge.setAttribute('data-nsp-account-id-value', accountId);

  const valueNode = root.createElement('span');
  valueNode.textContent = accountId;
  badge.appendChild(valueNode);

  if (includeCopyButton) {
    const copyButton = root.createElement('button');
    activeBridge?.mark(copyButton);
    copyButton.type = 'button';
    badge.appendChild(decorateCopyButton(copyButton, accountId));
  }
  return badge;
}

function createDetachedCopyButton(accountId: string): HTMLButtonElement {
  const button = getActiveDocument().createElement('button');
  activeBridge?.mark(button);
  button.type = 'button';
  button.setAttribute('data-nsp-account-id-value', accountId);
  return decorateCopyButton(button, accountId);
}

function getMenuItemControlHost(item: HTMLElement): HTMLElement {
  return (
    (item.querySelector('div[data-widget="StackPanel"]') as HTMLElement | null) ??
    (item.querySelector('div[data-widget="MenuItemContent"]') as HTMLElement | null) ??
    item
  );
}

function ensureDetachedCopyButton(host: HTMLElement, accountId: string): HTMLButtonElement {
  const existingButtons = Array.from(host.querySelectorAll(COPY_SELECTOR)) as HTMLButtonElement[];
  const button = existingButtons[0] ?? createDetachedCopyButton(accountId);
  existingButtons.slice(1).forEach((duplicate) => duplicate.remove());
  decorateCopyButton(button, accountId);
  button.setAttribute('data-nsp-account-id-value', accountId);
  if (button.parentElement !== host) host.appendChild(button);
  return button;
}

function removeCopyButtons(root: ParentNode): void {
  root.querySelectorAll(COPY_SELECTOR).forEach((button) => button.remove());
}

function resolveDetachedCopyButtonSetting(
  settings: Record<string, string | number | boolean> | undefined,
): boolean {
  const value = settings?.detachedCopyButton;
  return typeof value === 'boolean' ? value : DEFAULT_SETTINGS.detachedCopyButton;
}

function ensureCopyHandlers(root: ParentNode): void {
  const copyButtons = root.querySelectorAll(COPY_SELECTOR) as NodeListOf<HTMLButtonElement>;
  copyButtons.forEach((button) => {
    if (button.dataset.nspCopyBound === '1') return;

    button.dataset.nspCopyBound = '1';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();

      const copyButton = event.currentTarget as HTMLButtonElement;
      const badge = copyButton.closest(BADGE_SELECTOR) as HTMLElement | null;
      const value =
        copyButton.getAttribute('data-nsp-account-id-value') ??
        badge?.getAttribute('data-nsp-account-id-value') ??
        '';
      if (!value) return;

      copyAccountId(value)
        .then(() => showCopyFeedback(copyButton, value))
        .catch(() => {
          // no-op
        });
    });
  });
}

function installCaptureGuard(root: Document): void {
  const shouldGuard = (target: Element | null) => !!target?.closest(COPY_SELECTOR);

  const halt = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    (event as Event & { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
  };

  const onCapturePointerDown = (event: Event) => {
    const target = event.target as Element | null;
    if (!shouldGuard(target)) return;
    halt(event);
  };

  const onCaptureMouseDown = (event: Event) => {
    const target = event.target as Element | null;
    if (!shouldGuard(target)) return;
    halt(event);
  };

  const onCaptureClick = (event: Event) => {
    const target = event.target as Element | null;
    if (!shouldGuard(target)) return;
    event.preventDefault();
  };

  const onCaptureKeyDown = (event: KeyboardEvent) => {
    const target = event.target as Element | null;
    if (!shouldGuard(target)) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
  };

  const onCaptureKeyUp = (event: KeyboardEvent) => {
    const target = event.target as Element | null;
    if (!shouldGuard(target)) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
  };

  root.addEventListener('pointerdown', onCapturePointerDown, true);
  root.addEventListener('mousedown', onCaptureMouseDown, true);
  root.addEventListener('click', onCaptureClick, true);
  root.addEventListener('keydown', onCaptureKeyDown, true);
  root.addEventListener('keyup', onCaptureKeyUp, true);

  (installCaptureGuard as unknown as { cleanup?: () => void }).cleanup = () => {
    root.removeEventListener('pointerdown', onCapturePointerDown, true);
    root.removeEventListener('mousedown', onCaptureMouseDown, true);
    root.removeEventListener('click', onCaptureClick, true);
    root.removeEventListener('keydown', onCaptureKeyDown, true);
    root.removeEventListener('keyup', onCaptureKeyUp, true);
  };
}

function uninstallCaptureGuard(): void {
  const cleanup = (installCaptureGuard as unknown as { cleanup?: () => void }).cleanup;
  cleanup?.();
  (installCaptureGuard as unknown as { cleanup?: () => void }).cleanup = undefined;
}

function annotateMenuItem(item: HTMLElement): void {
  const link = item.querySelector('a') as HTMLAnchorElement | null;
  if (isRoleSwitchLink(link)) {
    removeCopyButtons(item);
    return;
  }
  if (!isSwitchAccountLink(link) || !link) return;

  const href = link.getAttribute('href') ?? '';
  const accountId =
    extractAccountGroupCandidateFromHref(href) ??
    extractCompanyIdFromHref(href) ??
    getCurrentHostAccountCandidate(getActiveDocument().location.hostname);
  if (!accountId) return;

  item.setAttribute('data-nsp-account-id-row', '1');
  const host = getMenuItemControlHost(item);
  if (detachedCopyButtonEnabled) {
    ensureDetachedCopyButton(host, accountId);
  } else {
    const parsedEnv = parseAccountEnvironment(accountId);
    const badge = makeBadge(accountId, true);
    if (parsedEnv.env !== 'OTHER') {
      badge.setAttribute('data-nsp-env', parsedEnv.env);
    }

    host.appendChild(badge);
  }
}

function isCurrentAccountLabelCandidate(node: HTMLElement): boolean {
  if (node.querySelector('a[href], button, input, select, textarea')) return false;
  const text = normalizeText(node.textContent);
  if (!text) return false;
  if (/^(?:log out|view my roles?|switch to another account|switch company|current roles?)$/i.test(text)) return false;
  if (/search roles\/accounts/i.test(text)) return false;
  return text.length <= 120;
}

function findCurrentAccountLabelNode(popover: HTMLElement): HTMLElement | null {
  const currentHeader = popover.querySelector(
    '[data-nsp-switcher-header-kind="bucket"][data-nsp-switcher-bucket="__current-roles__"]',
  ) as HTMLElement | null;

  let cursor = currentHeader?.nextElementSibling as HTMLElement | null;
  while (cursor) {
    if (cursor.matches('div[data-widget="MenuItem"], [role="menuitem"], li')) break;
    if (cursor.querySelector('a[href*="/app/login/secure/changerole.nl"], a[href*="/app/login/secure/changeaccount.nl"]')) break;
    if (cursor.hasAttribute('data-nsp-switcher-other-accounts-toggle')) break;
    if (isCurrentAccountLabelCandidate(cursor)) return cursor;
    cursor = cursor.nextElementSibling as HTMLElement | null;
  }

  const firstRoleLink = popover.querySelector('a[href*="/app/login/secure/changerole.nl"]') as HTMLAnchorElement | null;
  cursor = firstRoleLink?.closest('div[data-widget="MenuItem"], [role="menuitem"], li')?.previousElementSibling as
    | HTMLElement
    | null;
  while (cursor) {
    if (cursor.hasAttribute('data-nsp-switcher-group-header')) break;
    if (isCurrentAccountLabelCandidate(cursor)) return cursor;
    cursor = cursor.previousElementSibling as HTMLElement | null;
  }

  return null;
}

function annotateCurrentAccountCopy(popover: HTMLElement): void {
  const accountId = getCurrentHostAccountCandidate(getActiveDocument().location.hostname);
  if (!accountId) return;

  const labelNode = findCurrentAccountLabelNode(popover);
  if (!labelNode) return;

  labelNode.setAttribute('data-nsp-current-account-copy-row', '1');
  activeBridge?.mark(labelNode);
  ensureDetachedCopyButton(labelNode, accountId);
}

function annotateAccountIdPopovers(): void {
  const root = getActiveDocument();
  if (isRoleAccountSwitcherOwnerActive(root)) return;
  const popovers = findVisibleRoleSwitcherPopovers(root);

  for (const popover of popovers) {
    const items = getRoleAccountItems(popover);
    items.forEach((item) => annotateMenuItem(item));
    annotateCurrentAccountCopy(popover);
    ensureCopyHandlers(popover);
  }
}

function annotateMyRolesRows(): void {
  const root = getActiveDocument();
  if (!isMyRolesPage(root.location.pathname)) return;

  const rows = getMyRolesAccountRows(root);

  for (const row of rows) {
    const accountCell = row.querySelector(
      'div[data-widget="TemplatedCell"][data-index="0"]',
    ) as HTMLElement | null;
    if (!accountCell || accountCell.querySelector(BADGE_SELECTOR)) continue;

    const accountButton = accountCell.querySelector('button[data-widget="Button"]') as HTMLButtonElement | null;
    if (!accountButton) continue;

    const accountId =
      getMyRolesAccountId(
        getMyRolesRowAccountLabel(row),
        getMyRolesRowEnvironmentLabel(row),
      ) ?? extractLeadingAccountId(accountButton.textContent ?? '');
    if (!accountId) continue;

    const badge = makeBadge(accountId);
    accountButton.insertAdjacentElement('afterend', badge);
  }

  ensureCopyHandlers(root);
}

const scheduleAnnotationPass = createAnimationFramePassScheduler(
  getActiveWindow,
  () => enabled,
  () => {
    annotateAccountIdPopovers();
    annotateMyRolesRows();
  },
);

let cancelAnnotationPasses: (() => void) | undefined;

const requestAnnotationPasses = (): void => {
  cancelAnnotationPasses?.();
  cancelAnnotationPasses = requestAccountSwitcherPasses(scheduleAnnotationPass, getActiveWindow());
};

function installObserver(root: Document): void {
  if (documentObserver) return;

  const Observer = root.defaultView?.MutationObserver ?? MutationObserver;
  documentObserver = new Observer((mutations) => {
    if (!observerBurst.isActive() && !mutationIncludesAccountSwitcherNode(mutations)) return;
    requestAnnotationPasses();
  });

  documentObserver.observe(root.body, {
    childList: true,
    subtree: true,
  });

  observerBurst.setActive(false);
}

function installInteractionBoost(root: Document): void {
  const onInteraction = (event: Event) => {
    if (!enabled) return;

    const target = event.target as Element | null;
    if (!target) return;

    const triggerSelector =
      event.type === 'mouseover'
        ? 'button[data-automation-id="RoleMenuItem"], button[data-widget="MenuButton"], div[data-widget="GridRowSegment"] button[data-widget="Button"]'
        : 'button[data-automation-id="RoleMenuItem"], button[data-widget="MenuButton"], div[data-widget="MenuItem"], div[data-widget="GridRowSegment"] button[data-widget="Button"]';
    const trigger = target.closest(triggerSelector);

    if (!trigger && !isMyRolesPage(root.location.pathname)) return;

    observerBurst.setActive(true);
    scheduleAnnotationPass();

    (root.defaultView ?? getActiveWindow()).setTimeout(() => {
      observerBurst.setActive(false);
    }, 2500);
  };

  root.addEventListener('click', onInteraction, true);
  root.addEventListener('mouseover', onInteraction, true);

  (installInteractionBoost as unknown as { cleanup?: () => void }).cleanup = () => {
    root.removeEventListener('click', onInteraction, true);
    root.removeEventListener('mouseover', onInteraction, true);
  };
}

const uninstallInteractionBoost = (): void => runRegisteredCleanup(installInteractionBoost as unknown as { cleanup?: () => void });

function removeInjectedArtifacts(root: Document | null): void {
  if (!root) return;
  const badges = root.querySelectorAll(BADGE_SELECTOR);
  badges.forEach((badge) => badge.remove());

  const detachedCopyButtons = root.querySelectorAll(COPY_SELECTOR);
  detachedCopyButtons.forEach((button) => button.remove());

  root.querySelectorAll('[data-nsp-account-id-row]').forEach((node) => {
    node.removeAttribute('data-nsp-account-id-row');
  });
  root.querySelectorAll('[data-nsp-current-account-copy-row]').forEach((node) => {
    node.removeAttribute('data-nsp-current-account-copy-row');
  });

  activeBridge?.destroy();
  activeBridge = null;
}

function disableAccountIdDisplayRuntime(): void {
  enabled = false;
  cancelAnnotationPasses?.();
  cancelAnnotationPasses = undefined;
  scheduleAnnotationPass.cancel();
  observerBurst.setActive(false);
  uninstallCaptureGuard();
  uninstallInteractionBoost();

  if (documentObserver) {
    documentObserver.disconnect();
    documentObserver = null;
  }

  removeInjectedArtifacts(activeDocument);
  activeDocument = null;
  detachedCopyButtonEnabled = DEFAULT_SETTINGS.detachedCopyButton;
}

function configureAccountIdDisplayRuntime(context: FeatureContext): Document {
  activeDocument = context.uiAdapter?.hostDocument ?? document;
  detachedCopyButtonEnabled = resolveDetachedCopyButtonSetting(context.settings);
  return activeDocument;
}

const entry: FeatureEntry = {
  onEnable(context) {
    disableAccountIdDisplayRuntime();
    enabled = true;
    const root = configureAccountIdDisplayRuntime(context);
    ensureAccountIdDisplayStyles(root);
    installCaptureGuard(root);
    installObserver(root);
    installInteractionBoost(root);
    requestAnnotationPasses();
    context.scope?.add(disableAccountIdDisplayRuntime);
  },
  onDisable() {
    disableAccountIdDisplayRuntime();
  },
  onPageLoad(context) {
    const nextDocument = context.uiAdapter?.hostDocument ?? document;
    if (activeDocument !== nextDocument) {
      disableAccountIdDisplayRuntime();
      enabled = true;
      const root = configureAccountIdDisplayRuntime(context);
      ensureAccountIdDisplayStyles(root);
      installCaptureGuard(root);
      installObserver(root);
      installInteractionBoost(root);
    } else {
      configureAccountIdDisplayRuntime(context);
      ensureAccountIdDisplayStyles(nextDocument);
    }
    annotateAccountIdPopovers();
    annotateMyRolesRows();
  },
};

export default entry;

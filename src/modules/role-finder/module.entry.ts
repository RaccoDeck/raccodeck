import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getActiveDocument as resolveActiveDocument, getActiveWindow as resolveActiveWindow } from '../../core/dom/document';
import { resolvePlacementMode as resolvePlacementModeSetting } from '../../core/utils/settings';
import {
  findVisibleRoleSwitcherPopovers,
  getCleanAccountSwitcherText,
  getFirstRoleAccountItem,
  getRoleAccountItems,
  isMyRolesPage,
  isRoleMenuTrigger,
  isRoleSwitcherPopover,
  mutationIncludesAccountSwitcherNode,
  normalizeText,
  scheduleDeferredPass,
} from '../account-switcher-shared';
import { t } from '../../ui/i18n';

const HOST_SELECTOR = '[data-nsp-role-finder-host="1"]';
const INPUT_SELECTOR = '[data-nsp-role-finder-input="1"]';
const MY_ROLES_HOST_ID = 'nsp-role-finder-myroles-host';
const MY_ROLES_INPUT_ID = 'nsp-role-finder-myroles-input';
const ITEM_SELECTOR = 'div[data-widget="MenuItem"]';
const COLLAPSE_ACTIVE_ATTR = 'data-nsp-switcher-collapse-active';
const DEFAULT_SETTINGS = {
  placementMode: 'auto',
};

let enabled = false;
let listenersInstalled = false;
let scanScheduled = false;
let placementMode = DEFAULT_SETTINGS.placementMode;
let documentObserver: MutationObserver | null = null;
let activeDocument: Document | null = null;
const getActiveDocument = (): Document => resolveActiveDocument(activeDocument);
const getActiveWindow = (): Window => resolveActiveWindow(activeDocument, window);

const resolvePlacementMode = (settings: Record<string, string | number | boolean> | undefined): string =>
  resolvePlacementModeSetting(settings, DEFAULT_SETTINGS.placementMode);

function scheduleWirePass(): void {
  if (scanScheduled) return;
  scanScheduled = true;

  const run = () => {
    scanScheduled = false;
    if (!enabled) return;

    const popovers = findVisiblePopovers();
    for (const popover of popovers) {
      wirePopover(popover);
    }
    wireMyRolesSection();
  };

  // A deferred mutation can outlive a test document teardown. Browser pages
  // always provide RAF, while lightweight DOM environments may not.
  if (typeof getActiveWindow().requestAnimationFrame === 'function') {
    getActiveWindow().requestAnimationFrame(run);
  } else {
    queueMicrotask(run);
  }
}

function requestWirePasses(): void {
  scheduleWirePass();
  scheduleDeferredPass(() => scheduleWirePass(), undefined, getActiveWindow());
}

function isAccountMenuLink(link: HTMLAnchorElement | null): boolean {
  if (!link) return false;
  const href = link.getAttribute('href') ?? '';
  return href.includes('/app/login/secure/changerole.nl') || href.includes('/app/login/secure/changeaccount.nl');
}

function getMenuItems(popover: HTMLElement): HTMLElement[] {
  return getRoleAccountItems(popover);
}

function applyFilter(popover: HTMLElement, query: string): void {
  if (popover.ownerDocument.documentElement.hasAttribute(COLLAPSE_ACTIVE_ATTR)) {
    return;
  }

  const normalized = query.trim().toLowerCase();
  const menuItems = getMenuItems(popover);

  for (const item of menuItems) {
    const link = item.querySelector('a') as HTMLAnchorElement | null;

    // Keep utility items visible (logout, view my roles, etc.)
    if (!isAccountMenuLink(link)) {
      item.style.display = '';
      continue;
    }

    if (!normalized) {
      item.style.display = '';
      continue;
    }

    const label = getCleanAccountSwitcherText(link ?? item).toLowerCase();
    item.style.display = label.includes(normalized) ? '' : 'none';
  }
}

function attachClearBehavior(
  input: HTMLInputElement,
  onClear: () => void,
): void {
  if (input.dataset.nspClearBound === '1') return;

  input.dataset.nspClearBound = '1';
  input.title = t('featureRoleFinderClearHint', 'Press Escape to clear');

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!input.value) return;

    event.preventDefault();
    input.value = '';
    onClear();
  });
}

function ensureFilterInput(popover: HTMLElement): HTMLInputElement | null {
  const existing = popover.querySelector(INPUT_SELECTOR) as HTMLInputElement | null;
  if (existing) {
    return existing;
  }

  const firstRoleItem = getFirstRoleAccountItem(popover);
  if (!firstRoleItem || getRoleAccountItems(popover).length < 2) {
    return null;
  }

  const host = popover.ownerDocument.createElement('div');
  host.setAttribute('data-nsp-role-finder-host', '1');
  host.style.padding = '8px 10px';
  host.style.background = '#f8fafc';
  host.style.borderTop = '1px solid rgba(0, 0, 0, 0.06)';
  host.style.borderBottom = '1px solid rgba(0, 0, 0, 0.08)';

  if (placementMode === 'top') {
    host.style.position = 'sticky';
    host.style.top = '0';
    host.style.zIndex = '2';
  }

  const input = popover.ownerDocument.createElement('input');
  input.setAttribute('data-nsp-role-finder-input', '1');
  input.type = 'search';
  input.placeholder = t('featureRoleFinderPlaceholder', 'Search roles/accounts…');
  input.style.width = '100%';
  input.style.boxSizing = 'border-box';
  input.style.padding = '6px 8px';
  input.style.border = '1px solid rgba(0, 0, 0, 0.2)';
  input.style.borderRadius = '6px';
  input.style.fontSize = '12px';

  input.addEventListener('input', () => {
    applyFilter(popover, input.value);
  });

  attachClearBehavior(input, () => applyFilter(popover, ''));

  host.appendChild(input);
  if (placementMode === 'top') {
    popover.insertBefore(host, popover.firstChild);
  } else {
    firstRoleItem.parentElement?.insertBefore(host, firstRoleItem);
  }

  return input;
}

function isMyRolesAccountRow(row: HTMLElement): boolean {
  const envCell = row.querySelector('div[data-widget="TextBoxCell"][data-index="1"]');
  const env = normalizeText(envCell?.textContent).toLowerCase();
  return env === 'production' || env === 'sandbox' || env === 'release preview';
}

function getMyRolesRows(section: HTMLElement): HTMLElement[] {
  const rows = Array.from(
    section.querySelectorAll('div[data-widget="GridRowSegment"][data-row-type="data"]'),
  ) as HTMLElement[];
  return rows.filter((row) => isMyRolesAccountRow(row));
}

function applyMyRolesFilter(section: HTMLElement, query: string): void {
  if (section.ownerDocument.documentElement.hasAttribute(COLLAPSE_ACTIVE_ATTR)) {
    return;
  }

  const normalized = query.trim().toLowerCase();
  const rows = getMyRolesRows(section);

  for (const row of rows) {
    if (!normalized) {
      row.style.display = '';
      continue;
    }

    const accountButton = row.querySelector(
      'div[data-widget="TemplatedCell"][data-index="0"] button[data-widget="Button"]',
    ) as HTMLButtonElement | null;
    const envCell = row.querySelector('div[data-widget="TextBoxCell"][data-index="1"]');
    const haystack = `${normalizeText(accountButton?.textContent)} ${normalizeText(envCell?.textContent)}`.toLowerCase();

    row.style.display = haystack.includes(normalized) ? '' : 'none';
  }
}

function findMyRolesSection(): HTMLElement | null {
  const root = getActiveDocument();
  const accountRows = Array.from(
    root.querySelectorAll('div[data-widget="GridRowSegment"][data-row-type="data"]'),
  ) as HTMLElement[];

  const firstAccountRow = accountRows.find((row) => isMyRolesAccountRow(row));
  if (firstAccountRow) {
    const candidate = firstAccountRow.closest('div[data-widget="StackPanel"]') as HTMLElement | null;
    if (candidate) return candidate;
  }

  const headings = Array.from(
    root.querySelectorAll('h1[data-widget="Heading"],h2[data-widget="Heading"],h1,h2,h3'),
  ) as HTMLElement[];

  const targetHeading = headings.find(
    (heading) => normalizeText(heading.textContent) === 'Or switch to another account',
  );
  if (!targetHeading) return null;

  return (targetHeading.closest('div[data-widget="StackPanel"]') as HTMLElement | null) ?? targetHeading.parentElement;
}

function ensureMyRolesInput(section: HTMLElement): HTMLInputElement {
  const existing = section.querySelector(`#${MY_ROLES_INPUT_ID}`) as HTMLInputElement | null;
  if (existing) return existing;

  const host = section.ownerDocument.createElement('div');
  host.id = MY_ROLES_HOST_ID;
  host.style.position = 'sticky';
  host.style.top = '0';
  host.style.zIndex = '2';
  host.style.padding = '8px 0';
  host.style.background = '#fff';
  host.style.borderBottom = '1px solid rgba(0, 0, 0, 0.1)';

  const input = section.ownerDocument.createElement('input');
  input.id = MY_ROLES_INPUT_ID;
  input.type = 'search';
  input.placeholder = t('featureRoleFinderPlaceholder', 'Search roles/accounts…');
  input.style.width = '100%';
  input.style.boxSizing = 'border-box';
  input.style.padding = '6px 8px';
  input.style.border = '1px solid rgba(0, 0, 0, 0.2)';
  input.style.borderRadius = '6px';
  input.style.fontSize = '12px';

  input.addEventListener('input', () => {
    applyMyRolesFilter(section, input.value);
  });

  attachClearBehavior(input, () => applyMyRolesFilter(section, ''));

  host.appendChild(input);

  const heading = Array.from(section.querySelectorAll('h1,h2,h3')).find(
    (node) => normalizeText(node.textContent) === 'Or switch to another account',
  );

  if (heading?.parentElement) {
    heading.insertAdjacentElement('afterend', host);
  } else {
    const firstRow = section.querySelector('div[data-widget="GridRowSegment"][data-row-type="data"]');
    if (firstRow?.parentElement) {
      firstRow.parentElement.insertBefore(host, firstRow);
    } else {
      section.insertBefore(host, section.firstChild);
    }
  }

  return input;
}

function wireMyRolesSection(): void {
  if (!enabled || !isMyRolesPage(getActiveDocument().location.pathname)) return;

  const section = findMyRolesSection();
  if (!section) return;

  const input = ensureMyRolesInput(section);
  applyMyRolesFilter(section, input.value);
}

function wirePopover(popover: HTMLElement): void {
  if (!enabled) return;

  const input = ensureFilterInput(popover);
  if (!input) return;
  applyFilter(popover, input.value);
}

function findVisiblePopovers(): HTMLElement[] {
  return findVisibleRoleSwitcherPopovers(getActiveDocument());
}

function installObserver(root: Document): void {
  if (listenersInstalled) return;

  const Observer = root.defaultView?.MutationObserver ?? MutationObserver;
  documentObserver = new Observer((mutations) => {
    if (!enabled || !mutationIncludesAccountSwitcherNode(mutations)) return;
    requestWirePasses();
  });

  documentObserver.observe(root.body, {
    childList: true,
    subtree: true,
  });

  const onInteraction = (event: Event) => {
    if (!enabled) return;

    const target = event.target as Element | null;
    if (!target) return;

    if (isRoleMenuTrigger(target)) {
      requestWirePasses();
      return;
    }

    const popover = target.closest('div[data-widget="Popover"][role="dialog"]') as HTMLElement | null;
    if (popover && isRoleSwitcherPopover(popover)) {
      requestWirePasses();
      return;
    }

    if (isMyRolesPage(root.location.pathname) && target.closest('div[data-widget="GridRowSegment"][data-row-type="data"]')) {
      requestWirePasses();
    }
  };

  root.addEventListener('click', onInteraction, true);
  root.addEventListener('mouseover', onInteraction, true);

  (installObserver as unknown as { cleanup?: () => void }).cleanup = () => {
    root.removeEventListener('click', onInteraction, true);
    root.removeEventListener('mouseover', onInteraction, true);
  };

  listenersInstalled = true;
}

function uninstallObserver(): void {
  if (!listenersInstalled) return;

  const cleanup = (installObserver as unknown as { cleanup?: () => void }).cleanup;
  cleanup?.();
  (installObserver as unknown as { cleanup?: () => void }).cleanup = undefined;

  documentObserver?.disconnect();
  documentObserver = null;

  listenersInstalled = false;
}

function removeInjectedUi(root: Document | null): void {
  if (!root) return;
  const hosts = root.querySelectorAll(HOST_SELECTOR);
  hosts.forEach((host) => host.remove());

  const myRolesHost = root.getElementById(MY_ROLES_HOST_ID);
  myRolesHost?.remove();

  const items = root.querySelectorAll(ITEM_SELECTOR) as NodeListOf<HTMLElement>;
  items.forEach((item) => {
    item.style.display = '';
  });

  const rows = root.querySelectorAll('div[data-widget="GridRowSegment"][data-row-type="data"]') as NodeListOf<HTMLElement>;
  rows.forEach((row) => {
    row.style.display = '';
  });
}

function disableRoleFinderRuntime(): void {
  enabled = false;
  uninstallObserver();
  removeInjectedUi(activeDocument);
  activeDocument = null;
  placementMode = DEFAULT_SETTINGS.placementMode;
}

function configureRoleFinderRuntime(context: FeatureContext): Document {
  activeDocument = context.uiAdapter?.hostDocument ?? document;
  placementMode = resolvePlacementMode(context.settings);
  return activeDocument;
}

const entry: FeatureEntry = {
  onEnable(context) {
    disableRoleFinderRuntime();
    enabled = true;
    const root = configureRoleFinderRuntime(context);
    installObserver(root);
    const popovers = findVisiblePopovers();
    for (const popover of popovers) {
      wirePopover(popover);
    }
    wireMyRolesSection();
    context.scope?.add(disableRoleFinderRuntime);
  },
  onDisable() {
    disableRoleFinderRuntime();
  },
  onPageLoad(context) {
    const nextDocument = context.uiAdapter?.hostDocument ?? document;
    if (activeDocument !== nextDocument) {
      disableRoleFinderRuntime();
      enabled = true;
      installObserver(configureRoleFinderRuntime(context));
    } else {
      configureRoleFinderRuntime(context);
    }
    const popovers = findVisiblePopovers();
    for (const popover of popovers) {
      wirePopover(popover);
    }
    wireMyRolesSection();
  },
};

export default entry;

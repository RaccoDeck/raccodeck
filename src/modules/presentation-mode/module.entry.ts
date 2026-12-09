import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { subscribeDomMutations } from '../../core/observer/observer-bus';

let disconnectObserver: (() => void) | undefined;
let activeStyle: HTMLStyleElement | undefined;
let activeDocument: Document | undefined;

const CUSTOM_MY_ROLES_HOST_SELECTOR = '#nsp-role-account-myroles-accounts';
const HIDDEN_BY_PRESENTATION_MODE_ATTR = 'data-nsp-presentation-mode-hidden';
const ORIGINAL_DISPLAY_ATTR = 'data-nsp-presentation-mode-original-display';

function buildAccountPrefixes(baseAccountId: string): string[] {
  const normalizedBase = baseAccountId
    .toUpperCase()
    .replace(/-/g, '_')
    .replace(/_(?:SB\d+|RP\d*)$/, '');
  const prefixes = [normalizedBase, `${normalizedBase}_RP`];
  for (let i = 1; i <= 10; i++) {
    prefixes.push(`${normalizedBase}_SB${i}`);
    prefixes.push(`${normalizedBase}_RP${i}`);
  }
  return prefixes;
}

function restoreElement(element: HTMLElement): void {
  if (element.getAttribute(HIDDEN_BY_PRESENTATION_MODE_ATTR) !== '1') return;

  element.style.display = element.getAttribute(ORIGINAL_DISPLAY_ATTR) ?? '';
  element.removeAttribute(HIDDEN_BY_PRESENTATION_MODE_ATTR);
  element.removeAttribute(ORIGINAL_DISPLAY_ATTR);
}

function restoreHiddenAccounts(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>(`[${HIDDEN_BY_PRESENTATION_MODE_ATTR}="1"]`).forEach(restoreElement);
}

function hideElement(element: HTMLElement): void {
  if (element.getAttribute(HIDDEN_BY_PRESENTATION_MODE_ATTR) !== '1') {
    element.setAttribute(HIDDEN_BY_PRESENTATION_MODE_ATTR, '1');
    element.setAttribute(ORIGINAL_DISPLAY_ATTR, element.style.display);
  }
  element.style.display = 'none';
}

function restoreCustomMyRolesLinks(root: ParentNode = document): void {
  root.querySelectorAll<HTMLAnchorElement>(
    `${CUSTOM_MY_ROLES_HOST_SELECTOR} a[href*="/app/login/secure/changeaccount.nl?company="]`,
  ).forEach((link) => {
    restoreElement(link);
    // Compatibility cleanup for links hidden by versions that did not mark ownership.
    if (link.style.display === 'none') link.style.removeProperty('display');
  });
}

function applyAccountVisibility(root: ParentNode, allowedAccounts: readonly string[]): void {
  restoreCustomMyRolesLinks(root);

  const accountLinks = root.querySelectorAll<HTMLAnchorElement>(
    'a[href*="/app/login/secure/changeaccount.nl?company="]',
  );

  accountLinks.forEach((link) => {
    if (link.closest(CUSTOM_MY_ROLES_HOST_SELECTOR)) return;

    const match = link.href.match(/company=([^&]+)/);
    if (!match) return;

    const companyId = decodeURIComponent(match[1]).replace(/-/g, '_').toUpperCase();
    const menuItem = link.closest<HTMLElement>('[data-widget="MenuItem"]');
    const target = menuItem ?? link;
    if (allowedAccounts.includes(companyId)) {
      restoreElement(target);
    } else {
      hideElement(target);
    }
  });
}

function installHideOtherAccountsLogic(context: FeatureContext): void {
  const targetDocument = context.uiAdapter?.contentDocument ?? document;
  activeDocument = targetDocument;
  const env = getNetSuiteUrlContext(context.url);
  if (!env.accountId) return;

  const allowedAccounts = buildAccountPrefixes(env.accountId);

  // We use CSS injection for a fast and flicker-free hiding mechanism where possible,
  // but Redwood popovers render in a portal and can dynamically re-render.
  // The safest approach that matches the original NetSuite Utils logic is a mutation observer.
  
  disconnectObserver = subscribeDomMutations(
    'presentation-mode',
    () => applyAccountVisibility(targetDocument, allowedAccounts),
    targetDocument.documentElement,
  );
  applyAccountVisibility(targetDocument, allowedAccounts);
}

function cleanup(): void {
  const targetDocument = activeDocument ?? document;
  if (disconnectObserver) {
    disconnectObserver();
    disconnectObserver = undefined;
  }
  if (activeStyle) {
    activeStyle.remove();
    activeStyle = undefined;
  }
  restoreHiddenAccounts(targetDocument);
  restoreCustomMyRolesLinks(targetDocument);
  activeDocument = undefined;
}

const entry: FeatureEntry = {
  onEnable(context) {
    cleanup();
    installHideOtherAccountsLogic(context);
  },
  onPageLoad(context) {
    cleanup();
    installHideOtherAccountsLogic(context);
  },
  onDisable() {
    cleanup();
  },
};

export default entry;

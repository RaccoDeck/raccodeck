import {
  getCurrentHostAccountCandidate,
  normalizeText,
  parseAccountEnvironment,
} from '../account-switcher-shared';
import { t } from '../../ui/i18n';

export const NEXT_PROFILE_TRIGGER_SELECTOR = [
  'button[data-testid="omni-box-role-avatar-button"]',
  'button[telemetryid="role-avatar-button"]',
].join(', ');

const STYLE_ID = 'nsp-role-account-switcher-next-style';
const TOOLBAR_ATTR = 'data-nsp-next-role-toolbar';
const ACCOUNT_ID_ATTR = 'data-nsp-next-account-id';
const ENV_BADGE_ATTR = 'data-nsp-next-environment-badge';
const FILTERED_ATTR = 'data-nsp-next-role-filtered';

export interface NextProfilePresentation {
  colorBadges: boolean;
  showAccountIds: boolean;
  showEnvironmentBadges: boolean;
}

const DEFAULT_PRESENTATION: NextProfilePresentation = {
  colorBadges: true,
  showAccountIds: true,
  showEnvironmentBadges: true,
};

export function isNextProfileTrigger(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && element.matches(NEXT_PROFILE_TRIGGER_SELECTOR);
}

function findNextProfileDialogs(root: Document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[role="dialog"]'))
    .filter((dialog) => Boolean(
      dialog.querySelector('[data-testid="role-account-switcher-item"]')
      && dialog.querySelector('[aria-label="Roles and accounts selector"]'),
    ));
}

export function findNextProfileDialog(root: Document): HTMLElement | null {
  const candidates = findNextProfileDialogs(root);
  return candidates.find((dialog) => {
    const rect = dialog.getBoundingClientRect();
    const style = root.defaultView?.getComputedStyle(dialog);
    return rect.width > 0
      && rect.height > 0
      && style?.display !== 'none'
      && style?.visibility !== 'hidden';
  }) ?? candidates[0] ?? null;
}

function ensureRoleAccountSwitcherStyle(root: Document): void {
  if (root.getElementById(STYLE_ID)) return;
  const style = root.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
[${TOOLBAR_ATTR}="1"] {
  align-items: center;
  box-sizing: border-box;
  display: flex;
  gap: 8px;
  padding: 0 24px 12px;
}

[${TOOLBAR_ATTR}="1"] input {
  border: 1px solid rgba(100, 116, 139, .55);
  border-radius: 6px;
  box-sizing: border-box;
  font: inherit;
  min-height: 34px;
  padding: 6px 10px;
  width: 100%;
}

[${ACCOUNT_ID_ATTR}="1"],
[${ENV_BADGE_ATTR}="1"] {
  align-items: center;
  border: 1px solid rgba(59, 130, 246, .3);
  border-radius: 999px;
  display: inline-flex;
  font-size: 11px;
  font-weight: 700;
  gap: 5px;
  line-height: 16px;
  margin-inline-start: 8px;
  padding: 1px 7px;
}

[${ACCOUNT_ID_ATTR}="1"] button {
  background: transparent;
  border: 0;
  color: inherit;
  cursor: pointer;
  font: inherit;
  padding: 0;
}

[data-nsp-env="PROD"] { background: rgba(34, 197, 94, .12); color: #166534; }
[data-nsp-env="SB"] { background: rgba(245, 158, 11, .14); color: #92400e; }
[data-nsp-env="TSTDRV"] { background: rgba(59, 130, 246, .12); color: #1e40af; }
[data-nsp-env="RP"] { background: rgba(139, 92, 246, .12); color: #6b21a8; }
`;
  (root.head ?? root.documentElement).append(style);
}

function copyNextProfileAccountId(root: Document, value: string): void {
  const clipboard = root.defaultView?.navigator.clipboard;
  if (clipboard?.writeText) {
    void clipboard.writeText(value).catch(() => undefined);
    return;
  }
  const textarea = root.createElement('textarea');
  textarea.value = value;
  textarea.style.position = 'absolute';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  root.body.append(textarea);
  textarea.select();
  root.execCommand('copy');
  textarea.remove();
}

function createAccountIdBadge(root: Document, accountId: string): HTMLElement {
  const badge = root.createElement('span');
  badge.setAttribute(ACCOUNT_ID_ATTR, '1');
  badge.setAttribute('data-nsp-account-id-value', accountId);
  const value = root.createElement('span');
  value.textContent = accountId;
  const copy = root.createElement('button');
  copy.type = 'button';
  const copyLabel = t('roleAccountSwitcherCopyAccount', 'Copy account');
  const copiedLabel = t('roleAccountSwitcherCopied', 'Copied');
  copy.textContent = t('roleAccountSwitcherCopy', 'Copy');
  copy.setAttribute('aria-label', `${copyLabel} ${accountId}`);
  copy.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    copyNextProfileAccountId(root, accountId);
    copy.textContent = copiedLabel;
    root.defaultView?.setTimeout(() => {
      if (copy.isConnected) copy.textContent = t('roleAccountSwitcherCopy', 'Copy');
    }, 1_400);
  });
  badge.append(value, copy);
  return badge;
}

function getAccountLabelHost(accountItem: HTMLElement): HTMLElement {
  return accountItem.querySelector<HTMLElement>(
    '#ask-oracle-user-profile-switch-role, .ask-oracle-user-profile-item-label, .ns-ui-toolkit-text',
  ) ?? accountItem;
}

function clearPresentation(dialog: HTMLElement): void {
  dialog.querySelectorAll(`[${ACCOUNT_ID_ATTR}], [${ENV_BADGE_ATTR}]`).forEach((node) => node.remove());
}

function applyPresentation(
  root: Document,
  dialog: HTMLElement,
  presentation: NextProfilePresentation,
  sourceUrl: string,
): void {
  let hostname = root.location.hostname;
  try {
    hostname = new URL(sourceUrl, root.location.href).hostname;
  } catch {
    // Keep the active document hostname when the supplied route is malformed.
  }
  const accountId = getCurrentHostAccountCandidate(hostname);
  if (!accountId) return;
  const parsed = parseAccountEnvironment(accountId);
  const accountItem = Array.from(
    dialog.querySelectorAll<HTMLElement>('[data-testid="role-account-switcher-item"]'),
  ).find((item) => !/all my roles and companies/i.test(normalizeText(item.textContent)));
  if (!accountItem) return;
  const labelHost = getAccountLabelHost(accountItem);
  let accountBadge = dialog.querySelector<HTMLElement>(`[${ACCOUNT_ID_ATTR}="1"]`);
  if (presentation.showAccountIds) {
    if (accountBadge?.getAttribute('data-nsp-account-id-value') !== accountId) {
      accountBadge?.remove();
      accountBadge = createAccountIdBadge(root, accountId);
      labelHost.insertAdjacentElement('afterend', accountBadge);
    }
    if (presentation.colorBadges && parsed.env !== 'OTHER') {
      if (accountBadge.getAttribute('data-nsp-env') !== parsed.env) {
        accountBadge.setAttribute('data-nsp-env', parsed.env);
      }
    } else accountBadge.removeAttribute('data-nsp-env');
  } else {
    accountBadge?.remove();
  }
  let environmentBadge = dialog.querySelector<HTMLElement>(`[${ENV_BADGE_ATTR}="1"]`);
  if (presentation.showEnvironmentBadges && parsed.env !== 'OTHER') {
    if (!environmentBadge) {
      environmentBadge = root.createElement('span');
      environmentBadge.setAttribute(ENV_BADGE_ATTR, '1');
      labelHost.insertAdjacentElement('afterend', environmentBadge);
    }
    if (environmentBadge.textContent !== parsed.label) environmentBadge.textContent = parsed.label;
    if (presentation.colorBadges) {
      if (environmentBadge.getAttribute('data-nsp-env') !== parsed.env) {
        environmentBadge.setAttribute('data-nsp-env', parsed.env);
      }
    } else environmentBadge.removeAttribute('data-nsp-env');
  } else {
    environmentBadge?.remove();
  }
}

function restoreFilteredNodes(dialog: HTMLElement): void {
  dialog.querySelectorAll<HTMLElement>(`[${FILTERED_ATTR}="1"]`).forEach((node) => {
    node.hidden = false;
    node.removeAttribute(FILTERED_ATTR);
  });
}

export function filterNextProfileRoles(dialog: HTMLElement, rawQuery: string): void {
  const query = normalizeText(rawQuery).toLocaleLowerCase();
  if (!query) {
    restoreFilteredNodes(dialog);
    return;
  }

  const accountItems = Array.from(
    dialog.querySelectorAll<HTMLElement>('[data-testid="role-account-switcher-item"]'),
  ).filter((item) => !/all my roles and companies/i.test(normalizeText(item.textContent)));

  for (const accountItem of accountItems) {
    const row = accountItem.closest<HTMLElement>('li[role="row"]') ?? accountItem;
    const accountLabel = normalizeText(getAccountLabelHost(accountItem).textContent).toLocaleLowerCase();
    const accountMatches = accountLabel.includes(query);
    const roles = Array.from(row.querySelectorAll<HTMLElement>('[data-testid="subItemText"]'));
    let visibleRoleCount = 0;
    for (const role of roles) {
      const roleRow = role.closest<HTMLElement>('li') ?? role;
      const matches = accountMatches || normalizeText(role.textContent).toLocaleLowerCase().includes(query);
      const currentlyFiltered = roleRow.getAttribute(FILTERED_ATTR) === '1';
      if (matches) {
        visibleRoleCount += 1;
        if (currentlyFiltered) {
          roleRow.hidden = false;
          roleRow.removeAttribute(FILTERED_ATTR);
        }
      } else if (!currentlyFiltered) {
        roleRow.hidden = true;
        roleRow.setAttribute(FILTERED_ATTR, '1');
      }
    }
    const hideAccount = !accountMatches && visibleRoleCount === 0;
    const accountFiltered = row.getAttribute(FILTERED_ATTR) === '1';
    if (hideAccount && !accountFiltered) {
      row.hidden = true;
      row.setAttribute(FILTERED_ATTR, '1');
    } else if (!hideAccount && accountFiltered) {
      row.hidden = false;
      row.removeAttribute(FILTERED_ATTR);
    }
  }
}

function ensureToolbar(root: Document, dialog: HTMLElement): HTMLInputElement | null {
  const existing = dialog.querySelector<HTMLInputElement>(`[${TOOLBAR_ATTR}="1"] input`);
  if (existing) return existing;
  const roleList = dialog.querySelector<HTMLElement>('[aria-label="Roles and accounts selector"]');
  if (!roleList) return null;
  const toolbar = root.createElement('div');
  toolbar.setAttribute(TOOLBAR_ATTR, '1');
  const search = root.createElement('input');
  search.type = 'search';
  const filterLabel = t('roleAccountSwitcherFilter', 'Filter roles and accounts');
  search.placeholder = filterLabel;
  search.setAttribute('aria-label', filterLabel);
  search.addEventListener('input', () => filterNextProfileRoles(dialog, search.value));
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !search.value) return;
    event.preventDefault();
    event.stopPropagation();
    search.value = '';
    filterNextProfileRoles(dialog, '');
  });
  toolbar.append(search);
  roleList.parentElement?.insertBefore(toolbar, roleList);
  return search;
}

export function enhanceNextProfileDialog(
  root: Document,
  dialog: HTMLElement,
  presentation: NextProfilePresentation = DEFAULT_PRESENTATION,
  sourceUrl: string = root.location.href,
): void {
  ensureRoleAccountSwitcherStyle(root);
  const search = ensureToolbar(root, dialog);
  applyPresentation(root, dialog, presentation, sourceUrl);
  if (search?.value) filterNextProfileRoles(dialog, search.value);
}

export function cleanupNextProfileAdapter(root: Document): void {
  for (const dialog of findNextProfileDialogs(root)) {
    restoreFilteredNodes(dialog);
    clearPresentation(dialog);
    dialog.querySelectorAll(`[${TOOLBAR_ATTR}]`).forEach((node) => node.remove());
  }
  root.getElementById(STYLE_ID)?.remove();
}

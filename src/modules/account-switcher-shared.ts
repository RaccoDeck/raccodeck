import { extractAccountId } from '../core/netsuite/detector';
import { normalizeText as coreNormalizeText, normalizeUpperText } from '../core/utils/text';
import { getFirstQueryParam, safeUrl } from '../core/utils/url';
import {
  getAccountEnvironmentSortPriority,
  parseAccountEnvironment,
  type GroupInfo,
  type ParsedAccountEnvironment,
} from '../platform/domains/services/account-switcher-domain';

export {
  getAccountEnvironmentSortPriority,
  parseAccountEnvironment,
  type GroupInfo,
  type ParsedAccountEnvironment,
} from '../platform/domains/services/account-switcher-domain';

/** Reports whether either stable group identity has a configured root label. */
export function hasConfiguredAccountRoot(
  roots: Record<string, unknown> | undefined,
  group: GroupInfo,
): boolean {
  return Boolean(roots?.[group.key] || roots?.[group.label]);
}

/** Determines whether a grouping bucket needs a visible header. */
export function shouldRenderAccountGroupHeader(
  bucketKey: string,
  entryCount: number,
  singletonAsHeader: boolean,
): boolean {
  return bucketKey === 'default' || !singletonAsHeader || entryCount > 1;
}

export const ACCOUNT_SWITCHER_RENDERED_EVENT = 'nsp:account-switcher-rendered';
export const ROLE_ACCOUNT_SWITCHER_OWNER_ATTRIBUTE = 'data-nsp-role-account-switcher-owner';

export function isRoleAccountSwitcherOwnerActive(root: Document = document): boolean {
  return root.documentElement?.getAttribute(ROLE_ACCOUNT_SWITCHER_OWNER_ATTRIBUTE) === '1';
}

const MY_ROLES_PATH_REGEX =
  /\/app\/(?:center\/myroles|login\/secure\/myroles\/myroles(?:deeplinks)?)\.nl$/i;

const ACCOUNT_SWITCHER_HREF_REGEX = /\/app\/login\/secure\/(?:changerole|changeaccount)\.nl/i;
const MY_ROLES_LINK_REGEX = /\/app\/(?:center\/myroles\.nl|login\/secure\/myroles\/)/i;
const INJECTED_SWITCHER_UI_SELECTOR = [
  '[data-nsp-account-id-badge]',
  '[data-nsp-account-id-copy]',
  '[data-nsp-account-badge]',
  '[data-nsp-account-meta]',
  '[data-nsp-generated]',
  '[data-nsp-role-finder-host]',
  '[data-nsp-switcher-group-header]',
  '[data-nsp-switcher-collapse-toggle]',
  '[data-nsp-switcher-other-accounts-toggle]',
  '[data-nsp-switcher-row-kind]',
].join(',');

let myRolesAccountIdMapCache: Map<string, string> | null = null;

export function normalizeText(value: string | null | undefined): string {
  return coreNormalizeText(value);
}

export function isMyRolesPage(pathname: string = location.pathname): boolean {
  return MY_ROLES_PATH_REGEX.test(pathname);
}

export function isRoleMenuTrigger(target: Element | null): boolean {
  return !!target?.closest("[data-automation-id='RoleMenuItem'], button[aria-label='Change Role']");
}

export function isAccountSwitcherLink(link: HTMLAnchorElement | null): boolean {
  if (!link) return false;
  return ACCOUNT_SWITCHER_HREF_REGEX.test(link.getAttribute('href') ?? '');
}

export function isMyRolesMenuLink(link: HTMLAnchorElement | null): boolean {
  if (!link) return false;
  return MY_ROLES_LINK_REGEX.test(link.getAttribute('href') ?? '');
}

export function isRoleSwitcherPopover(popover: ParentNode): boolean {
  const links = Array.from(popover.querySelectorAll('a[href]')) as HTMLAnchorElement[];
  return links.some((link) => isAccountSwitcherLink(link) || isMyRolesMenuLink(link));
}

export function findVisibleRoleSwitcherPopovers(root: ParentNode = document): HTMLElement[] {
  const popovers = Array.from(
    root.querySelectorAll("div[data-widget='Popover'], [role='dialog']"),
  ) as HTMLElement[];

  return popovers.filter((popover) => {
    const rect = popover.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && isRoleSwitcherPopover(popover);
  });
}

export function getRoleSwitcherMenuItems(popover: ParentNode): HTMLElement[] {
  return Array.from(popover.querySelectorAll("div[data-widget='MenuItem']")) as HTMLElement[];
}

export function getRoleAccountItems(popover: ParentNode): HTMLElement[] {
  const items = new Set<HTMLElement>();

  for (const item of getRoleSwitcherMenuItems(popover)) {
    const link = item.querySelector('a') as HTMLAnchorElement | null;
    if (isAccountSwitcherLink(link)) items.add(item);
  }

  for (const link of Array.from(popover.querySelectorAll('a[href]')) as HTMLAnchorElement[]) {
    if (!isAccountSwitcherLink(link)) continue;

    const item =
      (link.closest("div[data-widget='MenuItem']") as HTMLElement | null) ??
      (link.closest("[role='menuitem']") as HTMLElement | null) ??
      (link.closest('li') as HTMLElement | null) ??
      link;
    items.add(item);
  }

  return Array.from(items);
}

function isAccountSwitcherCandidateElement(element: Element): boolean {
  return (
    element.matches(
      "button[data-automation-id='RoleMenuItem'], div[data-widget='Popover'], a[href*='/app/login/secure/changerole.nl'], a[href*='/app/login/secure/changeaccount.nl'], div[data-widget='MenuItem'], div[data-widget='GridRowSegment'][data-row-type='data']",
    ) ||
    !!element.querySelector(
      "button[data-automation-id='RoleMenuItem'], div[data-widget='Popover'], a[href*='/app/login/secure/changerole.nl'], a[href*='/app/login/secure/changeaccount.nl'], div[data-widget='MenuItem'], div[data-widget='GridRowSegment'][data-row-type='data']",
    )
  );
}

export function mutationIncludesAccountSwitcherNode(mutations: readonly MutationRecord[]): boolean {
  return mutations.some((mutation) => {
    if (mutation.type === 'attributes') {
      return mutation.target instanceof Element && isAccountSwitcherCandidateElement(mutation.target);
    }

    if (mutation.type !== 'childList') return false;

    if (mutation.target instanceof Element && isAccountSwitcherCandidateElement(mutation.target)) {
      return true;
    }

    return Array.from(mutation.addedNodes).some(
      (node) => node instanceof Element && isAccountSwitcherCandidateElement(node),
    );
  });
}

export function getFirstRoleAccountItem(popover: ParentNode): HTMLElement | null {
  return getRoleAccountItems(popover)[0] ?? null;
}

export function ensureRoleAccountItemMetaHost(item: HTMLElement): HTMLElement {
  const existing = item.querySelector('[data-nsp-account-meta="1"]') as HTMLElement | null;
  if (existing) return existing;

  const host = item.ownerDocument.createElement('span');
  host.setAttribute('data-nsp-account-meta', '1');
  host.style.display = 'inline-flex';
  host.style.alignItems = 'center';
  host.style.gap = '6px';
  host.style.marginLeft = '6px';

  const target =
    (item.querySelector('div[data-widget="StackPanel"]') as HTMLElement | null) ??
    (item.querySelector('div[data-widget="MenuItemContent"]') as HTMLElement | null) ??
    item;

  target.appendChild(host);
  return host;
}

export function isMyRolesAccountRow(row: ParentNode): boolean {
  const envCell = row.querySelector(
    'div[data-widget="TextBoxCell"][data-index="1"]',
  ) as HTMLElement | null;
  const env = normalizeText(envCell?.textContent).toLowerCase();
  return env === 'production' || env === 'sandbox' || env === 'release preview';
}

export function getMyRolesAccountRows(root: ParentNode = document): HTMLElement[] {
  const rows = Array.from(
    root.querySelectorAll('div[data-widget="GridRowSegment"][data-row-type="data"]'),
  ) as HTMLElement[];
  return rows.filter((row) => isMyRolesAccountRow(row));
}

export function getMyRolesRowAccountLabel(row: ParentNode): string {
  const accountButton = row.querySelector(
    'div[data-widget="TemplatedCell"][data-index="0"] button[data-widget="Button"]',
  ) as HTMLButtonElement | null;
  return normalizeText(accountButton?.textContent);
}

export function getMyRolesRowEnvironmentLabel(row: ParentNode): string {
  const environmentCell = row.querySelector(
    'div[data-widget="TextBoxCell"][data-index="1"]',
  ) as HTMLElement | null;
  return normalizeText(environmentCell?.textContent);
}

function extractRoleIdCandidate(value: string | null): string | null {
  const normalized = normalizeText(value);
  if (!normalized) return null;

  const [candidate] = normalized.split('~');
  return normalizeText(candidate);
}

export function extractAccountCandidateFromHref(href: string): string | null {
  const url = safeUrl(href, location.origin);
  if (url) {
    return (
      normalizeText(getFirstQueryParam(url, ['company', 'compid', 'account', 'c'])) ||
      extractRoleIdCandidate(url.searchParams.get('id'))
    );
  }

  const directMatch = href.match(/[?&](?:company|compid|account|c)=([^&#]+)/i);
  if (directMatch) return normalizeText(decodeURIComponent(directMatch[1]));

  const roleIdMatch = href.match(/[?&]id=([^&#]+)/i);
  return extractRoleIdCandidate(roleIdMatch ? decodeURIComponent(roleIdMatch[1]) : null);
}

export function extractAccountGroupCandidateFromHref(href: string): string | null {
  const url = safeUrl(href, location.origin);
  if (url) {
    return normalizeText(getFirstQueryParam(url, ['company', 'compid', 'account', 'c'])) || null;
  }

  const directMatch = href.match(/[?&](?:company|compid|account|c)=([^&#]+)/i);
  return directMatch ? normalizeText(decodeURIComponent(directMatch[1])) : null;
}

export function getCurrentHostAccountCandidate(hostname: string = location.hostname): string | null {
  const hostLabel = normalizeText(hostname.split('.')[0]);
  if (!hostLabel) return null;

  const testDriveMatch = hostLabel.match(/^(?:td|tstdrv)(\d+)$/i);
  if (testDriveMatch) return `TD${testDriveMatch[1]}`;

  const accountMatch = hostLabel.match(/^(\d+)(?:-(sb\d+))?(?:-(rp))?$/i);
  if (accountMatch) {
    const accountId = accountMatch[1];
    const sandbox = accountMatch[2] ? `_${accountMatch[2].toUpperCase()}` : '';
    const releasePreview = accountMatch[3] ? '_RP' : '';
    return `${accountId}${sandbox}${releasePreview}`;
  }

  const accountCodeMatch = hostLabel.match(/^([a-z][a-z0-9]*)(?:-(sb\d+))?(?:-(rp))?$/i);
  if (accountCodeMatch) {
    const accountId = accountCodeMatch[1].toUpperCase();
    const sandbox = accountCodeMatch[2] ? `_${accountCodeMatch[2].toUpperCase()}` : '';
    const releasePreview = accountCodeMatch[3] ? '_RP' : '';
    return `${accountId}${sandbox}${releasePreview}`;
  }

  return extractAccountId(hostname) ?? null;
}

export function getCleanAccountSwitcherText(source: Node | null | undefined): string {
  if (!source) return '';

  const clone = source.cloneNode(true);
  if (!(clone instanceof Element) && !(clone instanceof DocumentFragment)) {
    return normalizeText(source.textContent);
  }

  const container = clone as Element | DocumentFragment;
  container.querySelectorAll(INJECTED_SWITCHER_UI_SELECTOR).forEach((node) => node.remove());
  return normalizeText(container.textContent);
}

export function cleanVisibleAccountLabel(value: string): string {
  return normalizeText(value.replace(/^\*+/, ''));
}

function slugifyGroupLabel(value: string): string {
  return normalizeText(value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function parseVisibleLabelGroupInfo(label: string | null | undefined): GroupInfo | null {
  const cleanLabel = cleanVisibleAccountLabel(label ?? '');
  if (!cleanLabel) return null;

  const key = slugifyGroupLabel(cleanLabel);
  return key ? { key: `label-${key}`, label: cleanLabel } : null;
}

export function isAccountSwitcherMetadataLine(line: string, candidate: string | null): boolean {
  const normalized = normalizeText(line);
  if (!normalized) return true;

  const upper = normalized.replace(/-/g, '_').toUpperCase();
  const normalizedCandidate = normalizeText(candidate).replace(/-/g, '_').toUpperCase();
  const upperWithoutNativeMarker = upper.replace(/^V\s+/, '');
  if (normalizedCandidate && upper === normalizedCandidate) return true;
  if (normalizedCandidate && upperWithoutNativeMarker === normalizedCandidate) return true;
  if (upper === 'COPY') return true;
  if (
    /^(?:PROD(?:UCTION)?|RP(?:_\d+)?|RELEASE PREVIEW|SB_?\d*|RP[\s_]*SB\d+|TSTDRV|QA|DM|DEMO)$/.test(
      upper,
    )
  ) {
    return true;
  }
  if (/^(?:TD|TSTDRV)?\d+(?:_SB\d+)?(?:_RP)?$/.test(upper)) return true;
  if (/^(?:TD|TSTDRV)?\d+(?:_SB\d+)?(?:_RP)?$/.test(upperWithoutNativeMarker)) return true;

  return false;
}

export function getRawAccountSwitcherText(source: Node | null | undefined): string {
  if (!source) return '';

  const clone = source.cloneNode(true);
  if (clone instanceof Element || clone instanceof DocumentFragment) {
    clone.querySelectorAll(INJECTED_SWITCHER_UI_SELECTOR).forEach((node) => node.remove());
    return (clone as HTMLElement).innerText || clone.textContent || '';
  }

  return source.textContent ?? '';
}

function getRawAccountSwitcherTextWithoutMetadata(
  source: Node | null | undefined,
  candidate: string | null,
): string {
  if (!source) return '';

  const clone = source.cloneNode(true);
  if (!(clone instanceof Element) && !(clone instanceof DocumentFragment)) {
    return source.textContent ?? '';
  }

  const container = clone as Element | DocumentFragment;
  container.querySelectorAll(INJECTED_SWITCHER_UI_SELECTOR).forEach((node) => node.remove());
  const leafElements = Array.from(container.querySelectorAll('*')).reverse();
  for (const element of leafElements) {
    if (element.children.length > 0) continue;
    const text = cleanVisibleAccountLabel(element.textContent ?? '');
    if (isAccountSwitcherMetadataLine(text, candidate)) element.remove();
  }

  return (container as HTMLElement).innerText || container.textContent || '';
}

export function getVisibleAccountLabel(source: Node | null | undefined, candidate: string | null): string {
  const rawText = getRawAccountSwitcherTextWithoutMetadata(source, candidate) || getRawAccountSwitcherText(source);
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => cleanVisibleAccountLabel(line))
    .filter((line) => line && !isAccountSwitcherMetadataLine(line, candidate));

  return lines[0] ?? cleanVisibleAccountLabel(getCleanAccountSwitcherText(source));
}

function getAlphanumericAccountRoot(value: string): string | null {
  const normalized = value.replace(/-/g, '_');
  const match = normalized.match(/^([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*?)(?:_SB\d+)?(?:_RP)?$/);
  if (!match) return null;

  const root = match[1];
  if (/^(?:COPY|PROD|PRODUCTION|RP|RELEASE_PREVIEW|SB|SANDBOX|QA|DM|DEMO|OTHER)$/.test(root)) {
    return null;
  }

  return root;
}

function buildGroupInfo(
  source: string | null | undefined,
  options: { allowAlphanumericAccountId?: boolean } = {},
): GroupInfo | null {
  const normalized = normalizeUpperText(source);
  if (!normalized) return null;

  const tstdrvMatch = normalized.match(/TSTDRV[_ -]?(\d+)/);
  if (tstdrvMatch) {
    return {
      key: `tstdrv-${tstdrvMatch[1]}`,
      label: `TSTDRV ${tstdrvMatch[1]}`,
    };
  }

  const tdMatch = normalized.match(/^(?:TD)?(\d+)(?:_SB\d+)?(?:_RP)?$/);
  if (tdMatch) {
    return {
      key: `account-${tdMatch[1]}`,
      label: tdMatch[1],
    };
  }

  if (options.allowAlphanumericAccountId) {
    const accountRoot = getAlphanumericAccountRoot(normalized);
    if (accountRoot) {
      return {
        key: `account-${accountRoot.toLowerCase()}`,
        label: accountRoot,
      };
    }
  }

  const digitsMatch = normalized.match(/\b(\d{5,})\b/);
  if (digitsMatch) {
    return {
      key: `account-${digitsMatch[1]}`,
      label: digitsMatch[1],
    };
  }

  return null;
}

export function parseGroupInfo(candidate: string | null, fallbackText = ''): GroupInfo | null {
  return buildGroupInfo(candidate, { allowAlphanumericAccountId: true }) ?? buildGroupInfo(fallbackText);
}

function normalizeMyRolesAccountType(value: string | null | undefined): string {
  const normalized = normalizeText(value).replace(/\s+/g, '').toUpperCase();

  if (!normalized) return 'Production';
  if (normalized === 'SANDBOX' || normalized.startsWith('SB')) return 'Sandbox';
  if (normalized === 'RELEASEPREVIEW' || normalized === 'RP' || normalized.startsWith('RP')) {
    return 'Release Preview';
  }
  if (normalized.includes('TSTDRV')) return 'TSTDRV';

  return 'Production';
}

function buildMyRolesKey(accountName: string, accountType: string): string {
  return `${normalizeText(accountName)}::${normalizeMyRolesAccountType(accountType)}`;
}

function extractAllAccountsPayload(payload: unknown): Array<Record<string, unknown>> {
  if (!payload || typeof payload !== 'object') return [];

  const direct = payload as Record<string, unknown>;
  if (Array.isArray(direct.allAccounts)) return direct.allAccounts as Array<Record<string, unknown>>;

  const nested = direct.data;
  if (nested && typeof nested === 'object' && Array.isArray((nested as Record<string, unknown>).allAccounts)) {
    return (nested as Record<string, unknown>).allAccounts as Array<Record<string, unknown>>;
  }

  return [];
}

function parseEmbeddedJsonCandidate(raw: string): unknown {
  const candidates = [raw];
  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');

  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(raw.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // continue
    }
  }

  return null;
}

export function getMyRolesAccountIdMap(): Map<string, string> {
  if (!isMyRolesPage()) return new Map();
  if (myRolesAccountIdMapCache) return myRolesAccountIdMapCache;

  const map = new Map<string, string>();
  const scripts = Array.from(document.querySelectorAll("script[id^='data_']")) as HTMLScriptElement[];

  for (const script of scripts) {
    const text = script.textContent ?? '';
    if (!text.includes('allAccounts')) continue;

    const payload = parseEmbeddedJsonCandidate(text);
    const accounts = extractAllAccountsPayload(payload);

    for (const account of accounts) {
      const accountName = normalizeText(String(account.accountName ?? ''));
      const accountType = normalizeMyRolesAccountType(String(account.accountType ?? ''));
      const accountId = normalizeText(String(account.accountId ?? ''));

      if (!accountName || !accountId) continue;
      map.set(buildMyRolesKey(accountName, accountType), accountId);
    }
  }

  myRolesAccountIdMapCache = map;
  return map;
}

export function getMyRolesAccountId(accountName: string, accountType: string): string | null {
  const map = getMyRolesAccountIdMap();
  return map.get(buildMyRolesKey(accountName, accountType)) ?? null;
}

export function resetMyRolesAccountIdCache(): void {
  myRolesAccountIdMapCache = null;
}

export function scheduleDeferredPass(
  callback: () => void,
  delays: number[] = [0, 60, 180],
  targetWindow: Window = window,
): () => void {
  const timeoutIds = delays.map((delay) => targetWindow.setTimeout(callback, delay));
  return () => {
    for (const timeoutId of timeoutIds) targetWindow.clearTimeout(timeoutId);
  };
}

export type AnimationFramePassScheduler = (() => void) & { cancel: () => void };

/** Creates an idempotent, cancellable animation-frame pass scheduler for a feature's active window. */
export function createAnimationFramePassScheduler(
  getWindow: () => Window,
  isEnabled: () => boolean,
  run: () => void,
): AnimationFramePassScheduler {
  let scheduledFrame: number | undefined;
  let scheduledWindow: Window | undefined;
  const schedule = (() => {
    if (scheduledFrame !== undefined) return;
    scheduledWindow = getWindow();
    scheduledFrame = scheduledWindow.requestAnimationFrame(() => {
      scheduledFrame = undefined;
      scheduledWindow = undefined;
      if (isEnabled()) run();
    });
  }) as AnimationFramePassScheduler;

  schedule.cancel = () => {
    if (scheduledFrame === undefined) return;
    scheduledWindow?.cancelAnimationFrame(scheduledFrame);
    scheduledFrame = undefined;
    scheduledWindow = undefined;
  };

  return schedule;
}

/** Runs a pass now and at the standard account-switcher deferred intervals. */
export function requestAccountSwitcherPasses(
  schedule: AnimationFramePassScheduler,
  targetWindow: Window,
): () => void {
  schedule();
  const timeoutIds = [0, 60, 180].map((delay) => targetWindow.setTimeout(schedule, delay));
  return () => {
    for (const timeoutId of timeoutIds) targetWindow.clearTimeout(timeoutId);
    schedule.cancel();
  };
}

/** Owns the temporary observer-burst state used while switcher controls are active. */
export function createAccountSwitcherObserverBurst(): { isActive: () => boolean; setActive: (active: boolean) => void } {
  let active = false;
  return {
    isActive: () => active,
    setActive: (value: boolean) => { active = value; },
  };
}

import {
  extractAccountCandidateFromHref,
  extractAccountGroupCandidateFromHref,
  getCleanAccountSwitcherText,
  getCurrentHostAccountCandidate,
  getVisibleAccountLabel,
  normalizeText,
  parseAccountEnvironment,
  parseGroupInfo,
  type ParsedAccountEnvironment,
} from '../account-switcher-shared';

export const ROLE_ACCOUNT_SWITCHER_SCHEMA_VERSION = 3 as const;
export const ROLE_ACCOUNT_SWITCHER_ENTRY_LIMIT = 2_000;
export const ROLE_ACCOUNT_SWITCHER_LABEL_LIMIT = 500;
export const ROLE_ACCOUNT_SWITCHER_SNAPSHOT_MAX_BYTES = 500_000;

const SWITCH_PATH = /^\/app\/login\/secure\/(?:changerole|changeaccount)\.nl$/i;
const MY_ROLES_PATH = /^\/app\/(?:center\/myroles\.nl|login\/secure\/myroles\/)/i;
const LOGOUT_PATH = /^(?:\/app\/login\/(?:secure\/)?logout\.nl|\/pages\/nllogoutnoback\.jsp)$/i;

export type RoleAccountSwitcherEntryKind = 'role' | 'account';

export interface RoleAccountSwitcherEntryV2 {
  readonly active: boolean;
  readonly accountId: string | null;
  readonly current: boolean;
  readonly environment: ParsedAccountEnvironment;
  readonly groupKey: string;
  readonly groupLabel: string;
  readonly href: string;
  readonly id: string;
  readonly kind: RoleAccountSwitcherEntryKind;
  readonly label: string;
}

export interface RoleAccountSwitcherSnapshotV3 {
  readonly capturedAt: number;
  readonly complete: boolean;
  readonly context: {
    readonly accountId: string | null;
    readonly label: string;
  };
  readonly entries: readonly RoleAccountSwitcherEntryV2[];
  readonly hasAskOracle?: boolean;
  readonly hasNextSwitch?: boolean;
  readonly logoutHref: string | null;
  readonly myRolesHref: string | null;
  readonly origin: string;
  readonly principalFingerprint: string | null;
  readonly schemaVersion: typeof ROLE_ACCOUNT_SWITCHER_SCHEMA_VERSION;
}

function boundedLabel(value: string | null | undefined): string {
  return normalizeText(value).slice(0, ROLE_ACCOUNT_SWITCHER_LABEL_LIMIT).trim();
}

function isNetSuiteHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return normalized === 'netsuite.com' || normalized.endsWith('.netsuite.com');
}

export function sanitizeRoleAccountHref(
  href: string | null | undefined,
  currentUrl: string,
  kind: RoleAccountSwitcherEntryKind | 'logout' | 'my-roles',
): string | null {
  if (!href) return null;
  try {
    const base = new URL(currentUrl);
    const target = new URL(href, base.origin);
    const allowedPath = kind === 'my-roles'
      ? MY_ROLES_PATH.test(target.pathname)
      : kind === 'logout'
        ? LOGOUT_PATH.test(target.pathname)
        : SWITCH_PATH.test(target.pathname);
    if (
      base.protocol !== 'https:' ||
      target.protocol !== 'https:' ||
      !isNetSuiteHostname(base.hostname) ||
      target.origin !== base.origin ||
      !allowedPath ||
      target.username ||
      target.password
    ) {
      return null;
    }
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return null;
  }
}

export function extractRoleAccountPrincipalLabel(trigger: Element | null): string | null {
  if (!trigger) return null;
  const explicit = trigger.querySelector(
    '[data-nsp-principal], [data-header="user-name"], [data-automation-id*="UserName"], [data-automation-id*="userName"]',
  );
  const raw = boundedLabel(explicit?.textContent ?? trigger.textContent);
  if (!raw) return null;
  const [principal] = raw.split(/\s+[\-–—]\s+/);
  const normalized = boundedLabel(principal);
  return normalized && normalized.toLowerCase() !== 'change role' ? normalized : null;
}

export async function createRoleAccountPrincipalFingerprint(label: string | null): Promise<string | null> {
  const normalized = boundedLabel(label).toLowerCase();
  if (!normalized || !globalThis.crypto?.subtle) return null;
  try {
    const bytes = new TextEncoder().encode(normalized);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

function entryKindFromUrl(url: URL): RoleAccountSwitcherEntryKind | null {
  if (/\/changerole\.nl$/i.test(url.pathname)) return 'role';
  if (/\/changeaccount\.nl$/i.test(url.pathname)) return 'account';
  return null;
}

function normalizedAccountId(value: string | null): string {
  return (value ?? '').replace(/-/g, '_').trim().toUpperCase();
}

function hasActiveRoleMarker(item: Element, link: HTMLAnchorElement): boolean {
  const candidates = [item, link];
  for (const candidate of candidates) {
    if (
      /^(?:true|page)$/i.test(candidate.getAttribute('aria-current') ?? '') ||
      candidate.getAttribute('aria-selected') === 'true' ||
      candidate.getAttribute('aria-checked') === 'true' ||
      candidate.getAttribute('data-selected') === 'true' ||
      candidate.getAttribute('data-current') === 'true' ||
      /(?:^|\s)(?:is-selected|ns-menuitem-selected|oj-selected)(?:\s|$)/i.test(candidate.className)
    ) return true;
  }

  if (/[✓✔]/u.test(item.textContent ?? '')) return true;
  return Boolean(item.querySelector([
    '[aria-label*="current role" i]',
    '[title*="current role" i]',
    '[data-icon*="check" i]',
    '[data-testid*="check" i]',
    '[class*="checkmark" i]',
    '[class*="check-mark" i]',
  ].join(',')));
}

function captureEntry(
  link: HTMLAnchorElement,
  currentUrl: string,
  currentAccount: string | null,
): RoleAccountSwitcherEntryV2 | null {
  let parsed: URL;
  try {
    parsed = new URL(link.getAttribute('href') ?? '', new URL(currentUrl).origin);
  } catch {
    return null;
  }
  const kind = entryKindFromUrl(parsed);
  if (!kind) return null;
  const href = sanitizeRoleAccountHref(link.getAttribute('href'), currentUrl, kind);
  if (!href) return null;

  const accountId = kind === 'role' ? currentAccount : extractAccountCandidateFromHref(href);
  const groupCandidate = extractAccountGroupCandidateFromHref(href) ?? accountId ?? currentAccount;
  const item = link.closest("div[data-widget='MenuItem'], [role='menuitem'], li") ?? link;
  const fallbackLabel = getCleanAccountSwitcherText(link);
  const label = boundedLabel(kind === 'account' ? getVisibleAccountLabel(item, accountId) : fallbackLabel);
  const group = parseGroupInfo(groupCandidate, fallbackLabel);
  if (!label || !group) return null;

  const currentGroup = parseGroupInfo(currentAccount)?.key ?? null;
  const roleMarkerRoot = link.closest('div, li, [role="menuitem"]') ?? item;
  return {
    active: kind === 'role'
      ? hasActiveRoleMarker(roleMarkerRoot, link)
      : normalizedAccountId(accountId) === normalizedAccountId(currentAccount),
    accountId,
    current: Boolean(currentGroup && currentGroup === group.key),
    environment: parseAccountEnvironment(accountId),
    groupKey: group.key,
    groupLabel: kind === 'account' ? label : boundedLabel(group.label),
    href,
    id: `${kind}:${href}`,
    kind,
    label,
  };
}

export function captureRoleAccountSnapshot(
  popover: ParentNode,
  options: {
    currentUrl?: string;
    principalFingerprint?: string | null;
    principalLabel?: string | null;
    capturedAt?: number;
  } = {},
): RoleAccountSwitcherSnapshotV3 | null {
  const currentUrl = options.currentUrl ?? location.href;
  let pageUrl: URL;
  try {
    pageUrl = new URL(currentUrl);
  } catch {
    return null;
  }
  if (pageUrl.protocol !== 'https:' || !isNetSuiteHostname(pageUrl.hostname)) return null;

  const currentAccount = getCurrentHostAccountCandidate(pageUrl.hostname);
  const entries: RoleAccountSwitcherEntryV2[] = [];
  const seen = new Set<string>();
  let activeRoleCaptured = false;
  for (const link of Array.from(popover.querySelectorAll('a[href]')) as HTMLAnchorElement[]) {
    if (entries.length >= ROLE_ACCOUNT_SWITCHER_ENTRY_LIMIT) break;
    let entry = captureEntry(link, currentUrl, currentAccount);
    if (!entry || seen.has(entry.id)) continue;
    if (entry.kind === 'role' && entry.active) {
      if (activeRoleCaptured) entry = { ...entry, active: false };
      else activeRoleCaptured = true;
    }
    seen.add(entry.id);
    entries.push(entry);
  }

  const myRolesHref = (Array.from(popover.querySelectorAll('a[href]')) as HTMLAnchorElement[])
    .map((link) => sanitizeRoleAccountHref(link.getAttribute('href'), currentUrl, 'my-roles'))
    .find((href): href is string => Boolean(href)) ?? null;
  const logoutHref = (Array.from(popover.querySelectorAll('a[href]')) as HTMLAnchorElement[])
    .filter((link) => normalizeText(getCleanAccountSwitcherText(link)).toLowerCase() === 'log out')
    .map((link) => sanitizeRoleAccountHref(link.getAttribute('href'), currentUrl, 'logout'))
    .find((href): href is string => Boolean(href)) ?? null;

  const hasAskOracle = Boolean(
    popover.querySelector(
      '[aria-label="Launch Ask Oracle"], [data-widget="MenuItemButton"][aria-label*="Ask Oracle" i], a[href*="askoracle.nl"]',
    ) ||
    Array.from(popover.querySelectorAll('[role="button"], button, a, [data-widget="MenuItemButton"]')).some((el) =>
      /launch ask oracle/i.test(normalizeText(el.getAttribute('aria-label') || el.textContent)),
    ),
  );

  const hasNextSwitch = Boolean(
    popover.querySelector(
      '[aria-label="Switch to NetSuite Next"], [data-widget="MenuItemButton"][aria-label*="NetSuite Next" i]',
    ) ||
    Array.from(popover.querySelectorAll('[role="button"], button, a, [data-widget="MenuItemButton"]')).some((el) =>
      /switch to netsuite next/i.test(normalizeText(el.getAttribute('aria-label') || el.textContent)),
    ),
  );

  const complete = entries.length > 0 && entries.length < ROLE_ACCOUNT_SWITCHER_ENTRY_LIMIT;
  const snapshot: RoleAccountSwitcherSnapshotV3 = {
    capturedAt: options.capturedAt ?? Date.now(),
    complete,
    context: {
      accountId: currentAccount,
      label: boundedLabel(options.principalLabel) || boundedLabel(currentAccount) || 'Current context',
    },
    entries,
    hasAskOracle: hasAskOracle || undefined,
    hasNextSwitch: hasNextSwitch || undefined,
    logoutHref,
    myRolesHref,
    origin: pageUrl.origin,
    principalFingerprint: options.principalFingerprint ?? null,
    schemaVersion: ROLE_ACCOUNT_SWITCHER_SCHEMA_VERSION,
  };
  return JSON.stringify(snapshot).length <= ROLE_ACCOUNT_SWITCHER_SNAPSHOT_MAX_BYTES ? snapshot : null;
}

export function isRoleAccountSwitcherSnapshot(value: unknown): value is RoleAccountSwitcherSnapshotV3 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const snapshot = value as Partial<RoleAccountSwitcherSnapshotV3>;
  if (
    snapshot.schemaVersion !== ROLE_ACCOUNT_SWITCHER_SCHEMA_VERSION ||
    snapshot.complete !== true ||
    !Number.isFinite(snapshot.capturedAt) ||
    typeof snapshot.origin !== 'string' ||
    !Array.isArray(snapshot.entries) ||
    snapshot.entries.length === 0 ||
    snapshot.entries.length > ROLE_ACCOUNT_SWITCHER_ENTRY_LIMIT
  ) return false;
  if (JSON.stringify(value).length > ROLE_ACCOUNT_SWITCHER_SNAPSHOT_MAX_BYTES) return false;
  if (
    snapshot.logoutHref !== null &&
    (typeof snapshot.logoutHref !== 'string' ||
      sanitizeRoleAccountHref(snapshot.logoutHref, `${snapshot.origin}/`, 'logout') !== snapshot.logoutHref)
  ) return false;
  if (
    snapshot.myRolesHref !== null &&
    (typeof snapshot.myRolesHref !== 'string' ||
      sanitizeRoleAccountHref(snapshot.myRolesHref, `${snapshot.origin}/`, 'my-roles') !== snapshot.myRolesHref)
  ) return false;
  if (snapshot.hasAskOracle !== undefined && typeof snapshot.hasAskOracle !== 'boolean') return false;
  if (snapshot.hasNextSwitch !== undefined && typeof snapshot.hasNextSwitch !== 'boolean') return false;
  return snapshot.entries.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const candidate = entry as Partial<RoleAccountSwitcherEntryV2>;
    return (candidate.kind === 'role' || candidate.kind === 'account') &&
      typeof candidate.active === 'boolean' &&
      typeof candidate.id === 'string' &&
      typeof candidate.href === 'string' &&
      typeof candidate.label === 'string' &&
      candidate.label.length > 0 &&
      candidate.label.length <= ROLE_ACCOUNT_SWITCHER_LABEL_LIMIT &&
      sanitizeRoleAccountHref(candidate.href, `${snapshot.origin}/`, candidate.kind) === candidate.href;
  });
}

import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { ensureDocumentStyle } from '../../core/dom/styles';
import { runRegisteredCleanup } from '../../core/lifecycle-scope-utils';
import { getActiveDocument as resolveActiveDocument, getActiveWindow as resolveActiveWindow } from '../../core/dom/document';
import { resolvePlacementMode as resolvePlacementModeSetting } from '../../core/utils/settings';
import { browser } from 'wxt/browser';
import { runFeatureStorageMutation } from '../../core/storage/feature-storage-client';
import {
  ACCOUNT_SWITCHER_RENDERED_EVENT,
  cleanVisibleAccountLabel,
  extractAccountGroupCandidateFromHref,
  findVisibleRoleSwitcherPopovers,
  getCleanAccountSwitcherText,
  getAccountEnvironmentSortPriority,
  getCurrentHostAccountCandidate,
  hasConfiguredAccountRoot,
  getMyRolesAccountId,
  getRoleAccountItems,
  isMyRolesPage,
  isRoleMenuTrigger,
  isRoleSwitcherPopover,
  mutationIncludesAccountSwitcherNode,
  normalizeText,
  parseAccountEnvironment,
  parseGroupInfo,
  parseVisibleLabelGroupInfo,
  resetMyRolesAccountIdCache,
  shouldRenderAccountGroupHeader,
  getVisibleAccountLabel,
  type GroupInfo,
} from '../account-switcher-shared';
import {
  ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
  compareResolvedGroups,
  createDefaultAccountSwitcherGroupingConfig,
  getBucketDisplayMode,
  getAccountSwitcherGroupingConfigFromSettings,
  orderBucketKeys,
  parseAccountSwitcherGroupingConfigJson,
  resolveAccountDisplayLabel,
  resolveConfiguredGroup,
  serializeAccountSwitcherGroupingConfig,
  toDetectedAccountSwitcherGroup,
  type AccountSwitcherGroupingConfigV1,
  type AccountSwitcherGroupingDetectedGroup,
  type AccountSwitcherGroupingResolvedGroup,
} from '../account-switcher-grouping/config';
import {
  resolveAccountSwitcherCollapsePolicy,
  type ResolvedAccountSwitcherCollapsePolicy,
} from './config';

const STYLE_ID = 'nsp-account-switcher-collapse-style';
const GROUP_ATTR = 'data-nsp-switcher-group';
const BUCKET_ATTR = 'data-nsp-switcher-bucket';
const HEADER_ATTR = 'data-nsp-switcher-group-header';
const HEADER_KIND_ATTR = 'data-nsp-switcher-header-kind';
const HEADER_OWNER_ATTR = 'data-nsp-switcher-group-owner';
const HEADER_OWNER = 'collapse';
const ROW_KIND_ATTR = 'data-nsp-switcher-row-kind';
const EXPECTED_VISIBILITY_ATTR = 'data-nsp-switcher-expected-visibility';
const TOGGLE_ATTR = 'data-nsp-switcher-collapse-toggle';
const TOGGLE_LABEL_ATTR = 'data-nsp-switcher-collapse-label';
const TOGGLE_STATE_ATTR = 'data-nsp-switcher-collapse-state';
const FAVORITE_ATTR = 'data-nsp-switcher-favorite-toggle';
const FAVORITE_STATE_ATTR = 'data-nsp-switcher-favorite-state';
const INLINE_FAVORITE_ATTR = 'data-nsp-switcher-inline-favorite';
const CURRENT_ROLES_SECTION_KEY = '__current-roles__';
const OTHER_ACCOUNTS_SECTION_KEY = '__other-accounts__';
const NON_FAVORITE_ACCOUNTS_SECTION_KEY = '__other-accounts-non-favorites__';
const OTHER_ACCOUNTS_TOGGLE_ATTR = 'data-nsp-switcher-other-accounts-toggle';
const OTHER_ACCOUNTS_ROLE_ADDED_ATTR = 'data-nsp-switcher-other-accounts-role-added';
const OTHER_ACCOUNTS_TABINDEX_ADDED_ATTR = 'data-nsp-switcher-other-accounts-tabindex-added';
const OTHER_ACCOUNTS_SUMMARY_ATTR = 'data-nsp-switcher-other-accounts-summary';
const OTHER_ACCOUNTS_EMPTY_ATTR = 'data-nsp-switcher-other-accounts-empty';
const ACTIVE_ATTR = 'data-nsp-switcher-collapse-active';
const STABLE_WIDTH_ATTR = 'data-nsp-switcher-stable-width';
const STABLE_HEIGHT_ATTR = 'data-nsp-switcher-stable-height';
const STABLE_WIDTH_VAR = '--nsp-switcher-stable-width';
const SCROLL_PANEL_SELECTOR = 'div[data-widget="ScrollPanel"], [data-widget="ScrollPanel"]';
const SCROLL_BUTTON_SELECTOR = '[data-widget="ScrollButton"]';
const OWN_MUTATION_SUPPRESSION_MS = 180;
const POPOVER_RECOVERY_PASS_DELAYS = [80, 240, 640, 1400];
const WIDTH_STABILIZATION_DELAY_MS = 180;
const REDWOOD_MIN_SCROLL_HEIGHT = 112;
const REDWOOD_VIEWPORT_VERTICAL_PADDING = 96;
const GROUPING_FEATURE_ID = 'account-switcher-grouping';
const CANONICAL_SWITCHER_FEATURE_ID = 'role-account-switcher';
const MY_ROLES_SEARCH_HOST_ATTR = 'data-nsp-role-account-myroles-search';
const MY_ROLES_SEARCH_INPUT_ATTR = 'data-nsp-role-account-myroles-search-input';
const MY_ROLES_ACCOUNTS_HOST_ID = 'nsp-role-account-myroles-accounts';
const MY_ROLES_NATIVE_GRID_ATTR = 'data-nsp-role-account-myroles-native-grid';
const MY_ROLES_COPY_ATTR = 'data-nsp-role-account-myroles-copy';
const DEFAULT_SETTINGS = {
  placementMode: 'auto',
};

let enabled = false;
let listenersInstalled = false;
let passScheduled = false;
let passFallbackTimerId: number | null = null;
let placementMode = DEFAULT_SETTINGS.placementMode;
let groupingConfig: AccountSwitcherGroupingConfigV1 | null = null;
let collapsePolicy: ResolvedAccountSwitcherCollapsePolicy = resolveAccountSwitcherCollapsePolicy(undefined);
let documentObserver: MutationObserver | null = null;
let groupingConfigLoadToken = 0;
let lifecycleGeneration = 0;
let storageChangeListener: ((changes: Record<string, unknown>, area: string) => void) | null = null;
let activeDocument: Document | null = null;
let activePageUrl = '';
const getActiveDocument = (): Document => resolveActiveDocument(activeDocument);
const getActiveWindow = (): Window & typeof globalThis => resolveActiveWindow(activeDocument, window);

function getActiveUrl(): URL {
  const fallback = getActiveDocument().location.href;
  try {
    return new URL(activePageUrl || fallback, fallback);
  } catch {
    return new URL(fallback);
  }
}

const collapsedGroups = new Set<string>();
const collapsedBuckets = new Set<string>();
const expandedGroups = new Set<string>();
const expandedBuckets = new Set<string>();
const defaultCollapsedGroups = new Set<string>();
const defaultCollapsedBuckets = new Set<string>();
let suppressObserverUntil = 0;
let recoveryPassesScheduled = false;
let widthMeasureCanvas: HTMLCanvasElement | null = null;
let activeHeaderReusePool: Map<string, HTMLDivElement[]> | null = null;
const pendingWidthStabilization = new WeakSet<ParentNode>();
let myRolesOnly = false;

type CollapseEntry<TNode extends HTMLElement = HTMLElement> = {
  accountCandidate?: string | null;
  detected: AccountSwitcherGroupingDetectedGroup;
  isCurrentAccountCandidate?: boolean;
  isCurrentSource?: boolean;
  kind?: 'account' | 'role';
  group: GroupInfo;
  node: TNode;
  resolved: AccountSwitcherGroupingResolvedGroup;
};

type EntryRoot = {
  entries: CollapseEntry[];
  group: GroupInfo;
  resolved: AccountSwitcherGroupingResolvedGroup;
};

function getHeaderReuseKey(kind: 'bucket' | 'group', bucketKey: string, groupKey: string): string {
  return `${kind}\u0000${bucketKey}\u0000${groupKey}`;
}

function collectHeaderReusePool(root: ParentNode): Map<string, HTMLDivElement[]> {
  const pool = new Map<string, HTMLDivElement[]>();
  const headers = root.querySelectorAll(
    `div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"]`,
  ) as NodeListOf<HTMLDivElement>;

  headers.forEach((header) => {
    const kind = header.getAttribute(HEADER_KIND_ATTR);
    if (kind !== 'bucket' && kind !== 'group') return;

    const bucketKey = header.getAttribute(BUCKET_ATTR) ?? '';
    const groupKey = header.getAttribute(GROUP_ATTR) ?? '';
    const key = getHeaderReuseKey(kind, bucketKey, groupKey);
    pool.set(key, [...(pool.get(key) ?? []), header]);
  });

  return pool;
}

function takeReusableHeader(kind: 'bucket' | 'group', bucketKey: string, groupKey: string): HTMLDivElement | null {
  const pool = activeHeaderReusePool;
  if (!pool) return null;

  const key = getHeaderReuseKey(kind, bucketKey, groupKey);
  const headers = pool.get(key);
  const header = headers?.shift() ?? null;
  if (headers && !headers.length) pool.delete(key);
  if (!header) return null;

  header.replaceChildren();
  header.style.display = '';
  header.removeAttribute(OTHER_ACCOUNTS_TOGGLE_ATTR);
  header.removeAttribute(OTHER_ACCOUNTS_SUMMARY_ATTR);
  header.removeAttribute(TOGGLE_STATE_ATTR);
  header.removeAttribute('aria-label');
  header.removeAttribute('title');
  header.removeAttribute('aria-expanded');
  return header;
}

type EnvironmentBadgeType = 'prod' | 'sb' | 'rp' | 'tstdrv' | 'qa' | 'dm' | 'other';

const ENVIRONMENT_BADGE_TYPE_COLORS: Record<EnvironmentBadgeType, { background: string; color: string }> = {
  prod: { background: '#4b5563', color: '#ffffff' },
  sb: { background: '#af9553', color: '#ffffff' },
  rp: { background: '#64748b', color: '#ffffff' },
  tstdrv: { background: '#c7372f', color: '#ffffff' },
  qa: { background: '#a96f4d', color: '#ffffff' },
  dm: { background: '#437c94', color: '#ffffff' },
  other: { background: '#64748b', color: '#ffffff' },
};

function applyEnvironmentBadgeInlineStyle(badge: HTMLElement, badgeType: EnvironmentBadgeType): void {
  const colors = ENVIRONMENT_BADGE_TYPE_COLORS[badgeType];
  badge.style.setProperty('align-items', 'center', 'important');
  badge.style.setProperty('background', colors.background, 'important');
  badge.style.setProperty('background-color', colors.background, 'important');
  badge.style.setProperty('border', '0', 'important');
  badge.style.setProperty('border-radius', '4px', 'important');
  badge.style.setProperty('box-sizing', 'border-box', 'important');
  badge.style.setProperty('color', colors.color, 'important');
  badge.style.setProperty('display', 'inline-flex', 'important');
  badge.style.setProperty('flex', '0 0 46px', 'important');
  badge.style.setProperty('font-family', 'Arial, Helvetica, sans-serif', 'important');
  badge.style.setProperty('font-size', '0', 'important');
  badge.style.setProperty('font-weight', '700', 'important');
  badge.style.setProperty('height', '22px', 'important');
  badge.style.setProperty('justify-content', 'center', 'important');
  badge.style.setProperty('letter-spacing', '0', 'important');
  badge.style.setProperty('line-height', '16px', 'important');
  badge.style.setProperty('max-width', '46px', 'important');
  badge.style.setProperty('min-width', '46px', 'important');
  badge.style.setProperty('overflow', 'visible', 'important');
  badge.style.setProperty('padding', '1px 0 2px', 'important');
  badge.style.setProperty('text-align', 'center', 'important');
  badge.style.setProperty('width', '46px', 'important');
}

const resolvePlacementMode = (settings: Record<string, string | number | boolean> | undefined): string =>
  resolvePlacementModeSetting(settings, DEFAULT_SETTINGS.placementMode);

function getPopoverLinkKind(href: string): 'account' | 'role' | null {
  if (/\/app\/login\/secure\/changeaccount\.nl/i.test(href)) return 'account';
  if (/\/app\/login\/secure\/changerole\.nl/i.test(href)) return 'role';
  return null;
}

function normalizeAccountCandidateForCompare(value: string | null | undefined): string {
  const normalized = normalizeText(value).replace(/[-\s]+/g, '_').toUpperCase();
  const testDriveMatch = normalized.match(/^(?:TD|TSTDRV)_?(\d+)((?:_SB\d+)?(?:_RP)?)$/);
  return testDriveMatch ? `${testDriveMatch[1]}${testDriveMatch[2] ?? ''}` : normalized;
}

function isCurrentAccountCandidate(candidate: string | null | undefined): boolean {
  const currentCandidate = normalizeAccountCandidateForCompare(
    getCurrentHostAccountCandidate(getActiveUrl().hostname),
  );
  const normalizedCandidate = normalizeAccountCandidateForCompare(candidate);
  return Boolean(currentCandidate && normalizedCandidate && currentCandidate === normalizedCandidate);
}

function isRoleSwitcherSearchInput(input: HTMLInputElement): boolean {
  return (
    input.type === 'search' ||
    /search/i.test(input.getAttribute('placeholder') ?? '') ||
    /search/i.test(input.getAttribute('aria-label') ?? '')
  );
}

function normalizeSearchText(value: string | null | undefined): string {
  return normalizeText(value).toLowerCase();
}

function getPopoverSearchQuery(popover: ParentNode): string {
  const inputs = Array.from(popover.querySelectorAll('input')) as HTMLInputElement[];
  const searchInput = inputs.find((input) => isRoleSwitcherSearchInput(input) && normalizeText(input.value).length > 0);
  return normalizeSearchText(searchInput?.value);
}

function ensureMyRolesSearch(rows: readonly HTMLElement[]): HTMLInputElement | null {
  const root = getActiveDocument();
  const existing = root.querySelector<HTMLInputElement>(`[${MY_ROLES_SEARCH_INPUT_ATTR}="1"]`);
  if (existing) return existing;
  const firstRow = rows[0];
  if (!firstRow) return null;
  const grid = firstRow.closest<HTMLElement>('#myroles-grid, [data-widget="Grid"]') ?? firstRow.parentElement;
  const parent = grid?.parentElement;
  if (!grid || !parent) return null;

  const host = root.createElement('div');
  host.setAttribute(MY_ROLES_SEARCH_HOST_ATTR, '1');
  host.style.cssText = 'padding:8px 0;background:#fff;max-width:440px;';
  const input = root.createElement('input');
  input.type = 'search';
  input.setAttribute(MY_ROLES_SEARCH_INPUT_ATTR, '1');
  input.setAttribute('aria-label', 'Search roles and accounts');
  input.placeholder = 'Search roles, accounts or environments…';
  input.style.cssText = 'box-sizing:border-box;width:100%;height:32px;padding:4px 8px;border:1px solid rgba(22,21,19,.5);border-radius:4px;background:#fff;color:#161513;font:13.75px/16px -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;';
  host.append(input);
  parent.insertBefore(host, grid);
  return input;
}

function appendToggleContents(button: HTMLButtonElement, labelText: string): void {
  const indicator = getActiveDocument().createElement('span');
  indicator.className = 'nsp-account-switcher-collapse-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  button.appendChild(indicator);

  const label = getActiveDocument().createElement('span');
  label.className = 'nsp-account-switcher-collapse-label';
  label.textContent = labelText;
  button.appendChild(label);
}

function isFavoriteGroup(groupKey: string): boolean {
  return Boolean(groupingConfig?.favorites.includes(groupKey));
}

function appendFavoriteContents(button: HTMLButtonElement): void {
  const icon = getActiveDocument().createElement('span');
  icon.className = 'nsp-account-switcher-favorite-icon';
  icon.setAttribute('aria-hidden', 'true');
  button.appendChild(icon);
}

function createFavoriteButton(group: GroupInfo, inline = false): HTMLButtonElement {
  const button = getActiveDocument().createElement('button');
  button.type = 'button';
  button.className = inline
    ? 'nsp-account-switcher-favorite-button nsp-account-switcher-inline-favorite-button'
    : 'nsp-account-switcher-favorite-button';
  button.setAttribute(FAVORITE_ATTR, '1');
  button.setAttribute(GROUP_ATTR, group.key);
  button.setAttribute(TOGGLE_LABEL_ATTR, group.label);
  if (inline) button.setAttribute(INLINE_FAVORITE_ATTR, '1');
  appendFavoriteContents(button);
  return button;
}

function applyFavoriteButtonState(button: HTMLButtonElement, groupKey: string, label: string): void {
  const favorite = isFavoriteGroup(groupKey);
  button.setAttribute('aria-pressed', favorite ? 'true' : 'false');
  button.setAttribute(FAVORITE_STATE_ATTR, favorite ? 'favorite' : 'normal');
  button.setAttribute('aria-label', favorite ? `Remove ${label} from favorites` : `Mark ${label} as favorite`);
  button.title = favorite ? 'Remove favorite' : 'Mark favorite';
}

function createInlineFavoriteButton(entry: CollapseEntry): HTMLButtonElement {
  const button = createFavoriteButton(entry.group, true);
  applyFavoriteButtonState(button, entry.group.key, entry.group.label);
  return button;
}

function createHeader(group: GroupInfo, bucketKey?: string): HTMLDivElement {
  const header = takeReusableHeader('group', bucketKey ?? '', group.key) ?? getActiveDocument().createElement('div');
  header.setAttribute(HEADER_ATTR, '1');
  header.setAttribute(HEADER_OWNER_ATTR, HEADER_OWNER);
  header.setAttribute(HEADER_KIND_ATTR, 'group');
  header.setAttribute(GROUP_ATTR, group.key);
  if (bucketKey) header.setAttribute(BUCKET_ATTR, bucketKey);

  const button = getActiveDocument().createElement('button');
  button.type = 'button';
  button.className = 'nsp-account-switcher-collapse-toggle';
  button.setAttribute(TOGGLE_ATTR, '1');
  button.setAttribute(GROUP_ATTR, group.key);
  if (bucketKey) button.setAttribute(BUCKET_ATTR, bucketKey);
  button.setAttribute(TOGGLE_LABEL_ATTR, group.label);
  button.setAttribute('aria-expanded', 'true');
  appendToggleContents(button, group.label);

  header.appendChild(button);
  header.appendChild(createFavoriteButton(group));

  return header;
}

function cloneGroupingConfig(config: AccountSwitcherGroupingConfigV1): AccountSwitcherGroupingConfigV1 {
  return {
    ...config,
    accountAliases: { ...config.accountAliases },
    accountFamilyAliases: { ...config.accountFamilyAliases },
    bucketAssignments: { ...config.bucketAssignments },
    bucketDisplayModes: { ...config.bucketDisplayModes },
    bucketOrder: [...config.bucketOrder],
    favorites: [...config.favorites],
    hiddenBuckets: [...config.hiddenBuckets],
    labels: { ...config.labels },
    order: [...config.order],
    rootLabelPriorities: { ...config.rootLabelPriorities },
    roots: { ...config.roots },
  };
}

function toggleFavoriteInConfig(config: AccountSwitcherGroupingConfigV1, groupKey: string): AccountSwitcherGroupingConfigV1 {
  const next = cloneGroupingConfig(config);
  const favorites = new Set(next.favorites);
  if (favorites.has(groupKey)) {
    favorites.delete(groupKey);
  } else {
    favorites.add(groupKey);
  }
  next.favorites = Array.from(favorites);
  return next;
}

async function persistFavoriteToggle(groupKey: string): Promise<void> {
  const localNextConfig = toggleFavoriteInConfig(groupingConfig ?? createDefaultAccountSwitcherGroupingConfig(), groupKey);
  groupingConfig = localNextConfig;
  schedulePass();

  try {
    await runFeatureStorageMutation({
      fallbackConfig: serializeAccountSwitcherGroupingConfig(localNextConfig),
      groupKey,
      type: 'account-grouping.favorite-toggle',
    });
  } catch {
    // Favoriting is a convenience control. Keep the immediate UI state even if storage is unavailable.
  }
}

function isBucketCollapsed(bucketKey: string): boolean {
  if (expandedBuckets.has(bucketKey)) return false;
  if (collapsedBuckets.has(bucketKey)) return true;
  return defaultCollapsedBuckets.has(bucketKey);
}

function isGroupCollapsed(groupKey: string): boolean {
  if (expandedGroups.has(groupKey)) return false;
  if (collapsedGroups.has(groupKey)) return true;
  return defaultCollapsedGroups.has(groupKey);
}

function resetPopoverOpenState(): void {
  expandedBuckets.clear();
  collapsedBuckets.clear();
  expandedGroups.clear();
  collapsedGroups.clear();
}

function toggleOtherAccountsSection(source?: Element | null): void {
  lockPopoverWidthBeforeVisibilityChange(source);
  const isCollapsed = isBucketCollapsed(OTHER_ACCOUNTS_SECTION_KEY);
  if (isCollapsed) {
    expandedBuckets.add(OTHER_ACCOUNTS_SECTION_KEY);
    collapsedBuckets.delete(OTHER_ACCOUNTS_SECTION_KEY);
  } else {
    collapsedBuckets.add(OTHER_ACCOUNTS_SECTION_KEY);
    expandedBuckets.delete(OTHER_ACCOUNTS_SECTION_KEY);
  }
  runPass();
}

function toggleCollapseButton(toggleButton: HTMLButtonElement): void {
  lockPopoverWidthBeforeVisibilityChange(toggleButton);
  const header = toggleButton.closest(
    `div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"]`,
  ) as HTMLElement | null;
  const isBucketToggle = header?.getAttribute(HEADER_KIND_ATTR) === 'bucket';
  const key = isBucketToggle
    ? toggleButton.getAttribute(BUCKET_ATTR) ?? header?.getAttribute(BUCKET_ATTR) ?? ''
    : toggleButton.getAttribute(GROUP_ATTR) ?? '';
  if (!key) return;

  const expandedSet = isBucketToggle ? expandedBuckets : expandedGroups;
  const collapsedSet = isBucketToggle ? collapsedBuckets : collapsedGroups;
  const isCollapsed = isBucketToggle ? isBucketCollapsed(key) : isGroupCollapsed(key);
  if (isCollapsed) {
    expandedSet.add(key);
    collapsedSet.delete(key);
  } else {
    collapsedSet.add(key);
    expandedSet.delete(key);
  }

  if (!isBucketToggle && applyGroupToggleInPlace(toggleButton, key)) return;
  schedulePass();
}

function applyGroupToggleInPlace(toggleButton: HTMLButtonElement, groupKey: string): boolean {
  const header = toggleButton.closest(
    `div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"]`,
  ) as HTMLElement | null;
  const root = (
    toggleButton.closest('div[data-widget="Popover"][role="dialog"]') ??
    toggleButton.closest('[data-widget="Menu"], [role="menu"], #myroles-grid') ??
    header?.parentElement
  ) as HTMLElement | null;
  if (!header || !root) return false;

  const bucketKey = toggleButton.getAttribute(BUCKET_ATTR) ?? header.getAttribute(BUCKET_ATTR) ?? '';
  const expanded = !isBucketCollapsed(bucketKey) && !isGroupCollapsed(groupKey);
  header.style.display = bucketKey && isBucketCollapsed(bucketKey) ? 'none' : '';
  toggleButton.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  toggleButton.setAttribute(TOGGLE_STATE_ATTR, expanded ? 'expanded' : 'collapsed');

  const groupedRows = root.querySelectorAll(`[${ROW_KIND_ATTR}]`) as NodeListOf<HTMLElement>;
  groupedRows.forEach((row) => {
    if (row.getAttribute(GROUP_ATTR) !== groupKey) return;
    const rowBucketKey = row.getAttribute(BUCKET_ATTR) ?? bucketKey;
    const visible = !isBucketCollapsed(rowBucketKey) && !isGroupCollapsed(groupKey);
    row.setAttribute(EXPECTED_VISIBILITY_ATTR, visible ? 'visible' : 'hidden');
    row.style.display = visible ? '' : 'none';
  });

  requestPopoverWidthStabilization(root);
  const ownerDocument = getActiveDocument();
  ownerDocument.dispatchEvent(new (ownerDocument.defaultView?.Event ?? Event)(ACCOUNT_SWITCHER_RENDERED_EVENT));
  return true;
}

function getToggleButtonFromTarget(target: Element | null): HTMLButtonElement | null {
  const button = target?.closest(`button[${TOGGLE_ATTR}="1"]`) as HTMLButtonElement | null;
  if (button) return button;

  const header = target?.closest(
    `div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"]`,
  ) as HTMLElement | null;
  return header?.querySelector(`button[${TOGGLE_ATTR}="1"]`) as HTMLButtonElement | null;
}

function createBucketHeader(bucketKey: string, bucketLabel: string): HTMLDivElement {
  const groupKey = `bucket-${bucketKey}`;
  const header = takeReusableHeader('bucket', bucketKey, groupKey) ?? getActiveDocument().createElement('div');
  header.setAttribute(HEADER_ATTR, '1');
  header.setAttribute(HEADER_OWNER_ATTR, HEADER_OWNER);
  header.setAttribute(HEADER_KIND_ATTR, 'bucket');
  header.setAttribute(GROUP_ATTR, groupKey);
  header.setAttribute(BUCKET_ATTR, bucketKey);

  const button = getActiveDocument().createElement('button');
  button.type = 'button';
  button.className = 'nsp-account-switcher-collapse-toggle nsp-account-switcher-collapse-bucket-toggle';
  button.setAttribute(TOGGLE_ATTR, '1');
  button.setAttribute(GROUP_ATTR, groupKey);
  button.setAttribute(BUCKET_ATTR, bucketKey);
  button.setAttribute(TOGGLE_LABEL_ATTR, bucketLabel);
  button.setAttribute('aria-expanded', 'true');
  appendToggleContents(button, bucketLabel);
  header.appendChild(button);

  return header;
}

function createOtherAccountsHeader(): HTMLDivElement {
  const header = createBucketHeader(OTHER_ACCOUNTS_SECTION_KEY, 'Switch to another account');
  header.setAttribute(OTHER_ACCOUNTS_TOGGLE_ATTR, '1');
  return header;
}

function createOtherAccountsEmptyState(searchQuery: string): HTMLDivElement {
  const empty = getActiveDocument().createElement('div');
  empty.setAttribute(OTHER_ACCOUNTS_EMPTY_ATTR, '1');
  empty.textContent = searchQuery ? 'No matching accounts' : 'No favorite groups yet';
  return empty;
}

function isNativeOtherAccountsHeader(node: HTMLElement): boolean {
  const text = normalizeText(node.textContent).toLowerCase();
  return /\bswitch\b/.test(text) && (text.includes('company') || text.includes('another account'));
}

function findNativeOtherAccountsHeader(firstEntry: HTMLElement): HTMLElement | null {
  let cursor = firstEntry.previousElementSibling as HTMLElement | null;
  while (cursor) {
    if (cursor.hasAttribute(HEADER_ATTR)) return null;
    if (isNativeOtherAccountsHeader(cursor)) return cursor;
    if (cursor.matches("div[data-widget='MenuItem'], [role='menuitem'], li")) return null;
    cursor = cursor.previousElementSibling as HTMLElement | null;
  }
  return null;
}

function setOtherAccountsHeaderState(
  header: HTMLElement,
  options: { expanded: boolean; renderedGroups?: number; searchQuery?: string },
): void {
  const { expanded, renderedGroups = 0, searchQuery = '' } = options;
  const summary = expanded
    ? renderedGroups > 0
      ? `${renderedGroups} shown`
      : searchQuery
        ? 'No matches'
        : 'No favorites'
    : 'Click to expand';
  const label = expanded ? 'Collapse Switch to another account' : 'Expand Switch to another account';

  header.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  header.setAttribute(TOGGLE_STATE_ATTR, expanded ? 'expanded' : 'collapsed');
  header.setAttribute(OTHER_ACCOUNTS_SUMMARY_ATTR, summary);
  header.setAttribute('aria-label', label);
  header.title = label;

  const button = header.querySelector(`button[${TOGGLE_ATTR}="1"]`) as HTMLButtonElement | null;
  if (button) {
    button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    button.setAttribute(TOGGLE_STATE_ATTR, expanded ? 'expanded' : 'collapsed');
  }
}

function getPopoverWidthTargets(popover: HTMLElement): HTMLElement[] {
  const targets = new Set<HTMLElement>([popover]);
  const closestDialog = popover.closest('div[data-widget="Popover"][role="dialog"], [role="dialog"]');
  if (closestDialog instanceof HTMLElement) targets.add(closestDialog);

  if (popover.matches(SCROLL_PANEL_SELECTOR) || popover.querySelector(SCROLL_PANEL_SELECTOR)) return Array.from(targets);

  popover.querySelectorAll('div[data-widget="Menu"], [role="menu"]').forEach((node) => {
    if (node instanceof HTMLElement) targets.add(node);
  });

  const firstMenuItem = popover.querySelector('div[data-widget="MenuItem"], [role="menuitem"], li');
  if (firstMenuItem instanceof HTMLElement) {
    const menuParent = firstMenuItem.parentElement;
    const menuContainer = menuParent?.parentElement;
    if (menuParent && popover.contains(menuParent)) targets.add(menuParent);
    if (menuContainer && popover.contains(menuContainer) && !menuContainer.matches(SCROLL_PANEL_SELECTOR)) {
      targets.add(menuContainer);
    }
  }

  return Array.from(targets);
}

function measureTextWidth(text: string, font: string): number {
  try {
    widthMeasureCanvas ??= getActiveDocument().createElement('canvas');
    const context = widthMeasureCanvas.getContext('2d');
    if (context) {
      context.font = font;
      return context.measureText(text).width;
    }
  } catch {
    // Happy DOM and restricted pages may not expose canvas metrics.
  }
  return text.length * 7.2;
}

function estimatePopoverContentWidth(popover: HTMLElement): number {
  const nodes = Array.from(
    popover.querySelectorAll(
      'div[data-widget="MenuItem"], [role="menuitem"], li, button, a',
    ),
  ) as HTMLElement[];
  let maxTextWidth = 0;

  for (const node of nodes) {
    const text = normalizeText(node.textContent);
    if (!text) continue;

    const style = node.ownerDocument.defaultView?.getComputedStyle(node) ?? getComputedStyle(node);
    const font =
      style.font ||
      `${style.fontStyle} ${style.fontVariant} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const horizontalPadding =
      Number.parseFloat(style.paddingLeft || '0') + Number.parseFloat(style.paddingRight || '0');
    maxTextWidth = Math.max(maxTextWidth, measureTextWidth(text, font) + horizontalPadding);
  }

  return Math.ceil(maxTextWidth + 132);
}

function stabilizePopoverWidth(popover: ParentNode): void {
  if (!(popover instanceof HTMLElement)) return;
  const isRedwoodPopover = popover.matches(SCROLL_PANEL_SELECTOR) || !!popover.querySelector(SCROLL_PANEL_SELECTOR);

  const targets = getPopoverWidthTargets(popover);
  const measuredWidth = Math.max(...targets.map((target) => target.getBoundingClientRect().width));
  const estimatedContentWidth = isRedwoodPopover ? 0 : estimatePopoverContentWidth(popover);
  if (measuredWidth <= 0 && estimatedContentWidth <= 0) return;

  const viewportLimit = Math.max(320, Math.floor(getActiveWindow().innerWidth - 24));
  const previous = Math.max(...targets.map((target) => Number(target.getAttribute(STABLE_WIDTH_ATTR) ?? 0)));
  const measuredForLock =
    previous > 0 && measuredWidth > previous && measuredWidth <= previous + 4
      ? previous
      : Math.ceil(measuredWidth);
  const next = Math.min(viewportLimit, Math.max(previous, measuredForLock, estimatedContentWidth));
  if (!Number.isFinite(next) || next <= 0) return;

  const nextValue = String(next);
  const nextPx = `${next}px`;
  for (const target of targets) {
    const needsWrite =
      target.getAttribute(STABLE_WIDTH_ATTR) !== nextValue ||
      target.style.getPropertyValue(STABLE_WIDTH_VAR) !== nextPx ||
      target.style.width !== nextPx ||
      target.style.minWidth !== nextPx ||
      target.style.maxWidth !== nextPx ||
      (!isRedwoodPopover && target.style.getPropertyValue('scrollbar-gutter') !== 'stable');
    if (!needsWrite) continue;

    target.setAttribute(STABLE_WIDTH_ATTR, nextValue);
    target.style.setProperty(STABLE_WIDTH_VAR, nextPx, 'important');
    target.style.setProperty('box-sizing', 'border-box', 'important');
    target.style.setProperty('flex-shrink', '0', 'important');
    target.style.setProperty('min-width', nextPx, 'important');
    target.style.setProperty('width', nextPx, 'important');
    target.style.setProperty('max-width', nextPx, 'important');
    target.style.setProperty('overflow-x', 'hidden', 'important');
    target.style.setProperty('overflow-anchor', 'none', 'important');
    if (!isRedwoodPopover) target.style.setProperty('scrollbar-gutter', 'stable', 'important');
    target.style.setProperty('transition-property', 'none', 'important');
  }
}

function restoreLockedPopoverWidth(popover: HTMLElement): boolean {
  let restored = false;

  for (const target of getPopoverWidthTargets(popover)) {
    const lockedWidth = Number(target.getAttribute(STABLE_WIDTH_ATTR) ?? 0);
    if (!Number.isFinite(lockedWidth) || lockedWidth <= 0) continue;

    const lockedPx = `${lockedWidth}px`;
    if (
      target.style.getPropertyValue(STABLE_WIDTH_VAR) === lockedPx &&
      target.style.width === lockedPx &&
      target.style.minWidth === lockedPx &&
      target.style.maxWidth === lockedPx
    ) {
      continue;
    }

    target.style.setProperty(STABLE_WIDTH_VAR, lockedPx, 'important');
    target.style.setProperty('min-width', lockedPx, 'important');
    target.style.setProperty('width', lockedPx, 'important');
    target.style.setProperty('max-width', lockedPx, 'important');
    restored = true;
  }

  return restored;
}

function requestPopoverWidthStabilization(popover: ParentNode): void {
  stabilizePopoverWidth(popover);
  stabilizeRedwoodPopoverHeight(popover);
  if (pendingWidthStabilization.has(popover)) return;

  pendingWidthStabilization.add(popover);
  getActiveWindow().requestAnimationFrame(() => {
    if (!enabled || !popover.isConnected) return;
    stabilizePopoverWidth(popover);
    stabilizeRedwoodPopoverHeight(popover);
  });
  getActiveWindow().setTimeout(() => {
    try {
      if (enabled) {
        stabilizePopoverWidth(popover);
        stabilizeRedwoodPopoverHeight(popover);
      }
    } finally {
      pendingWidthStabilization.delete(popover);
    }
  }, WIDTH_STABILIZATION_DELAY_MS);
}

function getRedwoodScrollPanel(popover: ParentNode): HTMLElement | null {
  if (!(popover instanceof HTMLElement)) return null;
  if (popover.matches(SCROLL_PANEL_SELECTOR)) return popover;
  return popover.querySelector(SCROLL_PANEL_SELECTOR) as HTMLElement | null;
}

function getRedwoodContentRoot(scrollPanel: HTMLElement): HTMLElement {
  return (
    (scrollPanel.querySelector('div[data-widget="Menu"], [role="menu"]') as HTMLElement | null) ??
    scrollPanel
  );
}

function estimateVisibleChildHeight(child: HTMLElement): number {
  if (child.getAttribute(HEADER_KIND_ATTR) === 'bucket') return 32;
  if (child.getAttribute(HEADER_KIND_ATTR) === 'group') return 30;
  if (child.getAttribute(OTHER_ACCOUNTS_EMPTY_ATTR) === '1') return 38;
  if (child.getAttribute(ROW_KIND_ATTR) === 'account') return 42;
  if (child.getAttribute(ROW_KIND_ATTR) === 'role') return 38;
  if (child.getAttribute('data-widget') === 'MenuItem' || child.getAttribute('role') === 'menuitem') return 38;
  return 30;
}

function measureVisibleContentHeight(root: HTMLElement): number {
  let total = 0;
  const children = Array.from(root.children) as HTMLElement[];

  for (const child of children) {
    if (!(child instanceof HTMLElement)) continue;
    const style = child.ownerDocument.defaultView?.getComputedStyle(child) ?? getComputedStyle(child);
    if (style.display === 'none' || style.visibility === 'hidden') continue;

    const measured = child.offsetHeight || child.scrollHeight;
    const height = measured > 0 ? measured : estimateVisibleChildHeight(child);
    const marginTop = Number.parseFloat(style.marginTop || '0') || 0;
    const marginBottom = Number.parseFloat(style.marginBottom || '0') || 0;
    total += height + marginTop + marginBottom;
  }

  const rootStyle = root.ownerDocument.defaultView?.getComputedStyle(root) ?? getComputedStyle(root);
  const rootPadding =
    (Number.parseFloat(rootStyle.paddingTop || '0') || 0) +
    (Number.parseFloat(rootStyle.paddingBottom || '0') || 0);

  return Math.ceil(total + rootPadding);
}

function stabilizeRedwoodPopoverHeight(popover: ParentNode): void {
  const scrollPanel = getRedwoodScrollPanel(popover);
  if (!scrollPanel) return;

  const contentRoot = getRedwoodContentRoot(scrollPanel);
  const contentHeight = measureVisibleContentHeight(contentRoot);
  if (!Number.isFinite(contentHeight) || contentHeight <= 0) return;

  const viewportLimit = Math.max(
    REDWOOD_MIN_SCROLL_HEIGHT,
    Math.floor(getActiveWindow().innerHeight - REDWOOD_VIEWPORT_VERTICAL_PADDING),
  );
  const next = Math.min(viewportLimit, Math.max(REDWOOD_MIN_SCROLL_HEIGHT, contentHeight));
  const nextValue = String(next);
  const nextPx = `${next}px`;

  if (
    scrollPanel.getAttribute(STABLE_HEIGHT_ATTR) === nextValue &&
    scrollPanel.style.maxHeight === nextPx
  ) {
    return;
  }

  scrollPanel.setAttribute(STABLE_HEIGHT_ATTR, nextValue);
  scrollPanel.style.setProperty('box-sizing', 'border-box', 'important');
  scrollPanel.style.setProperty('max-height', nextPx, 'important');
  scrollPanel.style.setProperty('overflow-anchor', 'none', 'important');
}

function getContainingRoleSwitcherPopover(source: Element | null | undefined): HTMLElement | null {
  const popover = source?.closest("div[data-widget='Popover'][role='dialog'], [role='dialog']") as HTMLElement | null;
  return popover && isRoleSwitcherPopover(popover) ? popover : null;
}

function lockPopoverWidthBeforeVisibilityChange(source: Element | null | undefined): void {
  const popover = getContainingRoleSwitcherPopover(source);
  if (!popover) return;
  stabilizePopoverWidth(popover);
}

function prepareNativeOtherAccountsHeader(header: HTMLElement): HTMLElement {
  header.setAttribute(OTHER_ACCOUNTS_TOGGLE_ATTR, '1');
  header.setAttribute(BUCKET_ATTR, OTHER_ACCOUNTS_SECTION_KEY);
  setOtherAccountsHeaderState(header, { expanded: !isBucketCollapsed(OTHER_ACCOUNTS_SECTION_KEY) });
  if (!header.hasAttribute('tabindex')) {
    header.setAttribute('tabindex', '0');
    header.setAttribute(OTHER_ACCOUNTS_TABINDEX_ADDED_ATTR, '1');
  }
  if (!header.hasAttribute('role')) {
    header.setAttribute('role', 'button');
    header.setAttribute(OTHER_ACCOUNTS_ROLE_ADDED_ATTR, '1');
  }
  return header;
}

function getStoredGroupingSettings(value: unknown): Record<string, string | number | boolean> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const settings = (value as Record<string, unknown>)[CANONICAL_SWITCHER_FEATURE_ID] ??
    (value as Record<string, unknown>)[GROUPING_FEATURE_ID];
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return undefined;
  return settings as Record<string, string | number | boolean>;
}

async function refreshGroupingConfigFromStorage(): Promise<void> {
  const token = ++groupingConfigLoadToken;

  try {
    const result = await browser.storage.local.get(
      ['featureSettings', ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY] as any,
    );
    if (token !== groupingConfigLoadToken) return;

    const storedSettings = getStoredGroupingSettings((result as Record<string, unknown>)?.featureSettings);
    const explicitConfig = getAccountSwitcherGroupingConfigFromSettings(storedSettings);
    const detectedConfig = parseAccountSwitcherGroupingConfigJson(
      (result as Record<string, unknown>)?.[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY],
    );
    groupingConfig = explicitConfig ?? detectedConfig;
  } catch {
    if (token === groupingConfigLoadToken) groupingConfig = null;
  }

  if (enabled) requestPasses();
}

function installGroupingConfigStorageListener(): void {
  if (storageChangeListener) return;

  storageChangeListener = (changes, area) => {
    if (area !== 'local') return;
    if (!changes.featureSettings && !changes[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]) return;
    void refreshGroupingConfigFromStorage();
  };

  browser.storage.onChanged.addListener(storageChangeListener as any);
}

function uninstallGroupingConfigStorageListener(): void {
  if (!storageChangeListener) return;
  browser.storage.onChanged.removeListener(storageChangeListener as any);
  storageChangeListener = null;
}

function ensureAccountSwitcherCollapseStyles(root: Document): void {
  const stickyRule =
    placementMode === 'top'
      ? ''
      : `
div[data-widget="Popover"][role="dialog"] div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"] {
  position: sticky;
  top: 0;
  z-index: 2;
}
`;

  ensureDocumentStyle(root, STYLE_ID, `
[${STABLE_WIDTH_ATTR}] {
  box-sizing: border-box !important;
  flex-shrink: 0 !important;
  max-width: var(${STABLE_WIDTH_VAR}) !important;
  min-width: var(${STABLE_WIDTH_VAR}) !important;
  overflow-x: hidden !important;
  transition-property: none !important;
  width: var(${STABLE_WIDTH_VAR}) !important;
}

div[${MY_ROLES_NATIVE_GRID_ATTR}="1"] {
  display: none !important;
}

#${MY_ROLES_ACCOUNTS_HOST_ID} {
  background: #fff;
  border: 1px solid #d7d9dc;
  border-radius: 4px;
  box-sizing: border-box;
  min-height: 120px;
  overflow: visible;
  width: 100%;
}

#${MY_ROLES_ACCOUNTS_HOST_ID} .nsp-myroles-account-row {
  align-items: center;
  border-bottom: 1px solid #e5e7eb;
  box-sizing: border-box;
  display: grid;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr) auto auto auto;
  min-height: 40px;
  padding: 6px 10px 6px 18px;
}

#${MY_ROLES_ACCOUNTS_HOST_ID} .nsp-myroles-account-link {
  color: #146b8c;
  font-size: 13px;
  font-weight: 600;
  min-width: 0;
  overflow: hidden;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

#${MY_ROLES_ACCOUNTS_HOST_ID} .nsp-myroles-account-id {
  color: #5f6368;
  font: 12px/18px ui-monospace, SFMono-Regular, Consolas, monospace;
}

#${MY_ROLES_ACCOUNTS_HOST_ID} button[${MY_ROLES_COPY_ATTR}] {
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  color: #476575;
  cursor: pointer;
  font-size: 12px;
  min-height: 26px;
  padding: 2px 7px;
}

#${MY_ROLES_ACCOUNTS_HOST_ID} button[${MY_ROLES_COPY_ATTR}]:hover,
#${MY_ROLES_ACCOUNTS_HOST_ID} button[${MY_ROLES_COPY_ATTR}]:focus-visible {
  background: #eef4f6;
  border-color: #bfd7df;
}

[data-nsp-account-badge="1"][data-nsp-visible-label] {
  font-size: 0 !important;
}

[data-nsp-account-badge="1"][data-nsp-visible-label]::after {
  content: attr(data-nsp-visible-label);
  display: block;
  font-size: 11px !important;
  font-weight: 700 !important;
  line-height: 16px !important;
  overflow: visible !important;
  padding-bottom: 1px !important;
}

div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"] {
  align-items: center;
  box-sizing: border-box;
  display: flex;
  gap: 4px;
  min-height: 30px;
  padding: 5px 8px;
  border-bottom: 1px solid rgba(15, 23, 42, 0.1);
  border-top: 1px solid rgba(15, 23, 42, 0.04);
  background: #f8fafc;
  user-select: none;
}

div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"][${HEADER_KIND_ATTR}="bucket"] {
  margin-top: 4px;
  min-height: 32px;
  padding: 6px 8px;
  background: linear-gradient(90deg, #e8f2f5, #f5fafb);
  border-bottom-color: #bfd7df;
  border-top-color: #bfd7df;
  cursor: pointer;
}

div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"][${HEADER_KIND_ATTR}="group"] {
  cursor: pointer;
}

[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"] {
  background: #eef4f6;
  border-bottom: 1px solid #d5e3e8;
  border-top: 1px solid #d5e3e8;
  box-sizing: border-box;
  cursor: pointer;
  font-weight: 800;
}

[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]:not([${HEADER_ATTR}="1"]) {
  align-items: center;
  color: #174253;
  display: flex !important;
  gap: 8px;
  min-height: 34px;
  padding: 7px 10px !important;
  user-select: none;
}

[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]:not([${HEADER_ATTR}="1"])::before {
  border-bottom: 2px solid currentColor;
  border-right: 2px solid currentColor;
  content: "";
  flex: 0 0 auto;
  height: 6px;
  margin-left: 2px;
  transform: rotate(-45deg);
  transition: transform 120ms ease;
  width: 6px;
}

[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"][aria-expanded="true"]:not([${HEADER_ATTR}="1"])::before {
  transform: rotate(45deg);
}

[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]:not([${HEADER_ATTR}="1"])::after {
  background: rgba(255, 255, 255, 0.78);
  border: 1px solid rgba(23, 66, 83, 0.2);
  border-radius: 999px;
  color: #476575;
  content: attr(${OTHER_ACCOUNTS_SUMMARY_ATTR});
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  margin-left: auto;
  padding: 3px 7px;
  text-transform: none;
}

[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"][aria-expanded="true"]:not([${HEADER_ATTR}="1"]) {
  background: #e3f1f5;
  border-bottom-color: #b7d5de;
}

[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]:not([${HEADER_ATTR}="1"]):hover {
  background: #e1eef2;
}

[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]:not([${HEADER_ATTR}="1"]):focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: -2px;
}

[${OTHER_ACCOUNTS_EMPTY_ATTR}="1"] {
  box-sizing: border-box;
  color: #64748b;
  font-size: 12px;
  font-weight: 600;
  padding: 10px 14px;
  text-align: center;
}

button[${TOGGLE_ATTR}="1"].nsp-account-switcher-collapse-bucket-toggle {
  color: #174253;
  font-size: 12px;
  min-height: 24px;
  padding: 2px 4px;
}

button[${TOGGLE_ATTR}="1"] {
  align-items: center;
  background: transparent;
  border: 0;
  border-radius: 4px;
  box-sizing: border-box;
  color: #334155;
  cursor: pointer;
  display: flex;
  flex: 1 1 auto;
  gap: 8px;
  margin: 0;
  min-height: 22px;
  padding: 2px 4px;
  text-align: left;
  width: auto;
  font-size: 12px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0;
}

.nsp-account-switcher-favorite-button {
  align-items: center;
  background: transparent;
  border: 0;
  border-radius: 4px;
  color: #94a3b8;
  cursor: pointer;
  display: inline-flex;
  flex: 0 0 auto;
  height: 20px;
  justify-content: center;
  padding: 0;
  width: 20px;
}

.nsp-account-switcher-favorite-button:hover,
.nsp-account-switcher-favorite-button:focus-visible {
  background: rgba(15, 23, 42, 0.06);
  color: #b7791f;
}

.nsp-account-switcher-favorite-button:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}

.nsp-account-switcher-favorite-icon {
  display: block;
  height: 12px;
  position: relative;
  width: 12px;
}

.nsp-account-switcher-favorite-icon::before {
  background: currentColor;
  clip-path: polygon(50% 0, 61% 34%, 98% 34%, 68% 55%, 79% 91%, 50% 70%, 21% 91%, 32% 55%, 2% 34%, 39% 34%);
  content: "";
  display: block;
  height: 12px;
  position: absolute;
  width: 12px;
}

.nsp-account-switcher-favorite-button[${FAVORITE_STATE_ATTR}="favorite"] {
  color: #d9a428;
}

.nsp-account-switcher-inline-favorite-button {
  float: right;
  margin: 3px 8px 0 6px;
  position: relative;
  z-index: 1;
}

div[data-widget="MenuItem"][${ROW_KIND_ATTR}="account"],
[role="menuitem"][${ROW_KIND_ATTR}="account"],
li[${ROW_KIND_ATTR}="account"] {
  box-sizing: border-box;
  min-width: 0;
  padding-right: 122px !important;
  position: relative;
}

div[data-widget="MenuItem"][${ROW_KIND_ATTR}="account"] a,
[role="menuitem"][${ROW_KIND_ATTR}="account"] a,
li[${ROW_KIND_ATTR}="account"] a {
  box-sizing: border-box;
  display: block;
  max-width: 100%;
  min-width: 0;
  overflow: hidden;
  padding-right: 0 !important;
  text-overflow: ellipsis;
  white-space: nowrap;
}

div[data-widget="MenuItem"][${ROW_KIND_ATTR}="account"] button[data-nsp-account-id-copy="1"],
[role="menuitem"][${ROW_KIND_ATTR}="account"] button[data-nsp-account-id-copy="1"],
li[${ROW_KIND_ATTR}="account"] button[data-nsp-account-id-copy="1"] {
  margin: 0 !important;
  position: absolute;
  right: 88px;
  top: 50%;
  transform: translateY(-50%);
}

div[data-widget="MenuItem"][${ROW_KIND_ATTR}="account"] [data-nsp-account-badge="1"],
div[data-widget="MenuItem"][${ROW_KIND_ATTR}="account"] span[data-widget="Text"][data-nsp-account-badge-type],
[role="menuitem"][${ROW_KIND_ATTR}="account"] [data-nsp-account-badge="1"],
[role="menuitem"][${ROW_KIND_ATTR}="account"] span[data-widget="Text"][data-nsp-account-badge-type],
li[${ROW_KIND_ATTR}="account"] [data-nsp-account-badge="1"],
li[${ROW_KIND_ATTR}="account"] span[data-widget="Text"][data-nsp-account-badge-type] {
  margin: 0 !important;
  position: absolute;
  right: 34px;
  top: 50%;
  transform: translateY(-50%);
}

div[data-widget="MenuItem"][${ROW_KIND_ATTR}="account"] .nsp-account-switcher-inline-favorite-button,
[role="menuitem"][${ROW_KIND_ATTR}="account"] .nsp-account-switcher-inline-favorite-button,
li[${ROW_KIND_ATTR}="account"] .nsp-account-switcher-inline-favorite-button {
  float: none;
  margin: 0;
  position: absolute;
  right: 7px;
  top: 50%;
  transform: translateY(-50%);
}

button[${TOGGLE_ATTR}="1"]:hover {
  background: rgba(15, 23, 42, 0.06);
}

button[${TOGGLE_ATTR}="1"]:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}

.nsp-account-switcher-collapse-indicator {
  border-bottom: 2px solid currentColor;
  border-right: 2px solid currentColor;
  flex: 0 0 auto;
  height: 6px;
  margin-left: 1px;
  transform: rotate(45deg);
  transition: transform 120ms ease;
  width: 6px;
}

button[${TOGGLE_STATE_ATTR}="collapsed"] .nsp-account-switcher-collapse-indicator {
  transform: rotate(-45deg);
}

.nsp-account-switcher-collapse-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

div[data-widget="MenuItem"][${GROUP_ATTR}],
[role="menuitem"][${GROUP_ATTR}],
li[${GROUP_ATTR}] {
  box-sizing: border-box;
  padding-left: 12px;
}

@media (prefers-reduced-motion: reduce) {
  [${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]:not([${HEADER_ATTR}="1"])::before,
  .nsp-account-switcher-collapse-indicator {
    transition: none;
  }
}
${stickyRule}`);
}

function clearOwnHeaders(root: ParentNode): void {
  const headers = root.querySelectorAll(
    `div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"]`,
  );
  headers.forEach((header) => header.remove());
  root.querySelectorAll(`[${OTHER_ACCOUNTS_EMPTY_ATTR}="1"]`).forEach((node) => node.remove());
  root.querySelectorAll(`button[${INLINE_FAVORITE_ATTR}="1"]`).forEach((node) => node.remove());
}

function resetGroupedNodes(root: ParentNode): void {
  const groupedNodes = root.querySelectorAll(`[${GROUP_ATTR}]`) as NodeListOf<HTMLElement>;
  groupedNodes.forEach((node) => {
    if (node.hasAttribute(HEADER_ATTR)) return;
    node.removeAttribute(GROUP_ATTR);
    node.removeAttribute(BUCKET_ATTR);
    node.removeAttribute(ROW_KIND_ATTR);
    node.removeAttribute(EXPECTED_VISIBILITY_ATTR);
    node.style.display = '';
  });

  const nativeOtherAccountToggles = root.querySelectorAll(
    `[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]`,
  ) as NodeListOf<HTMLElement>;
  nativeOtherAccountToggles.forEach((node) => {
    if (node.hasAttribute(HEADER_ATTR)) return;
    node.removeAttribute(OTHER_ACCOUNTS_TOGGLE_ATTR);
    if (node.getAttribute(BUCKET_ATTR) === OTHER_ACCOUNTS_SECTION_KEY) node.removeAttribute(BUCKET_ATTR);
    node.removeAttribute(TOGGLE_STATE_ATTR);
    node.removeAttribute(OTHER_ACCOUNTS_SUMMARY_ATTR);
    node.removeAttribute('aria-label');
    node.removeAttribute('title');
    node.removeAttribute('aria-expanded');
    if (node.getAttribute(OTHER_ACCOUNTS_ROLE_ADDED_ATTR) === '1') {
      node.removeAttribute('role');
      node.removeAttribute(OTHER_ACCOUNTS_ROLE_ADDED_ATTR);
    }
    if (node.getAttribute(OTHER_ACCOUNTS_TABINDEX_ADDED_ATTR) === '1') {
      node.removeAttribute('tabindex');
      node.removeAttribute(OTHER_ACCOUNTS_TABINDEX_ADDED_ATTR);
    }
  });
}

function applyHeaderState(root: ParentNode): void {
  const headers = root.querySelectorAll(
    `div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"]`,
  ) as NodeListOf<HTMLElement>;

  headers.forEach((header) => {
    const kind = header.getAttribute(HEADER_KIND_ATTR);
    const button = header.querySelector(`button[${TOGGLE_ATTR}="1"]`) as HTMLButtonElement | null;
    if (!button) return;

    const bucketKey = button.getAttribute(BUCKET_ATTR) ?? header.getAttribute(BUCKET_ATTR) ?? '';
    const groupKey = button.getAttribute(GROUP_ATTR) ?? header.getAttribute(GROUP_ATTR) ?? '';
    const label = button.getAttribute(TOGGLE_LABEL_ATTR) ?? '';
    const bucketCollapsed = bucketKey ? isBucketCollapsed(bucketKey) : false;
    const expanded = kind === 'bucket' ? !bucketCollapsed : !bucketCollapsed && !isGroupCollapsed(groupKey);
    header.style.display = kind === 'group' && bucketCollapsed ? 'none' : '';
    button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    button.setAttribute(TOGGLE_STATE_ATTR, expanded ? 'expanded' : 'collapsed');
    const labelNode = button.querySelector('.nsp-account-switcher-collapse-label');
    if (labelNode) {
      labelNode.textContent = label;
    } else {
      button.textContent = label;
    }

    const favoriteButton = header.querySelector(`button[${FAVORITE_ATTR}="1"]`) as HTMLButtonElement | null;
    if (favoriteButton) {
      applyFavoriteButtonState(favoriteButton, groupKey, label);
    }
  });
}

function resolveMyRolesGroup(row: HTMLElement): GroupInfo | null {
  const accountButton = row.querySelector(
    'div[data-widget="TemplatedCell"][data-index="0"] button[data-widget="Button"]',
  ) as HTMLButtonElement | null;
  const environmentCell = row.querySelector(
    'div[data-widget="TextBoxCell"][data-index="1"]',
  ) as HTMLElement | null;

  const accountLabel = normalizeText(accountButton?.textContent);
  const environmentLabel = normalizeText(environmentCell?.textContent);
  if (!accountLabel) return null;

  const group = parseGroupInfo(getMyRolesAccountId(accountLabel, environmentLabel), accountLabel);
  return group ? { ...group, label: cleanVisibleAccountLabel(accountLabel) } : null;
}

type EmbeddedMyRolesAccount = {
  accountId: string;
  accountName: string;
  accountType: string;
  changeAccountUrl: string;
};

function getEmbeddedMyRolesAccounts(): EmbeddedMyRolesAccount[] {
  const scripts = Array.from(getActiveDocument().querySelectorAll("script[id^='data_']")) as HTMLScriptElement[];

  for (const script of scripts) {
    const text = script.textContent ?? '';
    if (!text.includes('allAccounts')) continue;

    try {
      const payload = JSON.parse(text) as Record<string, unknown>;
      const data = payload.data && typeof payload.data === 'object'
        ? payload.data as Record<string, unknown>
        : payload;
      if (!Array.isArray(data.allAccounts)) continue;

      return data.allAccounts.slice(0, 2000).flatMap((value): EmbeddedMyRolesAccount[] => {
        if (!value || typeof value !== 'object') return [];
        const account = value as Record<string, unknown>;
        const accountId = normalizeText(String(account.accountId ?? '')).slice(0, 500);
        const accountName = cleanVisibleAccountLabel(String(account.accountName ?? '')).slice(0, 500);
        const accountType = normalizeText(String(account.accountType ?? '')).slice(0, 500);
        const rawUrl = String(account.changeAccountUrl ?? '');
        if (!accountId || !accountName || !rawUrl) return [];

        const origin = getActiveUrl().origin;
        const url = new URL(rawUrl, origin);
        if (url.origin !== origin || !/^\/app\/login\/secure\/changeaccount\.nl$/i.test(url.pathname)) {
          return [];
        }

        return [{
          accountId,
          accountName,
          accountType,
          changeAccountUrl: `${url.pathname}${url.search}${url.hash}`,
        }];
      });
    } catch {
      // Continue to another embedded data script.
    }
  }

  return [];
}

function createMyRolesAccountEntry(account: EmbeddedMyRolesAccount): CollapseEntry | null {
  const parsed = parseGroupInfo(account.accountId, account.accountName);
  if (!parsed) return null;
  const group = { ...parsed, label: account.accountName };
  const root = getActiveDocument();
  const row = root.createElement('div');
  row.className = 'nsp-myroles-account-row';

  const link = root.createElement('a');
  link.className = 'nsp-myroles-account-link';
  link.href = account.changeAccountUrl;
  const displayLabel = resolveAccountDisplayLabel(
    groupingConfig,
    group.key,
    account.accountId,
    account.accountName,
  );
  link.textContent = displayLabel;
  link.title = displayLabel === account.accountName
    ? account.accountName
    : `${displayLabel} · NetSuite: ${account.accountName}`;

  const accountId = root.createElement('span');
  accountId.className = 'nsp-myroles-account-id';
  accountId.textContent = account.accountId.replace(/-/g, '_').toUpperCase();

  const copy = root.createElement('button');
  copy.type = 'button';
  copy.setAttribute(MY_ROLES_COPY_ATTR, account.accountId);
  copy.setAttribute('aria-label', `Copy account ${account.accountId}`);
  copy.title = 'Copy account ID';
  copy.textContent = 'Copy';

  row.append(link, accountId, copy);
  return {
    accountCandidate: account.accountId,
    detected: toDetectedAccountSwitcherGroup(group, account.accountId),
    group,
    kind: 'account',
    node: row,
    resolved: resolveEntryGroup(group),
  };
}

function findNativeMyRolesAccountGrid(rows: readonly HTMLElement[]): HTMLElement | null {
  for (const row of rows) {
    if (!resolveMyRolesGroup(row)) continue;
    const grid = row.closest<HTMLElement>('[data-widget="GridView"]');
    if (grid) return grid;
  }
  return null;
}

function annotateClassicMyRoles(rows: readonly HTMLElement[], searchQuery: string): void {
  const entries = rows
    .map((row) => {
      const group = resolveMyRolesGroup(row);
      return group
        ? {
            detected: toDetectedAccountSwitcherGroup(group),
            group,
            node: row,
            resolved: resolveEntryGroup(group),
          }
        : null;
    })
    .filter((entry): entry is CollapseEntry => !!entry);

  if (searchQuery) {
    for (const entry of entries) {
      const matches = normalizeSearchText(
        `${entry.group.label} ${entry.group.key} ${entry.resolved.label}`,
      ).includes(searchQuery);
      setEntryVisible(entry, matches);
    }
    return;
  }

  if (entries.length < 2) return;
  applyResolvedLabels(entries);
  const hasCurrentBucket = entries.some((entry) => entry.resolved.bucketKey === 'current');
  for (const segment of getContiguousEntrySegments(entries)) {
    renderGroupedEntrySegment(segment, undefined, { showDefaultBucketHeader: hasCurrentBucket });
  }
  applyHeaderState(getActiveDocument());
}

function resolvePopoverGroup(item: HTMLElement): GroupInfo | null {
  const link = item.querySelector('a') as HTMLAnchorElement | null;
  const href = link?.getAttribute('href') ?? '';
  const fallbackText = getCleanAccountSwitcherText(link ?? item);
  const accountCandidate = extractAccountGroupCandidateFromHref(href);
  const accountLabel = /\/app\/login\/secure\/changeaccount\.nl/i.test(href)
    ? getVisibleAccountLabel(link ?? item, accountCandidate)
    : '';
  const group = parseGroupInfo(
    accountCandidate ?? getCurrentHostAccountCandidate(getActiveUrl().hostname),
    fallbackText,
  ) ?? parseVisibleLabelGroupInfo(accountLabel);
  if (!group) return null;

  if (accountLabel) return { ...group, label: accountLabel };

  return group;
}

function resolvePopoverDetectedGroup(item: HTMLElement, group: GroupInfo): AccountSwitcherGroupingDetectedGroup {
  const link = item.querySelector('a') as HTMLAnchorElement | null;
  const href = link?.getAttribute('href') ?? '';
  return toDetectedAccountSwitcherGroup(
    group,
    extractAccountGroupCandidateFromHref(href) ?? getCurrentHostAccountCandidate(getActiveUrl().hostname),
  );
}

function getCurrentAccountGroupKey(): string | null {
  return parseGroupInfo(getCurrentHostAccountCandidate(getActiveUrl().hostname))?.key ?? null;
}

function resolveEntryGroup(group: GroupInfo, useCurrentBucket = true): AccountSwitcherGroupingResolvedGroup {
  const resolved = resolveConfiguredGroup(group, groupingConfig);
  const currentGroupKey = getCurrentAccountGroupKey();

  if (useCurrentBucket && currentGroupKey && currentGroupKey === group.key) {
    return {
      ...resolved,
      bucketKey: 'current',
      bucketLabel: groupingConfig?.labels.current ?? 'Current account',
    };
  }

  return resolved;
}

const hasConfiguredRootLabel = (group: GroupInfo): boolean => hasConfiguredAccountRoot(groupingConfig?.roots, group);

function applyResolvedLabels<TNode extends HTMLElement>(entries: CollapseEntry<TNode>[]): void {
  const bestLabels = new Map<string, { label: string; priority: number }>();

  for (const entry of entries) {
    if (hasConfiguredRootLabel(entry.group)) continue;

    const label = cleanVisibleAccountLabel(entry.detected.label);
    if (!label) continue;

    const priority = entry.detected.labelPriority ?? Number.POSITIVE_INFINITY;
    const current = bestLabels.get(entry.group.key);
    if (
      !current ||
      priority < current.priority ||
      (priority === current.priority && label.localeCompare(current.label, undefined, { numeric: true, sensitivity: 'base' }) < 0)
    ) {
      bestLabels.set(entry.group.key, { label, priority });
    }
  }

  for (const entry of entries) {
    const configuredLabel = entry.resolved.label;
    const bestLabel = bestLabels.get(entry.group.key)?.label;
    const label = hasConfiguredRootLabel(entry.group) ? configuredLabel : bestLabel ?? configuredLabel;
    entry.group = {
      ...entry.group,
      label,
    };
    entry.resolved = {
      ...entry.resolved,
      label,
    };
  }
}

function compareEntriesByDetectedHierarchy(a: CollapseEntry, b: CollapseEntry): number {
  const environmentPriorityDiff =
    getAccountEnvironmentSortPriority(a.accountCandidate) -
    getAccountEnvironmentSortPriority(b.accountCandidate);
  if (environmentPriorityDiff !== 0) return environmentPriorityDiff;

  const priorityDiff =
    (a.detected.labelPriority ?? Number.POSITIVE_INFINITY) -
    (b.detected.labelPriority ?? Number.POSITIVE_INFINITY);
  if (priorityDiff !== 0) return priorityDiff;

  return a.detected.label.localeCompare(b.detected.label, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

const shouldRenderGroupHeader = (
  bucketKey: string,
  entryCount: number,
  config: AccountSwitcherGroupingConfigV1,
): boolean => shouldRenderAccountGroupHeader(bucketKey, entryCount, config.singletonAsHeader);

function isIgnorableSegmentNode(node: ChildNode): boolean {
  if (node.nodeType === Node.COMMENT_NODE) return true;
  return node.nodeType === Node.TEXT_NODE && !node.textContent?.trim();
}

function canShareSegment(previous: HTMLElement, next: HTMLElement, entryNodes: Set<HTMLElement>): boolean {
  if (previous.parentElement !== next.parentElement) return false;

  let cursor = previous.nextSibling;
  while (cursor && cursor !== next) {
    if (cursor instanceof HTMLElement && !entryNodes.has(cursor)) {
      if (isNativeOtherAccountsHeader(cursor)) {
        cursor = cursor.nextSibling;
        continue;
      }
      return false;
    }
    if (!(cursor instanceof HTMLElement) && !isIgnorableSegmentNode(cursor)) return false;
    cursor = cursor.nextSibling;
  }

  return cursor === next;
}

function getContiguousEntrySegments(entries: CollapseEntry[]): CollapseEntry[][] {
  const segments: CollapseEntry[][] = [];
  const entryNodes = new Set(entries.map((entry) => entry.node));

  for (const entry of entries) {
    const current = segments[segments.length - 1];
    const previous = current?.[current.length - 1];
    if (!current || !previous || !canShareSegment(previous.node, entry.node, entryNodes)) {
      segments.push([entry]);
      continue;
    }

    current.push(entry);
  }

  return segments;
}

function getVisibleEnvironmentBadgeLabel(label: string): string {
  const normalized = normalizeText(label).replace(/[-\s]+/g, '_').toUpperCase();
  if (normalized === 'TSTDRV' || normalized === 'DM' || normalized === 'DEMO') return 'DEMO';
  if (normalized === 'RP' || normalized === 'RELEASE_PREVIEW') return 'RP_0';

  const sandboxMatch = normalized.match(/^SB_?(\d+)$/);
  if (sandboxMatch) return `SB_${sandboxMatch[1]}`;

  const releasePreviewMatch = normalized.match(/^RP_?(\d+)$/);
  if (releasePreviewMatch) return `RP_${releasePreviewMatch[1]}`;

  return normalized;
}

function getEnvironmentBadgeType(label: string): EnvironmentBadgeType {
  const normalized = normalizeText(label).replace(/[-\s]+/g, '_').toUpperCase();
  if (normalized === 'PROD' || normalized === 'PRODUCTION') return 'prod';
  if (normalized === 'TSTDRV') return 'tstdrv';
  if (normalized === 'QA') return 'qa';
  if (normalized === 'DM' || normalized === 'DEMO') return 'dm';
  if (normalized === 'RP' || normalized === 'RELEASE_PREVIEW' || /^RP_?\d+$/.test(normalized)) return 'rp';
  if (/^SB_?\d+$/.test(normalized)) return 'sb';
  return 'other';
}

function isEnvironmentBadgeText(value: string | null | undefined): boolean {
  const text = normalizeText(value).replace(/[-\s]+/g, '_').toUpperCase();
  return /^(?:PROD(?:UCTION)?|RP(?:_\d+)?|RELEASE_PREVIEW|SB_?\d+|TSTDRV|QA|DM|DEMO)$/.test(text);
}

function getEntryEnvironmentLabel(entry: CollapseEntry): string {
  const parsed = parseAccountEnvironment(entry.accountCandidate ?? null);
  if (parsed.label !== 'OTHER') return parsed.label;
  return getEnvironmentBadgeType(entry.detected.label) === 'other' ? 'OTHER' : entry.detected.label;
}

function findAccountBadgeHost(entry: CollapseEntry): HTMLElement {
  return (
    (entry.node.querySelector('div[data-widget="StackPanel"]') as HTMLElement | null) ??
    (entry.node.querySelector('div[data-widget="MenuItemContent"]') as HTMLElement | null) ??
    entry.node
  );
}

function removeNativeEnvironmentBadges(entry: CollapseEntry): void {
  const candidates = Array.from(
    entry.node.querySelectorAll(
      'span[data-widget="Text"][data-nsp-account-badge-type], [data-widget="Badge"], span[data-widget="Text"], span, div[class^="uif"], div[class*=" uif"]',
    ),
  ) as HTMLElement[];

  for (const candidate of candidates) {
    if (candidate.matches('[data-nsp-account-badge="1"]') || candidate.closest('[data-nsp-account-badge="1"]')) {
      continue;
    }
    if (candidate.closest('[data-nsp-account-id-copy="1"]')) continue;

    const text = normalizeText(candidate.textContent);
    const isNativeBadgeWidget = candidate.getAttribute('data-widget') === 'Badge';
    if (!isNativeBadgeWidget && !isEnvironmentBadgeText(text)) continue;
    if (candidate.querySelector('a,button,input,select,textarea')) continue;

    candidate.remove();
  }
}

function ensureCollapseEnvironmentBadge(entry: CollapseEntry): void {
  if (entry.kind !== 'account') return;

  const label = getEntryEnvironmentLabel(entry);
  const badgeType = getEnvironmentBadgeType(label);
  if (badgeType === 'other') return;

  removeNativeEnvironmentBadges(entry);

  const generatedBadges = Array.from(
    entry.node.querySelectorAll('[data-nsp-account-badge="1"]'),
  ) as HTMLElement[];
  let badge = generatedBadges.find((candidate) => !candidate.closest('[data-nsp-account-id-badge="1"]')) ?? null;
  generatedBadges.filter((candidate) => candidate !== badge).forEach((duplicate) => duplicate.remove());

  if (!badge) {
    badge = entry.node.ownerDocument.createElement('span');
    badge.setAttribute('data-widget', 'Badge');
    badge.setAttribute('data-nsp-account-badge', '1');
    badge.setAttribute('data-nsp-generated', 'true');

    const text = entry.node.ownerDocument.createElement('span');
    text.setAttribute('data-nsp-account-badge-text', '1');
    badge.appendChild(text);

    findAccountBadgeHost(entry).appendChild(badge);
  }

  const visibleLabel = getVisibleEnvironmentBadgeLabel(label);
  badge.setAttribute('data-nsp-account-badge-type', badgeType);
  badge.setAttribute('data-nsp-label', label);
  badge.setAttribute('data-nsp-visible-label', visibleLabel);
  badge.setAttribute('aria-label', label);
  badge.setAttribute('title', label);
  applyEnvironmentBadgeInlineStyle(badge, badgeType);

  const textNode =
    (badge.querySelector('[data-nsp-account-badge-text="1"]') as HTMLElement | null) ?? badge;
  textNode.textContent = visibleLabel;
  textNode.style.setProperty('display', 'block', 'important');
  textNode.style.setProperty('font-size', '0', 'important');
  textNode.style.setProperty('line-height', '16px', 'important');
  textNode.style.setProperty('overflow', 'visible', 'important');
  textNode.style.setProperty('padding-bottom', '1px', 'important');
}

function applyEntryState(entry: CollapseEntry): void {
  entry.node.setAttribute(GROUP_ATTR, entry.group.key);
  entry.node.setAttribute(BUCKET_ATTR, entry.resolved.bucketKey);
  if (entry.kind) {
    entry.node.setAttribute(ROW_KIND_ATTR, entry.kind);
  } else {
    entry.node.removeAttribute(ROW_KIND_ATTR);
  }
  const visible = !isBucketCollapsed(entry.resolved.bucketKey) && !isGroupCollapsed(entry.group.key);
  entry.node.setAttribute(EXPECTED_VISIBILITY_ATTR, visible ? 'visible' : 'hidden');
  entry.node.style.display = visible ? '' : 'none';
  ensureCollapseEnvironmentBadge(entry);
}

function setEntryVisible(entry: CollapseEntry, visible: boolean): void {
  entry.node.setAttribute(GROUP_ATTR, entry.group.key);
  entry.node.setAttribute(BUCKET_ATTR, entry.resolved.bucketKey);
  if (entry.kind) {
    entry.node.setAttribute(ROW_KIND_ATTR, entry.kind);
  } else {
    entry.node.removeAttribute(ROW_KIND_ATTR);
  }
  entry.node.setAttribute(EXPECTED_VISIBILITY_ATTR, visible ? 'visible' : 'hidden');
  entry.node.style.display = visible ? '' : 'none';
  ensureCollapseEnvironmentBadge(entry);
}

function compareEntriesByDomOrder(a: CollapseEntry, b: CollapseEntry): number {
  if (a.node === b.node) return 0;
  const position = a.node.compareDocumentPosition(b.node);
  return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

function getOtherAccountRoots(entries: CollapseEntry[]): Map<string, Map<string, EntryRoot>> {
  const buckets = new Map<string, Map<string, EntryRoot>>();

  for (const entry of entries) {
    const bucket = buckets.get(entry.resolved.bucketKey) ?? new Map<string, EntryRoot>();
    const root = bucket.get(entry.resolved.groupKey) ?? {
      entries: [],
      group: entry.group,
      resolved: entry.resolved,
    };
    root.entries.push(entry);
    bucket.set(entry.resolved.groupKey, root);
    buckets.set(entry.resolved.bucketKey, bucket);
  }

  return buckets;
}

function isFavoriteRoot(root: EntryRoot, config: AccountSwitcherGroupingConfigV1): boolean {
  return config.favorites.includes(root.resolved.groupKey);
}

function getRootsFromBuckets(buckets: Map<string, Map<string, EntryRoot>>): EntryRoot[] {
  return Array.from(buckets.values()).flatMap((bucket) => Array.from(bucket.values()));
}

function hasAdvancedMyRolesPolicy(): boolean {
  return Object.keys(collapsePolicy.overrides.myRoles).length > 0;
}

function hasAdvancedPopoverCurrentRolesPolicy(): boolean {
  return collapsePolicy.overrides.popover.currentRoles !== undefined;
}

function getPopoverRootDefaultState(
  root: EntryRoot,
  config: AccountSwitcherGroupingConfigV1,
): 'collapsed' | 'expanded' {
  if (collapsePolicy.defaultMode === 'all-collapsed') {
    return isFavoriteRoot(root, config)
      ? collapsePolicy.popover.favoriteGroups
      : collapsePolicy.popover.nonFavoriteGroups;
  }

  if (isFavoriteRoot(root, config) && collapsePolicy.overrides.popover.favoriteGroups) {
    return collapsePolicy.popover.favoriteGroups;
  }

  if (!isFavoriteRoot(root, config) && collapsePolicy.overrides.popover.nonFavoriteGroups) {
    return collapsePolicy.popover.nonFavoriteGroups;
  }

  return isFavoriteRoot(root, config)
    ? 'expanded'
    : 'expanded';
}

function shouldCollapseCurrentRolesByDefault(otherAccountsExpanded: boolean, searchQuery: string): boolean {
  if (searchQuery) return false;
  if (collapsePolicy.popover.currentRoles === 'collapsed') return true;

  return (
    collapsePolicy.defaultMode === 'current-context' &&
    !hasAdvancedPopoverCurrentRolesPolicy() &&
    otherAccountsExpanded
  );
}

function shouldShowCurrentRelatedAccounts(searchQuery: string): boolean {
  return Boolean(searchQuery) || collapsePolicy.popover.currentRelatedAccounts === 'expanded';
}

function applyOtherAccountRootDefaults(
  bucketKey: string,
  roots: EntryRoot[],
  bucketDisplayMode: ReturnType<typeof getBucketDisplayMode>,
  config: AccountSwitcherGroupingConfigV1,
  searchQuery: string,
): void {
  if (searchQuery || !roots.length) return;

  const collapsedRoots = roots.filter((root) => getPopoverRootDefaultState(root, config) === 'collapsed');
  if (collapsedRoots.length === roots.length) {
    defaultCollapsedBuckets.add(bucketKey);
  }

  if (bucketDisplayMode === 'grouped') {
    for (const root of collapsedRoots) {
      defaultCollapsedGroups.add(root.group.key);
    }
  }
}

function getMyRolesRootDefaultState(
  root: EntryRoot,
  config: AccountSwitcherGroupingConfigV1,
  options: { hasCurrentBucket: boolean; hasFavorites: boolean },
): 'collapsed' | 'expanded' {
  if (root.resolved.bucketKey === 'current') return collapsePolicy.myRoles.currentBucket;
  if (isFavoriteRoot(root, config)) return collapsePolicy.myRoles.favoriteGroups;

  if (
    collapsePolicy.defaultMode === 'favorites-open' &&
    !options.hasFavorites &&
    !hasAdvancedMyRolesPolicy()
  ) {
    return 'expanded';
  }

  if (
    collapsePolicy.defaultMode === 'current-context' &&
    !options.hasCurrentBucket &&
    !hasAdvancedMyRolesPolicy()
  ) {
    return 'expanded';
  }

  return collapsePolicy.myRoles.nonFavoriteGroups;
}

function applyMyRolesDefaultCollapsePolicy(
  entries: CollapseEntry[],
  config: AccountSwitcherGroupingConfigV1,
): void {
  const buckets = getOtherAccountRoots(entries);
  const roots = getRootsFromBuckets(buckets);
  if (!roots.length) return;

  const hasCurrentBucket = buckets.has('current');
  const hasFavorites = roots.some((root) => isFavoriteRoot(root, config));

  for (const [bucketKey, bucket] of buckets) {
    const bucketRoots = Array.from(bucket.values());
    const collapsedRoots = bucketRoots.filter(
      (root) => getMyRolesRootDefaultState(root, config, { hasCurrentBucket, hasFavorites }) === 'collapsed',
    );

    if (collapsedRoots.length === bucketRoots.length) {
      defaultCollapsedBuckets.add(bucketKey);
    }

    for (const root of collapsedRoots) {
      defaultCollapsedGroups.add(root.group.key);
    }
  }
}

function rootMatchesSearch(root: EntryRoot, searchQuery: string): boolean {
  if (!searchQuery) return true;
  const text = normalizeSearchText(
    [
      root.group.key,
      root.group.label,
      root.resolved.bucketKey,
      root.resolved.bucketLabel,
      root.resolved.groupKey,
      root.resolved.label,
      ...root.entries.flatMap((entry) => [
        entry.accountCandidate ?? '',
        entry.detected.id,
        entry.detected.label,
        entry.node.textContent ?? '',
      ]),
    ].join(' '),
  );
  return text.includes(searchQuery);
}

function entryMatchesSearch(entry: CollapseEntry, searchQuery: string): boolean {
  if (!searchQuery) return true;
  const text = normalizeSearchText(
    [
      entry.group.key,
      entry.group.label,
      entry.resolved.bucketKey,
      entry.resolved.bucketLabel,
      entry.resolved.groupKey,
      entry.resolved.label,
      entry.accountCandidate ?? '',
      entry.detected.id,
      entry.detected.label,
      entry.node.textContent ?? '',
    ].join(' '),
  );
  return text.includes(searchQuery);
}

function insertEntry(
  entry: CollapseEntry,
  insertAfterCursor: (node: Node) => void,
  options: { showInlineFavorite?: boolean; visible: boolean },
): void {
  if (options.showInlineFavorite && entry.kind === 'account') {
    entry.node.appendChild(createInlineFavoriteButton(entry));
  }
  setEntryVisible(entry, options.visible);
  insertAfterCursor(entry.node);
}

function renderCurrentRoleEntries(
  currentRoleEntries: CollapseEntry[],
  insertAfterCursor: (node: Node) => void,
  collapseByDefault: boolean,
): void {
  if (!currentRoleEntries.length) return;

  if (collapseByDefault) {
    defaultCollapsedBuckets.add(CURRENT_ROLES_SECTION_KEY);
  }

  insertAfterCursor(createBucketHeader(CURRENT_ROLES_SECTION_KEY, 'Current roles'));
  const rolesVisible = !isBucketCollapsed(CURRENT_ROLES_SECTION_KEY);
  for (const entry of currentRoleEntries) {
    setEntryVisible(entry, rolesVisible);
    insertAfterCursor(entry.node);
  }
}

function renderOtherAccounts(
  entries: CollapseEntry[],
  config: AccountSwitcherGroupingConfigV1,
  insertAfterCursor: (node: Node) => void,
  searchQuery: string,
): number {
  const buckets = getOtherAccountRoots(entries);
  const favorites = new Set(config.favorites);

  for (const entry of entries) {
    setEntryVisible(entry, false);
  }

  const renderRoots = (includeRoot: (root: EntryRoot) => boolean): number => {
    let renderedRoots = 0;

    for (const bucketKey of orderBucketKeys(buckets.keys(), config)) {
      const roots = Array.from((buckets.get(bucketKey) ?? new Map()).values()).filter(includeRoot);
      if (!roots.length) continue;
      const bucketDisplayMode = getBucketDisplayMode(config, bucketKey);
      applyOtherAccountRootDefaults(bucketKey, roots, bucketDisplayMode, config, searchQuery);

      insertAfterCursor(createBucketHeader(bucketKey, roots[0].resolved.bucketLabel));
      roots.sort((a, b) => compareResolvedGroups(a.resolved, b.resolved, config));
      renderedRoots += roots.length;

      for (const root of roots) {
        root.entries.sort(compareEntriesByDetectedHierarchy);
        if (bucketDisplayMode === 'grouped') {
          insertAfterCursor(createHeader(root.group, root.resolved.bucketKey));
        }
        const entriesVisible =
          !isBucketCollapsed(root.resolved.bucketKey) &&
          (bucketDisplayMode === 'flat' || !isGroupCollapsed(root.group.key));
        for (const entry of root.entries) {
          insertEntry(entry, insertAfterCursor, {
            showInlineFavorite: bucketDisplayMode === 'flat',
            visible: entriesVisible,
          });
        }
      }
    }

    return renderedRoots;
  };

  if (searchQuery) {
    return renderRoots((root) => rootMatchesSearch(root, searchQuery));
  }

  const roots = Array.from(buckets.values()).flatMap((bucket) => Array.from(bucket.values()));
  const hasFavorites = roots.some((root) => favorites.has(root.resolved.groupKey));
  const hasNonFavorites = roots.some((root) => !favorites.has(root.resolved.groupKey));

  if (!hasFavorites) {
    return renderRoots(() => true);
  }

  let renderedRoots = renderRoots((root) => favorites.has(root.resolved.groupKey));
  if (hasNonFavorites) {
    if (!searchQuery && collapsePolicy.popover.nonFavoriteGroups === 'collapsed') {
      defaultCollapsedBuckets.add(NON_FAVORITE_ACCOUNTS_SECTION_KEY);
    }
    insertAfterCursor(createBucketHeader(NON_FAVORITE_ACCOUNTS_SECTION_KEY, 'Other accounts'));
    if (!isBucketCollapsed(NON_FAVORITE_ACCOUNTS_SECTION_KEY)) {
      renderedRoots += renderRoots((root) => !favorites.has(root.resolved.groupKey));
    }
  }

  return renderedRoots;
}

function renderPopoverEntrySegment(entries: CollapseEntry[], popover: ParentNode): void {
  if (!entries.length) return;

  const parent = entries[0].node.parentElement;
  if (!parent || !entries.every((entry) => entry.node.parentElement === parent)) {
    renderSplitPopoverEntrySegment(entries, popover);
    return;
  }

  const config = groupingConfig ?? createDefaultAccountSwitcherGroupingConfig();
  const currentGroupKey = getCurrentAccountGroupKey();
  const searchQuery = getPopoverSearchQuery(popover);
  const currentEntries = entries
    .filter((entry) => {
      if (entry.kind === 'role') return !currentGroupKey || entry.group.key === currentGroupKey;
      return entry.kind === 'account' && entry.isCurrentSource && !entry.isCurrentAccountCandidate;
    })
    .filter((entry) => entryMatchesSearch(entry, searchQuery))
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'role' ? -1 : 1;
      return a.kind === 'account' ? compareEntriesByDetectedHierarchy(a, b) : compareEntriesByDomOrder(a, b);
    });
  const currentRelatedAccountsVisible = shouldShowCurrentRelatedAccounts(searchQuery);
  const currentRoleEntries = currentEntries.filter((entry) => entry.kind === 'role');
  const currentAccountEntries = currentEntries.filter((entry) => entry.kind !== 'role');
  const currentContextAccountEntries = currentRelatedAccountsVisible ? currentAccountEntries : [];
  const otherEntries = [
    ...entries.filter((entry) => entry.kind === 'account' && !entry.isCurrentSource),
    ...(currentRelatedAccountsVisible ? [] : currentAccountEntries),
  ];
  const hiddenEntries = entries.filter((entry) => !currentEntries.includes(entry) && !otherEntries.includes(entry));
  const firstAccountEntry = entries.filter((entry) => entry.kind === 'account').sort(compareEntriesByDomOrder)[0];
  const nativeHeader = firstAccountEntry ? findNativeOtherAccountsHeader(firstAccountEntry.node) : null;

  const marker = parent.ownerDocument.createComment('nsp-account-switcher-collapse-popover-marker');
  parent.insertBefore(marker, entries[0].node);
  let cursor: Node = marker;
  const insertAfterCursor = (node: Node) => {
    const reference = cursor.nextSibling;
    if (node !== reference) {
      parent.insertBefore(node, reference);
    }
    cursor = node;
  };

  for (const entry of hiddenEntries) {
    setEntryVisible(entry, false);
  }

  if (otherEntries.length && !searchQuery && collapsePolicy.popover.otherAccounts === 'collapsed') {
    defaultCollapsedBuckets.add(OTHER_ACCOUNTS_SECTION_KEY);
  }
  const otherAccountsExpanded = otherEntries.length ? !isBucketCollapsed(OTHER_ACCOUNTS_SECTION_KEY) : false;
  const shouldCollapseCurrentRoles = shouldCollapseCurrentRolesByDefault(otherAccountsExpanded, searchQuery);

  if (currentRoleEntries.length) {
    renderCurrentRoleEntries(currentRoleEntries, insertAfterCursor, shouldCollapseCurrentRoles);
    for (const entry of currentContextAccountEntries) {
      setEntryVisible(entry, true);
      insertAfterCursor(entry.node);
    }
  } else {
    for (const entry of currentContextAccountEntries) {
      setEntryVisible(entry, true);
      insertAfterCursor(entry.node);
    }
  }

  if (otherEntries.length) {
    const otherHeader = nativeHeader
      ? prepareNativeOtherAccountsHeader(nativeHeader)
      : createOtherAccountsHeader();
    insertAfterCursor(otherHeader);

    if (otherAccountsExpanded) {
      const renderedGroups = renderOtherAccounts(otherEntries, config, insertAfterCursor, searchQuery);
      if (!renderedGroups) {
        insertAfterCursor(createOtherAccountsEmptyState(searchQuery));
      }
      setOtherAccountsHeaderState(otherHeader, { expanded: true, renderedGroups, searchQuery });
    } else {
      setOtherAccountsHeaderState(otherHeader, { expanded: false, searchQuery });
      for (const entry of otherEntries) {
        setEntryVisible(entry, false);
      }
    }
  }

  marker.remove();
}

function renderSplitPopoverEntrySegment(entries: CollapseEntry[], popover: ParentNode): void {
  const config = groupingConfig ?? createDefaultAccountSwitcherGroupingConfig();
  const currentGroupKey = getCurrentAccountGroupKey();
  const searchQuery = getPopoverSearchQuery(popover);
  const currentEntries = entries
    .filter((entry) => {
      if (entry.kind === 'role') return !currentGroupKey || entry.group.key === currentGroupKey;
      return entry.kind === 'account' && entry.isCurrentSource && !entry.isCurrentAccountCandidate;
    })
    .filter((entry) => entryMatchesSearch(entry, searchQuery))
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'role' ? -1 : 1;
      return a.kind === 'account' ? compareEntriesByDetectedHierarchy(a, b) : compareEntriesByDomOrder(a, b);
    });
  const currentRoleEntries = currentEntries.filter((entry) => entry.kind === 'role');
  const currentAccountEntries = currentEntries.filter((entry) => entry.kind !== 'role');
  const currentRelatedAccountsVisible = shouldShowCurrentRelatedAccounts(searchQuery);
  const currentContextAccountEntries = currentRelatedAccountsVisible ? currentAccountEntries : [];
  const otherEntries = [
    ...entries.filter((entry) => entry.kind === 'account' && !entry.isCurrentSource),
    ...(currentRelatedAccountsVisible ? [] : currentAccountEntries),
  ];
  const hiddenEntries = entries.filter((entry) => !currentEntries.includes(entry) && !otherEntries.includes(entry));
  const accountEntries = entries.filter((entry) => entry.kind === 'account').sort(compareEntriesByDomOrder);
  const firstAccountEntry = accountEntries[0];
  const accountParent = firstAccountEntry?.node.parentElement;

  if (!firstAccountEntry || !accountParent || !accountEntries.every((entry) => entry.node.parentElement === accountParent)) {
    renderSequentialEntries(entries);
    return;
  }

  for (const entry of hiddenEntries) {
    setEntryVisible(entry, false);
  }

  if (otherEntries.length && !searchQuery && collapsePolicy.popover.otherAccounts === 'collapsed') {
    defaultCollapsedBuckets.add(OTHER_ACCOUNTS_SECTION_KEY);
  }
  const otherAccountsExpanded = otherEntries.length ? !isBucketCollapsed(OTHER_ACCOUNTS_SECTION_KEY) : false;
  const shouldCollapseCurrentRoles = shouldCollapseCurrentRolesByDefault(otherAccountsExpanded, searchQuery);

  if (currentRoleEntries.length) {
    if (shouldCollapseCurrentRoles) {
      defaultCollapsedBuckets.add(CURRENT_ROLES_SECTION_KEY);
    }
    const roleBlock = currentRoleEntries[0].node.parentElement ?? currentRoleEntries[0].node;
    roleBlock.parentElement?.insertBefore(createBucketHeader(CURRENT_ROLES_SECTION_KEY, 'Current roles'), roleBlock);
    const rolesVisible = !isBucketCollapsed(CURRENT_ROLES_SECTION_KEY);
    for (const entry of currentRoleEntries) {
      setEntryVisible(entry, rolesVisible);
    }
  }

  const marker = accountParent.ownerDocument.createComment('nsp-account-switcher-collapse-popover-split-marker');
  accountParent.insertBefore(marker, firstAccountEntry.node);
  let cursor: Node = marker;
  const insertAfterCursor = (node: Node) => {
    const reference = cursor.nextSibling;
    if (node !== reference) {
      accountParent.insertBefore(node, reference);
    }
    cursor = node;
  };

  for (const entry of currentContextAccountEntries) {
    setEntryVisible(entry, true);
    insertAfterCursor(entry.node);
  }

  if (otherEntries.length) {
    const nativeHeader = findNativeOtherAccountsHeader(firstAccountEntry.node);
    const otherHeader = nativeHeader ? prepareNativeOtherAccountsHeader(nativeHeader) : createOtherAccountsHeader();
    insertAfterCursor(otherHeader);

    if (otherAccountsExpanded) {
      const renderedGroups = renderOtherAccounts(otherEntries, config, insertAfterCursor, searchQuery);
      if (!renderedGroups) {
        insertAfterCursor(createOtherAccountsEmptyState(searchQuery));
      }
      setOtherAccountsHeaderState(otherHeader, { expanded: true, renderedGroups, searchQuery });
    } else {
      setOtherAccountsHeaderState(otherHeader, { expanded: false, searchQuery });
      for (const entry of otherEntries) {
        setEntryVisible(entry, false);
      }
    }
  }

  marker.remove();
}

function renderGroupedEntrySegment(
  entries: CollapseEntry[],
  popover?: ParentNode,
  options: { currentBucketFirst?: boolean; forceGroupHeaders?: boolean; showDefaultBucketHeader?: boolean } = {},
): void {
  if (!entries.length) return;

  if (popover && entries.some((entry) => entry.kind)) {
    renderPopoverEntrySegment(entries, popover);
    return;
  }

  const parent = entries[0].node.parentElement;
  if (!parent || !entries.every((entry) => entry.node.parentElement === parent)) {
    renderSequentialEntries(entries);
    return;
  }

  const config = groupingConfig ?? createDefaultAccountSwitcherGroupingConfig();
  const buckets = new Map<
    string,
    Map<string, { entries: CollapseEntry[]; group: GroupInfo; resolved: AccountSwitcherGroupingResolvedGroup }>
  >();

  for (const entry of entries) {
    applyEntryState(entry);

    const bucket = buckets.get(entry.resolved.bucketKey) ?? new Map();
    const root = bucket.get(entry.resolved.groupKey) ?? {
      entries: [],
      group: entry.group,
      resolved: entry.resolved,
    };
    root.entries.push(entry);
    bucket.set(entry.resolved.groupKey, root);
    buckets.set(entry.resolved.bucketKey, bucket);
  }

  const hasCurrentBucket = buckets.has('current') || options.showDefaultBucketHeader === true;
  applyMyRolesDefaultCollapsePolicy(entries, config);
  entries.forEach((entry) => applyEntryState(entry));

  const marker = parent.ownerDocument.createComment('nsp-account-switcher-collapse-marker');
  parent.insertBefore(marker, entries[0].node);
  let cursor: Node = marker;
  const insertAfterCursor = (node: Node) => {
    const reference = cursor.nextSibling;
    if (node !== reference) {
      parent.insertBefore(node, reference);
    }
    cursor = node;
  };

  const orderedBucketKeys = orderBucketKeys(buckets.keys(), config);
  if (options.currentBucketFirst === true) {
    orderedBucketKeys.sort((a, b) => a === 'current' ? -1 : b === 'current' ? 1 : 0);
  }
  for (const bucketKey of orderedBucketKeys) {
    const roots = Array.from((buckets.get(bucketKey) ?? new Map()).values());
    if (!roots.length) continue;

    const renderBucketHeader = bucketKey !== 'default' || hasCurrentBucket;
    if (renderBucketHeader) {
      const bucketLabel = bucketKey === 'default' ? config.labels.other ?? 'Other accounts' : roots[0].resolved.bucketLabel;
      insertAfterCursor(createBucketHeader(bucketKey, bucketLabel));
    }

    roots.sort((a, b) => compareResolvedGroups(a.resolved, b.resolved, config));
    for (const root of roots) {
      const rendersGroupHeader = options.forceGroupHeaders === true || shouldRenderGroupHeader(
          root.resolved.bucketKey,
          root.entries.length,
          config,
        );
      if (rendersGroupHeader) {
        insertAfterCursor(createHeader(root.group, root.resolved.bucketKey));
      }
      root.entries.sort(compareEntriesByDetectedHierarchy);
      for (const entry of root.entries) {
        if (!rendersGroupHeader) {
          setEntryVisible(entry, !isBucketCollapsed(root.resolved.bucketKey));
        }
        insertAfterCursor(entry.node);
      }
    }
  }

  marker.remove();
}

function renderSequentialEntries(entries: CollapseEntry[]): void {
  const config = groupingConfig ?? createDefaultAccountSwitcherGroupingConfig();
  let previousKey: string | null = null;
  let previousBucketKey: string | null = null;
  const groupCounts = new Map<string, number>();
  const hasCurrentBucket = entries.some((entry) => entry.resolved.bucketKey === 'current');

  for (const entry of entries) {
    const groupedBucketKey = `${entry.resolved.bucketKey}:${entry.group.key}`;
    groupCounts.set(groupedBucketKey, (groupCounts.get(groupedBucketKey) ?? 0) + 1);
  }

  applyMyRolesDefaultCollapsePolicy(entries, config);

  for (const entry of entries) {
    applyEntryState(entry);

    if (entry.resolved.bucketKey !== previousBucketKey) {
      if (entry.resolved.bucketKey !== 'default' || hasCurrentBucket) {
        const bucketLabel =
          entry.resolved.bucketKey === 'default'
            ? config.labels.other ?? 'Other accounts'
            : entry.resolved.bucketLabel;
        entry.node.parentElement?.insertBefore(
          createBucketHeader(entry.resolved.bucketKey, bucketLabel),
          entry.node,
        );
      }
      previousBucketKey = entry.resolved.bucketKey;
      previousKey = null;
    }

    if (entry.group.key !== previousKey) {
      const groupEntryCount = groupCounts.get(`${entry.resolved.bucketKey}:${entry.group.key}`) ?? 0;
      if (shouldRenderGroupHeader(entry.resolved.bucketKey, groupEntryCount, config)) {
        entry.node.parentElement?.insertBefore(createHeader(entry.group, entry.resolved.bucketKey), entry.node);
      }
      previousKey = entry.group.key;
    }
  }
}

function annotateMyRoles(): void {
  const root = getActiveDocument();
  if (!isMyRolesPage(getActiveUrl().pathname)) return;

  const rows = Array.from(
    root.querySelectorAll('div[data-widget="GridRowSegment"][data-row-type="data"]'),
  ) as HTMLElement[];
  const search = ensureMyRolesSearch(rows);
  const searchQuery = normalizeSearchText(search?.value);
  const accounts = getEmbeddedMyRolesAccounts();
  const nativeGrid = (
    root.querySelector(`[${MY_ROLES_NATIVE_GRID_ATTR}="1"]`) ??
    findNativeMyRolesAccountGrid(rows)
  ) as HTMLElement | null;
  if (!accounts.length || !nativeGrid?.parentElement) {
    clearOwnHeaders(root);
    resetGroupedNodes(root);
    annotateClassicMyRoles(rows, searchQuery);
    return;
  }
  nativeGrid.setAttribute(MY_ROLES_NATIVE_GRID_ATTR, '1');

  let host = root.getElementById(MY_ROLES_ACCOUNTS_HOST_ID) as HTMLDivElement | null;
  if (!host) {
    host = root.createElement('div');
    host.id = MY_ROLES_ACCOUNTS_HOST_ID;
    host.setAttribute('aria-label', 'Accounts');
    nativeGrid.parentElement.insertBefore(host, nativeGrid);
  }
  clearOwnHeaders(host);
  resetGroupedNodes(host);
  host.replaceChildren();

  const entries = accounts
    .filter((account) => !searchQuery || normalizeSearchText(
      `${resolveAccountDisplayLabel(
        groupingConfig,
        parseGroupInfo(account.accountId, account.accountName)?.key ?? '',
        account.accountId,
        account.accountName,
      )} ${account.accountName} ${account.accountId} ${account.accountType}`,
    ).includes(searchQuery))
    .map(createMyRolesAccountEntry)
    .filter((entry): entry is CollapseEntry => !!entry);

  if (!entries.length) {
    host.appendChild(createOtherAccountsEmptyState(searchQuery));
    return;
  }

  host.append(...entries.map((entry) => entry.node));
  applyResolvedLabels(entries);
  renderGroupedEntrySegment(entries, undefined, {
    currentBucketFirst: true,
    forceGroupHeaders: true,
    showDefaultBucketHeader: entries.some((entry) => entry.resolved.bucketKey === 'current'),
  });

  if (searchQuery) {
    for (const entry of entries) setEntryVisible(entry, true);
    host.querySelectorAll<HTMLElement>(`div[${HEADER_ATTR}="1"]`).forEach((header) => {
      header.style.display = '';
      header.querySelector('button')?.setAttribute('aria-expanded', 'true');
    });
  } else {
    applyHeaderState(host);
  }
}

function annotateCollapsedAccountSwitcherPopovers(): void {
  if (myRolesOnly) return;
  const popovers = findVisibleRoleSwitcherPopovers(getActiveDocument());

  for (const popover of popovers) {
    stabilizePopoverWidth(popover);

    const items = getRoleAccountItems(popover)
      .map((item): CollapseEntry | null => {
        const link = item.querySelector('a') as HTMLAnchorElement | null;
        const href = link?.getAttribute('href') ?? '';
        const kind = getPopoverLinkKind(href);
        const group = resolvePopoverGroup(item);
        if (!group || !kind) return null;
        const accountCandidate = extractAccountGroupCandidateFromHref(href) ??
          getCurrentHostAccountCandidate(getActiveUrl().hostname);
        const currentGroupKey = getCurrentAccountGroupKey();
        return {
          accountCandidate,
          detected: resolvePopoverDetectedGroup(item, group),
          group,
          isCurrentAccountCandidate: kind === 'account' && isCurrentAccountCandidate(accountCandidate),
          isCurrentSource: Boolean(currentGroupKey && currentGroupKey === group.key),
          kind,
          node: item,
          resolved: resolveEntryGroup(group, false),
        };
      })
      .filter((entry): entry is CollapseEntry => !!entry);

    if (items.length < 2) continue;

    const previousHeaderReusePool = activeHeaderReusePool;
    activeHeaderReusePool = collectHeaderReusePool(popover);
    try {
      clearOwnHeaders(popover);
      resetGroupedNodes(popover);
      applyResolvedLabels(items);

      if (items.some((entry) => entry.kind)) {
        renderGroupedEntrySegment(items, popover);
      } else {
        for (const segment of getContiguousEntrySegments(items)) {
          renderGroupedEntrySegment(segment, popover);
        }
      }

      applyHeaderState(popover);
      requestPopoverWidthStabilization(popover);
      const ownerDocument = getActiveDocument();
      ownerDocument.dispatchEvent(
        new (ownerDocument.defaultView?.Event ?? Event)(ACCOUNT_SWITCHER_RENDERED_EVENT),
      );
    } finally {
      activeHeaderReusePool = previousHeaderReusePool;
    }
  }
}

function runPass(): void {
  if (!enabled) return;
  suppressObserverUntil = Date.now() + OWN_MUTATION_SUPPRESSION_MS;
  defaultCollapsedBuckets.clear();
  defaultCollapsedGroups.clear();
  annotateMyRoles();
  annotateCollapsedAccountSwitcherPopovers();
}

function flushScheduledPass(): void {
  if (!passScheduled) return;
  passScheduled = false;
  if (passFallbackTimerId) {
    getActiveWindow().clearTimeout(passFallbackTimerId);
    passFallbackTimerId = null;
  }
  runPass();
}

function schedulePass(): void {
  if (passScheduled) return;
  passScheduled = true;

  getActiveWindow().requestAnimationFrame(() => flushScheduledPass());
  passFallbackTimerId = getActiveWindow().setTimeout(() => flushScheduledPass(), 120);
}

function schedulePassForGeneration(generation: number): void {
  if (!enabled || generation !== lifecycleGeneration) return;
  schedulePass();
}

function hasRenderedPopoverControls(popover: ParentNode): boolean {
  return Boolean(
    popover.querySelector(
      `div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"], [${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]`,
    ),
  );
}

function needsPopoverRecoveryPass(): boolean {
  if (myRolesOnly) return false;
  return findVisibleRoleSwitcherPopovers(getActiveDocument()).some(
    (popover) => !hasRenderedPopoverControls(popover) && getRoleAccountItems(popover).length >= 2,
  );
}

function schedulePopoverRecoveryPasses(generation: number): void {
  if (recoveryPassesScheduled) return;
  recoveryPassesScheduled = true;
  let pending = POPOVER_RECOVERY_PASS_DELAYS.length;

  for (const delay of POPOVER_RECOVERY_PASS_DELAYS) {
    getActiveWindow().setTimeout(() => {
      try {
        if (enabled && generation === lifecycleGeneration && needsPopoverRecoveryPass()) schedulePass();
      } finally {
        pending -= 1;
        if (pending <= 0 && generation === lifecycleGeneration) recoveryPassesScheduled = false;
      }
    }, delay);
  }
}

function requestPasses(): void {
  const generation = lifecycleGeneration;
  schedulePassForGeneration(generation);
}

function requestPopoverOpenPasses(): void {
  const generation = lifecycleGeneration;
  schedulePassForGeneration(generation);
  schedulePopoverRecoveryPasses(generation);
}

function isRedwoodScrollButtonNode(node: Node): boolean {
  if (node instanceof Text) {
    return !!node.parentElement?.closest(SCROLL_BUTTON_SELECTOR);
  }
  if (!(node instanceof Element)) return false;
  return !!node.closest(SCROLL_BUTTON_SELECTOR) || !!node.querySelector(SCROLL_BUTTON_SELECTOR);
}

function isRedwoodScrollButtonMutation(mutation: MutationRecord): boolean {
  if (mutation.type === 'attributes') {
    return isRedwoodScrollButtonNode(mutation.target);
  }

  if (mutation.type !== 'childList') return false;
  if (isRedwoodScrollButtonNode(mutation.target)) return true;

  const changedNodes = [...Array.from(mutation.addedNodes), ...Array.from(mutation.removedNodes)].filter(
    (node) => node instanceof Element || node instanceof Text,
  );

  return changedNodes.length > 0 && changedNodes.every((node) => isRedwoodScrollButtonNode(node));
}

function getRenderedPopoverFromStyleMutation(mutation: MutationRecord): HTMLElement | null {
  if (mutation.type !== 'attributes' || mutation.attributeName !== 'style') return null;
  if (!(mutation.target instanceof Element)) return null;

  const popover = (
    mutation.target.matches("div[data-widget='Popover'][role='dialog'], [role='dialog']")
      ? mutation.target
      : mutation.target.closest("div[data-widget='Popover'][role='dialog'], [role='dialog']")
  ) as HTMLElement | null;
  if (!popover || !isRoleSwitcherPopover(popover)) return null;

  return hasRenderedPopoverControls(popover) ? popover : null;
}

function isRenderedPopoverStyleMutation(mutation: MutationRecord): boolean {
  return !!getRenderedPopoverFromStyleMutation(mutation);
}

function reconcileRenderedPopoverVisibility(popover: HTMLElement): void {
  const otherAccountsToggle = popover.querySelector(
    `[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]`,
  ) as HTMLElement | null;
  if (otherAccountsToggle?.getAttribute('aria-expanded') !== 'true') return;

  const rows = popover.querySelectorAll(`[${ROW_KIND_ATTR}]`) as NodeListOf<HTMLElement>;
  rows.forEach((row) => {
    const visible = row.getAttribute(EXPECTED_VISIBILITY_ATTR) !== 'hidden';
    const display = visible ? '' : 'none';
    if (row.style.display !== display) row.style.display = display;
  });

  applyHeaderState(popover);
}

function recoverRenderedPopoverSizing(mutations: readonly MutationRecord[]): void {
  if (myRolesOnly) return;
  const generation = lifecycleGeneration;
  const popovers = new Set<HTMLElement>();

  for (const mutation of mutations) {
    const popover = getRenderedPopoverFromStyleMutation(mutation);
    if (popover) popovers.add(popover);
  }

  for (const popover of popovers) {
    // NetSuite may rewrite the dialog's inline sizing after it opens. Restore
    // the established lock before measuring again so the transient native
    // width is not promoted to a new stable width.
    restoreLockedPopoverWidth(popover);
    getActiveWindow().requestAnimationFrame(() => {
      if (!enabled || generation !== lifecycleGeneration || !popover.isConnected) return;
      reconcileRenderedPopoverVisibility(popover);
      stabilizePopoverWidth(popover);
      stabilizeRedwoodPopoverHeight(popover);
    });
    getActiveWindow().setTimeout(() => {
      if (!enabled || generation !== lifecycleGeneration || !popover.isConnected) return;
      reconcileRenderedPopoverVisibility(popover);
      stabilizePopoverWidth(popover);
      stabilizeRedwoodPopoverHeight(popover);
    }, 80);
  }
}

function installAccountSwitcherCollapseListeners(root: Document = getActiveDocument()): void {
  if (listenersInstalled) return;
  if (!root.body) {
    getActiveWindow().setTimeout(() => {
      if (!enabled) return;
      installAccountSwitcherCollapseListeners(root);
      requestPasses();
    }, 50);
    return;
  }

  const Observer = root.defaultView?.MutationObserver ?? MutationObserver;
  documentObserver = new Observer((mutations) => {
    recoverRenderedPopoverSizing(mutations);
    if (Date.now() < suppressObserverUntil) return;
    const relevantMutations = mutations.filter(
      (mutation) => !isRedwoodScrollButtonMutation(mutation) && !isRenderedPopoverStyleMutation(mutation),
    );
    if (!relevantMutations.length) return;
    if (!enabled || !mutationIncludesAccountSwitcherNode(relevantMutations)) return;
    requestPasses();
  });

  documentObserver.observe(root.body, {
    attributes: true,
    attributeFilter: ['aria-expanded', 'aria-hidden', 'style'],
    childList: true,
    subtree: true,
  });

  const onMouseDown = (event: Event) => {
    const target = event.target as Element | null;
    if (enabled && isRoleMenuTrigger(target)) {
      resetPopoverOpenState();
      requestPopoverOpenPasses();
      return;
    }

    const toggleButton = getToggleButtonFromTarget(target);
    const favoriteButton = target?.closest(`button[${FAVORITE_ATTR}="1"]`) as HTMLButtonElement | null;
    const otherAccountsToggle = target?.closest(`[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]`) as HTMLElement | null;
    if (!enabled || (!toggleButton && !favoriteButton && !otherAccountsToggle)) return;

    if (otherAccountsToggle) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    if (favoriteButton) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    if (toggleButton) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
  };

  const onMouseUp = (event: Event) => {
    const target = event.target as Element | null;
    const toggleButton = getToggleButtonFromTarget(target);
    const favoriteButton = target?.closest(`button[${FAVORITE_ATTR}="1"]`) as HTMLButtonElement | null;
    const otherAccountsToggle = target?.closest(`[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]`) as HTMLElement | null;
    if (!enabled || (!toggleButton && !favoriteButton && !otherAccountsToggle)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const onClick = (event: Event) => {
    if (!enabled) return;

    const target = event.target as Element | null;
    if (!target) return;

    const copyButton = target.closest(`button[${MY_ROLES_COPY_ATTR}]`) as HTMLButtonElement | null;
    if (copyButton) {
      event.preventDefault();
      event.stopPropagation();
      const accountId = copyButton.getAttribute(MY_ROLES_COPY_ATTR) ?? '';
      if (accountId) void navigator.clipboard?.writeText(accountId);
      return;
    }

    const otherAccountsToggle = target.closest(`[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]`) as HTMLElement | null;
    if (otherAccountsToggle) {
      event.preventDefault();
      event.stopPropagation();
      toggleOtherAccountsSection(otherAccountsToggle);
      return;
    }

    const favoriteButton = target.closest(`button[${FAVORITE_ATTR}="1"]`) as HTMLButtonElement | null;
    if (favoriteButton) {
      event.preventDefault();
      event.stopPropagation();
      const groupKey = favoriteButton.getAttribute(GROUP_ATTR) ?? '';
      if (!groupKey) return;
      void persistFavoriteToggle(groupKey);
      return;
    }

    const toggleButton = getToggleButtonFromTarget(target);
    if (toggleButton) {
      event.preventDefault();
      event.stopPropagation();
      toggleCollapseButton(toggleButton);
      return;
    }

    if (isRoleMenuTrigger(target)) {
      resetPopoverOpenState();
      requestPopoverOpenPasses();
      return;
    }

    if (isMyRolesPage(getActiveUrl().pathname) && target.closest('div[data-widget="GridRowSegment"][data-row-type="data"]')) {
      requestPasses();
      return;
    }

    const popover = target.closest('div[data-widget="Popover"][role="dialog"]') as HTMLElement | null;
    if (popover && isRoleSwitcherPopover(popover)) {
      requestPasses();
    }
  };

  const onMouseOver = (event: Event) => {
    if (!enabled) return;

    const target = event.target as Element | null;
    if (!isRoleMenuTrigger(target)) return;
    resetPopoverOpenState();
    requestPopoverOpenPasses();
  };

  const onInput = (event: Event) => {
    if (!enabled) return;

    const target = event.target;
    const Input = root.defaultView?.HTMLInputElement ?? HTMLInputElement;
    if (!(target instanceof Input) || !isRoleSwitcherSearchInput(target)) return;
    if (isMyRolesPage(getActiveUrl().pathname) && target.getAttribute(MY_ROLES_SEARCH_INPUT_ATTR) === '1') {
      requestPasses();
      return;
    }
    const popover = target.closest('div[data-widget="Popover"][role="dialog"]') as HTMLElement | null;
    if (popover && isRoleSwitcherPopover(popover)) requestPasses();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!enabled || (event.key !== 'Enter' && event.key !== ' ')) return;

    const target = event.target as Element | null;
    const otherAccountsToggle = target?.closest(`[${OTHER_ACCOUNTS_TOGGLE_ATTR}="1"]`) as HTMLElement | null;
    const toggleButton = getToggleButtonFromTarget(target);
    if (!otherAccountsToggle && !toggleButton) return;
    event.preventDefault();
    event.stopPropagation();
    if (otherAccountsToggle) {
      toggleOtherAccountsSection(otherAccountsToggle);
      return;
    }
    if (toggleButton) toggleCollapseButton(toggleButton);
  };

  root.addEventListener('mousedown', onMouseDown, true);
  root.addEventListener('mouseup', onMouseUp, true);
  root.addEventListener('click', onClick, true);
  root.addEventListener('mouseover', onMouseOver, true);
  root.addEventListener('input', onInput, true);
  root.addEventListener('keydown', onKeyDown, true);

  (installAccountSwitcherCollapseListeners as unknown as { cleanup?: () => void }).cleanup = () => {
    root.removeEventListener('mousedown', onMouseDown, true);
    root.removeEventListener('mouseup', onMouseUp, true);
    root.removeEventListener('click', onClick, true);
    root.removeEventListener('mouseover', onMouseOver, true);
    root.removeEventListener('input', onInput, true);
    root.removeEventListener('keydown', onKeyDown, true);
    if (passFallbackTimerId) {
      getActiveWindow().clearTimeout(passFallbackTimerId);
      passFallbackTimerId = null;
    }
    passScheduled = false;
  };

  listenersInstalled = true;
}

const uninstallAccountSwitcherCollapseListeners = (): void => {
  if (!listenersInstalled) return;

  runRegisteredCleanup(installAccountSwitcherCollapseListeners as unknown as { cleanup?: () => void });

  documentObserver?.disconnect();
  documentObserver = null;

  listenersInstalled = false;
};

function cleanupInjectedState(root: Document | null): void {
  if (!root) return;
  clearOwnHeaders(root);
  resetGroupedNodes(root);
  root.getElementById(STYLE_ID)?.remove();
  root.querySelector(`[${MY_ROLES_SEARCH_HOST_ATTR}="1"]`)?.remove();
  root.getElementById(MY_ROLES_ACCOUNTS_HOST_ID)?.remove();
  root.querySelectorAll(`[${MY_ROLES_NATIVE_GRID_ATTR}]`).forEach((node) => {
    node.removeAttribute(MY_ROLES_NATIVE_GRID_ATTR);
  });
}

function disableAccountSwitcherCollapseRuntime(): void {
  lifecycleGeneration += 1;
  enabled = false;
  activeDocument?.documentElement.removeAttribute(ACTIVE_ATTR);
  uninstallAccountSwitcherCollapseListeners();
  uninstallGroupingConfigStorageListener();
  cleanupInjectedState(activeDocument);
  collapsedGroups.clear();
  collapsedBuckets.clear();
  expandedGroups.clear();
  expandedBuckets.clear();
  defaultCollapsedGroups.clear();
  defaultCollapsedBuckets.clear();
  suppressObserverUntil = 0;
  recoveryPassesScheduled = false;
  groupingConfigLoadToken += 1;
  groupingConfig = null;
  placementMode = DEFAULT_SETTINGS.placementMode;
  collapsePolicy = resolveAccountSwitcherCollapsePolicy(undefined);
  myRolesOnly = false;
  activePageUrl = '';
  activeDocument = null;
}

function configureAccountSwitcherCollapseRuntime(context: FeatureContext): Document {
  activeDocument = context.uiAdapter?.hostDocument ?? document;
  activePageUrl = context.url;
  myRolesOnly = context.settings?.__canonicalMyRolesOnly === true;
  placementMode = resolvePlacementMode(context.settings);
  collapsePolicy = resolveAccountSwitcherCollapsePolicy(context.settings);
  resetMyRolesAccountIdCache();
  return activeDocument;
}

const entry: FeatureEntry = {
  onEnable(context) {
    disableAccountSwitcherCollapseRuntime();
    lifecycleGeneration += 1;
    enabled = true;
    const root = configureAccountSwitcherCollapseRuntime(context);
    root.documentElement.setAttribute(ACTIVE_ATTR, '1');
    ensureAccountSwitcherCollapseStyles(root);
    installAccountSwitcherCollapseListeners(root);
    try {
      installGroupingConfigStorageListener();
    } catch {
      // Listener installation is a convenience for live config refresh; the popover controls must still run.
    }
    void refreshGroupingConfigFromStorage();
    requestPopoverOpenPasses();
    context.scope?.add(disableAccountSwitcherCollapseRuntime);
  },
  onDisable() {
    disableAccountSwitcherCollapseRuntime();
  },
  onPageLoad(context) {
    lifecycleGeneration += 1;
    const nextDocument = context.uiAdapter?.hostDocument ?? document;
    if (activeDocument !== nextDocument) {
      disableAccountSwitcherCollapseRuntime();
      lifecycleGeneration += 1;
      enabled = true;
      const root = configureAccountSwitcherCollapseRuntime(context);
      root.documentElement.setAttribute(ACTIVE_ATTR, '1');
      installAccountSwitcherCollapseListeners(root);
    } else {
      configureAccountSwitcherCollapseRuntime(context);
    }
    ensureAccountSwitcherCollapseStyles(getActiveDocument());
    if (!enabled) {
      enabled = true;
      getActiveDocument().documentElement.setAttribute(ACTIVE_ATTR, '1');
    }
    installAccountSwitcherCollapseListeners(getActiveDocument());
    try {
      installGroupingConfigStorageListener();
    } catch {
      // Keep page-load recovery working even if extension storage events are unavailable.
    }
    void refreshGroupingConfigFromStorage();
    requestPasses();
  },
};

export default entry;

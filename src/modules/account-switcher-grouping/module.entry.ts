import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { ensureDocumentStyle } from '../../core/dom/styles';
import { runRegisteredCleanup } from '../../core/lifecycle-scope-utils';
import { getActiveDocument as resolveActiveDocument, getActiveWindow as resolveActiveWindow } from '../../core/dom/document';
import { resolvePlacementMode as resolvePlacementModeSetting } from '../../core/utils/settings';
import { browser } from 'wxt/browser';
import { createAccountSwitcherDetectedGroupBatches } from '../../core/messaging/collection-storage-mutations';
import { runCollectionStorageMutation } from '../../core/storage/collection-storage-client';
import {
  cleanVisibleAccountLabel,
  extractAccountGroupCandidateFromHref,
  findVisibleRoleSwitcherPopovers,
  getCleanAccountSwitcherText,
  getCurrentHostAccountCandidate,
  hasConfiguredAccountRoot,
  getMyRolesAccountId,
  getRoleAccountItems,
  isMyRolesPage,
  isRoleMenuTrigger,
  isRoleSwitcherPopover,
  mutationIncludesAccountSwitcherNode,
  normalizeText,
  parseGroupInfo,
  parseVisibleLabelGroupInfo,
  resetMyRolesAccountIdCache,
  shouldRenderAccountGroupHeader,
  scheduleDeferredPass,
  getVisibleAccountLabel,
  type GroupInfo,
} from '../account-switcher-shared';
import {
  ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
  compareResolvedGroups,
  createDefaultAccountSwitcherGroupingConfig,
  getAccountSwitcherGroupingConfigFromSettings,
  hasCustomAccountSwitcherGroupingConfig,
  normalizeAccountSwitcherGroupingDetectedGroup,
  orderBucketKeys,
  parseAccountSwitcherGroupingConfigJson,
  resolveConfiguredGroup,
  toDetectedAccountSwitcherGroup,
  type AccountSwitcherGroupingConfigV1,
  type AccountSwitcherGroupingDetectedGroup,
  type AccountSwitcherGroupingResolvedGroup,
} from './config';

const STYLE_ID = 'nsp-account-switcher-grouping-style';
const GROUP_ATTR = 'data-nsp-switcher-group';
const BUCKET_ATTR = 'data-nsp-switcher-bucket';
const HEADER_ATTR = 'data-nsp-switcher-group-header';
const HEADER_OWNER_ATTR = 'data-nsp-switcher-group-owner';
const HEADER_OWNER = 'grouping';
const COLLAPSE_ACTIVE_ATTR = 'data-nsp-switcher-collapse-active';
const SCROLL_HINT_ATTR = 'data-nsp-switcher-scroll-hint';
const DETECTED_WRITE_DELAY_MS = 120;
const DETECTED_WRITE_RETRY_DELAY_MS = 500;
const DETECTED_WRITE_MAX_RETRIES = 1;
const DEFAULT_SETTINGS = {
  placementMode: 'auto',
};

let enabled = false;
let listenersInstalled = false;
let passScheduled = false;
let placementMode = DEFAULT_SETTINGS.placementMode;
let groupingConfig: AccountSwitcherGroupingConfigV1 | null = null;
let savedGroupingConfig: AccountSwitcherGroupingConfigV1 | null = null;
let usingDetectedGroupingConfigFallback = false;
let documentObserver: MutationObserver | null = null;
let detectedConfigWriteTimer: number | null = null;
let detectedConfigRetryTimer: number | null = null;
let detectedConfigWriteGeneration = 0;
let pendingDetectedGroups = new Map<string, AccountSwitcherGroupingDetectedGroup>();
let detectedConfigWriteQueue: DetectedConfigWriteBatch[] = [];
let detectedConfigWriteInFlight: DetectedConfigWriteInFlight | null = null;
let observedDetectedGroups = new Map<string, AccountSwitcherGroupingDetectedGroup>();
let groupingConfigLoadToken = 0;
let groupingConfigStorageListener: ((changes: Record<string, unknown>, area: string) => void) | null = null;
let activeDocument: Document | null = null;
const getActiveDocument = (): Document => resolveActiveDocument(activeDocument);
const getActiveWindow = (): Window => resolveActiveWindow(activeDocument, window);

type DetectedConfigWriteBatch = {
  groups: AccountSwitcherGroupingDetectedGroup[];
  retriesRemaining: number;
};

type DetectedConfigWriteInFlight = {
  batch: DetectedConfigWriteBatch;
  generation: number;
};

type ResolvedSwitcherEntry = {
  detected: AccountSwitcherGroupingDetectedGroup;
  group: GroupInfo;
  item: HTMLElement;
  resolved: AccountSwitcherGroupingResolvedGroup;
};

type HeaderOptions = {
  kind?: 'bucket' | 'group';
  meta?: string;
};

const resolvePlacementMode = (settings: Record<string, string | number | boolean> | undefined): string =>
  resolvePlacementModeSetting(settings, DEFAULT_SETTINGS.placementMode);

function createHeader(group: GroupInfo, options: HeaderOptions = {}): HTMLDivElement {
  const root = getActiveDocument();
  const header = root.createElement('div');
  header.setAttribute(HEADER_ATTR, '1');
  header.setAttribute(HEADER_OWNER_ATTR, HEADER_OWNER);
  header.setAttribute(GROUP_ATTR, group.key);
  header.setAttribute('data-nsp-switcher-header-kind', options.kind ?? 'group');

  const title = root.createElement('span');
  title.className = 'nsp-account-switcher-group-title';
  title.textContent = group.label;
  header.appendChild(title);

  if (options.meta) {
    const meta = root.createElement('span');
    meta.className = 'nsp-account-switcher-group-meta';
    meta.textContent = options.meta;
    header.appendChild(meta);
  }

  return header;
}

function createBucketHeader(bucketKey: string, bucketLabel: string, meta?: string): HTMLDivElement {
  const header = createHeader({ key: `bucket-${bucketKey}`, label: bucketLabel }, { kind: 'bucket', meta });
  header.setAttribute(BUCKET_ATTR, bucketKey);
  return header;
}

function toDetectedLabelConfig(config: AccountSwitcherGroupingConfigV1): AccountSwitcherGroupingConfigV1 {
  return {
    ...createDefaultAccountSwitcherGroupingConfig(),
    order: [...config.order],
    rootLabelPriorities: { ...config.rootLabelPriorities },
    roots: { ...config.roots },
  };
}

async function refreshDetectedGroupingConfigFallback(): Promise<void> {
  if (savedGroupingConfig) return;
  const token = ++groupingConfigLoadToken;

  try {
    const result = await browser.storage.local.get(ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY as any);
    if (token !== groupingConfigLoadToken || savedGroupingConfig) return;
    const detectedConfig = parseAccountSwitcherGroupingConfigJson(
      (result as Record<string, unknown>)?.[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY],
    );
    groupingConfig = detectedConfig ? toDetectedLabelConfig(detectedConfig) : null;
    usingDetectedGroupingConfigFallback = Boolean(detectedConfig);
  } catch {
    if (token === groupingConfigLoadToken && !savedGroupingConfig) {
      groupingConfig = null;
      usingDetectedGroupingConfigFallback = false;
    }
  }

  if (enabled) requestPasses();
}

function refreshGroupingConfigFromSettings(settings: Record<string, string | number | boolean> | undefined): void {
  savedGroupingConfig = getAccountSwitcherGroupingConfigFromSettings(settings);
  groupingConfig = savedGroupingConfig;
  usingDetectedGroupingConfigFallback = false;
  groupingConfigLoadToken += 1;
  if (!savedGroupingConfig) void refreshDetectedGroupingConfigFallback();
}

function hasRuntimeCustomGroupingConfig(): boolean {
  return !usingDetectedGroupingConfigFallback && hasCustomAccountSwitcherGroupingConfig(groupingConfig);
}

function installGroupingConfigStorageListener(): void {
  if (groupingConfigStorageListener) return;

  groupingConfigStorageListener = (changes, area) => {
    if (area !== 'local' || !changes[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]) return;
    void refreshDetectedGroupingConfigFallback();
  };

  browser.storage.onChanged.addListener(groupingConfigStorageListener as any);
}

function uninstallGroupingConfigStorageListener(): void {
  if (!groupingConfigStorageListener) return;
  browser.storage.onChanged.removeListener(groupingConfigStorageListener as any);
  groupingConfigStorageListener = null;
}

function ensureAccountSwitcherGroupingStyles(root: Document): void {
  const stickyRule =
    placementMode === 'top'
      ? ''
      : `
div[data-widget="Popover"] div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"],
[role="dialog"] div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"] {
  position: sticky;
  top: 0;
  z-index: 2;
}
`;

  ensureDocumentStyle(root, STYLE_ID, `
div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"] {
  align-items: center;
  box-sizing: border-box;
  display: flex;
  gap: 8px;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 800;
  color: #334155;
  text-transform: uppercase;
  letter-spacing: 0;
  min-height: 30px;
  padding: 6px 12px;
  background: #f8fafc;
  border-bottom: 1px solid rgba(15, 23, 42, 0.1);
  border-top: 1px solid rgba(15, 23, 42, 0.04);
}
div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"][data-nsp-switcher-header-kind="bucket"] {
  background: #e8f2f5;
  border-bottom-color: #bfd7df;
  color: #174253;
  font-size: 12px;
  min-height: 32px;
}
.nsp-account-switcher-group-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nsp-account-switcher-group-meta {
  color: #64748b;
  flex: 0 0 auto;
  font-size: 10px;
  font-weight: 600;
  text-transform: none;
}
div[data-widget="MenuItem"][${GROUP_ATTR}],
[role="menuitem"][${GROUP_ATTR}],
li[${GROUP_ATTR}] {
  box-sizing: border-box;
  padding-left: 12px;
}
div[data-widget="Popover"][${SCROLL_HINT_ATTR}="1"] div[data-widget="ScrollPanel"],
[role="dialog"][${SCROLL_HINT_ATTR}="1"] div[data-widget="ScrollPanel"] {
  scrollbar-color: #94a3b8 #eef4f6;
  scrollbar-width: thin;
}
div[data-widget="Popover"][${SCROLL_HINT_ATTR}="1"] div[data-widget="ScrollPanel"]::-webkit-scrollbar,
[role="dialog"][${SCROLL_HINT_ATTR}="1"] div[data-widget="ScrollPanel"]::-webkit-scrollbar {
  width: 8px;
}
div[data-widget="Popover"][${SCROLL_HINT_ATTR}="1"] div[data-widget="ScrollPanel"]::-webkit-scrollbar-track,
[role="dialog"][${SCROLL_HINT_ATTR}="1"] div[data-widget="ScrollPanel"]::-webkit-scrollbar-track {
  background: #eef4f6;
}
div[data-widget="Popover"][${SCROLL_HINT_ATTR}="1"] div[data-widget="ScrollPanel"]::-webkit-scrollbar-thumb,
[role="dialog"][${SCROLL_HINT_ATTR}="1"] div[data-widget="ScrollPanel"]::-webkit-scrollbar-thumb {
  background: #94a3b8;
  border-radius: 8px;
}
${stickyRule}`);
}

function clearInjectedHeaders(root: ParentNode = getActiveDocument()): void {
  const headers = root.querySelectorAll(
    `div[${HEADER_ATTR}="1"][${HEADER_OWNER_ATTR}="${HEADER_OWNER}"]`,
  );
  headers.forEach((header) => header.remove());
}

function clearGroupedNodes(root: ParentNode = getActiveDocument()): void {
  const nodes = root.querySelectorAll(`[${GROUP_ATTR}]`);
  nodes.forEach((node) => {
    if ((node as Element).hasAttribute(HEADER_ATTR)) return;
    node.removeAttribute(GROUP_ATTR);
    node.removeAttribute(BUCKET_ATTR);
  });
}

function mergePendingDetectedGroups(
  groups: readonly AccountSwitcherGroupingDetectedGroup[],
): void {
  for (const rawGroup of groups) {
    const group = normalizeAccountSwitcherGroupingDetectedGroup(rawGroup);
    if (!group) continue;
    const current = pendingDetectedGroups.get(group.id);
    const observed = observedDetectedGroups.get(group.id);
    if (observed &&
      observed.label === group.label &&
      observed.bucket === group.bucket &&
      observed.labelPriority === group.labelPriority) {
      continue;
    }

    const baseline = current ?? observed;
    const nextPriority = group.labelPriority ?? Number.POSITIVE_INFINITY;
    const baselinePriority = baseline?.labelPriority ?? Number.POSITIVE_INFINITY;
    const addsBucket = Boolean(
      group.bucket &&
      group.bucket !== 'default' &&
      group.bucket !== baseline?.bucket,
    );
    if (!baseline || nextPriority < baselinePriority || addsBucket) {
      pendingDetectedGroups.set(group.id, group);
      observedDetectedGroups.set(group.id, group);
    }
  }
}

function scheduleDetectedConfigWrite(): void {
  if (detectedConfigWriteTimer !== null || !pendingDetectedGroups.size) return;
  const generation = detectedConfigWriteGeneration;
  detectedConfigWriteTimer = getActiveWindow().setTimeout(() => {
    detectedConfigWriteTimer = null;
    if (generation !== detectedConfigWriteGeneration) return;
    sealPendingDetectedConfigWrites(generation);
  }, DETECTED_WRITE_DELAY_MS) as unknown as number;
}

function queueDetectedConfigWrite(groups: AccountSwitcherGroupingDetectedGroup[]): void {
  if (!groups.length) return;
  mergePendingDetectedGroups(groups);
  scheduleDetectedConfigWrite();
}

function sealPendingDetectedConfigWrites(generation: number): void {
  const groups = Array.from(pendingDetectedGroups.values());
  pendingDetectedGroups = new Map();
  if (!groups.length) return;

  try {
    for (const batchGroups of createAccountSwitcherDetectedGroupBatches(groups)) {
      detectedConfigWriteQueue.push({
        groups: batchGroups,
        retriesRemaining: DETECTED_WRITE_MAX_RETRIES,
      });
    }
  } catch {
    // Every producer is normalized before this point. Fail closed if that invariant changes.
    return;
  }

  void drainDetectedConfigWriteQueue(generation);
}

function scheduleDetectedConfigWriteRetry(generation: number): void {
  if (detectedConfigRetryTimer !== null || generation !== detectedConfigWriteGeneration) return;
  detectedConfigRetryTimer = getActiveWindow().setTimeout(() => {
    detectedConfigRetryTimer = null;
    if (generation !== detectedConfigWriteGeneration) return;
    void drainDetectedConfigWriteQueue(generation);
  }, DETECTED_WRITE_RETRY_DELAY_MS) as unknown as number;
}

async function drainDetectedConfigWriteQueue(generation: number): Promise<void> {
  if (generation !== detectedConfigWriteGeneration ||
    detectedConfigWriteInFlight ||
    detectedConfigRetryTimer !== null) {
    return;
  }

  const batch = detectedConfigWriteQueue[0];
  if (!batch) return;
  const inFlight: DetectedConfigWriteInFlight = { batch, generation };
  detectedConfigWriteInFlight = inFlight;
  let shouldRetry = false;

  try {
    await runCollectionStorageMutation({
      groups: batch.groups,
      type: 'account-grouping.detected-groups-merge',
    });
    if (generation === detectedConfigWriteGeneration &&
      detectedConfigWriteQueue[0] === batch) {
      detectedConfigWriteQueue.shift();
    }
  } catch {
    if (generation === detectedConfigWriteGeneration &&
      detectedConfigWriteQueue[0] === batch) {
      if (batch.retriesRemaining > 0) {
        batch.retriesRemaining -= 1;
        shouldRetry = true;
      } else {
        detectedConfigWriteQueue.shift();
      }
    }
    // Detection is an editor convenience only. Runtime grouping should not fail if storage is unavailable.
  } finally {
    if (detectedConfigWriteInFlight === inFlight) detectedConfigWriteInFlight = null;

    if (generation !== detectedConfigWriteGeneration) {
      if (detectedConfigWriteQueue.length) {
        void drainDetectedConfigWriteQueue(detectedConfigWriteGeneration);
      }
      return;
    }

    if (shouldRetry && detectedConfigWriteQueue[0] === batch) {
      scheduleDetectedConfigWriteRetry(generation);
    } else if (detectedConfigWriteQueue.length) {
      void drainDetectedConfigWriteQueue(generation);
    }
  }
}

function clearDetectedConfigWriteState(): void {
  detectedConfigWriteGeneration += 1;
  if (detectedConfigWriteTimer !== null) {
    getActiveWindow().clearTimeout(detectedConfigWriteTimer);
    detectedConfigWriteTimer = null;
  }
  if (detectedConfigRetryTimer !== null) {
    getActiveWindow().clearTimeout(detectedConfigRetryTimer);
    detectedConfigRetryTimer = null;
  }
  pendingDetectedGroups = new Map();
  detectedConfigWriteQueue = [];
  observedDetectedGroups = new Map();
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

  return parseGroupInfo(getMyRolesAccountId(accountLabel, environmentLabel), accountLabel);
}

function getGroupIdentifier(groupKey: string): string {
  return groupKey.replace(/^account-/, '').replace(/^tstdrv-/, 'TSTDRV ');
}

function getGroupHeaderMeta(groupKey: string, label: string, count: number): string {
  const parts = [`${count} ${count === 1 ? 'entry' : 'entries'}`];
  const identifier = getGroupIdentifier(groupKey);
  if (identifier && identifier.toLowerCase() !== label.toLowerCase()) parts.push(identifier);
  return parts.join(' - ');
}

function getBucketHeaderMeta(count: number): string {
  return `${count} ${count === 1 ? 'entry' : 'entries'}`;
}

const shouldRenderGroupHeader = (
  bucketKey: string,
  entryCount: number,
  config: AccountSwitcherGroupingConfigV1,
): boolean => shouldRenderAccountGroupHeader(bucketKey, entryCount, config.singletonAsHeader);

function getCurrentAccountGroupKey(): string | null {
  return parseGroupInfo(getCurrentHostAccountCandidate(getActiveDocument().location.hostname))?.key ?? null;
}

function hasExplicitBucketAssignment(group: GroupInfo): boolean {
  return Boolean(groupingConfig?.bucketAssignments[group.key] || groupingConfig?.bucketAssignments[group.label]);
}

function resolveEntryGroup(group: GroupInfo): AccountSwitcherGroupingResolvedGroup {
  const resolved = resolveConfiguredGroup(group, groupingConfig);
  const currentGroupKey = getCurrentAccountGroupKey();

  if (currentGroupKey && currentGroupKey === group.key && !hasExplicitBucketAssignment(group)) {
    return {
      ...resolved,
      bucketKey: 'current',
      bucketLabel: groupingConfig?.labels.current ?? 'Current account',
    };
  }

  return resolved;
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
    accountCandidate ?? getCurrentHostAccountCandidate(getActiveDocument().location.hostname),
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
    extractAccountGroupCandidateFromHref(href) ?? getCurrentHostAccountCandidate(getActiveDocument().location.hostname),
  );
}

function buildResolvedEntries(items: HTMLElement[]): ResolvedSwitcherEntry[] {
  const entries = items
    .map((item) => {
      const group = resolvePopoverGroup(item);
      if (!group) return null;

      return {
        detected: resolvePopoverDetectedGroup(item, group),
        group,
        item,
        resolved: resolveEntryGroup(group),
      };
    })
    .filter((entry): entry is ResolvedSwitcherEntry => !!entry);

  applyBestDetectedLabels(entries);
  return entries;
}

const hasConfiguredRootLabel = (group: GroupInfo): boolean => hasConfiguredAccountRoot(groupingConfig?.roots, group);

function applyBestDetectedLabels(entries: ResolvedSwitcherEntry[]): void {
  const bestLabels = new Map<string, { label: string; priority: number }>();

  for (const entry of entries) {
    if (hasConfiguredRootLabel(entry.group)) continue;

    const label = cleanVisibleAccountLabel(entry.detected.label);
    if (!label) continue;

    const priority = entry.detected.labelPriority ?? Number.POSITIVE_INFINITY;
    const current = bestLabels.get(entry.resolved.groupKey);
    if (
      !current ||
      priority < current.priority ||
      (priority === current.priority && label.localeCompare(current.label, undefined, { numeric: true, sensitivity: 'base' }) < 0)
    ) {
      bestLabels.set(entry.resolved.groupKey, { label, priority });
    }
  }

  for (const entry of entries) {
    const bestLabel = bestLabels.get(entry.resolved.groupKey)?.label;
    if (bestLabel) {
      entry.resolved = {
        ...entry.resolved,
        label: bestLabel,
      };
    }
  }
}

function compareEntriesByDetectedHierarchy(a: ResolvedSwitcherEntry, b: ResolvedSwitcherEntry): number {
  const priorityDiff =
    (a.detected.labelPriority ?? Number.POSITIVE_INFINITY) -
    (b.detected.labelPriority ?? Number.POSITIVE_INFINITY);
  if (priorityDiff !== 0) return priorityDiff;

  return a.detected.label.localeCompare(b.detected.label, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function annotateSequentialEntries(entries: ResolvedSwitcherEntry[]): void {
  const config = groupingConfig ?? createDefaultAccountSwitcherGroupingConfig();
  let previousGroupKey: string | null = null;
  let previousBucketKey: string | null = null;
  const groupCounts = new Map<string, number>();
  const bucketCounts = new Map<string, number>();

  for (const entry of entries) {
    const groupedBucketKey = `${entry.resolved.bucketKey}:${entry.resolved.groupKey}`;
    groupCounts.set(groupedBucketKey, (groupCounts.get(groupedBucketKey) ?? 0) + 1);
    bucketCounts.set(entry.resolved.bucketKey, (bucketCounts.get(entry.resolved.bucketKey) ?? 0) + 1);
  }

  for (const entry of entries) {
    entry.item.setAttribute(GROUP_ATTR, entry.resolved.groupKey);
    entry.item.setAttribute(BUCKET_ATTR, entry.resolved.bucketKey);

    if (previousBucketKey !== entry.resolved.bucketKey) {
      if (entry.resolved.bucketKey !== 'default') {
        entry.item.parentElement?.insertBefore(
          createBucketHeader(
            entry.resolved.bucketKey,
            entry.resolved.bucketLabel,
            getBucketHeaderMeta(bucketCounts.get(entry.resolved.bucketKey) ?? 0),
          ),
          entry.item,
        );
      }
      previousBucketKey = entry.resolved.bucketKey;
      previousGroupKey = null;
    }

    if (previousGroupKey !== entry.resolved.groupKey) {
      const groupEntryCount = groupCounts.get(`${entry.resolved.bucketKey}:${entry.resolved.groupKey}`) ?? 0;
      if (shouldRenderGroupHeader(entry.resolved.bucketKey, groupEntryCount, config)) {
        entry.item.parentElement?.insertBefore(
          createHeader(
            { key: entry.resolved.groupKey, label: entry.resolved.label },
            {
              meta: getGroupHeaderMeta(entry.resolved.groupKey, entry.resolved.label, groupEntryCount),
            },
          ),
          entry.item,
        );
      }
      previousGroupKey = entry.resolved.groupKey;
    }
  }
}

function renderConfiguredPopover(entries: ResolvedSwitcherEntry[], config: AccountSwitcherGroupingConfigV1): void {
  if (!entries.length) return;

  const parent = entries[0].item.parentElement;
  if (!parent || !entries.every((entry) => entry.item.parentElement === parent)) {
    annotateSequentialEntries(entries);
    return;
  }

  const buckets = new Map<
    string,
    Map<string, { entries: ResolvedSwitcherEntry[]; resolved: AccountSwitcherGroupingResolvedGroup }>
  >();

  for (const entry of entries) {
    entry.item.setAttribute(GROUP_ATTR, entry.resolved.groupKey);
    entry.item.setAttribute(BUCKET_ATTR, entry.resolved.bucketKey);

    const bucket = buckets.get(entry.resolved.bucketKey) ?? new Map();
    const root = bucket.get(entry.resolved.groupKey) ?? { entries: [], resolved: entry.resolved };
    root.entries.push(entry);
    bucket.set(entry.resolved.groupKey, root);
    buckets.set(entry.resolved.bucketKey, bucket);
  }

  const marker = parent.ownerDocument.createComment('nsp-account-switcher-grouping-marker');
  parent.insertBefore(marker, entries[0].item);
  let cursor: Node = marker;
  const insertAfterCursor = (node: Node) => {
    const reference = cursor.nextSibling;
    if (node !== reference) {
      parent.insertBefore(node, reference);
    }
    cursor = node;
  };

  for (const bucketKey of orderBucketKeys(buckets.keys(), config)) {
    const roots = Array.from((buckets.get(bucketKey) ?? new Map()).values());
    if (!roots.length) continue;
    const bucketEntryCount = roots.reduce((total, root) => total + root.entries.length, 0);

    if (bucketKey !== 'default') {
      insertAfterCursor(
        createBucketHeader(bucketKey, roots[0].resolved.bucketLabel, getBucketHeaderMeta(bucketEntryCount)),
      );
    }

    roots.sort((a, b) => compareResolvedGroups(a.resolved, b.resolved, config));
    for (const root of roots) {
      if (shouldRenderGroupHeader(bucketKey, root.entries.length, config)) {
        insertAfterCursor(
          createHeader(
            { key: root.resolved.groupKey, label: root.resolved.label },
            {
              meta: getGroupHeaderMeta(root.resolved.groupKey, root.resolved.label, root.entries.length),
            },
          ),
        );
      }
      root.entries.sort(compareEntriesByDetectedHierarchy);
      for (const entry of root.entries) {
        insertAfterCursor(entry.item);
      }
    }
  }

  marker.remove();
}

function annotateMyRoles(): void {
  const root = getActiveDocument();
  if (!isMyRolesPage(root.location.pathname)) return;

  const rows = Array.from(
    root.querySelectorAll('div[data-widget="GridRowSegment"][data-row-type="data"]'),
  ) as HTMLElement[];

  clearInjectedHeaders(root);
  clearGroupedNodes(root);

  let previousGroupKey: string | null = null;
  let previousBucketKey: string | null = null;
  const detectedGroups: AccountSwitcherGroupingDetectedGroup[] = [];
  const useCustomConfig = hasRuntimeCustomGroupingConfig();

  for (const row of rows) {
    const group = resolveMyRolesGroup(row);
    if (!group) {
      previousGroupKey = null;
      previousBucketKey = null;
      continue;
    }

    const resolved = resolveConfiguredGroup(group, groupingConfig);
    detectedGroups.push(toDetectedAccountSwitcherGroup(group));
    row.setAttribute(GROUP_ATTR, resolved.groupKey);
    row.setAttribute(BUCKET_ATTR, resolved.bucketKey);

    if (useCustomConfig && resolved.bucketKey !== 'default' && previousBucketKey !== resolved.bucketKey) {
      row.parentElement?.insertBefore(createBucketHeader(resolved.bucketKey, resolved.bucketLabel), row);
      previousBucketKey = resolved.bucketKey;
      previousGroupKey = null;
    }

    if (previousGroupKey !== resolved.groupKey) {
      row.parentElement?.insertBefore(createHeader({ key: resolved.groupKey, label: resolved.label }), row);
      previousGroupKey = resolved.groupKey;
    }
  }

  queueDetectedConfigWrite(detectedGroups);
}

function annotateGroupedAccountSwitcherPopovers(): void {
  const popovers = findVisibleRoleSwitcherPopovers(getActiveDocument());

  for (const popover of popovers) {
    clearInjectedHeaders(popover);
    clearGroupedNodes(popover);

    const entries = buildResolvedEntries(getRoleAccountItems(popover));
    if (entries.length > 12) {
      popover.setAttribute(SCROLL_HINT_ATTR, '1');
    } else {
      popover.removeAttribute(SCROLL_HINT_ATTR);
    }
    queueDetectedConfigWrite(entries.map((entry) => entry.detected));

    if (hasRuntimeCustomGroupingConfig() && groupingConfig) {
      renderConfiguredPopover(entries, groupingConfig);
    } else {
      annotateSequentialEntries(entries);
    }
  }
}

function runPass(): void {
  if (!enabled) return;

  if (getActiveDocument().documentElement.hasAttribute(COLLAPSE_ACTIVE_ATTR)) {
    cleanupCollapseCoexistenceState();
    return;
  }

  annotateMyRoles();
  annotateGroupedAccountSwitcherPopovers();
}

function schedulePass(): void {
  if (passScheduled) return;
  passScheduled = true;

  const targetWindow = getActiveWindow();
  const raf = typeof targetWindow.requestAnimationFrame === 'function'
    ? targetWindow.requestAnimationFrame.bind(targetWindow)
    : (cb: () => void) => targetWindow.setTimeout(cb, 0);
  raf(() => {
    passScheduled = false;
    runPass();
  });
}

function requestPasses(): void {
  schedulePass();
  scheduleDeferredPass(() => schedulePass(), undefined, getActiveWindow());
}

function installAccountSwitcherGroupingListeners(root: Document): void {
  if (listenersInstalled) return;

  const Observer = root.defaultView?.MutationObserver ?? MutationObserver;
  documentObserver = new Observer((mutations) => {
    if (!enabled || !mutationIncludesAccountSwitcherNode(mutations)) return;
    requestPasses();
  });

  documentObserver.observe(root.body, {
    childList: true,
    subtree: true,
  });

  const queuePassIfRelevant = (target: Element | null): void => {
    if (!enabled || !target) return;

    if (isRoleMenuTrigger(target)) {
      requestPasses();
      return;
    }

    if (isMyRolesPage(root.location.pathname) && target.closest('div[data-widget="GridRowSegment"][data-row-type="data"]')) {
      requestPasses();
      return;
    }

    const popover = target.closest('div[data-widget="Popover"], [role="dialog"]') as HTMLElement | null;
    if (popover && isRoleSwitcherPopover(popover)) {
      requestPasses();
    }
  };

  const onClick = (event: Event) => {
    queuePassIfRelevant(event.target as Element | null);
  };

  const onMouseOver = (event: Event) => {
    const target = event.target as Element | null;
    if (!isRoleMenuTrigger(target)) return;
    requestPasses();
  };

  root.addEventListener('click', onClick, true);
  root.addEventListener('mouseover', onMouseOver, true);

  (installAccountSwitcherGroupingListeners as unknown as { cleanup?: () => void }).cleanup = () => {
    root.removeEventListener('click', onClick, true);
    root.removeEventListener('mouseover', onMouseOver, true);
  };

  listenersInstalled = true;
}

const uninstallAccountSwitcherGroupingListeners = (): void => {
  if (!listenersInstalled) return;

  runRegisteredCleanup(installAccountSwitcherGroupingListeners as unknown as { cleanup?: () => void });

  documentObserver?.disconnect();
  documentObserver = null;

  listenersInstalled = false;
};

function cleanupInjectedState(root: Document | null): void {
  if (!root) return;
  clearInjectedHeaders(root);
  clearGroupedNodes(root);
  root.querySelectorAll(`[${SCROLL_HINT_ATTR}]`).forEach((node) => node.removeAttribute(SCROLL_HINT_ATTR));
  root.getElementById(STYLE_ID)?.remove();
}

function cleanupCollapseCoexistenceState(): void {
  const root = getActiveDocument();
  clearInjectedHeaders(root);
  root.querySelectorAll(`[${SCROLL_HINT_ATTR}]`).forEach((node) => node.removeAttribute(SCROLL_HINT_ATTR));
  root.getElementById(STYLE_ID)?.remove();
}

function disableAccountSwitcherGroupingRuntime(): void {
  enabled = false;
  uninstallAccountSwitcherGroupingListeners();
  cleanupInjectedState(activeDocument);
  clearDetectedConfigWriteState();
  uninstallGroupingConfigStorageListener();
  placementMode = DEFAULT_SETTINGS.placementMode;
  savedGroupingConfig = null;
  usingDetectedGroupingConfigFallback = false;
  groupingConfigLoadToken += 1;
  groupingConfig = null;
  activeDocument = null;
}

function configureAccountSwitcherGroupingRuntime(context: FeatureContext): Document {
  activeDocument = context.uiAdapter?.hostDocument ?? document;
  placementMode = resolvePlacementMode(context.settings);
  refreshGroupingConfigFromSettings(context.settings);
  resetMyRolesAccountIdCache();
  return activeDocument;
}

const entry: FeatureEntry = {
  onEnable(context) {
    disableAccountSwitcherGroupingRuntime();
    enabled = true;
    const root = configureAccountSwitcherGroupingRuntime(context);
    ensureAccountSwitcherGroupingStyles(root);
    installGroupingConfigStorageListener();
    installAccountSwitcherGroupingListeners(root);
    requestPasses();
    context.scope?.add(disableAccountSwitcherGroupingRuntime);
  },
  onDisable() {
    disableAccountSwitcherGroupingRuntime();
  },
  onPageLoad(context) {
    const nextDocument = context.uiAdapter?.hostDocument ?? document;
    if (activeDocument !== nextDocument) {
      disableAccountSwitcherGroupingRuntime();
      enabled = true;
      const root = configureAccountSwitcherGroupingRuntime(context);
      installGroupingConfigStorageListener();
      installAccountSwitcherGroupingListeners(root);
    } else {
      configureAccountSwitcherGroupingRuntime(context);
    }
    ensureAccountSwitcherGroupingStyles(getActiveDocument());
    requestPasses();
  },
};

export default entry;

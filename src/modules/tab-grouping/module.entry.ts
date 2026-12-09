import { browser } from 'wxt/browser';
import type { FeatureEntry } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { containsBrowserPermissions } from '../../core/permissions/browser-permission-broker';
import { sha256Hex } from '../../core/security/hash';
import { getBrowserSessionStorage } from '../../core/storage/browser-session-storage';
import {
  TabGroupingRepairJournalStore,
  type TabGroupingRepairConfirmedCounts,
  type TabGroupingRepairPendingInput,
} from './repair-journal';
import {
  ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
  parseAccountSwitcherGroupingConfigJson,
} from '../account-switcher-grouping/config';
import {
  ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY,
  normalizeRoleAccountSwitcherAccountCatalog,
} from '../role-account-switcher/account-catalog';
import {
  TabGroupingOwnershipStore,
  type OwnedTabAssignment,
  type OwnedTabGroup,
  type TabGroupingGroupColor,
  type TabGroupingOwnershipState,
} from './ownership';
import { parseTabGroupingOwnershipState } from './ownership-state';
import { isTabGroupingGroupColor } from './storage-data';
import { TabGroupingSessionEpochStore } from './session-epoch';
import {
  isTabGroupingRepairRequest,
  type TabGroupingRepairPreview,
  type TabGroupingRepairRequest,
  type TabGroupingRepairResponse,
} from './repair-contract';

type Env = 'PROD' | 'RP' | `SB${number}` | `SB${number}_RP` | 'TSTDRV';

interface BrowserTab {
  groupId?: number;
  id?: number;
  index?: number;
  url?: string;
  windowId?: number;
}

interface RepairTab extends BrowserTab {
  groupId: number;
  id: number;
  index: number;
  windowId: number;
}

interface BrowserTabGroup {
  color?: string;
  id: number;
  title?: string;
  windowId: number;
}

const anyBrowser = (browser ?? {}) as any;
const localStorage = anyBrowser.storage?.local as {
  get(keys?: null | string | string[]): Promise<Record<string, unknown>>;
  remove(keys: string | string[]): Promise<void>;
  set(items: Record<string, unknown>): Promise<void>;
} | undefined;
const durableOwnershipEnabled = Boolean(localStorage);
const ownershipStore = new TabGroupingOwnershipStore(
  getBrowserSessionStorage(),
  localStorage,
);
const ownershipSession = getBrowserSessionStorage();
const sessionEpochStore = new TabGroupingSessionEpochStore(ownershipSession);
const repairJournal = new TabGroupingRepairJournalStore(localStorage ?? ownershipSession, ownershipSession, sessionEpochStore);
const UNNAMED_GROUP_TITLE = '__NSP_UNNAMED_NEW_GROUP__';

const LEADING_STOP_WORDS = new Set(['the', 'and', '&', 'de', 'du', 'le', 'la', 'les', 'des']);
const CORPORATE_SUFFIXES = new Set([
  'inc', 'inc.', 'incorporated', 'llc', 'ltd', 'ltd.', 'limited', 'sa', 'sas',
  'sarl', 'gmbh', 'bv', 'co', 'co.', 'corp', 'corp.', 'corporation', 'company',
  'group', 'groupe', 'services',
]);

const ENV_NOISE_REGEX = /\b(?:sandbox(?:\s*\d+)?|sb\d*|production|prod|release\s*preview|rp\d*|tstdrv|demo|qa|dm)\b/gi;

export function computeAccountTrigram(name: string | null | undefined): string {
  if (!name) return '';

  let cleaned = name
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[*_#@!?:;,"'\/\\|+=~`]/g, ' ');

  cleaned = cleaned.replace(ENV_NOISE_REGEX, ' ');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) return '';

  if (/^[A-Z0-9]{2,4}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }

  const rawWords = cleaned.split(/[\s-]+/).filter((w) => w.length > 0);
  if (rawWords.length > 0 && /^[A-Z0-9]{2,4}$/.test(rawWords[0]) && !/^\d+$/.test(rawWords[0])) {
    return rawWords[0].toUpperCase();
  }

  const contentWords = rawWords.filter((w) => !LEADING_STOP_WORDS.has(w.toLowerCase()));
  const words = contentWords.length > 0 ? contentWords : rawWords;

  if (words.length >= 3) {
    const letters = words.slice(0, 3).map((w) => w[0].toUpperCase()).join('');
    if (letters.length >= 2 && !/^\d+$/.test(letters)) return letters;
  }

  if (words.length === 2) {
    const secondIsSuffix = CORPORATE_SUFFIXES.has(words[1].toLowerCase());
    if (secondIsSuffix && words[0].length >= 3) {
      return words[0].slice(0, 3).toUpperCase();
    }
    const w1 = words[0].toUpperCase();
    const w2 = words[1].toUpperCase();
    if (w1.length >= 2 && w2.length >= 1) {
      return `${w1.slice(0, 2)}${w2[0]}`;
    }
    return `${w1.slice(0, 1)}${w2.slice(0, 2)}`;
  }

  const single = words[0].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (single.length >= 3) {
    return single.slice(0, 3);
  }
  if (single.length >= 2) {
    return single;
  }

  return '';
}

const NETSUITE_GROUP_TITLE_REGEX = /^[A-Z0-9]{2,12}\s*-\s*(?:PROD|RP|SB\d+(?:_RP)?|TSTDRV)$/i;

export function isNetSuiteGroupTitle(title: string | null | undefined): boolean {
  if (!title) return false;
  return NETSUITE_GROUP_TITLE_REGEX.test(title.trim());
}

export function parseNetSuiteGroupTitle(title: string): { prefix: string; env: Env } | undefined {
  const match = title.trim().match(/^([A-Z0-9]{2,12})\s*-\s*(PROD|RP|SB\d+(?:_RP)?|TSTDRV)$/i);
  if (!match) return undefined;
  const prefix = match[1].toUpperCase();
  const env = match[2].toUpperCase() as Env;
  return { prefix, env };
}

let enabled = false;
let detachNonNetSuiteTabsEnabled = false;
let useAccountInitialsEnabled = true;
let sortGroupsAlphabeticallyEnabled = true;
let listenersInstalled = false;
let listenerRegistrations: Array<{ remove: () => void }> = [];
let removeSettingsListener: (() => void) | undefined;
let operationQueue: Promise<unknown> = Promise.resolve();
let groupChangeRevision = 0;
const knownAccountTrigrams = new Map<string, string>();
const trigramToAccounts = new Map<string, Set<string>>();

function registerAccountTrigram(accountId: string, trigram: string): void {
  const cleanId = accountId.trim().toLowerCase().replace(/-/g, '_');
  const numericMatch = cleanId.match(/^(?:td|tstdrv)?(\d+)/);
  const baseAccount = numericMatch ? numericMatch[1] : cleanId.split('_')[0];
  if (!baseAccount || !trigram) return;

  const upperTrigram = trigram.toUpperCase().trim();
  if (upperTrigram.length < 2) return;

  knownAccountTrigrams.set(baseAccount, upperTrigram);
  knownAccountTrigrams.set(baseAccount.toLowerCase(), upperTrigram);

  const existing = trigramToAccounts.get(upperTrigram) ?? new Set();
  existing.add(baseAccount);
  trigramToAccounts.set(upperTrigram, existing);
}

export async function refreshAccountTrigrams(): Promise<void> {
  knownAccountTrigrams.clear();
  trigramToAccounts.clear();

  try {
    const storageArea = anyBrowser.storage?.local;
    if (!storageArea?.get) return;
    const stored = await storageArea.get([
      'featureSettings',
      ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
      ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY,
    ]);
    if (!stored || typeof stored !== 'object') return;

    const settings = (stored as Record<string, unknown>).featureSettings as Record<string, unknown> | undefined;
    const tabGroupingSettings = settings?.['tab-grouping'] as Record<string, unknown> | undefined;
    useAccountInitialsEnabled = tabGroupingSettings?.useAccountInitials !== false;
    sortGroupsAlphabeticallyEnabled = tabGroupingSettings?.sortGroupsAlphabetically !== false;

    const registerLabels = (entries: Record<string, string>, stripPrefix: boolean) => {
      for (const [key, label] of Object.entries(entries)) {
        const trigram = computeAccountTrigram(label);
        if (trigram) registerAccountTrigram(stripPrefix ? key.replace(/^account-/, '').replace(/^tstdrv-/, '') : key, trigram);
      }
    };

    const switcherSettings = settings?.['account-switcher-grouping'] as Record<string, unknown> | undefined;
    const configJson = switcherSettings?.configJson;
    const groupingConfig = parseAccountSwitcherGroupingConfigJson(configJson);
    if (groupingConfig) {
      registerLabels(groupingConfig.roots, true);
      registerLabels(groupingConfig.accountFamilyAliases, true);
      registerLabels(groupingConfig.accountAliases, false);
    }

    const rawDetected = (stored as Record<string, unknown>)[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY];
    const detected = parseAccountSwitcherGroupingConfigJson(rawDetected);
    if (detected) {
      registerLabels(detected.roots, true);
      registerLabels(detected.accountFamilyAliases, true);
    }

    const rawCatalog = (stored as Record<string, unknown>)[ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY];
    const catalog = normalizeRoleAccountSwitcherAccountCatalog(rawCatalog);
    for (const entry of catalog) {
      const trigram = computeAccountTrigram(entry.groupLabel) || computeAccountTrigram(entry.originalLabel);
      if (trigram) {
        registerAccountTrigram(entry.accountId, trigram);
        const accId = entry.groupKey.replace(/^account-/, '').replace(/^tstdrv-/, '');
        registerAccountTrigram(accId, trigram);
      }
    }
  } catch {
    // Best-effort storage read
  }
}

export function resolveTabGroupTitle(account: string, env: Env): string {
  if (useAccountInitialsEnabled) {
    const trigram = knownAccountTrigrams.get(account.toLowerCase()) || knownAccountTrigrams.get(account);
    if (trigram) {
      return `${trigram} - ${env}`;
    }
  }
  return `${account} - ${env}`;
}

async function syncOpenGroupTitlesWithTrigrams(): Promise<void> {
  if (!enabled || await repairRecoveryRequired()) return;
  const { preview } = await collectRepairSnapshot(detachNonNetSuiteTabsEnabled);
  if (preview.outdatedGroups) await repairCanonicalGroups(preview.digest, detachNonNetSuiteTabsEnabled);
}

function installSettingsListener(): void {
  removeSettingsListener?.();
  const event = anyBrowser.storage?.onChanged;
  if (!event?.addListener || !event.removeListener) return;
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area !== 'local') return;
    if (changes.featureSettings) {
      const settings = changes.featureSettings.newValue;
      const tabGroupingSettings = settings && typeof settings === 'object'
        ? (settings as Record<string, unknown>)['tab-grouping']
        : undefined;
      detachNonNetSuiteTabsEnabled = Boolean(
        tabGroupingSettings
        && typeof tabGroupingSettings === 'object'
        && (tabGroupingSettings as Record<string, unknown>).detachNonNetSuiteTabs === true,
      );
      if (
        tabGroupingSettings
        && typeof tabGroupingSettings === 'object'
        && typeof (tabGroupingSettings as Record<string, unknown>).useAccountInitials === 'boolean'
      ) {
        useAccountInitialsEnabled = (tabGroupingSettings as Record<string, unknown>).useAccountInitials as boolean;
      }
      if (
        tabGroupingSettings
        && typeof tabGroupingSettings === 'object'
        && typeof (tabGroupingSettings as Record<string, unknown>).sortGroupsAlphabetically === 'boolean'
      ) {
        sortGroupsAlphabeticallyEnabled = (tabGroupingSettings as Record<string, unknown>).sortGroupsAlphabetically as boolean;
      }
    }

    if (
      changes.featureSettings
      || changes[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]
      || changes[ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY]
    ) {
      queueEventOperation(async () => {
        await refreshAccountTrigrams();
        await syncOpenGroupTitlesWithTrigrams();
      });
    }
  };
  event.addListener(listener);
  removeSettingsListener = () => {
    event.removeListener(listener);
    removeSettingsListener = undefined;
  };
}

function enqueueOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = operationQueue.then(operation, operation);
  operationQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function queueEventOperation(operation: () => Promise<void>): void {
  void enqueueOperation(operation).catch(() => {
    // Browser events are best-effort. Lifecycle operations still propagate.
  });
}

const onTabUpdated = (tabId: number, changeInfo: any) => {
  if (typeof changeInfo.groupId === 'number' || typeof changeInfo.url === 'string') groupChangeRevision += 1;
  if (!enabled) return;
  const groupIdChanged = typeof changeInfo.groupId === 'number';
  const pageChanged = changeInfo.status === 'complete' || typeof changeInfo.url === 'string';
  if (groupIdChanged || pageChanged) {
    queueEventOperation(async () => {
      if (!enabled) return;
      if (
        groupIdChanged
        && await rememberManualOptOut(tabId, changeInfo.groupId)
      ) {
        return;
      }
      if (!pageChanged) return;
      const latest = await browser.tabs.get(tabId) as BrowserTab;
      if (!enabled) return;
      await groupTab({
        ...latest,
        url: latest.url ?? (typeof changeInfo.url === 'string' ? changeInfo.url : undefined),
      });
    });
  }
};

const onTabActivated = (activeInfo: { tabId: number }) => {
  if (!enabled) return;
  queueEventOperation(async () => {
    if (!enabled) return;
    const tab = await browser.tabs.get(activeInfo.tabId);
    if (enabled) await groupTab(tab as BrowserTab);
  });
};

const onTabRemoved = (tabId: number, removeInfo?: { windowId?: number }) => {
  groupChangeRevision += 1;
  queueEventOperation(async () => {
    const state = await ownershipStore.read();
    const nextState = withoutManualOptOut(
      withoutAssignment(state, tabId, removeInfo?.windowId),
      tabId,
      removeInfo?.windowId,
    );
    if (
      nextState.assignments.length === state.assignments.length
      && (nextState.manualOptOuts?.length ?? 0) === (state.manualOptOuts?.length ?? 0)
    ) return;
    await ownershipStore.write(nextState, { requirePersistence: true });
  });
};

const onGroupRemoved = (group: BrowserTabGroup) => {
  groupChangeRevision += 1;
  queueEventOperation(async () => {
    await rememberRemovedGroupOptOuts(group.id);
  });
};

const onTabLayoutChanged = () => {
  // Reordering/reparenting tabs need not update the group's title or color.
  groupChangeRevision += 1;
};

const onGroupUpdated = (group: BrowserTabGroup) => {
  // Invalidate in-flight target checks immediately, not when their queued
  // reconciliation finally runs. Native mutations are not atomic with reads.
  groupChangeRevision += 1;
  queueEventOperation(async () => {
    const state = await ownershipStore.read();
    const owned = state.groups.find((candidate) => candidate.groupId === group.id);
    if (!owned) return;
    if (
      group.windowId === owned.windowId
      && String(group.title ?? '') === (owned.expectedTitle === UNNAMED_GROUP_TITLE ? '' : owned.expectedTitle)
      && group.color === owned.expectedColor
    ) {
      return;
    }

    // Chromium can deliver an earlier onUpdated snapshot (for example the
    // unnamed grey state created by tabs.group()) after our own title/color
    // update and final ownership write have completed. Revalidate the native
    // group before treating the event as a user mutation; only the current
    // browser state is authoritative.
    if (await isOwnedGroupIntact(owned)) return;
    await relinquishGroup(group.id, state);
  });
};

function isGroupingCapabilityAvailable(): boolean {
  const tabsApi = anyBrowser.tabs;
  const tabGroupsApi = anyBrowser.tabGroups;
  const hasEventContract = (event: any): boolean => Boolean(
    event?.addListener && event.removeListener,
  );

  return Boolean(
    tabsApi?.get
    && tabsApi.query
    && tabsApi.group
    && tabsApi.ungroup
    && hasEventContract(tabsApi.onUpdated)
    && hasEventContract(tabsApi.onActivated)
    && hasEventContract(tabsApi.onRemoved)
    && tabGroupsApi?.get
    && tabGroupsApi.update
    && hasEventContract(tabGroupsApi.onRemoved)
    && hasEventContract(tabGroupsApi.onUpdated),
  );
}

async function hasPermissions(): Promise<boolean> {
  return containsBrowserPermissions(['tabGroups']);
}

// Native NetSuite popups have tabs too, but no visible tab strip. Creating a
// group there can leave a saved-group entry in Chromium's browser chrome.
// Missing/closed windows fail closed; never infer the type from the opener,
// URL, number of tabs or a cached window ID.
async function isNormalGroupingWindow(windowId: number): Promise<boolean> {
  try {
    const window = await anyBrowser.windows?.get(windowId);
    return window?.id === windowId && window.type === 'normal';
  } catch {
    return false;
  }
}

async function normalGroupingWindowIds(tabs: BrowserTab[]): Promise<Set<number>> {
  const ids = [...new Set(tabs.flatMap((tab) => tab.windowId == null ? [] : [tab.windowId]))];
  const normalIds = await Promise.all(ids.map(async (id) =>
    await isNormalGroupingWindow(id) ? id : undefined));
  return new Set(normalIds.filter((id): id is number => id !== undefined));
}

/** Revalidate batch targets after asynchronous discovery; never move a popup tab. */
async function groupNormalWindowTabs(
  tabs: BrowserTab[],
  groupId?: number,
  requireEnabled = true,
  beforeDispatch?: () => Promise<void>,
  onCreatedFingerprint?: (color: TabGroupingGroupColor) => void,
): Promise<number | undefined> {
  const revision = groupChangeRevision;
  const windowId = tabs[0]?.windowId;
  if (windowId == null || !tabs.length || !(await isNormalGroupingWindow(windowId))) return;
  const state = await ownershipStore.read();
  const target = groupId === undefined ? undefined : state.groups.find((group) => group.groupId === groupId);
  if (groupId !== undefined && (!target || target.windowId !== windowId || !(await isOwnedGroupIntact(target)))) return;
  const tabIds: number[] = [];
  const sources = new Map<number, OwnedTabGroup>();
  for (const tab of tabs) {
    if (tab.windowId !== windowId || state.manualOptOuts?.some(
      (entry) => entry.tabId === tab.id && entry.windowId === windowId,
    )) return;
    const fresh = await getFreshMatchingTab(tab, true);
    if (!fresh || fresh.id == null || fresh.groupId !== tab.groupId) return;
    if (typeof fresh.groupId === 'number' && fresh.groupId >= 0) {
      const source = state.groups.find((group) => group.groupId === fresh.groupId);
      if (!source || source.windowId !== windowId || !ownsTab(state, fresh) || !(await isOwnedGroupIntact(source))) return;
      sources.set(source.groupId, source);
    }
    tabIds.push(fresh.id);
  }
  if (!(await isNormalGroupingWindow(windowId)) || (requireEnabled && !enabled) || !(await hasPermissions())) return;
  if (target && !(await isOwnedGroupIntact(target))) return;
  for (const source of sources.values()) {
    if (!(await isOwnedGroupIntact(source))) return;
  }
  // Final tab reads catch user moves while checking the destination fingerprint.
  for (const tab of tabs) {
    const fresh = await getFreshMatchingTab(tab, true);
    if (!fresh || fresh.groupId !== tab.groupId) return;
  }
  if ((requireEnabled && !enabled) || revision !== groupChangeRevision) return;
  const createdEvents: BrowserTabGroup[] = [];
  const event = onCreatedFingerprint && anyBrowser.tabGroups?.onCreated;
  let overflow = false;
  const listener = (group: BrowserTabGroup) => {
    if (createdEvents.length >= 256) { overflow = true; return; }
    createdEvents.push({ ...group });
  };
  let listening = false;
  try {
    if (onCreatedFingerprint) {
      if (!event?.addListener || !event?.removeListener) return;
      try { event.addListener(listener); listening = true; } catch {
        try { event.removeListener(listener); } catch { /* best effort after partial registration */ }
        return;
      }
    }
    if (beforeDispatch) await beforeDispatch();
    const result = await anyBrowser.tabs.group({
      tabIds: tabIds.length === 1 ? tabIds[0] : tabIds,
      ...(groupId === undefined ? { createProperties: { windowId } } : { groupId }),
    });
    if (onCreatedFingerprint) {
      try {
        const members = (await browser.tabs.query({ windowId }) as BrowserTab[])
          .filter((tab) => tab.groupId === result).map((tab) => tab.id);
        const matching = createdEvents.filter((group) => group.id === result && group.windowId === windowId);
        const created = !overflow && matching.length === 1 ? matching[0] : undefined;
        if (created && (created.title ?? '') === '' && isTabGroupingGroupColor(created.color)
          && members.length === tabIds.length && tabIds.every((id) => members.includes(id))) {
          onCreatedFingerprint?.(created.color as TabGroupingGroupColor);
        }
      } catch { /* no creation fingerprint without verified membership */ }
    }
    return result;
  } finally {
    if (listening) event.removeListener(listener);
  }
}

function isNetsuiteUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && isNetSuiteHostname(parsed.hostname);
  } catch {
    return false;
  }
}

export function toTabGroupingEnvironment(
  hostname: string,
): { account?: string; env: Env } {
  const first = (hostname.split('.')[0] ?? '').toLowerCase();

  const testDrive = first.match(/^(?:td|tstdrv)(\d+)/i);
  if (testDrive) {
    return { account: testDrive[1], env: 'TSTDRV' };
  }

  const match = first.match(/^(\d+)(?:-sb(\d+))?(?:-rp)?$/i);
  if (match) {
    const account = match[1];
    const sandbox = match[2];
    const hasRp = /-rp$/i.test(first);

    if (sandbox) {
      return {
        account,
        env: hasRp ? (`SB${sandbox}_RP` as Env) : (`SB${sandbox}` as Env),
      };
    }

    return { account, env: hasRp ? 'RP' : 'PROD' };
  }

  return { env: 'PROD' };
}

function colorForEnv(env: Env): TabGroupingGroupColor {
  if (env === 'PROD') return 'green';
  if (env === 'RP') return 'cyan';
  if (env === 'TSTDRV') return 'grey';
  if (env.startsWith('SB') && env.endsWith('_RP')) return 'cyan';
  if (env.startsWith('SB')) return 'yellow';
  return 'grey';
}

function withoutGroup(
  state: TabGroupingOwnershipState,
  groupId: number,
): TabGroupingOwnershipState {
  return {
    assignments: state.assignments.filter((entry) => entry.groupId !== groupId),
    groups: state.groups.filter((entry) => entry.groupId !== groupId),
    ...(state.manualOptOuts?.length ? { manualOptOuts: state.manualOptOuts } : {}),
    ...(state.pendingCleanup === true ? { pendingCleanup: true as const } : {}),
    version: 1,
  };
}

function withoutAssignment(
  state: TabGroupingOwnershipState,
  tabId: number,
  windowId?: number,
): TabGroupingOwnershipState {
  const removed = state.assignments.find((entry) => {
    if (entry.tabId !== tabId) return false;
    if (windowId === undefined) return true;
    return state.groups.find((group) => group.groupId === entry.groupId)?.windowId
      === windowId;
  });
  const assignments = removed
    ? state.assignments.filter((entry) => entry !== removed)
    : state.assignments;
  const keepRemovedGroup = removed
    ? assignments.some((entry) => entry.groupId === removed.groupId)
    : true;
  return {
    assignments,
    groups: keepRemovedGroup
      ? state.groups
      : state.groups.filter((group) => group.groupId !== removed?.groupId),
    ...(state.manualOptOuts?.length ? { manualOptOuts: state.manualOptOuts } : {}),
    ...(state.pendingCleanup === true ? { pendingCleanup: true as const } : {}),
    version: 1,
  };
}

function withManualOptOut(
  state: TabGroupingOwnershipState,
  tabId: number,
  windowId: number,
): TabGroupingOwnershipState {
  return {
    ...state,
    manualOptOuts: [
      ...(state.manualOptOuts ?? []).filter(
        (entry) => entry.tabId !== tabId || entry.windowId !== windowId,
      ),
      { tabId, windowId },
    ],
  };
}

function withoutManualOptOut(
  state: TabGroupingOwnershipState,
  tabId: number,
  windowId?: number,
): TabGroupingOwnershipState {
  const manualOptOuts = (state.manualOptOuts ?? [])
    .filter((entry) =>
      entry.tabId !== tabId
      || (windowId !== undefined && entry.windowId !== windowId));
  const { manualOptOuts: _discarded, ...baseState } = state;
  return {
    ...baseState,
    ...(manualOptOuts.length ? { manualOptOuts } : {}),
  };
}

function withOnlyManualOptOuts(
  state: TabGroupingOwnershipState,
  manualOptOuts = state.manualOptOuts ?? [],
): TabGroupingOwnershipState {
  return {
    assignments: [],
    groups: [],
    ...(manualOptOuts.length ? { manualOptOuts } : {}),
    version: 1,
  };
}

async function rememberManualOptOut(
  tabId: number,
  nextGroupId: number,
): Promise<boolean> {
  const state = await ownershipStore.read();
  const assignment = state.assignments.find((entry) => entry.tabId === tabId);
  if (!assignment || assignment.groupId === nextGroupId) return false;
  const assignmentGroup = state.groups.find(
    (group) => group.groupId === assignment.groupId,
  );
  if (!assignmentGroup) return false;

  let latest: BrowserTab;
  try {
    latest = await browser.tabs.get(tabId) as BrowserTab;
  } catch {
    return false;
  }
  if (
    latest.id !== tabId
    || latest.windowId == null
    || latest.windowId !== assignmentGroup.windowId
    || latest.groupId !== nextGroupId
  ) {
    return false;
  }

  const nextState = withManualOptOut(
    withoutAssignment(state, tabId),
    tabId,
    latest.windowId,
  );
  await ownershipStore.write(nextState, { requirePersistence: true });
  return true;
}

function matchesOwnedGroup(actual: BrowserTabGroup, group: OwnedTabGroup): boolean {
  return actual.id === group.groupId
    && actual.windowId === group.windowId
    && String(actual.title ?? '') === (group.expectedTitle === UNNAMED_GROUP_TITLE ? '' : group.expectedTitle)
    && actual.color === group.expectedColor;
}

async function isOwnedGroupIntact(group: OwnedTabGroup): Promise<boolean> {
  try {
    return matchesOwnedGroup(await anyBrowser.tabGroups.get(group.groupId), group);
  } catch {
    return false;
  }
}

async function validateRestoredOwnership(): Promise<void> {
  const state = await ownershipStore.read();
  const validGroups: OwnedTabGroup[] = [];
  for (const group of state.groups) {
    if (await isOwnedGroupIntact(group)) validGroups.push(group);
  }
  const validGroupIds = new Set(validGroups.map((group) => group.groupId));
  const validAssignments: OwnedTabAssignment[] = [];
  for (const assignment of state.assignments) {
    const group = validGroups.find((candidate) => candidate.groupId === assignment.groupId);
    if (!group || !validGroupIds.has(assignment.groupId)) continue;
    try {
      const tab = await browser.tabs.get(assignment.tabId) as BrowserTab;
      if (tab.id !== assignment.tabId || tab.windowId !== group.windowId || tab.groupId !== group.groupId) continue;
      validAssignments.push(assignment);
    } catch {
      // Closed or reused tab ids invalidate only their exact assignment.
    }
  }
  const groupsWithAssignments = validGroups.filter((group) =>
    validAssignments.some((assignment) => assignment.groupId === group.groupId));
  await ownershipStore.write({
    assignments: validAssignments,
    groups: groupsWithAssignments,
    ...(state.manualOptOuts?.length ? { manualOptOuts: state.manualOptOuts } : {}),
    ...(state.pendingCleanup === true ? { pendingCleanup: true as const } : {}),
    version: 1,
  }, { requirePersistence: true });
}

async function rememberRemovedGroupOptOuts(groupId: number): Promise<void> {
  const state = await ownershipStore.read();
  const ownedGroup = state.groups.find((group) => group.groupId === groupId);
  if (!ownedGroup) return;

  let nextState = withoutGroup(state, groupId);
  if (state.pendingCleanup !== true) {
    const assignments = state.assignments.filter(
      (assignment) => assignment.groupId === groupId,
    );
    for (const assignment of assignments) {
      try {
        const tab = await browser.tabs.get(assignment.tabId) as BrowserTab;
        if (
          tab.id === assignment.tabId
          && tab.windowId === ownedGroup.windowId
        ) {
          nextState = withManualOptOut(
            nextState,
            assignment.tabId,
            ownedGroup.windowId,
          );
        }
      } catch {
        // Closed tabs must not leave a session opt-out tombstone behind.
      }
    }
  }

  await ownershipStore.write(nextState, { requirePersistence: true });
}

async function relinquishGroup(
  groupId: number,
  currentState?: TabGroupingOwnershipState,
): Promise<void> {
  const state = currentState ?? await ownershipStore.read();
  if (!state.groups.some((group) => group.groupId === groupId)) return;
  await ownershipStore.write(withoutGroup(state, groupId), { requirePersistence: true });
}

async function getFreshMatchingTab(
  expected: BrowserTab,
  requireVisibleUrl: boolean,
): Promise<BrowserTab | undefined> {
  if (expected.id == null || expected.windowId == null) return undefined;
  if (requireVisibleUrl && !expected.url) return undefined;
  try {
    const current = await browser.tabs.get(expected.id) as BrowserTab;
    if (current.id !== expected.id || current.windowId !== expected.windowId) return undefined;
    if (expected.url) {
      if (requireVisibleUrl && current.url !== expected.url) return undefined;
      if (!requireVisibleUrl && current.url && current.url !== expected.url) return undefined;
    }
    return current;
  } catch {
    return undefined;
  }
}

async function detachOwnedTab(
  tab: BrowserTab,
  state: TabGroupingOwnershipState,
  assignment: OwnedTabAssignment,
  requireVisibleUrl: boolean,
): Promise<{ detached: boolean; state: TabGroupingOwnershipState }> {
  if (tab.id == null || tab.groupId !== assignment.groupId) {
    const nextState = withoutAssignment(state, assignment.tabId);
    await ownershipStore.write(nextState, { requirePersistence: true });
    return { detached: false, state: nextState };
  }

  const ownedGroup = state.groups.find((group) => group.groupId === assignment.groupId);
  if (!ownedGroup) {
    const nextState = withoutAssignment(state, assignment.tabId);
    await ownershipStore.write(nextState, { requirePersistence: true });
    return { detached: false, state: nextState };
  }
  if (!(await isOwnedGroupIntact(ownedGroup))) {
    const nextState = withoutGroup(state, ownedGroup.groupId);
    await ownershipStore.write(nextState, { requirePersistence: true });
    return { detached: false, state: nextState };
  }

  const current = await getFreshMatchingTab(tab, requireVisibleUrl);
  if (!current) return { detached: false, state };
  if (current.groupId !== ownedGroup.groupId) {
    const nextState = withoutAssignment(state, assignment.tabId);
    await ownershipStore.write(nextState, { requirePersistence: true });
    return { detached: false, state: nextState };
  }

  await anyBrowser.tabs.ungroup(tab.id);
  const nextState = withoutAssignment(state, tab.id);
  await ownershipStore.write(nextState, { requirePersistence: true });
  return { detached: true, state: nextState };
}

async function findOwnedGroup(
  state: TabGroupingOwnershipState,
  windowId: number,
  bucketKey: string,
): Promise<{ group?: OwnedTabGroup; state: TabGroupingOwnershipState }> {
  let nextState = state;
  if (!enabled || !(await isNormalGroupingWindow(windowId))) return { state };
  const candidates = state.groups.filter(
    (group) => group.windowId === windowId && group.bucketKey === bucketKey,
  ).sort((left, right) => left.groupId - right.groupId);

  for (const candidate of candidates) {
    if (await isOwnedGroupIntact(candidate)) {
      if (nextState !== state) await ownershipStore.write(nextState, { requirePersistence: true });
      return { group: candidate, state: nextState };
    }
    nextState = withoutGroup(nextState, candidate.groupId);
  }

  if (nextState !== state) await ownershipStore.write(nextState, { requirePersistence: true });
  return { state: nextState };
}

function withAssignment(
  state: TabGroupingOwnershipState,
  tabId: number,
  groupId: number,
): TabGroupingOwnershipState {
  return {
    ...state,
    assignments: [
      ...state.assignments.filter((entry) => entry.tabId !== tabId),
      { groupId, tabId },
    ],
  };
}

function withPendingOwnedGroup(
  state: TabGroupingOwnershipState,
  group: OwnedTabGroup,
  tabId: number,
): TabGroupingOwnershipState {
  return {
    ...withAssignment({
      ...state,
      groups: [...state.groups, group],
    }, tabId, group.groupId),
    pendingCleanup: true,
  };
}

async function retainPendingOwnership(
  state: TabGroupingOwnershipState,
): Promise<void> {
  try {
    await ownershipStore.write(state, { requirePersistence: true });
  } catch {
    // A second best-effort write retains the ledger at least in this worker
    // and may also recover from a transient session-storage failure.
    await ownershipStore.write(state);
  }
}

async function rollbackCreatedGroupOrRetain(
  tabId: number,
  previousState: TabGroupingOwnershipState,
  pendingState: TabGroupingOwnershipState,
  alternatePendingState?: TabGroupingOwnershipState,
): Promise<void> {
  const assignment = pendingState.assignments.find((entry) => entry.tabId === tabId);
  let group = pendingState.groups.find((entry) => entry.groupId === assignment?.groupId);
  let retainedState = pendingState;
  const preserveDepartureOrUncertainty = async (tab: BrowserTab): Promise<void> => {
    if (group && tab.id === tabId
      && Number.isSafeInteger(tab.windowId) && Number(tab.windowId) >= 0
      && Number.isSafeInteger(tab.groupId) && Number(tab.groupId) >= -1) {
      // The native relationship changed before we dispatched compensation.
      // Dropping the nascent claim alone loses the user's choice: a queued
      // activation/completion would otherwise put this tab straight back.
      const next = parseTabGroupingOwnershipState(withManualOptOut(
        withoutAssignment(previousState, tabId), tabId, tab.windowId!,
      ));
      if (next.status === 'valid') {
        await restoreOwnershipState(next.state);
        return;
      }
    }
    // A missing/mismatched identity is not evidence of a manual departure.
    // Nor may an extra opt-out exceed the bound and make the legacy sanitizer
    // replace every unrelated claim with an empty state.
    await retainPendingOwnership(retainedState);
  };
  try {
    // Permission loss is not authority to inspect or compensate native groups.
    // Keep the known pending fingerprint until cleanup is allowed again.
    if (!(await hasPermissions())) {
      await retainPendingOwnership(retainedState);
      return;
    }
    // A failed API acknowledgement is not authority to ungroup whichever group
    // the user has moved this tab to while the request was pending.
    const tab = await browser.tabs.get(tabId) as BrowserTab;
    if (!group || tab.id !== tabId || tab.windowId !== group.windowId || tab.groupId !== group.groupId) {
      await preserveDepartureOrUncertainty(tab);
      return;
    }
    // A rejected update may already have applied its title/color. Probe both
    // exact known states; a failed read is uncertainty, never proof of absence.
    const actual = await anyBrowser.tabGroups.get(group.groupId) as BrowserTabGroup;
    if (!matchesOwnedGroup(actual, group)) {
      const alternate = alternatePendingState?.groups.find((entry) => entry.groupId === group!.groupId);
      if (!alternate || !matchesOwnedGroup(actual, alternate)) {
        await restoreOwnershipState(previousState);
        return;
      }
      group = alternate;
      retainedState = alternatePendingState!;
    }
    const revision = groupChangeRevision;
    if (!(await hasPermissions())) {
      await retainPendingOwnership(retainedState);
      return;
    }
    const latest = await browser.tabs.get(tabId) as BrowserTab;
    if (latest.id !== tabId || latest.windowId !== group.windowId || latest.groupId !== group.groupId) {
      await preserveDepartureOrUncertainty(latest);
      return;
    }
    const latestGroup = await anyBrowser.tabGroups.get(group.groupId) as BrowserTabGroup;
    if (!matchesOwnedGroup(latestGroup, group) || revision !== groupChangeRevision) {
      await retainPendingOwnership(retainedState);
      return;
    }
    if (!(await isNormalGroupingWindow(group.windowId)) || !(await hasPermissions())) {
      await retainPendingOwnership(retainedState);
      return;
    }
    const dispatchTab = await browser.tabs.get(tabId) as BrowserTab;
    if (dispatchTab.id !== tabId || dispatchTab.windowId !== group.windowId || dispatchTab.groupId !== group.groupId) {
      await preserveDepartureOrUncertainty(dispatchTab);
      return;
    }
    if (!(await hasPermissions())) {
      await retainPendingOwnership(retainedState);
      return;
    }
    if (revision !== groupChangeRevision) {
      await retainPendingOwnership(retainedState);
      return;
    }
    await anyBrowser.tabs.ungroup(tabId);
    const after = await browser.tabs.get(tabId) as BrowserTab;
    if (after.groupId === group.groupId) {
      await retainPendingOwnership(retainedState);
      return;
    }
  } catch {
    await retainPendingOwnership(retainedState);
    return;
  }

  try {
    await restoreOwnershipState(previousState);
  } catch {
    // Native compensation completed; keep the original error observable.
  }
}

/** A native ACK alone is not proof of the current tab/group relationship. */
async function isCreatedGroupCurrent(tab: BrowserTab, group: OwnedTabGroup): Promise<boolean> {
  // Our own group-created/updated events may arrive after an API resolves.
  // Re-read once after a revision rather than treating its old snapshot as a
  // personal edit. A continuously changing target is left pending, not retried.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const revision = groupChangeRevision;
    if (!enabled || !(await hasPermissions()) || !enabled) return false;
    if (!(await isNormalGroupingWindow(group.windowId)) || !enabled) return false;
    if (!(await isOwnedGroupIntact(group))) return false;
    const fresh = await getFreshMatchingTab(tab, true);
    if (!fresh || fresh.groupId !== group.groupId || !enabled) return false;
    if (!(await hasPermissions()) || !enabled) return false;
    if (revision === groupChangeRevision) return true;
  }
  return false;
}

async function createOwnedGroup(
  state: TabGroupingOwnershipState,
  tab: BrowserTab & { id: number },
  windowId: number,
  bucketKey: string,
  title: string,
  color: TabGroupingGroupColor,
): Promise<void> {
  if (!enabled) return;
  let initialColor: TabGroupingGroupColor | undefined;
  const groupId = await groupNormalWindowTabs([tab], undefined, true, undefined, (color) => { initialColor = color; });
  if (groupId === undefined || initialColor === undefined) return;
  const tabId = tab.id;
  const fallbackGroup: OwnedTabGroup = {
    bucketKey,
    // Persist the verified creation event fingerprint so a failed get/update
    // plus failed rollback can
    // still be cleaned safely after the permission becomes available again.
    expectedColor: initialColor,
    expectedTitle: UNNAMED_GROUP_TITLE,
    groupId,
    windowId,
  };
  const fallbackPendingState = withPendingOwnedGroup(state, fallbackGroup, tabId);
  try {
    await ownershipStore.write(fallbackPendingState, { requirePersistence: true });
  } catch (error) {
    await rollbackCreatedGroupOrRetain(tabId, state, fallbackPendingState);
    throw error;
  }

  if (!enabled || !(await hasPermissions()) || !enabled) {
    await rollbackCreatedGroupOrRetain(tabId, state, fallbackPendingState);
    return;
  }
  let actual: BrowserTabGroup;
  try {
    actual = await anyBrowser.tabGroups.get(groupId) as BrowserTabGroup;
  } catch (error) {
    await rollbackCreatedGroupOrRetain(tabId, state, fallbackPendingState);
    throw error;
  }

  if (!matchesOwnedGroup(actual, fallbackGroup)) {
    // Only the unnamed grey fingerprint was created by this operation. A user
    // title/color (even our intended title) is neither ownership nor rollback
    // authority. Do not capture or overwrite it.
    await restoreOwnershipState(state);
    return;
  }

  const group: OwnedTabGroup = {
    bucketKey,
    expectedColor: color,
    expectedTitle: title,
    groupId,
    windowId,
  };
  const desiredPendingState = withPendingOwnedGroup(state, group, tabId);
  try {
    // Persist the post-update fingerprint before mutating the native group. A
    // later final-write failure therefore still leaves a matchable tombstone.
    await ownershipStore.write(desiredPendingState, { requirePersistence: true });
  } catch (error) {
    await rollbackCreatedGroupOrRetain(tabId, state, fallbackPendingState);
    throw error;
  }

  if (!(await isCreatedGroupCurrent(tab, fallbackGroup)) || !enabled) {
    // No update was dispatched: only the original fingerprint can be ours.
    await rollbackCreatedGroupOrRetain(tabId, state, fallbackPendingState);
    return;
  }
  try {
    await anyBrowser.tabGroups.update(groupId, { color, title });
  } catch (error) {
    await rollbackCreatedGroupOrRetain(tabId, state, desiredPendingState, fallbackPendingState);
    throw error;
  }

  if (!(await isCreatedGroupCurrent(tab, group)) || !enabled) {
    // Resolved but unapplied updates and post-ACK personal changes must never
    // become final claims. Compensation probes only our two known fingerprints.
    await rollbackCreatedGroupOrRetain(tabId, state, desiredPendingState, fallbackPendingState);
    return;
  }
  const finalState = withAssignment({
    ...state,
    groups: [...state.groups, group],
  }, tabId, groupId);
  try {
    await ownershipStore.write(finalState, { requirePersistence: true });
  } catch (error) {
    await rollbackCreatedGroupOrRetain(tabId, state, desiredPendingState);
    throw error;
  }
}

async function restoreOwnershipState(
  state: TabGroupingOwnershipState,
): Promise<void> {
  if (
    state.groups.length === 0
    && state.assignments.length === 0
    && !state.manualOptOuts?.length
    && state.pendingCleanup !== true
  ) {
    await ownershipStore.clear();
    return;
  }
  await ownershipStore.write(state, { requirePersistence: true });
}

async function groupTab(candidate: BrowserTab): Promise<void> {
  if (!enabled || candidate.id == null || candidate.windowId == null) return;
  if (await repairRecoveryRequired()) return;
  if (!isGroupingCapabilityAvailable() || !(await hasPermissions()) || !enabled) return;
  if (!(await isNormalGroupingWindow(candidate.windowId))) return;
  const tab = await getFreshMatchingTab(candidate, true);
  if (!enabled || !tab || tab.id == null || tab.windowId == null) return;

  let state = await ownershipStore.read();
  if (state.manualOptOuts?.some(
    (entry) => entry.tabId === tab.id && entry.windowId === tab.windowId,
  )) return;
  let existingAssignment = state.assignments.find((entry) => entry.tabId === tab.id);
  const tabUrl = tab.url;
  if (!tabUrl) return;
  if (!isNetsuiteUrl(tabUrl)) {
    if (existingAssignment && detachNonNetSuiteTabsEnabled) {
      await detachOwnedTab(tab, state, existingAssignment, false);
    }
    return;
  }

  const hostname = new URL(tabUrl).hostname;
  const { account, env } = toTabGroupingEnvironment(hostname);
  if (!account) return;
  const title = account ? resolveTabGroupTitle(account, env) : env;
  const color = colorForEnv(env);
  const bucketKey = `${account ?? 'unknown'}:${env}`;

  if (typeof tab.groupId === 'number' && tab.groupId >= 0) {
    const ownedGroup = state.groups.find((group) => group.groupId === tab.groupId);
    if (!ownedGroup || !existingAssignment || existingAssignment.groupId !== tab.groupId) {
      if (existingAssignment) await rememberManualOptOut(tab.id, tab.groupId);
      return;
    }
    if (!(await isOwnedGroupIntact(ownedGroup))) {
      await relinquishGroup(ownedGroup.groupId, state);
      return;
    }
    if (ownedGroup.windowId === tab.windowId && ownedGroup.bucketKey === bucketKey) return;
    const detached = await detachOwnedTab(tab, state, existingAssignment, true);
    if (!detached.detached) return;
    state = detached.state;
    existingAssignment = undefined;
  }

  if (existingAssignment) {
    state = withoutAssignment(state, tab.id);
    await ownershipStore.write(state, { requirePersistence: true });
  }

  const owned = await findOwnedGroup(state, tab.windowId, bucketKey);
  state = owned.state;
  if (!enabled) return;

  const current = await getFreshMatchingTab(tab, true);
  if (
    !current
    || current.id == null
    || current.windowId == null
    || (typeof current.groupId === 'number' && current.groupId >= 0)
  ) return;

  if (owned.group) {
    if (await groupNormalWindowTabs([current], owned.group.groupId) === undefined) return;
    await ownershipStore.write(withAssignment(state, current.id, owned.group.groupId));
    return;
  }

  await createOwnedGroup(
    state,
    { ...current, id: current.id },
    current.windowId,
    bucketKey,
    title,
    color,
  );
}
async function regroupAllOpenTabs(): Promise<void> {
  if (!enabled || !isGroupingCapabilityAvailable() || !(await hasPermissions())) return;
  const tabs = await browser.tabs.query({});
  const openTabs = new Set(
    (tabs as BrowserTab[])
      .filter(
        (tab): tab is BrowserTab & { id: number; windowId: number } =>
          tab.id != null && tab.windowId != null,
      )
      .map((tab) => `${tab.windowId}:${tab.id}`),
  );
  const state = await ownershipStore.read();
  const liveManualOptOuts = (state.manualOptOuts ?? [])
    .filter((entry) => openTabs.has(`${entry.windowId}:${entry.tabId}`));
  if (liveManualOptOuts.length !== (state.manualOptOuts?.length ?? 0)) {
    const withoutExpiredOptOuts = withOnlyManualOptOuts(state, liveManualOptOuts);
    await ownershipStore.write({
      ...withoutExpiredOptOuts,
      assignments: state.assignments,
      groups: state.groups,
      ...(state.pendingCleanup === true ? { pendingCleanup: true as const } : {}),
    }, { requirePersistence: true });
  }

  // Consolidation uses the same exact-ownership repair path as the explicit
  // command. Personal groups and manually added tabs never become candidates.
  const { preview } = await collectRepairSnapshot(detachNonNetSuiteTabsEnabled);
  if (preview.duplicateGroups || preview.fragmentedGroups || preview.outdatedGroups) {
    await repairCanonicalGroups(preview.digest, detachNonNetSuiteTabsEnabled);
  }

  for (const tab of tabs) {
    if (!enabled) return;
    if (tab.id == null) continue;
    let latest: BrowserTab;
    try {
      latest = await browser.tabs.get(tab.id) as BrowserTab;
    } catch {
      // The tab may have closed after the query snapshot.
      continue;
    }
    if (enabled) await groupTab(latest);
  }
}

async function cleanupOwnedAssignments(
  options: { nativePermissionRevoked?: boolean } = {},
): Promise<void> {
  if (await repairRecoveryRequired()) return;
  const state = await ownershipStore.read();
  if (state.groups.length === 0 && state.assignments.length === 0) {
    if (state.manualOptOuts?.length) {
      await ownershipStore.write(withOnlyManualOptOuts(state), {
        requirePersistence: true,
      });
    } else {
      await ownershipStore.clear();
    }
    return;
  }

  // Persist the cleanup intent before touching any browser-owned state. If the
  // permission disappears before or during cleanup, the exact ownership
  // claims remain available for a later grant instead of becoming orphans.
  const pendingState: TabGroupingOwnershipState = {
    ...state,
    pendingCleanup: true,
  };
  await ownershipStore.write(pendingState, { requirePersistence: true });

  // The native onRemoved signal is authoritative even when
  // permissions.contains() is momentarily stale. Never touch protected APIs
  // or clear the ownership ledger during that revocation window: Chrome can
  // otherwise accept an ungroup call without applying it, leaving an orphaned
  // group after the ledger has been removed.
  if (
    options.nativePermissionRevoked
    || !isGroupingCapabilityAvailable()
    || !(await hasPermissions())
  ) {
    return;
  }

  try {
    const tabs = await browser.tabs.query({});
    const tabsById = new Map(
      (tabs as BrowserTab[])
        .filter((tab): tab is BrowserTab & { id: number } => tab.id != null)
        .map((tab) => [tab.id, tab]),
    );

    if (!isGroupingCapabilityAvailable() || !(await hasPermissions())) return;

    for (const assignment of state.assignments) {
      if (tabsById.get(assignment.tabId)?.groupId !== assignment.groupId) continue;
      const owned = state.groups.find((group) => group.groupId === assignment.groupId);
      if (!owned || !(await isOwnedGroupIntact(owned))) continue;
      if (!isGroupingCapabilityAvailable() || !(await hasPermissions())) return;

      const current = await browser.tabs.get(assignment.tabId) as BrowserTab;
      if (!isGroupingCapabilityAvailable() || !(await hasPermissions())) return;
      if (current.groupId !== assignment.groupId) continue;
      if (!(await isOwnedGroupIntact(owned))) continue;
      if (!isGroupingCapabilityAvailable() || !(await hasPermissions())) return;

      const latest = await browser.tabs.get(assignment.tabId) as BrowserTab;
      if (!isGroupingCapabilityAvailable() || !(await hasPermissions())) return;
      if (latest.groupId !== assignment.groupId) continue;
      await anyBrowser.tabs.ungroup(assignment.tabId);

      // Chrome can resolve tabs.ungroup() while an optional-permission
      // revocation is still propagating without applying the mutation. The
      // permission probe may remain stale during the same window, so the
      // native postcondition is the only authoritative success signal. Keep
      // the complete pending ledger when the tab is still attached; a later
      // grant can then retry cleanup without adopting groups by title.
      try {
        const afterUngroup = await browser.tabs.get(assignment.tabId) as BrowserTab;
        if (afterUngroup.groupId === assignment.groupId) return;
      } catch {
        // A closed tab no longer needs cleanup. Continue with the remaining
        // exact assignments before releasing the ownership ledger.
      }
    }
  } catch (error) {
    if (!isGroupingCapabilityAvailable() || !(await hasPermissions())) {
      return;
    }
    throw error;
  }

  // A permission revocation can race with a successful protected call. Never
  // clear the claims until both the native contract and grant are revalidated.
  if (!isGroupingCapabilityAvailable() || !(await hasPermissions())) return;

  if (state.manualOptOuts?.length) {
    await ownershipStore.write(withOnlyManualOptOuts(state), {
      requirePersistence: true,
    });
  } else {
    await ownershipStore.clear();
  }
}


function bucketForTab(tab: BrowserTab): { bucketKey: string; color: TabGroupingGroupColor; title: string } | undefined {
  if (!tab.url || !isNetsuiteUrl(tab.url)) return undefined;
  const { account, env } = toTabGroupingEnvironment(new URL(tab.url).hostname);
  if (!account) return undefined;
  const title = resolveTabGroupTitle(account, env);
  return { bucketKey: `${account}:${env}`, color: colorForEnv(env), title };
}

function isGroupFragmented(allTabs: RepairTab[], groupId: number, windowId: number): boolean {
  const orderedTabs = allTabs
    .filter((tab) => tab.windowId === windowId)
    .sort((left, right) => left.index - right.index);
  let segments = 0;
  let insideGroup = false;
  for (const tab of orderedTabs) {
    if (tab.groupId === groupId) {
      if (!insideGroup) segments += 1;
      insideGroup = true;
    } else {
      insideGroup = false;
    }
  }
  return segments > 1;
}

function ownsTab(state: TabGroupingOwnershipState, tab: BrowserTab): boolean {
  return Boolean(state.assignments.some((entry) => entry.tabId === tab.id && entry.groupId === tab.groupId)
    && !state.manualOptOuts?.some((entry) => entry.tabId === tab.id && entry.windowId === tab.windowId));
}

function isWindowGroupsUnsorted(
  tabsInWindow: BrowserTab[],
  groupsInWindow: BrowserTabGroup[],
): boolean {
  const nsGroups = groupsInWindow.filter((g) => isNetSuiteGroupTitle(String(g.title ?? '').trim()));
  if (nsGroups.length <= 1) return false;
  const groupMinIndex = new Map<number, number>();
  for (const tab of tabsInWindow) {
    if (typeof tab.groupId === 'number' && tab.groupId >= 0 && typeof tab.index === 'number') {
      const currentMin = groupMinIndex.get(tab.groupId);
      if (currentMin === undefined || tab.index < currentMin) {
        groupMinIndex.set(tab.groupId, tab.index);
      }
    }
  }
  const orderedGroups = nsGroups
    .filter((g) => groupMinIndex.has(g.id))
    .sort((a, b) => (groupMinIndex.get(a.id) ?? 0) - (groupMinIndex.get(b.id) ?? 0));

  for (let i = 0; i < orderedGroups.length - 1; i += 1) {
    const currentTitle = String(orderedGroups[i].title ?? '');
    const nextTitle = String(orderedGroups[i + 1].title ?? '');
    if (currentTitle.localeCompare(nextTitle, undefined, { numeric: true, sensitivity: 'base' }) > 0) {
      return true;
    }
  }
  return false;
}

export async function sortWindowTabGroups(windowId: number): Promise<void> {
  if (!isGroupingCapabilityAvailable() || !(await hasPermissions())) return;
  if (!(await isNormalGroupingWindow(windowId))) return;

  const [rawTabs, rawGroups] = await Promise.all([
    browser.tabs.query({ windowId }) as Promise<BrowserTab[]>,
    anyBrowser.tabGroups?.query ? (anyBrowser.tabGroups.query({ windowId }) as Promise<BrowserTabGroup[]>) : Promise.resolve([]),
  ]);

  const tabs = (rawTabs ?? []).filter((t): t is BrowserTab & { id: number; index: number } => t.id != null && t.index != null);
  if (!tabs.length || !rawGroups || !rawGroups.length) return;

  const groupsInWindow = rawGroups.filter((g) =>
    g.windowId === windowId && tabs.some((t) => t.groupId === g.id) && isNetSuiteGroupTitle(String(g.title ?? '').trim()),
  );
  if (groupsInWindow.length <= 1) return;
  if (!isWindowGroupsUnsorted(tabs, groupsInWindow)) return;

  const sortedGroups = [...groupsInWindow].sort((a, b) =>
    String(a.title ?? '').localeCompare(String(b.title ?? ''), undefined, { numeric: true, sensitivity: 'base' }),
  );

  const groupTabsList = tabs.filter((t) => typeof t.groupId === 'number' && t.groupId >= 0);
  if (!groupTabsList.length) return;
  const maxGroupTabIndex = Math.max(...groupTabsList.map((t) => t.index));
  const trailingUngroupedTabs = tabs.filter(
    (t) => t.index > maxGroupTabIndex && (!t.groupId || t.groupId < 0),
  );

  for (const group of sortedGroups) {
    const groupTabs = tabs
      .filter((t) => t.groupId === group.id)
      .sort((a, b) => a.index - b.index);
    if (!groupTabs.length) continue;

    if (typeof anyBrowser.tabGroups?.move === 'function') {
      try {
        await anyBrowser.tabGroups.move(group.id, { index: -1 });
        continue;
      } catch {
        // Fall back to tabs.move
      }
    }

    if (typeof anyBrowser.tabs?.move === 'function') {
      const tabIds = groupTabs.map((t) => t.id);
      try {
        await anyBrowser.tabs.move(tabIds, { index: -1 });
      } catch {
        // Best-effort
      }
    }
  }

  if (trailingUngroupedTabs.length > 0 && typeof anyBrowser.tabs?.move === 'function') {
    try {
      await anyBrowser.tabs.move(trailingUngroupedTabs.map((t) => t.id), { index: -1 });
    } catch {
      // Best-effort
    }
  }
}

export async function collectRepairSnapshot(
  detachNonNetSuiteTabs = false,
  reconcileUnowned = false,
): Promise<{
  groups: BrowserTabGroup[];
  preview: TabGroupingRepairPreview;
  tabs: RepairTab[];
}> {
  if (!isGroupingCapabilityAvailable() || !anyBrowser.tabGroups?.query || !(await hasPermissions())) {
    throw new Error('Tab Groups permission is unavailable.');
  }
  await refreshAccountTrigrams();
  const state = await ownershipStore.read();
  const [allGroups, rawTabs] = await Promise.all([
    anyBrowser.tabGroups.query({}) as Promise<BrowserTabGroup[]>,
    browser.tabs.query({}) as Promise<RepairTab[]>,
  ]);
  if (allGroups.length > 1_000 || rawTabs.length > 10_000) throw new Error('Tab repair scan limit reached.');
  const allTabs = rawTabs.map((tab) => ({ ...tab }));
  const normalWindowIds = await normalGroupingWindowIds(allTabs);
  let effectiveState = state;
  const claims = new Map(effectiveState.groups.map((group) => [group.groupId, group]));

  if (reconcileUnowned) {
    for (const group of allGroups) {
      if (!normalWindowIds.has(group.windowId) || claims.has(group.id)) continue;
      const gTitle = String(group.title ?? '').trim();
      const groupTabs = allTabs.filter((t) => t.groupId === group.id && t.windowId === group.windowId);

      let inferredBucketKey: string | undefined;
      for (const t of groupTabs) {
        const b = bucketForTab(t);
        if (b) {
          inferredBucketKey = b.bucketKey;
          break;
        }
      }

      if (!inferredBucketKey && isNetSuiteGroupTitle(gTitle)) {
        const parsed = parseNetSuiteGroupTitle(gTitle);
        if (parsed) {
          const trigramAccounts = trigramToAccounts.get(parsed.prefix);
          const acc = trigramAccounts ? [...trigramAccounts][0] : (/^\d+$/.test(parsed.prefix) ? parsed.prefix : undefined);
          if (acc) inferredBucketKey = `${acc}:${parsed.env}`;
        }
      }

      if (!inferredBucketKey && gTitle) {
        for (const claim of claims.values()) {
          if (claim.expectedTitle && claim.expectedTitle.toLowerCase() === gTitle.toLowerCase()) {
            inferredBucketKey = claim.bucketKey;
            break;
          }
        }
      }

      if (inferredBucketKey) {
        const [acc, env] = inferredBucketKey.split(':') as [string, Env];
        const canTitle = resolveTabGroupTitle(acc, env);
        const fbTitle = `${acc} - ${env}`;
        const isNetSuiteGroup = gTitle === canTitle || gTitle === fbTitle || isNetSuiteGroupTitle(gTitle);
        if (isNetSuiteGroup) {
          const adoptedClaim: OwnedTabGroup = {
            bucketKey: inferredBucketKey,
            expectedColor: (group.color as TabGroupingGroupColor) || colorForEnv(env),
            expectedTitle: group.title || canTitle,
            groupId: group.id,
            windowId: group.windowId,
          };
          claims.set(group.id, adoptedClaim);
          effectiveState = {
            ...effectiveState,
            groups: [...effectiveState.groups.filter((g) => g.groupId !== group.id), adoptedClaim],
          };
          for (const t of groupTabs) {
            if (t.id != null) {
              if (!effectiveState.assignments.some((a) => a.tabId === t.id)) {
                effectiveState = withAssignment(effectiveState, t.id, group.id);
              }
            }
          }
        }
      }
    }
  }

  const groups = allGroups.filter((group) => {
    const claim = claims.get(group.id);
    return normalWindowIds.has(group.windowId) && claim && matchesOwnedGroup(group, claim)
      && allTabs.some((tab) => tab.windowId === group.windowId && tab.groupId === group.id && ownsTab(effectiveState, tab));
  }).map((group) => ({ ...group }));
  const tabs = allTabs.filter((tab) => groups.some(
    (group) => group.id === tab.groupId && group.windowId === tab.windowId,
  ));
  const bucketCounts = new Map<string, number>();
  for (const group of groups) {
    const key = `${group.windowId}:${claims.get(group.id)!.bucketKey}`;
    bucketCounts.set(key, (bucketCounts.get(key) ?? 0) + 1);
  }
  const groupPreviews = groups.map((group) => {
    const bucketKey = claims.get(group.id)!.bucketKey;
    const groupTabs = tabs.filter((tab) => tab.groupId === group.id);
    const classifiable = groupTabs.map((tab) => ({ tab, target: bucketForTab(tab), owned: ownsTab(effectiveState, tab) }));
    const [account, env] = bucketKey.split(':') as [string, Env];
    const outdated = group.title !== resolveTabGroupTitle(account, env) || group.color !== colorForEnv(env);
    return {
      bucketKey,
      duplicate: (bucketCounts.get(`${group.windowId}:${bucketKey}`) ?? 0) > 1,
      fragmented: classifiable.every((entry) => entry.owned && Boolean(entry.tab.url))
        && isGroupFragmented(allTabs, group.id, group.windowId),
      groupId: group.id,
      ignoredTabs: classifiable.filter((entry) => !entry.owned || (!entry.target
        && !(detachNonNetSuiteTabs && Boolean(entry.tab.url) && !isNetsuiteUrl(entry.tab.url)))).length,
      movableTabs: classifiable.filter((entry) => entry.owned && entry.target && entry.target.bucketKey !== bucketKey).length,
      outdated,
      tabCount: groupTabs.length,
      title: String(group.title ?? ''),
      windowId: group.windowId,
    };
  }).sort((left, right) => left.windowId - right.windowId || left.groupId - right.groupId);

  let unsortedWindowsCount = 0;
  if (sortGroupsAlphabeticallyEnabled) {
    for (const winId of normalWindowIds) {
      const winGroups = groups.filter((g) => g.windowId === winId);
      const winTabs = allTabs.filter((t) => t.windowId === winId);
      if (isWindowGroupsUnsorted(winTabs, winGroups)) {
        unsortedWindowsCount += 1;
      }
    }
  }

  const digestPayload = {
    detachNonNetSuiteTabs,
    ownership: effectiveState,
    groups: groupPreviews,
    nativeGroups: groups.map((group) => ({
      color: group.color ?? null, id: group.id, title: group.title ?? null, windowId: group.windowId,
    })).sort((left, right) => left.windowId - right.windowId || left.id - right.id),
    tabs: tabs.map((tab) => ({
      bucketKey: bucketForTab(tab)?.bucketKey ?? null, groupId: tab.groupId,
      id: tab.id, index: tab.index, url: tab.url ?? null, windowId: tab.windowId,
    })).sort((left, right) => left.id - right.id),
    ...(unsortedWindowsCount > 0 ? { unsortedGroups: unsortedWindowsCount } : {}),
  };
  const preview: TabGroupingRepairPreview = {
    candidateGroups: groups.length,
    digest: sha256Hex(JSON.stringify(digestPayload)),
    duplicateGroups: groupPreviews.filter((group) => group.duplicate).length,
    fragmentedGroups: groupPreviews.filter((group) => group.fragmented).length,
    outdatedGroups: groupPreviews.filter((group) => group.outdated).length,
    ...(unsortedWindowsCount > 0 ? { unsortedGroups: unsortedWindowsCount } : {}),
    detachableNonNetSuiteTabs: detachNonNetSuiteTabs
      ? tabs.filter((tab) => ownsTab(effectiveState, tab) && Boolean(tab.url) && !isNetsuiteUrl(tab.url)).length : 0,
    groups: groupPreviews,
    ignoredTabs: groupPreviews.reduce((sum, group) => sum + group.ignoredTabs, 0),
    // A masked URL is unknown, not proof that an external tab may be detached.
    nonNetSuiteTabs: tabs.filter((tab) => Boolean(tab.url) && !isNetsuiteUrl(tab.url)).length,
    movableTabs: groupPreviews.reduce((sum, group) => sum + group.movableTabs, 0),
    scannedTabs: tabs.length,
  };
  return { groups, preview, tabs };
}

// Retain the existing wire-level English diagnostic until repair errors have
// typed codes localized by the calling UI. Reuse it for mid-operation staleness.
const REPAIR_LAYOUT_CHANGED_ERROR = 'The tab layout changed after the scan. Scan again before repairing.';

class TabGroupingRepairFailure extends Error {
  constructor(
    message: string,
    readonly outcome: 'partial' | 'uncertain' | 'refused',
    readonly confirmed: TabGroupingRepairConfirmedCounts,
    readonly recoveryBlocked: boolean,
  ) { super(message); }
}

const emptyRepairCounts = (): TabGroupingRepairConfirmedCounts => ({
  repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0,
});

async function repairRecoveryRequired(): Promise<boolean> {
  // Memory-only legacy operation cannot recover a repair across worker restarts.
  if (!localStorage && !getBrowserSessionStorage()) return false;
  const receipt = await repairJournal.read();
  return receipt.status !== 'absent' || repairJournal.blocked;
}

/** Explicit scan reconciles evidence only; it never repeats a native operation. */
async function recoverRepairJournal(): Promise<boolean> {
  const receipt = await repairJournal.read();
  if (receipt.status === 'absent') return repairJournal.blocked;
  if (receipt.status !== 'valid') return true;
  const journal = receipt.journal;
  try {
    if (journal.sessionEpoch !== await repairJournal.getSessionEpoch()) return true;
    if (!(await hasPermissions())) return true;
    const pending = journal.pending;
    // Native acknowledgement can resolve without applying its mutation. Retain
    // either exact before/after claim that fresh browser state actually proves;
    // never promote an expected post-state solely because the API resolved.
    const candidates = pending?.phase === 'acknowledged'
      ? [pending.afterOwnership, pending.beforeOwnership] : [journal.ownership];
    const candidate = candidates[0];
    const latest = await ownershipStore.read();
    // Successful full API reads distinguish a closed target from an unavailable
    // one. Never turn rejected per-id reads into an empty successful recovery.
    const revision = groupChangeRevision;
    const [nativeGroups, nativeTabs] = await Promise.all([
      anyBrowser.tabGroups.query({}) as Promise<BrowserTabGroup[]>,
      browser.tabs.query({}) as Promise<BrowserTab[]>,
    ]);
    if (!Array.isArray(nativeGroups) || !Array.isArray(nativeTabs)
      || nativeGroups.length > 1_000 || nativeTabs.length > 10_000) return true;
    const groupsById = new Map(nativeGroups.map((group) => [group.id, { ...group }]));
    const tabsById = new Map(nativeTabs.map((tab) => [tab.id, { ...tab }]));
    let recovered: TabGroupingOwnershipState = { ...candidate, groups: [], assignments: [] };
    const uncertainTabs = new Set(pending?.phase === 'prepared' ? pending.tabIds : []);
    const relinquishedGroup = pending?.phase === 'prepared' && pending.kind === 'rename'
      ? pending.target?.groupId : undefined;
    for (const group of candidates.flatMap((entry) => entry.groups)) {
      const actual = groupsById.get(group.groupId);
      if (group.groupId === relinquishedGroup || !actual || !matchesOwnedGroup(actual, group)
        || recovered.groups.some((entry) => entry.groupId === group.groupId)) continue;
      recovered.groups.push(group);
    }
    for (const assignment of candidates.flatMap((entry) => entry.assignments)) {
      const group = recovered.groups.find((entry) => entry.groupId === assignment.groupId);
      if (!group || uncertainTabs.has(assignment.tabId)
        || recovered.assignments.some((entry) => entry.tabId === assignment.tabId)) continue;
      const tab = tabsById.get(assignment.tabId);
      if (tab?.id === assignment.tabId && tab.windowId === group.windowId && tab.groupId === group.groupId
        && !latest.manualOptOuts?.some((entry) => entry.tabId === tab.id && entry.windowId === tab.windowId)) {
        recovered.assignments.push(assignment);
      }
    }
    recovered.groups = recovered.groups.filter((group) => recovered.assignments.some(
      (entry) => entry.groupId === group.groupId,
    ));
    // Do not reattempt an unknown move/create on the next activation/navigation.
    // Its target remains personal/unclaimed; only a new tab has new eligibility.
    for (const assignment of candidate.assignments) {
      if (assignment.groupId === relinquishedGroup) uncertainTabs.add(assignment.tabId);
    }
    for (const optOut of latest.manualOptOuts ?? []) {
      recovered = withManualOptOut(recovered, optOut.tabId, optOut.windowId);
    }
    for (const tabId of uncertainTabs) {
      const tab = tabsById.get(tabId);
      if (tab?.id === tabId && typeof tab.windowId === 'number' && tab.windowId === pending?.windowId) {
        recovered = withManualOptOut(recovered, tabId, tab.windowId);
      }
    }
    if (!(await hasPermissions()) || revision !== groupChangeRevision
      || journal.sessionEpoch !== await repairJournal.getSessionEpoch()) return true;
    await ownershipStore.write(recovered, { requirePersistence: true });
    await repairJournal.clearAfterRecovery(journal.sessionEpoch);
    return false;
  } catch { return true; }
}

export async function repairCanonicalGroups(
  expectedDigest: string,
  detachNonNetSuiteTabs = false,
  reconcileUnowned = false,
): Promise<{
  normalizedGroups: number;
  outdatedGroups: number;
  preview: TabGroupingRepairPreview;
  repairedTabs: number;
}> {
  const confirmed = emptyRepairCounts();
  const requireEnabled = enabled;
  let started = false;
  let dispatched = false;
  let repairSessionEpoch: string | undefined;
  try {
    if (await repairRecoveryRequired()) throw new Error('An earlier repair requires a new scan.');
    const snapshot = await collectRepairSnapshot(detachNonNetSuiteTabs, reconcileUnowned);
    if (snapshot.preview.digest !== expectedDigest) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
    let state = await ownershipStore.read();
    if (reconcileUnowned) {
      for (const group of snapshot.groups) {
        if (!state.groups.some((g) => g.groupId === group.id)) {
          const claim = snapshot.preview.groups.find((g) => g.groupId === group.id);
          if (claim) {
            const [acc, env] = claim.bucketKey.split(':') as [string, Env];
            const adopted: OwnedTabGroup = {
              bucketKey: claim.bucketKey,
              expectedColor: (group.color as TabGroupingGroupColor) || colorForEnv(env),
              expectedTitle: group.title || resolveTabGroupTitle(acc, env),
              groupId: group.id,
              windowId: group.windowId,
            };
            state = {
              ...state,
              groups: [...state.groups, adopted],
            };
            for (const t of snapshot.tabs) {
              if (t.groupId === group.id) {
                state = withAssignment(state, t.id, group.id);
              }
            }
          }
        }
      }
      await ownershipStore.write(state, { requirePersistence: true });
    }
    const targets = new Map<string, OwnedTabGroup>();
    for (const group of snapshot.groups) {
      const claim = state.groups.find((entry) => entry.groupId === group.id)!;
      const key = `${group.windowId}:${claim.bucketKey}`;
      if (!targets.has(key) || targets.get(key)!.groupId > group.id) targets.set(key, claim);
    }
    const ensureActive = async () => {
      if ((requireEnabled && !enabled) || !(await hasPermissions()) || (requireEnabled && !enabled)) {
        throw new Error('Tab grouping is no longer available.');
      }
    };
    const verifyRepairSession = async () => {
      if (!repairSessionEpoch || repairJournal.blocked) throw new Error('Repair session is uncertain.');
      await sessionEpochStore.verify(repairSessionEpoch);
      if (repairJournal.blocked) throw new Error('Repair session is uncertain.');
    };
    const commitOperation = async (
      pending: Omit<TabGroupingRepairPendingInput, 'beforeOwnership'>,
      run: (markDispatched: () => Promise<void>) => Promise<{
        ownership: TabGroupingOwnershipState;
        createdGroupId?: number;
        verify: () => Promise<void>;
      }>,
      count: keyof TabGroupingRepairConfirmedCounts,
      increment = 1,
    ) => {
      await ensureActive();
      if (!started) {
        repairSessionEpoch = await repairJournal.getSessionEpoch();
        await repairJournal.begin({
          correlationId: `nsp_tab_repair_${crypto.randomUUID()}`,
          expectedDigest, detachNonNetSuiteTabs,
          sessionEpoch: repairSessionEpoch, beforeOwnership: state,
        });
        started = true;
      }
      await repairJournal.prepare({ ...pending, beforeOwnership: state });
      let operationDispatched = false;
      try {
        await ensureActive();
        const result = await run(async () => {
          // Native reads after prepare can outlive the session. This is the last
          // asynchronous gate before dispatch, not a cached epoch comparison.
          const revision = groupChangeRevision;
          await verifyRepairSession();
          if ((requireEnabled && !enabled) || revision !== groupChangeRevision) {
            throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
          }
          // Mark immediately before the native call, after its final checks.
          // API rejection can still mean a side effect; never cancel it then.
          operationDispatched = dispatched = true;
        });
        // Persist returned IDs and expected state immediately after native ACK.
        // Later verification reads may fail without erasing this evidence.
        await repairJournal.acknowledge(result.ownership, result.createdGroupId);
        const verificationRevision = groupChangeRevision;
        await result.verify();
        await ensureActive();
        await verifyRepairSession();
        if ((requireEnabled && !enabled) || verificationRevision !== groupChangeRevision) {
          throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
        }
        await ownershipStore.write(result.ownership, { requirePersistence: true });
        const nextCounts = { ...confirmed, [count]: confirmed[count] + increment };
        await repairJournal.checkpoint(nextCounts);
        state = result.ownership;
        Object.assign(confirmed, nextCounts);
        dispatched = false;
      } catch (error) {
        // Only this worker knows that the prepared operation never reached its
        // native call. A restored journal cannot use this cancellation path.
        if (!operationDispatched) await repairJournal.cancelPrepared();
        throw error;
      }
    };
    const verifyTab = async (tab: RepairTab, group: OwnedTabGroup) => {
      const revision = groupChangeRevision;
      await ensureActive();
      if (!(await isNormalGroupingWindow(tab.windowId)) || !(await isOwnedGroupIntact(group))) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
      const current = await getFreshMatchingTab(tab, true);
      if (!current || current.groupId !== group.groupId || !ownsTab(state, current)) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
      await ensureActive();
      if (revision !== groupChangeRevision) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
    };
    const targetInput = (group: OwnedTabGroup) => ({
      groupId: group.groupId, bucketKey: group.bucketKey,
      expectedTitle: group.expectedTitle, expectedColor: group.expectedColor,
    });

    for (const tab of snapshot.tabs) {
      if (!ownsTab(state, tab)) continue;
      const sourceGroup = state.groups.find((entry) => entry.groupId === tab.groupId);
      if (!sourceGroup) continue;
      const desired = bucketForTab(tab);
      if (!desired) {
        if (!detachNonNetSuiteTabs || !tab.url || isNetsuiteUrl(tab.url)) continue;
        await verifyTab(tab, sourceGroup);
        await commitOperation({
          kind: 'detach', windowId: tab.windowId, tabIds: [tab.id],
          sourceGroupIds: [tab.groupId], target: null,
        }, async (markDispatched) => {
          await verifyTab(tab, sourceGroup);
          await markDispatched();
          await anyBrowser.tabs.ungroup(tab.id);
          return { ownership: withoutAssignment(state, tab.id), verify: async () => {
            const after = await browser.tabs.get(tab.id) as BrowserTab;
            if (after.windowId !== tab.windowId || after.groupId !== -1) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
          } };
        }, 'repairedTabs');
        continue;
      }
      const key = `${tab.windowId}:${desired.bucketKey}`;
      let target = targets.get(key);
      if (target && !state.groups.some((group) => group.groupId === target!.groupId)) target = undefined;
      if (!target) {
        await verifyTab(tab, sourceGroup);
        let created: OwnedTabGroup | undefined;
        await commitOperation({
          kind: 'create', windowId: tab.windowId, tabIds: [tab.id], sourceGroupIds: [tab.groupId],
          target: { groupId: null, bucketKey: desired.bucketKey, expectedTitle: UNNAMED_GROUP_TITLE, expectedColor: 'grey' },
        }, async (markDispatched) => {
          let initialColor: TabGroupingGroupColor | undefined;
          const groupId = await groupNormalWindowTabs([tab], undefined, requireEnabled, markDispatched, (color) => { initialColor = color; });
          if (groupId === undefined || initialColor === undefined) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
          created = { groupId, windowId: tab.windowId, bucketKey: desired.bucketKey, expectedTitle: UNNAMED_GROUP_TITLE, expectedColor: initialColor };
          return {
            ownership: withAssignment({ ...withoutAssignment(state, tab.id), groups: [
              ...withoutAssignment(state, tab.id).groups, created,
            ] }, tab.id, groupId), createdGroupId: groupId,
            verify: async () => {
              const after = await browser.tabs.get(tab.id) as BrowserTab;
              if (after.windowId !== tab.windowId || after.groupId !== groupId || !(await isOwnedGroupIntact(created!))) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
            },
          };
        }, 'repairedTabs');
        target = created!;
        targets.set(key, target);
      } else if (tab.groupId !== target.groupId) {
        const destination = target;
        await verifyTab(tab, sourceGroup);
        await commitOperation({
          kind: 'join', windowId: tab.windowId, tabIds: [tab.id], sourceGroupIds: [tab.groupId], target: targetInput(destination),
        }, async (markDispatched) => {
          const groupId = await groupNormalWindowTabs([tab], destination.groupId, requireEnabled, markDispatched);
          if (groupId !== destination.groupId) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
          return { ownership: withAssignment(withoutAssignment(state, tab.id), tab.id, destination.groupId), verify: async () => {
            const after = await browser.tabs.get(tab.id) as BrowserTab;
            if (after.windowId !== tab.windowId || after.groupId !== destination.groupId || !(await isOwnedGroupIntact(destination))) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
          } };
        }, 'repairedTabs');
      }
      if (target.expectedTitle !== desired.title || target.expectedColor !== desired.color) {
        const before = target;
        const after = { ...target, expectedTitle: desired.title, expectedColor: desired.color };
        await commitOperation({
          kind: 'rename', windowId: target.windowId, tabIds: [], sourceGroupIds: [target.groupId], target: targetInput(after),
        }, async (markDispatched) => {
          const revision = groupChangeRevision;
          await ensureActive();
          if (!(await isNormalGroupingWindow(before.windowId)) || !(await isOwnedGroupIntact(before))) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
          await ensureActive();
          if (revision !== groupChangeRevision) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
          await markDispatched();
          await anyBrowser.tabGroups.update(before.groupId, { title: after.expectedTitle, color: after.expectedColor });
          return { ownership: { ...state, groups: state.groups.map((group) => group.groupId === before.groupId ? after : group) }, verify: async () => {
            if (!(await isOwnedGroupIntact(after))) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
          } };
        }, 'outdatedGroups');
        targets.set(key, after);
      }
    }
    for (const preview of snapshot.preview.groups.filter((group) => group.fragmented)) {
      const group = state.groups.find((entry) => entry.groupId === preview.groupId);
      if (!group) continue;
      const allTabs = (await browser.tabs.query({ windowId: group.windowId }) as RepairTab[]).map((tab) => ({ ...tab }));
      const groupTabs = allTabs.filter((tab) => tab.groupId === group.groupId);
      if (groupTabs.length < 2 || !groupTabs.every((tab) => ownsTab(state, tab))) continue;
      await commitOperation({
        kind: 'normalize', windowId: group.windowId, tabIds: groupTabs.map((tab) => tab.id),
        sourceGroupIds: [group.groupId], target: targetInput(group),
      }, async (markDispatched) => {
        if (await groupNormalWindowTabs(groupTabs, group.groupId, requireEnabled, markDispatched) !== group.groupId) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
        return { ownership: state, verify: async () => {
          const current = await browser.tabs.query({ windowId: group.windowId }) as RepairTab[];
          if (isGroupFragmented(current, group.groupId, group.windowId)
            || !groupTabs.every((tab) => current.some((entry) => entry.id === tab.id && entry.groupId === group.groupId))) {
            throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
          }
        } };
      }, 'normalizedGroups');
    }
    if (sortGroupsAlphabeticallyEnabled) {
      const affectedWindows = new Set([
        ...snapshot.groups.map((group) => group.windowId),
        ...(await normalGroupingWindowIds(snapshot.tabs)),
      ]);
      for (const winId of affectedWindows) {
        await sortWindowTabGroups(winId);
      }
    }
    const preview = (await collectRepairSnapshot(detachNonNetSuiteTabs, reconcileUnowned)).preview;
    if (started) {
      await repairJournal.finish();
      await repairJournal.clearAfterRecovery(await repairJournal.getSessionEpoch());
    }
    return { ...confirmed, preview };
  } catch (error) {
    const recoveryBlocked = await repairRecoveryRequired();
    const outcome = dispatched ? 'uncertain' : Object.values(confirmed).some((count) => count > 0) ? 'partial' : 'refused';
    throw new TabGroupingRepairFailure(
      error instanceof Error ? error.message : 'Unable to repair tab groups.',
      outcome, { ...confirmed }, recoveryBlocked,
    );
  }
}

function installRepairListener(scope?: { add(cleanup: () => void): void }): void {
  const listener = (
    message: unknown,
    sender: { id?: string; url?: string },
    sendResponse: (response: TabGroupingRepairResponse) => void,
  ): true | undefined => {
    if (!isTabGroupingRepairRequest(message)) return undefined;
    const request = message as TabGroupingRepairRequest;
    const extensionOrigin = anyBrowser.runtime?.getURL?.('') as string | undefined;
    const fail = (error: unknown, recoveryBlocked = repairJournal.blocked) => {
      const detail = error instanceof TabGroupingRepairFailure ? error : undefined;
      const common = {
        correlationId: request.correlationId, ok: false as const,
        error: (error instanceof Error ? error.message : 'Unable to repair tab groups.').slice(0, 512),
        recoveryBlocked: detail?.recoveryBlocked ?? recoveryBlocked,
      };
      sendResponse(request.action === 'scan' ? { ...common, action: 'scan' } : {
        ...common, action: 'repair', outcome: detail?.outcome ?? 'refused',
        confirmed: detail?.confirmed ?? emptyRepairCounts(),
      });
    };
    if (sender.id !== anyBrowser.runtime?.id || !extensionOrigin || !sender.url?.startsWith(extensionOrigin)) {
      fail(new Error('Unauthorized repair source.'));
      return true;
    }
    void enqueueOperation(async () => {
      try {
        if (!enabled) throw new Error('Tab grouping is disabled.');
        if (request.detachNonNetSuiteTabs !== detachNonNetSuiteTabsEnabled) throw new Error(REPAIR_LAYOUT_CHANGED_ERROR);
        await refreshAccountTrigrams();
        if (request.action === 'scan') {
          const recoveryBlocked = await recoverRepairJournal();
          const { preview } = await collectRepairSnapshot(request.detachNonNetSuiteTabs, true);
          sendResponse({ action: 'scan', correlationId: request.correlationId, ok: true, preview, recoveryBlocked });
        } else {
          const result = await repairCanonicalGroups(
            request.expectedDigest,
            request.detachNonNetSuiteTabs,
            true,
          );
          const { preview, ...confirmed } = result;
          sendResponse({ action: 'repair', correlationId: request.correlationId, ok: true,
            outcome: 'complete', confirmed, preview, recoveryBlocked: false });
        }
      } catch (error) {
        fail(error, await repairRecoveryRequired());
      }
    });
    return true;
  };
  const messageEvent = anyBrowser.runtime?.onMessage;
  if (!messageEvent?.addListener || !messageEvent.removeListener) return;
  messageEvent.addListener(listener);
  const remove = () => messageEvent.removeListener(listener);
  listenerRegistrations.push({ remove });
  scope?.add(remove);
}

function installTabGroupingListeners(): void {
  if (listenersInstalled) return;
  if (listenerRegistrations.length > 0) uninstallTabGroupingListeners();
  if (!isGroupingCapabilityAvailable()) return;

  const registrations = [
    { event: browser.tabs.onUpdated, listener: onTabUpdated as any },
    { event: browser.tabs.onActivated, listener: onTabActivated as any },
    { event: browser.tabs.onRemoved, listener: onTabRemoved as any },
    { event: anyBrowser.tabGroups.onRemoved, listener: onGroupRemoved },
    { event: anyBrowser.tabGroups.onUpdated, listener: onGroupUpdated },
    ...[anyBrowser.tabs.onMoved, anyBrowser.tabs.onDetached, anyBrowser.tabs.onAttached]
      .filter((event) => event?.addListener && event.removeListener)
      .map((event) => ({ event, listener: onTabLayoutChanged })),
  ];

  try {
    for (const registration of registrations) {
      const removeListener = registration.event.removeListener.bind(registration.event);
      // Record the exact removal handle before addListener: browser mocks and
      // native shims may throw after registering, and that partial install must
      // remain retryable even if the public API object later disappears.
      listenerRegistrations.push({
        remove: () => removeListener(registration.listener),
      });
      registration.event.addListener(registration.listener);
    }
    listenersInstalled = true;
  } catch (error) {
    try {
      uninstallTabGroupingListeners();
    } catch {
      // Failed removals stay in listenerRegistrations for a later retry.
    }
    throw error;
  }
}

function uninstallTabGroupingListeners(): void {
  if (listenerRegistrations.length === 0) {
    listenersInstalled = false;
    return;
  }

  const failedRemovals: Array<{ remove: () => void }> = [];
  let firstError: unknown;
  for (const registration of [...listenerRegistrations].reverse()) {
    try {
      registration.remove();
    } catch (error) {
      failedRemovals.unshift(registration);
      firstError ??= error;
    }
  }
  listenerRegistrations = failedRemovals;
  listenersInstalled = false;
  if (firstError) throw firstError;
}

const entry: FeatureEntry = {
  onEnable: async (context) => {
    enabled = true;
    detachNonNetSuiteTabsEnabled = context.settings?.detachNonNetSuiteTabs === true;
    useAccountInitialsEnabled = context.settings?.useAccountInitials !== false;
    sortGroupsAlphabeticallyEnabled = context.settings?.sortGroupsAlphabetically !== false;
    installSettingsListener();
    await refreshAccountTrigrams();
    const capabilityAvailable = isGroupingCapabilityAvailable();
    const permissionAvailable = capabilityAvailable && await hasPermissions();
    if (!capabilityAvailable || !permissionAvailable) {
      enabled = false;
      uninstallTabGroupingListeners();
      await enqueueOperation(cleanupOwnedAssignments);
      throw new Error(
        capabilityAvailable
          ? 'Tab Groups permission is unavailable after grant.'
          : 'Tab Groups API is unavailable after permission grant.',
      );
    }
    await enqueueOperation(async () => {
      if (await repairRecoveryRequired()) {
        installTabGroupingListeners();
        installRepairListener(context.scope);
        return;
      }
      if (durableOwnershipEnabled) await validateRestoredOwnership();
      const state = await ownershipStore.read();
      if (state.pendingCleanup === true) {
        await cleanupOwnedAssignments();
      }
      if (!enabled) return;
      const capabilityStillAvailable = isGroupingCapabilityAvailable();
      const permissionStillAvailable =
        capabilityStillAvailable && await hasPermissions();
      if (!capabilityStillAvailable || !permissionStillAvailable) {
        enabled = false;
        uninstallTabGroupingListeners();
        await cleanupOwnedAssignments();
        throw new Error(
          capabilityStillAvailable
            ? 'Tab Groups permission is unavailable after grant.'
            : 'Tab Groups API is unavailable after permission grant.',
        );
      }
      installTabGroupingListeners();
      installRepairListener(context.scope);
      if (await repairRecoveryRequired()) return;
      await regroupAllOpenTabs();
    });
  },
  onDisable: async (context) => {
    enabled = false;
    detachNonNetSuiteTabsEnabled = false;
    useAccountInitialsEnabled = true;
    sortGroupsAlphabeticallyEnabled = true;
    knownAccountTrigrams.clear();
    trigramToAccounts.clear();
    removeSettingsListener?.();
    uninstallTabGroupingListeners();
    await enqueueOperation(() => cleanupOwnedAssignments({
      nativePermissionRevoked: context.revokedPermissions?.includes('tabGroups'),
    }));
  },
};

export default entry;

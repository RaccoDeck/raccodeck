import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureEntry } from '../src/core/feature-contract';
import type { BrowserSessionStorageArea } from '../src/core/storage/browser-session-storage';
import {
  TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY,
  sanitizeTabGroupingOwnershipState,
  TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
  TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY,
  TabGroupingOwnershipStore,
  type TabGroupingOwnershipState,
} from '../src/modules/tab-grouping/ownership';
import {
  TAB_GROUPING_REPAIR_MESSAGE,
  TAB_GROUPING_REPAIR_SOURCE,
  isTabGroupingRepairResponse,
  type TabGroupingRepairRequest,
  type TabGroupingRepairResponse,
} from '../src/modules/tab-grouping/repair-contract';
import {
  TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY,
  TabGroupingRepairJournalStore,
  parseTabGroupingRepairJournal,
  type TabGroupingRepairPendingInput,
} from '../src/modules/tab-grouping/repair-journal';
import { TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY } from '../src/modules/tab-grouping/session-epoch';

interface MockTab {
  groupId: number;
  id: number;
  index: number;
  url?: string;
  windowId: number;
}

interface MockGroup {
  color: string;
  id: number;
  title: string;
  windowId: number;
}

interface MockWindow {
  id: number;
  type?: string;
}

const mocks = vi.hoisted(() => {
  const control = {
    currentWindowId: 1,
    newGroupColor: 'grey',
    groups: new Map<number, MockGroup>(),
    nextGroupId: 50,
    permissionGranted: true,
    localData: {} as Record<string, unknown>,
    sessionData: {} as Record<string, unknown>,
    tabs: [] as MockTab[],
    windows: new Map<number, MockWindow>(),
  };
  const listeners = {
    groupCreated: [] as Array<(group: MockGroup) => void>,
    groupRemoved: [] as Array<(group: MockGroup) => void>,
    groupUpdated: [] as Array<(group: MockGroup) => void>,
    tabActivated: [] as Array<(info: { tabId: number }) => void>,
    tabMoved: [] as Array<(tabId: number, info: { windowId: number; fromIndex: number; toIndex: number }) => void>,
    tabAttached: [] as Array<(tabId: number, info: { newWindowId: number; newPosition: number }) => void>,
    tabDetached: [] as Array<(tabId: number, info: { oldWindowId: number; oldPosition: number }) => void>,
    tabRemoved: [] as Array<(tabId: number, removeInfo?: { windowId?: number }) => void>,
    tabUpdated: [] as Array<(tabId: number, changeInfo: unknown, tab: MockTab) => void>,
    storageChanged: [] as Array<(changes: Record<string, { newValue?: unknown }>, area: string) => void>,
    runtimeMessage: [] as Array<(
      message: unknown,
      sender: { id?: string; url?: string },
      sendResponse: (response: unknown) => void,
    ) => true | undefined>,
  };
  const event = <T extends (...args: any[]) => void>(bucket: T[]) => ({
    addListener: vi.fn((listener: T) => { bucket.push(listener); }),
    removeListener: vi.fn((listener: T) => {
      const index = bucket.indexOf(listener);
      if (index >= 0) bucket.splice(index, 1);
    }),
  });

  const browserMock = {
    runtime: {
      id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      getURL: vi.fn((path: string) => `chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/${path}`),
      onMessage: event(listeners.runtimeMessage),
    },
    windows: { get: vi.fn() },
    permissions: {
      contains: vi.fn(),
    },
    storage: {
      local: undefined as any,
      onChanged: event(listeners.storageChanged),
      session: {
        get: vi.fn(),
        remove: vi.fn(),
        set: vi.fn(),
      } as any,
    },
    tabs: {
      get: vi.fn(),
      group: vi.fn(),
      onActivated: event(listeners.tabActivated),
      onMoved: event(listeners.tabMoved),
      onAttached: event(listeners.tabAttached),
      onDetached: event(listeners.tabDetached),
      onRemoved: event(listeners.tabRemoved),
      onUpdated: event(listeners.tabUpdated),
      query: vi.fn(),
      ungroup: vi.fn(),
    },
    tabGroups: {
      get: vi.fn(),
      move: vi.fn(),
      onCreated: event(listeners.groupCreated),
      onRemoved: event(listeners.groupRemoved),
      onUpdated: event(listeners.groupUpdated),
      query: vi.fn(),
      update: vi.fn(),
    },
  };

  return { browserMock, control, listeners };
});

vi.mock('wxt/browser', () => ({ browser: mocks.browserMock }));

function clone<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function configureMocks(): void {
  mocks.control.currentWindowId = 1;
  mocks.control.groups.clear();
  mocks.control.nextGroupId = 50;
  mocks.control.newGroupColor = 'grey';
  mocks.control.permissionGranted = true;
  mocks.control.localData = {};
  mocks.control.sessionData = {};
  mocks.control.tabs = [];
  mocks.control.windows.clear();
  mocks.control.windows.set(1, { id: 1, type: 'normal' });
  for (const bucket of Object.values(mocks.listeners)) bucket.splice(0);
  vi.clearAllMocks();

  mocks.browserMock.permissions.contains.mockImplementation(async () =>
    mocks.control.permissionGranted,
  );
  mocks.browserMock.storage.session.get.mockImplementation(async (keys?: string | string[]) => {
    if (typeof keys === 'string') {
      return { [keys]: clone(mocks.control.sessionData[keys]) };
    }
    if (Array.isArray(keys)) {
      return Object.fromEntries(keys.map((key) => [key, clone(mocks.control.sessionData[key])]));
    }
    return clone(mocks.control.sessionData);
  });
  mocks.browserMock.storage.session.set.mockImplementation(
    async (values: Record<string, unknown>) => {
      Object.assign(mocks.control.sessionData, clone(values));
    },
  );
  mocks.browserMock.storage.session.remove.mockImplementation(async (keys: string | string[]) => {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
      delete mocks.control.sessionData[key];
    }
  });
  mocks.browserMock.storage.local = undefined;
  mocks.browserMock.windows.get.mockImplementation(async (windowId: number) => {
    const window = mocks.control.windows.get(windowId);
    if (!window) throw new Error(`Missing window ${windowId}`);
    return clone(window);
  });
  mocks.browserMock.tabs.query.mockImplementation(async (options: { windowId?: number } = {}) =>
    clone(mocks.control.tabs.filter((tab) => options.windowId === undefined || tab.windowId === options.windowId)),
  );
  mocks.browserMock.tabs.get.mockImplementation(async (tabId: number) => {
    const tab = mocks.control.tabs.find((candidate) => candidate.id === tabId);
    if (!tab) throw new Error(`Missing tab ${tabId}`);
    return clone(tab);
  });
  mocks.browserMock.tabs.group.mockImplementation(
    async (options: { createProperties?: { windowId?: number }; groupId?: number; tabIds: number | number[] }) => {
      const tabIds = Array.isArray(options.tabIds) ? options.tabIds : [options.tabIds];
      const selectedTabs = tabIds.map((tabId) => {
        const tab = mocks.control.tabs.find((candidate) => candidate.id === tabId);
        if (!tab) throw new Error(`Missing tab ${tabId}`);
        return tab;
      });
      const tab = selectedTabs[0]!;
      if (mocks.control.windows.get(tab.windowId)?.type !== 'normal') throw new Error('Tab groups require a normal browser window');
      if (selectedTabs.some((selected) => selected.windowId !== tab.windowId)) throw new Error('Cannot group tabs from different windows');
      if (options.groupId !== undefined) {
        if (options.createProperties) throw new Error('createProperties cannot be combined with an existing groupId');
        if (!mocks.control.groups.has(options.groupId)) throw new Error('Missing group');
        if (mocks.control.groups.get(options.groupId)?.windowId !== tab.windowId) throw new Error('Target group belongs to another window');
        for (const selectedTab of selectedTabs) selectedTab.groupId = options.groupId;
        if (Array.isArray(options.tabIds)) {
          const windowTabs = mocks.control.tabs
            .filter((candidate) => candidate.windowId === tab.windowId)
            .sort((left, right) => left.index - right.index);
          const selectedIds = new Set(tabIds);
          const insertionIndex = Math.min(...selectedTabs.map((candidate) => candidate.index));
          const remaining = windowTabs.filter((candidate) => !selectedIds.has(candidate.id));
          remaining.splice(insertionIndex, 0, ...selectedTabs.sort((left, right) => left.index - right.index));
          remaining.forEach((candidate, index) => { candidate.index = index; });
        }
        return options.groupId;
      }
      // Native Chrome defaults new groups to the current window, not the
      // supplied tabs' window. Require the intended target to stay explicit.
      const creationWindowId = options.createProperties?.windowId ?? mocks.control.currentWindowId;
      if (mocks.control.windows.get(creationWindowId)?.type !== 'normal') throw new Error('Grouping is not supported in the target window');
      if (creationWindowId !== tab.windowId) throw new Error('Cannot create a group in a different window');
      const groupId = mocks.control.nextGroupId++;
      for (const selectedTab of selectedTabs) selectedTab.groupId = groupId;
      mocks.control.groups.set(groupId, {
        color: mocks.control.newGroupColor,
        id: groupId,
        title: '',
        windowId: creationWindowId,
      });
      for (const listener of mocks.listeners.groupCreated) listener(clone(mocks.control.groups.get(groupId)!));
      return groupId;
    },
  );
  mocks.browserMock.tabs.ungroup.mockImplementation(async (tabIds: number | number[]) => {
    for (const tabId of Array.isArray(tabIds) ? tabIds : [tabIds]) {
      const tab = mocks.control.tabs.find((candidate) => candidate.id === tabId);
      if (tab) tab.groupId = -1;
    }
  });
  mocks.browserMock.tabGroups.get.mockImplementation(async (groupId: number) => {
    const group = mocks.control.groups.get(groupId);
    if (!group) throw new Error(`Missing group ${groupId}`);
    return clone(group);
  });
  mocks.browserMock.tabGroups.query.mockImplementation(async () =>
    clone([...mocks.control.groups.values()]),
  );
  mocks.browserMock.tabGroups.update.mockImplementation(
    async (groupId: number, update: { color?: string; title?: string }) => {
      const group = mocks.control.groups.get(groupId);
      if (!group) throw new Error(`Missing group ${groupId}`);
      Object.assign(group, update);
      return group;
    },
  );
  mocks.browserMock.tabGroups.move.mockImplementation(
    async (groupId: number, options: { index: number }) => {
      const group = mocks.control.groups.get(groupId);
      if (!group) throw new Error(`Missing group ${groupId}`);
      const groupTabs = mocks.control.tabs
        .filter((t) => t.groupId === groupId && t.windowId === group.windowId)
        .sort((a, b) => a.index - b.index);
      if (groupTabs.length === 0) return clone(group);
      const windowTabs = mocks.control.tabs
        .filter((t) => t.windowId === group.windowId)
        .sort((a, b) => a.index - b.index);
      const tabIds = new Set(groupTabs.map((t) => t.id));
      const remaining = windowTabs.filter((t) => !tabIds.has(t.id));
      let targetIndex = options.index;
      if (targetIndex === -1 || targetIndex >= remaining.length) {
        targetIndex = remaining.length;
      }
      remaining.splice(targetIndex, 0, ...groupTabs);
      remaining.forEach((t, i) => { t.index = i; });
      return clone(group);
    },
  );
}

function netsuiteTab(id: number, overrides: Partial<MockTab> = {}): MockTab {
  return {
    groupId: -1,
    id,
    index: id,
    url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    windowId: 1,
    ...overrides,
  };
}

function ownedState(groupId = 50, tabIds: number[] = [1]) {
  return {
    assignments: tabIds.map((tabId) => ({ groupId, tabId })),
    groups: [{
      bucketKey: '3050000:TSTDRV',
      expectedColor: 'grey',
      expectedTitle: '3050000 - TSTDRV',
      groupId,
      windowId: 1,
    }],
    version: 1,
  } as const;
}

/** Explicit test provenance: never infer ownership from a title or tab URL. */
function seedOwnedGroups(
  claims: Array<{ groupId: number; bucketKey: string; tabIds: number[] }>,
): void {
  const state: TabGroupingOwnershipState = {
    assignments: [], groups: [], version: 1,
  };
  for (const claim of claims) {
    const native = mocks.control.groups.get(claim.groupId);
    if (!native) throw new Error(`Missing fixture group ${claim.groupId}`);
    state.groups.push({
      bucketKey: claim.bucketKey,
      expectedColor: native.color as TabGroupingOwnershipState['groups'][number]['expectedColor'],
      expectedTitle: native.title,
      groupId: native.id,
      windowId: native.windowId,
    });
    for (const tabId of claim.tabIds) {
      const tab = mocks.control.tabs.find((candidate) => candidate.id === tabId);
      if (!tab || tab.groupId !== native.id || tab.windowId !== native.windowId) {
        throw new Error(`Invalid fixture assignment ${tabId}`);
      }
      state.assignments.push({ groupId: native.id, tabId });
    }
  }
  mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = clone(state);
}

async function loadEntry(): Promise<{
  collectRepairSnapshot: (detachNonNetSuiteTabs?: boolean) => Promise<{ preview: {
    candidateGroups: number;
    detachableNonNetSuiteTabs: number;
    digest: string;
    duplicateGroups: number;
    ignoredTabs: number;
    movableTabs: number;
    outdatedGroups?: number;
  } }>;
  computeAccountTrigram: (name: string | null | undefined) => string;
  entry: FeatureEntry;
  refreshAccountTrigrams: () => Promise<void>;
  repairCanonicalGroups: (
    expectedDigest: string,
    detachNonNetSuiteTabs?: boolean,
  ) => Promise<{ repairedTabs: number; normalizedGroups: number; outdatedGroups: number }>;
  resolveTabGroupTitle: (account: string, env: any) => string;
  toTabGroupingEnvironment: (hostname: string) => { account?: string; env: string };
}> {
  vi.resetModules();
  const module = await import('../src/modules/tab-grouping/module.entry');
  return {
    collectRepairSnapshot: module.collectRepairSnapshot,
    computeAccountTrigram: module.computeAccountTrigram,
    entry: module.default,
    refreshAccountTrigrams: module.refreshAccountTrigrams,
    repairCanonicalGroups: module.repairCanonicalGroups,
    resolveTabGroupTitle: module.resolveTabGroupTitle,
    toTabGroupingEnvironment: module.toTabGroupingEnvironment,
  };
}

async function dispatchRepairRequest(
  input: { action: 'scan'; detachNonNetSuiteTabs?: boolean }
    | { action: 'repair'; expectedDigest: string; detachNonNetSuiteTabs?: boolean },
): Promise<TabGroupingRepairResponse> {
  const request: TabGroupingRepairRequest = {
    ...input,
    correlationId: `nsp_tab_repair_${crypto.randomUUID()}`,
    detachNonNetSuiteTabs: input.detachNonNetSuiteTabs ?? false,
    source: TAB_GROUPING_REPAIR_SOURCE,
    type: TAB_GROUPING_REPAIR_MESSAGE,
  };
  const listener = mocks.listeners.runtimeMessage[0];
  if (!listener) throw new Error('The actual runtime repair listener is not installed');
  const responses: unknown[] = [];
  const response = await new Promise<unknown>((resolve) => {
    const keepChannelOpen = listener(request, {
      id: mocks.browserMock.runtime.id,
      url: mocks.browserMock.runtime.getURL('options.html'),
    }, (value) => {
      responses.push(value);
      resolve(value);
    });
    expect(keepChannelOpen).toBe(true);
  });
  expect(responses).toHaveLength(1);
  if (!isTabGroupingRepairResponse(response, request)) {
    throw new Error('Runtime returned an invalid or uncorrelated repair response');
  }
  return response;
}

async function seedAcknowledgedRepair(
  pending: TabGroupingRepairPendingInput,
  afterOwnership: TabGroupingOwnershipState,
): Promise<void> {
  const area = mocks.browserMock.storage.session;
  const journal = new TabGroupingRepairJournalStore(area, area);
  await journal.begin({
    correlationId: 'nsp_tab_repair_recovery_fixture',
    expectedDigest: 'a'.repeat(64),
    detachNonNetSuiteTabs: pending.kind === 'detach',
    sessionEpoch: await journal.getSessionEpoch(),
    beforeOwnership: pending.beforeOwnership,
  });
  await journal.prepare(pending);
  await journal.acknowledge(afterOwnership);
}

async function seedUnappliedAcknowledgedRepair(kind: 'detach' | 'join'): Promise<TabGroupingOwnershipState> {
  mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
  mocks.control.tabs = [netsuiteTab(1, {
    groupId: 50,
    url: kind === 'detach' ? 'https://example.com/reference' : 'https://12345-sb1.app.netsuite.com/app/center/card.nl',
  })];
  const claims = [{ groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1] }];
  if (kind === 'join') {
    mocks.control.groups.set(51, { id: 51, windowId: 1, title: '12345 - SB1', color: 'yellow' });
    mocks.control.tabs.push(netsuiteTab(2, { groupId: 51, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl' }));
    claims.push({ groupId: 51, bucketKey: '12345:SB1', tabIds: [2] });
  }
  seedOwnedGroups(claims);
  const beforeOwnership = clone(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]) as TabGroupingOwnershipState;
  const afterOwnership: TabGroupingOwnershipState = kind === 'detach'
    ? { version: 1, groups: [], assignments: [] }
    : {
      version: 1,
      groups: beforeOwnership.groups.filter((group) => group.groupId === 51),
      assignments: [{ groupId: 51, tabId: 1 }, { groupId: 51, tabId: 2 }],
    };
  await seedAcknowledgedRepair({
    kind, windowId: 1, tabIds: [1], sourceGroupIds: [50], beforeOwnership,
    target: kind === 'detach' ? null : {
      groupId: 51, bucketKey: '12345:SB1', expectedTitle: '12345 - SB1', expectedColor: 'yellow',
    },
  }, afterOwnership);
  return beforeOwnership;
}

let activeEntry: FeatureEntry | undefined;

beforeEach(() => {
  configureMocks();
  activeEntry = undefined;
});

afterEach(async () => {
  if (activeEntry) {
    await Promise.resolve(activeEntry.onDisable?.({ url: '' })).catch(() => undefined);
  }
  activeEntry = undefined;
  (mocks.browserMock.storage as { session?: unknown }).session =
    mocks.browserMock.storage.session;
  mocks.browserMock.storage.local = undefined;
});

describe('tab grouping browser-window boundaries', () => {
  it.each(['popup', 'panel', 'app', 'devtools', undefined])(
    'never groups an initial NetSuite tab in a %s window', async (type) => {
      mocks.control.windows.set(2, { id: 2, type });
      mocks.control.tabs = [netsuiteTab(2, { windowId: 2 })];
      const { entry } = await loadEntry(); activeEntry = entry;

      await entry.onEnable?.({ url: '' });

      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expect(mocks.control.groups.size).toBe(0);
      expect(mocks.control.tabs[0]?.groupId).toBe(-1);
    },
  );

  it('keeps grouping a single normal-window tab even when a popup exists', async () => {
    mocks.control.windows.set(2, { id: 2, type: 'popup' });
    mocks.control.tabs = [netsuiteTab(1), netsuiteTab(2, { windowId: 2 })];
    const { entry } = await loadEntry(); activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(ownedState());
    expect(mocks.control.tabs[1]?.groupId).toBe(-1);
  });

  it.each(['popup', 'normal'])(
    'creates a group in the tab own window when another %s window has focus', async (focusedType) => {
      mocks.control.windows.set(2, { id: 2, type: focusedType });
      mocks.control.currentWindowId = 2;
      mocks.control.tabs = [netsuiteTab(1), netsuiteTab(2, { windowId: 2, url: 'about:blank' })];
      const { entry } = await loadEntry(); activeEntry = entry;

      await entry.onEnable?.({ url: '' });

      expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
      expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
      expect(mocks.control.groups.get(50)?.windowId).toBe(1);
      expect(mocks.control.tabs[0]?.windowId).toBe(1);
      expect(mocks.control.tabs[1]?.groupId).toBe(-1);
      expect(mocks.control.currentWindowId).toBe(2);
    },
  );

  it('skips an unresolvable window without poisoning a later normal-window event', async () => {
    mocks.control.tabs = [netsuiteTab(2, { windowId: 2 })];
    const { entry } = await loadEntry(); activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();

    mocks.control.windows.set(2, { id: 2, type: 'normal' });
    mocks.listeners.tabActivated[0]?.({ tabId: 2 });

    await vi.waitFor(() => expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 2, createProperties: { windowId: 2 } }));
    expect(mocks.control.groups.get(50)?.windowId).toBe(2);
  });

  it('fails closed when reading a window type rejects, while preserving normal siblings', async () => {
    mocks.control.windows.set(2, { id: 2, type: 'normal' });
    mocks.control.tabs = [netsuiteTab(2, { windowId: 2 }), netsuiteTab(1)];
    mocks.browserMock.windows.get.mockImplementation(async (windowId: number) => {
      if (windowId === 2) throw new Error('Window closed during lookup');
      return clone(mocks.control.windows.get(windowId));
    });
    const { entry } = await loadEntry(); activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(mocks.control.tabs.find((tab) => tab.id === 2)?.groupId).toBe(-1);
  });

  it('skips mutations without rejecting activation when windows.get is unavailable', async () => {
    mocks.control.tabs = [netsuiteTab(1)];
    const original = mocks.browserMock.windows.get;
    delete (mocks.browserMock.windows as { get?: unknown }).get;
    try {
      const { entry } = await loadEntry(); activeEntry = entry;
      await expect(entry.onEnable?.({ url: '' })).resolves.toBeUndefined();

      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expect(mocks.control.tabs[0]?.groupId).toBe(-1);
    } finally {
      mocks.browserMock.windows.get = original;
    }
  });

  it('rejects a normal-type response whose window id does not match the requested window', async () => {
    mocks.control.windows.set(2, { id: 2, type: 'normal' });
    mocks.control.tabs = [netsuiteTab(2, { windowId: 2 })];
    mocks.browserMock.windows.get.mockResolvedValue({ id: 1, type: 'normal' });
    const { entry } = await loadEntry(); activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(-1);
  });

  it('ignores popup completion and activation, including about:blank becoming NetSuite', async () => {
    mocks.control.windows.set(2, { id: 2, type: 'popup' });
    const { entry } = await loadEntry(); activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    const popup = netsuiteTab(2, { windowId: 2, url: 'about:blank' });
    mocks.control.tabs = [popup];
    mocks.listeners.tabUpdated[0]?.(2, { status: 'complete' }, popup);
    mocks.listeners.tabActivated[0]?.({ tabId: 2 });
    popup.url = 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=42';
    mocks.listeners.tabUpdated[0]?.(2, { url: popup.url, status: 'complete' }, popup);
    mocks.listeners.tabActivated[0]?.({ tabId: 2 });

    // A final normal-tab event is a queue barrier, not an arbitrary delay.
    const normal = netsuiteTab(1); mocks.control.tabs.push(normal);
    mocks.listeners.tabUpdated[0]?.(1, { status: 'complete' }, normal);
    await vi.waitFor(() => expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(ownedState()));

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(popup.groupId).toBe(-1);
    expect([...mocks.control.groups.values()].some((group) => group.windowId === 2)).toBe(false);
  });

  it.each(['type-changed', 'window-closed', 'tab-moved'] as const)(
    'rechecks fresh tab/window identity after a delayed lookup (%s)', async (race) => {
      mocks.control.windows.set(2, { id: 2, type: 'normal' });
      mocks.control.windows.set(3, { id: 3, type: 'popup' });
      const { entry } = await loadEntry(); activeEntry = entry;
      await entry.onEnable?.({ url: '' });
      const candidate = netsuiteTab(2, { windowId: 2 }); mocks.control.tabs = [candidate];
      let releaseLookup: (() => void) | undefined;
      const gate = new Promise<void>((resolve) => { releaseLookup = resolve; });
      let delayed = false;
      mocks.browserMock.windows.get.mockImplementation(async (windowId: number) => {
        if (windowId === 2 && !delayed) {
          delayed = true;
          await gate;
          return { id: 2, type: 'normal' }; // An obsolete native response, not current state.
        }
        const current = mocks.control.windows.get(windowId);
        if (!current) throw new Error('Window no longer exists');
        return clone(current);
      });
      mocks.listeners.tabActivated[0]?.({ tabId: 2 });
      await vi.waitFor(() => expect(delayed).toBe(true));
      if (race === 'type-changed') mocks.control.windows.set(2, { id: 2, type: 'popup' });
      else if (race === 'window-closed') mocks.control.windows.delete(2);
      else candidate.windowId = 3;
      releaseLookup?.();
      const normal = netsuiteTab(1); mocks.control.tabs.push(normal);
      mocks.listeners.tabUpdated[0]?.(1, { status: 'complete' }, normal);
      await vi.waitFor(() => expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(ownedState()));

      expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
      expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
      expect(candidate.groupId).toBe(-1);
    },
  );

  it('does not group after disable while a normal-window lookup is pending', async () => {
    const { entry } = await loadEntry(); activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    mocks.control.tabs = [netsuiteTab(1)];
    let releaseLookup: (() => void) | undefined;
    let lookupStarted = false;
    const gate = new Promise<void>((resolve) => { releaseLookup = resolve; });
    mocks.browserMock.windows.get.mockImplementationOnce(async () => {
      lookupStarted = true; await gate; return { id: 1, type: 'normal' };
    });
    mocks.listeners.tabActivated[0]?.({ tabId: 1 });
    await vi.waitFor(() => expect(lookupStarted).toBe(true));
    const disabling = entry.onDisable?.({ url: '' });
    releaseLookup?.(); await disabling; activeEntry = undefined;

    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.control.groups.size).toBe(0);
    for (const bucket of Object.values(mocks.listeners)) expect(bucket).toHaveLength(0);
  });

  it('rechecks enabled state after the final pre-group tab lookup resolves', async () => {
    const { entry } = await loadEntry(); activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    mocks.control.tabs = [netsuiteTab(1)];
    let permissionChecks = 0;
    let lookupStarted = false;
    let releaseLookup: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { releaseLookup = resolve; });
    mocks.browserMock.permissions.contains.mockImplementation(async () => {
      permissionChecks += 1;
      return true;
    });
    mocks.browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      // The grouping boundary probes permission after its first fresh tab read,
      // then rereads the tab immediately before dispatch. Suspend that read.
      if (permissionChecks === 2 && !lookupStarted) {
        lookupStarted = true; await gate;
      }
      return clone(mocks.control.tabs.find((tab) => tab.id === tabId));
    });
    mocks.listeners.tabActivated[0]?.({ tabId: 1 });
    await vi.waitFor(() => expect(lookupStarted).toBe(true));
    const disabling = entry.onDisable?.({ url: '' });
    releaseLookup?.(); await disabling; activeEntry = undefined;

    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.control.groups.size).toBe(0);
    for (const bucket of Object.values(mocks.listeners)) expect(bucket).toHaveLength(0);
  });

  it('excludes popup groups from repair previews and leaves them intact during repair', async () => {
    mocks.control.windows.set(2, { id: 2, type: 'popup' });
    mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.groups.set(51, { id: 51, windowId: 2, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.groups.set(52, { id: 52, windowId: 2, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 }),
      netsuiteTab(2, { groupId: 51, windowId: 2 }), netsuiteTab(3, { groupId: 52, windowId: 2 })];
    seedOwnedGroups([
      { groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1] },
      { groupId: 51, bucketKey: '3050000:TSTDRV', tabIds: [2] },
      { groupId: 52, bucketKey: '3050000:TSTDRV', tabIds: [3] },
    ]);
    const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();

    const snapshot = await collectRepairSnapshot();
    expect(snapshot.preview).toMatchObject({ candidateGroups: 1, duplicateGroups: 0 });
    await expect(repairCanonicalGroups(snapshot.preview.digest)).resolves.toMatchObject({ repairedTabs: 0 });

    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.control.tabs.filter((tab) => tab.windowId === 2).map((tab) => tab.groupId)).toEqual([51, 52]);
  });

  it.each(['grey', 'blue'])('creates a missing %s repair target in the source tab window while a popup is focused', async (color) => {
    mocks.control.newGroupColor = color;
    mocks.control.windows.set(2, { id: 2, type: 'popup' });
    mocks.control.currentWindowId = 2;
    mocks.control.nextGroupId = 60;
    mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 }), netsuiteTab(2, {
      groupId: 50, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl',
    })];
    seedOwnedGroups([{ groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1, 2] }]);
    const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();
    const { preview } = await collectRepairSnapshot();
    expect(preview.movableTabs).toBe(1);

    await expect(repairCanonicalGroups(preview.digest)).resolves.toMatchObject({ repairedTabs: 1 });

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 2, createProperties: { windowId: 1 } });
    expect(mocks.control.groups.get(60)).toMatchObject({ windowId: 1, title: '12345 - SB1' });
    expect(mocks.control.tabs.find((tab) => tab.id === 1)?.groupId).toBe(50);
    expect(mocks.control.tabs.find((tab) => tab.id === 2)?.groupId).toBe(60);
    expect(mocks.control.tabs.every((tab) => tab.windowId === 1)).toBe(true);
    expect(mocks.control.currentWindowId).toBe(2);
  });

  it('preserves excluded popup ownership and pending cleanup when repairing normal groups', async () => {
    mocks.control.windows.set(2, { id: 2, type: 'popup' });
    const popupOwnedGroup = { ...ownedState().groups[0], groupId: 51, windowId: 2 };
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = {
      assignments: [{ groupId: 50, tabId: 1 }, { groupId: 51, tabId: 2 }],
      groups: [ownedState().groups[0], popupOwnedGroup], pendingCleanup: true, version: 1,
    };
    mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.groups.set(51, { id: 51, windowId: 2, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 }), netsuiteTab(2, { groupId: 51, windowId: 2 })];
    const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();
    const { preview } = await collectRepairSnapshot();

    await expect(repairCanonicalGroups(preview.digest)).resolves.toMatchObject({ repairedTabs: 0 });

    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: expect.arrayContaining([{ groupId: 50, tabId: 1 }, { groupId: 51, tabId: 2 }]),
      groups: expect.arrayContaining([ownedState().groups[0], popupOwnedGroup]),
      pendingCleanup: true, version: 1,
    });
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.control.tabs[1]?.groupId).toBe(51);
  });

  it('never adopts a reused normal-window group id from a stale popup claim', async () => {
    mocks.control.windows.set(2, { id: 2, type: 'popup' });
    mocks.control.windows.set(3, { id: 3, type: 'popup' });
    const previousGroup = { ...ownedState().groups[0], windowId: 2 };
    const preservedPopup = { ...ownedState().groups[0], groupId: 60, windowId: 3 };
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = {
      assignments: [{ groupId: 50, tabId: 1 }, { groupId: 60, tabId: 3 }],
      groups: [previousGroup, preservedPopup], pendingCleanup: true, version: 1,
    };
    // The ledger describes the former popup, but the native group now lives in
    // a normal window. A separate real popup must keep its original claim.
    mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.groups.set(60, { id: 60, windowId: 3, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 }), netsuiteTab(3, { groupId: 60, windowId: 3 })];
    const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();
    const { preview } = await collectRepairSnapshot();

    expect(preview.candidateGroups).toBe(0);
    await expect(repairCanonicalGroups(preview.digest)).resolves.toMatchObject({
      repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0,
    });

    const ledger = mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY];
    expect(ledger).toEqual({
      assignments: expect.arrayContaining([{ groupId: 50, tabId: 1 }, { groupId: 60, tabId: 3 }]),
      groups: expect.arrayContaining([previousGroup, preservedPopup]),
      pendingCleanup: true, version: 1,
    });
    const validated = sanitizeTabGroupingOwnershipState(ledger);
    expect(validated.assignments).toHaveLength(2);
    expect(validated.groups).toHaveLength(2);
    expect(validated.groups.find((group) => group.groupId === 50)?.windowId).toBe(2);
    expect(mocks.control.tabs.find((tab) => tab.id === 1)?.groupId).toBe(50);
    expect(mocks.control.tabs.find((tab) => tab.id === 3)?.groupId).toBe(60);
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
  });

  it('does not transfer a stale popup tab claim to its new personal normal-window group', async () => {
    mocks.control.windows.set(2, { id: 2, type: 'popup' });
    const preservedPopup = { ...ownedState().groups[0], groupId: 51, windowId: 2 };
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = {
      assignments: [{ groupId: 51, tabId: 2 }, { groupId: 51, tabId: 3 }],
      groups: [preservedPopup], pendingCleanup: true, version: 1,
    };
    // Tab 2 moved out of popup 51. Tab 3 still belongs to that excluded popup.
    mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.groups.set(51, { id: 51, windowId: 2, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.tabs = [netsuiteTab(2, { groupId: 50 }), netsuiteTab(3, { groupId: 51, windowId: 2 })];
    const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();
    const { preview } = await collectRepairSnapshot();

    expect(preview.candidateGroups).toBe(0);
    await expect(repairCanonicalGroups(preview.digest)).resolves.toMatchObject({
      repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0,
    });

    const ledger = mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY];
    expect(ledger).toEqual({
      assignments: expect.arrayContaining([{ groupId: 51, tabId: 2 }, { groupId: 51, tabId: 3 }]),
      groups: [preservedPopup],
      pendingCleanup: true, version: 1,
    });
    const validated = sanitizeTabGroupingOwnershipState(ledger);
    expect(validated.assignments).toHaveLength(2);
    expect(validated.groups).toHaveLength(1);
    expect(validated.assignments.find((assignment) => assignment.tabId === 2)?.groupId).toBe(51);
    expect(mocks.control.tabs.find((tab) => tab.id === 2)?.groupId).toBe(50);
    expect(mocks.control.tabs.find((tab) => tab.id === 3)?.groupId).toBe(51);
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
  });
});

describe('tab grouping runtime repair session continuity', () => {
  const NEXT_EPOCH = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const OTHER_KEY = 'synthetic.other-feature';

  async function interruptPreparedRepair(
    epochChange: 'removed' | 'changed' | 'disable' | 'native move',
    boundary: 'prepared persistence' | 'final native tab read' | 'post-ACK native tab read' | 'post-ACK epoch read' = 'prepared persistence',
  ) {
    const sourceGroup: MockGroup = { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' };
    const personalGroup: MockGroup = { id: 77, windowId: 1, title: 'Personal reference group', color: 'purple' };
    mocks.control.groups.set(50, clone(sourceGroup));
    mocks.control.groups.set(77, clone(personalGroup));
    mocks.control.nextGroupId = 60;
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 }), netsuiteTab(99, {
      groupId: 77, index: 2, url: 'https://example.invalid/personal-reference',
    })];
    // Exact synthetic provenance, not adoption inferred from a matching title.
    mocks.control.localData = {
      [TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]: { ...ownedState(), version: 2 },
      [OTHER_KEY]: { value: 'preserve durable data' },
    };
    mocks.control.sessionData[OTHER_KEY] = { value: 'preserve session data' };
    const writesAfterLoss: Array<{ area: 'local' | 'session'; operation: 'set' | 'remove'; keys: string[] }> = [];
    let interrupted = false;
    let persistedIntent: unknown;
    let localAtLoss: Record<string, unknown> | undefined;
    let sessionAtLoss: Record<string, unknown> | undefined;
    let nativeTabsAtLoss: MockTab[] | undefined;
    let nativeGroupsAtLoss: MockGroup[] | undefined;
    let mountedEntry: FeatureEntry | undefined;
    let disabling: Promise<unknown> | undefined;
    const nativePhases: string[] = [];
    const interruptAtBoundary = () => {
      const journal = parseTabGroupingRepairJournal(mocks.control.localData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
      if (!journal) throw new Error('Expected actual durable repair intent before changing the epoch.');
      expect(mocks.control.sessionData[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]).toBe(journal.sessionEpoch);
      interrupted = true;
      persistedIntent = clone(mocks.control.localData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
      if (epochChange === 'removed') delete mocks.control.sessionData[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY];
      else if (epochChange === 'changed') mocks.control.sessionData[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY] = NEXT_EPOCH;
      else if (epochChange === 'disable') {
        if (!mountedEntry) throw new Error('Expected the real mounted entry before disabling.');
        // Do not await here: onDisable queues its cleanup behind this repair.
        disabling = Promise.resolve(mountedEntry.onDisable?.({ url: '' }));
      } else {
        const tab = mocks.control.tabs.find((candidate) => candidate.id === 1)!;
        const previousIndex = tab.index;
        tab.index = 4;
        expect(mocks.listeners.tabMoved[0]).toBeTypeOf('function');
        mocks.listeners.tabMoved[0](1, { windowId: 1, fromIndex: previousIndex, toIndex: tab.index });
      }
      localAtLoss = clone(mocks.control.localData);
      sessionAtLoss = clone(mocks.control.sessionData);
      nativeTabsAtLoss = clone(mocks.control.tabs);
      nativeGroupsAtLoss = clone([...mocks.control.groups.values()]);
    };
    const localArea = {
      get: vi.fn(async (keys?: null | string | string[]): Promise<Record<string, unknown>> => {
        if (keys == null) return clone(mocks.control.localData);
        return Object.fromEntries((Array.isArray(keys) ? keys : [keys])
          .map((key) => [key, clone(mocks.control.localData[key])]));
      }),
      set: vi.fn(async (values: Record<string, unknown>): Promise<void> => {
        if (interrupted) writesAfterLoss.push({ area: 'local', operation: 'set', keys: Object.keys(values) });
        Object.assign(mocks.control.localData, clone(values));
        const journal = parseTabGroupingRepairJournal(values[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
        if (!interrupted && journal?.pending?.phase === 'prepared') {
          nativePhases.push('prepared');
          // The write applied, but continuity changes before its ACK reaches
          // the real repair journal. Its fresh verification must stop dispatch.
          if (boundary === 'prepared persistence') interruptAtBoundary();
        } else if (!interrupted && journal?.pending?.phase === 'acknowledged') {
          nativePhases.push('acknowledged');
        }
      }),
      remove: vi.fn(async (keys: string | string[]): Promise<void> => {
        const removedKeys = Array.isArray(keys) ? keys : [keys];
        if (interrupted) writesAfterLoss.push({ area: 'local', operation: 'remove', keys: removedKeys });
        for (const key of removedKeys) delete mocks.control.localData[key];
      }),
    } satisfies BrowserSessionStorageArea;
    mocks.browserMock.storage.local = localArea;
    const sessionSet = mocks.browserMock.storage.session.set.getMockImplementation()!;
    const sessionRemove = mocks.browserMock.storage.session.remove.getMockImplementation()!;
    const sessionGet = mocks.browserMock.storage.session.get.getMockImplementation()!;
    mocks.browserMock.storage.session.set.mockImplementation(async (values: Record<string, unknown>) => {
      if (interrupted) writesAfterLoss.push({ area: 'session', operation: 'set', keys: Object.keys(values) });
      await sessionSet(values);
    });
    mocks.browserMock.storage.session.remove.mockImplementation(async (keys: string | string[]) => {
      if (interrupted) writesAfterLoss.push({ area: 'session', operation: 'remove', keys: Array.isArray(keys) ? keys : [keys] });
      await sessionRemove(keys);
    });
    mocks.browserMock.storage.session.get.mockImplementation(async (keys?: string | string[]) => {
      const snapshot = await sessionGet(keys);
      const requested = Array.isArray(keys) ? keys : [keys];
      if (!interrupted && boundary === 'post-ACK epoch read'
        && requested.includes(TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY)
        && nativePhases.at(-1) === 'post-ACK group verified') {
        const journal = parseTabGroupingRepairJournal(mocks.control.localData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
        expect(snapshot[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]).toBe(journal?.sessionEpoch);
        nativePhases.push('post-ACK epoch read');
        interruptAtBoundary();
      }
      return snapshot;
    });
    const getWindow = mocks.browserMock.windows.get.getMockImplementation()!;
    const getGroup = mocks.browserMock.tabGroups.get.getMockImplementation()!;
    const getTab = mocks.browserMock.tabs.get.getMockImplementation()!;
    mocks.browserMock.windows.get.mockImplementation(async (windowId: number) => {
      const snapshot = await getWindow(windowId);
      if (!interrupted && windowId === 1 && boundary === 'final native tab read') {
        if (nativePhases.at(-1) === 'prepared') nativePhases.push('initial window');
        else if (nativePhases.at(-1) === 'initial source') nativePhases.push('final window');
      }
      return snapshot;
    });
    mocks.browserMock.tabGroups.get.mockImplementation(async (groupId: number) => {
      const snapshot = await getGroup(groupId);
      if (!interrupted && groupId === 50 && boundary === 'final native tab read') {
        if (nativePhases.at(-1) === 'initial tab') nativePhases.push('initial source');
        else if (nativePhases.at(-1) === 'final window') nativePhases.push('final source');
      } else if (!interrupted && groupId === 60 && boundary === 'post-ACK epoch read'
        && nativePhases.at(-1) === 'post-ACK native tab read') {
        nativePhases.push('post-ACK group verified');
      }
      return snapshot;
    });
    mocks.browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      const snapshot = await getTab(tabId);
      if (!interrupted && tabId === 1) {
        if (boundary === 'final native tab read' && nativePhases.at(-1) === 'initial window') {
          nativePhases.push('initial tab');
        } else if ((boundary === 'final native tab read' && nativePhases.at(-1) === 'final source')
          || (boundary === 'post-ACK native tab read' && nativePhases.at(-1) === 'acknowledged')) {
          nativePhases.push(boundary);
          // Return an unchanged native snapshot while the separate session
          // identity disappears/changes before the awaited GET resolves.
          interruptAtBoundary();
        } else if (boundary === 'post-ACK epoch read' && nativePhases.at(-1) === 'acknowledged') {
          nativePhases.push('post-ACK native tab read');
        }
      }
      return snapshot;
    });

    const { entry } = await loadEntry(); activeEntry = entry;
    mountedEntry = entry;
    await entry.onEnable?.({ url: '' });
    // Only explicit repair is under test; no automatic tab event is emitted.
    mocks.control.tabs[0]!.url = 'https://12345-sb1.app.netsuite.com/app/center/card.nl';
    const nativeTabs = clone(mocks.control.tabs);
    const scan = await dispatchRepairRequest({ action: 'scan' });
    if (scan.action !== 'scan' || !scan.ok) throw new Error('Expected the real initial repair scan.');
    expect(scan.preview.movableTabs).toBe(1);
    expect(scan.recoveryBlocked).toBe(false);

    const repair = await dispatchRepairRequest({ action: 'repair', expectedDigest: scan.preview.digest });
    if (disabling) { await disabling; activeEntry = undefined; }

    expect(interrupted, `The ${epochChange} intervention must occur at ${boundary}.`).toBe(true);
    const afterAcknowledgement = boundary === 'post-ACK native tab read' || boundary === 'post-ACK epoch read';
    expect(repair).toMatchObject({ action: 'repair', ok: false,
      outcome: afterAcknowledgement ? 'uncertain' : 'refused', recoveryBlocked: true,
      confirmed: { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 } });
    expect(parseTabGroupingRepairJournal(persistedIntent)?.pending).toMatchObject({ kind: 'create',
      phase: afterAcknowledgement ? 'acknowledged' : 'prepared' });
    expect(localAtLoss).toBeDefined();
    expect(sessionAtLoss).toBeDefined();
    return { entry, persistedIntent, localAtLoss, sessionAtLoss, sourceGroup, personalGroup, nativeTabs, writesAfterLoss,
      nativeTabsAtLoss, nativeGroupsAtLoss, nativePhases };
  }

  function expectNativeAndIntentUnchanged(fixture: Awaited<ReturnType<typeof interruptPreparedRepair>>): void {
    expect(mocks.control.tabs).toEqual(fixture.nativeTabs);
    expect([...mocks.control.groups.values()]).toEqual([fixture.sourceGroup, fixture.personalGroup]);
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.control.localData).toEqual(fixture.localAtLoss);
    expect(mocks.control.localData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]).toEqual(fixture.persistedIntent);
    expect(fixture.writesAfterLoss).toEqual([]);
  }

  it.each(['removed', 'changed'] as const)(
    'refuses native repair dispatch and same-worker recovery after the epoch is %s during prepared persistence', async (epochChange) => {
      const fixture = await interruptPreparedRepair(epochChange);
      expectNativeAndIntentUnchanged(fixture);
      expect(mocks.control.sessionData).toEqual(fixture.sessionAtLoss);

      // These are real UI request/response barriers, not direct journal calls.
      // Repeated explicit scans must not regenerate, rebind or erase evidence.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await expect(dispatchRepairRequest({ action: 'scan' })).resolves.toMatchObject({
          action: 'scan', ok: true, recoveryBlocked: true,
        });
        expectNativeAndIntentUnchanged(fixture);
        expect(mocks.control.sessionData).toEqual(fixture.sessionAtLoss);
      }
    },
  );

  it.each(['absent', 'replacement'] as const)(
    'keeps a preserved durable repair blocked in a fresh worker with an %s session epoch', async (newSession) => {
      const fixture = await interruptPreparedRepair('removed');
      await fixture.entry.onDisable?.({ url: '' }); activeEntry = undefined;
      expect(mocks.listeners.runtimeMessage).toHaveLength(0);
      expectNativeAndIntentUnchanged(fixture);
      // Model a fresh browser session while preserving actual durable intent.
      // loadEntry resets module instances, including both epoch/journal caches.
      mocks.control.sessionData = {
        [OTHER_KEY]: { value: 'preserve new session data' },
        ...(newSession === 'replacement' ? { [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]: NEXT_EPOCH } : {}),
      };
      const newSessionBefore = clone(mocks.control.sessionData);
      const { entry } = await loadEntry(); activeEntry = entry;
      await entry.onEnable?.({ url: '' });
      expectNativeAndIntentUnchanged(fixture);
      expect(mocks.control.sessionData).toEqual(newSessionBefore);

      const scan = await dispatchRepairRequest({ action: 'scan' });
      expect(scan).toMatchObject({ action: 'scan', ok: true, recoveryBlocked: true });
      if (scan.action !== 'scan' || !scan.ok) throw new Error('Expected the real blocked fresh-worker scan.');
      await expect(dispatchRepairRequest({ action: 'repair', expectedDigest: scan.preview.digest })).resolves.toMatchObject({
        action: 'repair', ok: false, outcome: 'refused', recoveryBlocked: true,
        confirmed: { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 },
      });
      expectNativeAndIntentUnchanged(fixture);
      expect(mocks.control.sessionData).toEqual(newSessionBefore);
    },
  );

  it.each(['removed', 'changed'] as const)(
    'refuses dispatch after the epoch is %s in the final native tab read after prepared intent', async (epochChange) => {
      const fixture = await interruptPreparedRepair(epochChange, 'final native tab read');
      expect(fixture.nativePhases).toEqual([
        'prepared', 'initial window', 'initial tab', 'initial source', 'final window', 'final source', 'final native tab read',
      ]);
      expectNativeAndIntentUnchanged(fixture);
      expect(mocks.control.sessionData).toEqual(fixture.sessionAtLoss);
      await expect(dispatchRepairRequest({ action: 'scan' })).resolves.toMatchObject({
        action: 'scan', ok: true, recoveryBlocked: true,
      });
      expectNativeAndIntentUnchanged(fixture);
      expect(mocks.control.sessionData).toEqual(fixture.sessionAtLoss);
    },
  );

  it.each(['removed', 'changed'] as const)(
    'retains native ACK evidence without committing ownership after the epoch is %s in the post-ACK tab read', async (epochChange) => {
      const fixture = await interruptPreparedRepair(epochChange, 'post-ACK native tab read');
      expect(fixture.nativePhases).toEqual(['prepared', 'acknowledged', 'post-ACK native tab read']);
      expect(mocks.browserMock.tabs.group).toHaveBeenCalledExactlyOnceWith({ tabIds: 1, createProperties: { windowId: 1 } });
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expect(mocks.control.tabs).toEqual(fixture.nativeTabsAtLoss);
      expect(mocks.control.tabs[0]?.groupId).toBe(60);
      expect([...mocks.control.groups.values()]).toEqual(fixture.nativeGroupsAtLoss);
      expect(mocks.control.groups.get(60)).toEqual({ id: 60, windowId: 1, title: '', color: 'grey' });
      expect(mocks.control.groups.get(77)).toEqual(fixture.personalGroup);
      expect(mocks.control.tabs.find((tab) => tab.id === 99)).toEqual(fixture.nativeTabs.find((tab) => tab.id === 99));
      expect(parseTabGroupingRepairJournal(fixture.persistedIntent)?.pending).toMatchObject({
        kind: 'create', phase: 'acknowledged', createdGroupId: 60,
        afterOwnership: {
          assignments: [{ groupId: 60, tabId: 1 }],
          groups: [expect.objectContaining({ groupId: 60, expectedTitle: '__NSP_UNNAMED_NEW_GROUP__' })],
        },
      });
      expect(mocks.control.localData[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]).toEqual({ ...ownedState(), version: 2 });
      expect(mocks.control.localData).toEqual(fixture.localAtLoss);
      expect(mocks.control.sessionData).toEqual(fixture.sessionAtLoss);
      expect(fixture.writesAfterLoss).toEqual([]);

      await expect(dispatchRepairRequest({ action: 'scan' })).resolves.toMatchObject({
        action: 'scan', ok: true, recoveryBlocked: true,
      });
      expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expect(mocks.control.localData).toEqual(fixture.localAtLoss);
      expect(mocks.control.sessionData).toEqual(fixture.sessionAtLoss);
      expect(mocks.control.tabs).toEqual(fixture.nativeTabsAtLoss);
      expect([...mocks.control.groups.values()]).toEqual(fixture.nativeGroupsAtLoss);
      expect(fixture.writesAfterLoss).toEqual([]);
    },
  );

  it.each(['disable', 'native move'] as const)(
    'retains ACK without a new ownership write or checkpoint after %s during the final unchanged epoch read', async (intervention) => {
      const fixture = await interruptPreparedRepair(intervention, 'post-ACK epoch read');
      expect(fixture.nativePhases).toEqual([
        'prepared', 'acknowledged', 'post-ACK native tab read', 'post-ACK group verified', 'post-ACK epoch read',
      ]);
      const journal = parseTabGroupingRepairJournal(fixture.persistedIntent);
      expect(journal?.pending).toMatchObject({ kind: 'create', phase: 'acknowledged', createdGroupId: 60 });
      expect(journal?.confirmed).toEqual({ repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 });
      expect(mocks.control.sessionData[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]).toBe(journal?.sessionEpoch);
      expect(mocks.browserMock.tabs.group).toHaveBeenCalledExactlyOnceWith({ tabIds: 1, createProperties: { windowId: 1 } });
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expect(mocks.control.localData[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]).toEqual({ ...ownedState(), version: 2 });
      expect(mocks.control.localData).toEqual(fixture.localAtLoss);
      expect(mocks.control.sessionData).toEqual(fixture.sessionAtLoss);
      expect(fixture.writesAfterLoss).toEqual([]);
      expect(mocks.control.tabs).toEqual(fixture.nativeTabsAtLoss);
      expect([...mocks.control.groups.values()]).toEqual(fixture.nativeGroupsAtLoss);
      expect(mocks.control.groups.get(77)).toEqual(fixture.personalGroup);
      expect(mocks.control.tabs.find((tab) => tab.id === 99)).toEqual(fixture.nativeTabs.find((tab) => tab.id === 99));
      if (intervention === 'disable') {
        expect(mocks.listeners.runtimeMessage).toHaveLength(0);
        expect(mocks.listeners.tabMoved).toHaveLength(0);
      } else {
        expect(mocks.control.tabs.find((tab) => tab.id === 1)?.index).toBe(4);
        expect(mocks.listeners.tabMoved[0]).toBeTypeOf('function');
      }
    },
  );
});

describe('tab grouping runtime repair recovery', () => {
  it.each(['group-rename', 'tab-move'] as const)(
    'refuses detachment when a native %s arrives during the final tab read', async (change) => {
      mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
      mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
      seedOwnedGroups([{ groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1] }]);
      const { entry } = await loadEntry(); activeEntry = entry;
      await entry.onEnable?.({ url: '', settings: { detachNonNetSuiteTabs: true } });
      mocks.control.tabs[0]!.url = 'https://example.com/reference';
      const scan = await dispatchRepairRequest({ action: 'scan', detachNonNetSuiteTabs: true });
      if (scan.action !== 'scan' || !scan.ok) throw new Error('Expected a valid scan');
      const nativeGet = mocks.browserMock.tabs.get.getMockImplementation()!;
      let changed = false;
      mocks.browserMock.tabs.get.mockImplementation(async (tabId: number) => {
        const snapshot = await nativeGet(tabId);
        const pending = parseTabGroupingRepairJournal(mocks.control.sessionData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY])?.pending;
        if (!changed && pending?.phase === 'prepared') {
          changed = true;
          if (change === 'group-rename') {
            const group = mocks.control.groups.get(50)!;
            group.title = 'Personal browser group';
            mocks.listeners.groupUpdated[0]?.(clone(group));
          } else {
            mocks.control.tabs[0]!.index = 4;
            mocks.listeners.tabMoved[0]?.(1, { windowId: 1, fromIndex: 1, toIndex: 4 });
          }
        }
        return snapshot;
      });

      await expect(dispatchRepairRequest({ action: 'repair', expectedDigest: scan.preview.digest, detachNonNetSuiteTabs: true }))
        .resolves.toMatchObject({ action: 'repair', ok: false, outcome: 'refused', recoveryBlocked: true });

      expect(changed).toBe(true);
      expect(mocks.control.tabs[0]!.groupId).toBe(50);
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    },
  );

  it.each(['create', 'join', 'detach'] as const)(
    'reports %s as refused when final validation fails before native dispatch, without spurious opt-outs', async (kind) => {
      mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
      mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
      const claims = [{ groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1] }];
      if (kind === 'join') {
        mocks.control.groups.set(51, { id: 51, windowId: 1, title: '12345 - SB1', color: 'yellow' });
        mocks.control.tabs.push(netsuiteTab(2, { groupId: 51, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl' }));
        claims.push({ groupId: 51, bucketKey: '12345:SB1', tabIds: [2] });
      }
      seedOwnedGroups(claims);
      const { entry } = await loadEntry(); activeEntry = entry;
      const detachNonNetSuiteTabs = kind === 'detach';
      await entry.onEnable?.({ url: '', settings: { detachNonNetSuiteTabs } });
      mocks.control.tabs[0]!.url = detachNonNetSuiteTabs
        ? 'https://example.com/reference' : 'https://12345-sb1.app.netsuite.com/app/center/card.nl';
      const before = clone(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]);
      const scan = await dispatchRepairRequest({ action: 'scan', detachNonNetSuiteTabs });
      if (scan.action !== 'scan' || !scan.ok) throw new Error('Expected the real scan response');
      let validationFailed = false;
      const nativeGet = mocks.browserMock.tabs.get.getMockImplementation()!;
      mocks.browserMock.tabs.get.mockImplementation(async (tabId: number) => {
        const journal = parseTabGroupingRepairJournal(mocks.control.sessionData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
        if (!validationFailed && journal?.pending?.phase === 'prepared') {
          validationFailed = true;
          throw new Error('Final target read temporarily unavailable before dispatch');
        }
        return await nativeGet(tabId);
      });

      const result = await dispatchRepairRequest({ action: 'repair', expectedDigest: scan.preview.digest, detachNonNetSuiteTabs });

      expect(validationFailed).toBe(true);
      expect(result).toMatchObject({ action: 'repair', ok: false, outcome: 'refused', recoveryBlocked: true,
        confirmed: { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 } });
      expect(parseTabGroupingRepairJournal(mocks.control.sessionData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY])?.pending).toBeNull();
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(before);
      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();

      await expect(dispatchRepairRequest({ action: 'scan', detachNonNetSuiteTabs }))
        .resolves.toMatchObject({ action: 'scan', ok: true, recoveryBlocked: false });
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(before);
      expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY);
    },
  );

  it('retains a recovery blocker when cancelling a known non-dispatched operation cannot persist', async () => {
    mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    seedOwnedGroups([{ groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1] }]);
    const { entry } = await loadEntry(); activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    mocks.control.tabs[0]!.url = 'https://12345-sb1.app.netsuite.com/app/center/card.nl';
    const before = clone(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]);
    const scan = await dispatchRepairRequest({ action: 'scan' });
    if (scan.action !== 'scan' || !scan.ok) throw new Error('Expected the real scan response');
    let prepared = false;
    let cancellationFailed = false;
    const nativeSet = mocks.browserMock.storage.session.set.getMockImplementation()!;
    mocks.browserMock.storage.session.set.mockImplementation(async (values: Record<string, unknown>) => {
      const journal = parseTabGroupingRepairJournal(values[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
      if (journal?.pending?.phase === 'prepared') prepared = true;
      else if (prepared && journal?.pending === null) {
        cancellationFailed = true;
        throw new Error('Unable to confirm non-dispatch');
      }
      await nativeSet(values);
    });
    const nativeGet = mocks.browserMock.tabs.get.getMockImplementation()!;
    mocks.browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      if (prepared) throw new Error('Target read unavailable before dispatch');
      return await nativeGet(tabId);
    });

    const result = await dispatchRepairRequest({ action: 'repair', expectedDigest: scan.preview.digest });

    expect(cancellationFailed).toBe(true);
    expect(result).toMatchObject({ action: 'repair', ok: false, outcome: 'refused', recoveryBlocked: true });
    expect(parseTabGroupingRepairJournal(mocks.control.sessionData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY])?.pending?.phase).toBe('prepared');
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(before);
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
  });

  it.each(['detach', 'join'] as const)(
    'recovers the exact before-claim after acknowledged %s did not change native tabs', async (kind) => {
      const before = await seedUnappliedAcknowledgedRepair(kind);
      const { entry } = await loadEntry(); activeEntry = entry;
      await entry.onEnable?.({ url: '', settings: { detachNonNetSuiteTabs: kind === 'detach' } });

      const response = await dispatchRepairRequest({ action: 'scan', detachNonNetSuiteTabs: kind === 'detach' });

      expect(response).toMatchObject({ action: 'scan', ok: true, recoveryBlocked: false });
      const restored = sanitizeTabGroupingOwnershipState(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]);
      expect(restored.assignments).toHaveLength(before.assignments.length);
      expect(restored.assignments).toEqual(expect.arrayContaining(before.assignments));
      expect(restored.groups).toHaveLength(before.groups.length);
      expect(restored.groups).toEqual(expect.arrayContaining(before.groups));
      expect(mocks.control.tabs[0]?.groupId).toBe(50);
      expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY);
      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    },
  );

  it.each([
    { surface: 'tabs', persistent: false },
    { surface: 'groups', persistent: false },
    { surface: 'tabs', persistent: true },
    { surface: 'groups', persistent: true },
  ] as const)(
    'keeps recovery blocked when its $surface read fails (persistent=$persistent)', async ({ surface, persistent }) => {
      const before = await seedUnappliedAcknowledgedRepair('join');
      const journalBefore = clone(mocks.control.sessionData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
      const { entry } = await loadEntry(); activeEntry = entry;
      await entry.onEnable?.({ url: '' });
      const query = surface === 'tabs' ? mocks.browserMock.tabs.query : mocks.browserMock.tabGroups.query;
      if (persistent) query.mockRejectedValue(new Error('Native recovery read unavailable'));
      else query.mockRejectedValueOnce(new Error('Native recovery read unavailable'));

      const response = await dispatchRepairRequest({ action: 'scan' });

      expect(response).toMatchObject({ action: 'scan', ok: !persistent, recoveryBlocked: true });
      expect(mocks.control.sessionData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]).toEqual(journalBefore);
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(before);
      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    },
  );

  it('journals a returned creation id before a verification GET fails and recovers without repeating creation', async () => {
    mocks.control.nextGroupId = 60;
    mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    seedOwnedGroups([{ groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1] }]);
    const { entry } = await loadEntry(); activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    // Change native state without an automatic event: this case targets the
    // explicit repair boundary, after the real ownership store has loaded.
    mocks.control.tabs[0]!.url = 'https://12345-sb1.app.netsuite.com/app/center/card.nl';
    const before = clone(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]);
    const scan = await dispatchRepairRequest({ action: 'scan' });
    if (scan.action !== 'scan' || !scan.ok) throw new Error('Expected a valid initial scan');
    expect(scan.preview.movableTabs).toBe(1);
    const nativeGroup = mocks.browserMock.tabs.group.getMockImplementation()!;
    const nativeGet = mocks.browserMock.tabs.get.getMockImplementation()!;
    let creationReturned = false;
    let verificationFailed = false;
    let journalAtVerification: unknown;
    mocks.browserMock.tabs.group.mockImplementation(async (options) => {
      const result = await nativeGroup(options);
      creationReturned = true;
      return result;
    });
    mocks.browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      if (creationReturned && !verificationFailed) {
        verificationFailed = true;
        journalAtVerification = clone(mocks.control.sessionData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
        throw new Error('Post-creation verification unavailable');
      }
      return await nativeGet(tabId);
    });

    const repair = await dispatchRepairRequest({ action: 'repair', expectedDigest: scan.preview.digest });

    expect(repair).toMatchObject({
      action: 'repair', ok: false, outcome: 'uncertain', recoveryBlocked: true,
      confirmed: { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 },
    });
    expect(verificationFailed).toBe(true);
    expect(parseTabGroupingRepairJournal(journalAtVerification)?.pending).toMatchObject({
      kind: 'create', phase: 'acknowledged', createdGroupId: 60,
      afterOwnership: {
        assignments: [{ groupId: 60, tabId: 1 }],
        groups: [expect.objectContaining({ groupId: 60, expectedTitle: '__NSP_UNNAMED_NEW_GROUP__' })],
      },
    });
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(before);
    expect(mocks.control.tabs[0]?.groupId).toBe(60);

    const recovery = await dispatchRepairRequest({ action: 'scan' });

    expect(recovery).toMatchObject({ action: 'scan', ok: true, recoveryBlocked: false });
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toMatchObject({
      assignments: [{ groupId: 60, tabId: 1 }],
      groups: [expect.objectContaining({ groupId: 60, expectedTitle: '__NSP_UNNAMED_NEW_GROUP__' })],
    });
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
  });

  it.each(['group-change', 'move', 'attach', 'detach'] as const)(
    'invalidates pending recovery when a native tab %s event arrives during its snapshot', async (eventKind) => {
      await seedUnappliedAcknowledgedRepair('join');
      const journalBefore = clone(mocks.control.sessionData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
      const { entry } = await loadEntry(); activeEntry = entry;
      await entry.onEnable?.({ url: '' });
      const beforeTabs = clone(mocks.control.tabs);
      let releaseRead: (() => void) | undefined;
      let readStarted = false;
      const gate = new Promise<void>((resolve) => { releaseRead = resolve; });
      mocks.browserMock.tabs.query.mockImplementationOnce(async () => {
        readStarted = true;
        await gate;
        return beforeTabs;
      });
      const recovery = dispatchRepairRequest({ action: 'scan' });
      await vi.waitFor(() => expect(readStarted).toBe(true));
      if (eventKind === 'group-change') {
        mocks.control.groups.set(77, { id: 77, windowId: 1, title: 'Personal group', color: 'purple' });
        mocks.control.tabs[0]!.groupId = 77;
        mocks.listeners.tabUpdated[0]?.(1, { groupId: 77 }, clone(mocks.control.tabs[0]!));
      } else if (eventKind === 'move') {
        mocks.control.tabs[0]!.index = 3;
        mocks.listeners.tabMoved[0]?.(1, { windowId: 1, fromIndex: 1, toIndex: 3 });
      } else {
        mocks.control.windows.set(2, { id: 2, type: 'normal' });
        mocks.control.tabs[0]!.windowId = 2;
        mocks.control.tabs[0]!.groupId = -1;
        if (eventKind === 'attach') mocks.listeners.tabAttached[0]?.(1, { newWindowId: 2, newPosition: 0 });
        else mocks.listeners.tabDetached[0]?.(1, { oldWindowId: 1, oldPosition: 1 });
      }
      releaseRead?.();

      await expect(recovery).resolves.toMatchObject({ action: 'scan', ok: true, recoveryBlocked: true });

      expect(mocks.control.sessionData[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]).toEqual(journalBefore);
      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    },
  );

  it('removes the exact runtime and tab-layout listeners on disable', async () => {
    const { entry } = await loadEntry(); activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    const registered = [
      { event: mocks.browserMock.runtime.onMessage, listener: mocks.listeners.runtimeMessage[0] },
      { event: mocks.browserMock.tabs.onMoved, listener: mocks.listeners.tabMoved[0] },
      { event: mocks.browserMock.tabs.onAttached, listener: mocks.listeners.tabAttached[0] },
      { event: mocks.browserMock.tabs.onDetached, listener: mocks.listeners.tabDetached[0] },
    ];
    for (const registration of registered) expect(registration.listener).toBeTypeOf('function');

    await entry.onDisable?.({ url: '' }); activeEntry = undefined;

    for (const registration of registered) {
      expect(registration.event.removeListener).toHaveBeenCalledTimes(1);
      expect(registration.event.removeListener).toHaveBeenCalledWith(registration.listener);
    }
    for (const bucket of Object.values(mocks.listeners)) expect(bucket).toHaveLength(0);
  });
});

describe('tab grouping ownership', () => {
  it('persists ownership durably while keeping manual opt-outs session scoped', async () => {
    const durableData: Record<string, unknown> = {};
    const sessionData: Record<string, unknown> = {};
    const area = (data: Record<string, unknown>) => ({
      get: async (keys?: null | string | string[]) => typeof keys === 'string'
        ? { [keys]: clone(data[keys]) }
        : clone(data),
      remove: async (keys: string | string[]) => {
        for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key];
      },
      set: async (values: Record<string, unknown>) => { Object.assign(data, clone(values)); },
    });
    const store = new TabGroupingOwnershipStore(area(sessionData), area(durableData));
    await store.write({
      assignments: ownedState().assignments.map((entry) => ({ ...entry })),
      groups: ownedState().groups.map((entry) => ({ ...entry })),
      manualOptOuts: [{ tabId: 7, windowId: 1 }],
      version: 1,
    });

    expect(durableData[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: ownedState().assignments,
      groups: ownedState().groups,
      version: 2,
    });
    expect(sessionData[TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY]).toEqual([{ tabId: 7, windowId: 1 }]);
    expect(sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);

    const restarted = new TabGroupingOwnershipStore(area(sessionData), area(durableData));
    expect(await restarted.read()).toEqual({
      ...ownedState(),
      manualOptOuts: [{ tabId: 7, windowId: 1 }],
    });
  });

  it('loads a legacy session ledger without adopting it into durable storage', async () => {
    const durableData: Record<string, unknown> = {};
    const sessionData: Record<string, unknown> = { [TAB_GROUPING_OWNERSHIP_STORAGE_KEY]: ownedState() };
    const area = (data: Record<string, unknown>) => ({
      get: async (keys?: null | string | string[]) => typeof keys === 'string'
        ? { [keys]: clone(data[keys]) }
        : clone(data),
      remove: async () => undefined,
      set: async (values: Record<string, unknown>) => { Object.assign(data, clone(values)); },
    });
    const store = new TabGroupingOwnershipStore(area(sessionData), area(durableData));

    expect(await store.read()).toEqual(ownedState());
    expect(durableData).not.toHaveProperty(TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY);
  });

  it('migrates a legacy ledger only after exact native group and tab validation', async () => {
    const localArea = {
      get: vi.fn(async (keys?: string | string[]) => typeof keys === 'string'
        ? { [keys]: clone(mocks.control.localData[keys]) }
        : clone(mocks.control.localData)),
      remove: vi.fn(async (keys: string | string[]) => {
        for (const key of Array.isArray(keys) ? keys : [keys]) delete mocks.control.localData[key];
      }),
      set: vi.fn(async (values: Record<string, unknown>) => {
        Object.assign(mocks.control.localData, clone(values));
      }),
    };
    mocks.browserMock.storage.local = localArea;
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.control.localData[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: ownedState().assignments,
      groups: ownedState().groups,
      version: 2,
    });
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
  });

  it('abandons a reused legacy group id without adopting the native group by title', async () => {
    const localArea = {
      get: vi.fn(async (keys?: string | string[]) => typeof keys === 'string'
        ? { [keys]: clone(mocks.control.localData[keys]) }
        : clone(mocks.control.localData)),
      remove: vi.fn(async (keys: string | string[]) => {
        for (const key of Array.isArray(keys) ? keys : [keys]) delete mocks.control.localData[key];
      }),
      set: vi.fn(async (values: Record<string, unknown>) => {
        Object.assign(mocks.control.localData, clone(values));
      }),
    };
    mocks.browserMock.storage.local = localArea;
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'red',
      id: 50,
      title: 'USER RENAMED GROUP',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.control.localData[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [],
      groups: [],
      version: 2,
    });
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
  });

  it('recognizes both td and tstdrv demo hosts as TSTDRV', async () => {
    const { toTabGroupingEnvironment } = await loadEntry();

    expect(toTabGroupingEnvironment('td3050000.app.netsuite.com')).toEqual({
      account: '3050000',
      env: 'TSTDRV',
    });
    expect(toTabGroupingEnvironment('tstdrv123.app.netsuite.com')).toEqual({
      account: '123',
      env: 'TSTDRV',
    });
  });

  it('creates, records, and cleans only its own group assignment', async () => {
    mocks.control.tabs = [netsuiteTab(1)];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.permissions.contains).toHaveBeenCalledWith({
      permissions: ['tabGroups'],
    });
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, {
      color: 'grey',
      title: '3050000 - TSTDRV',
    });
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(
      ownedState(),
    );

    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
  });

  it('never adopts or cleans a user group, even when its title collides', async () => {
    mocks.control.groups.set(7, {
      color: 'grey',
      id: 7,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 7 })];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });
    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(7);
  });

  it('restores a same-session ledger and reuses only its recorded group', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState(50, [1]);
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.groups.set(7, {
      color: 'grey',
      id: 7,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [
      netsuiteTab(1, { groupId: 50 }),
      netsuiteTab(2),
    ];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({
      groupId: 50,
      tabIds: 2,
    });
    expect(mocks.control.tabs[1]?.groupId).toBe(50);
  });

  it('preserves a manually ungrouped tab for the session while grouping new tabs', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    const optedOutTab = netsuiteTab(1, { groupId: 50 });
    mocks.control.tabs = [optedOutTab];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });
    optedOutTab.groupId = -1;
    mocks.listeners.tabUpdated[0]?.(1, { groupId: -1 }, optedOutTab);

    await vi.waitFor(() => {
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
        assignments: [],
        groups: [],
        manualOptOuts: [{ tabId: 1, windowId: 1 }],
        version: 1,
      });
    });

    const readsBeforeNavigation = mocks.browserMock.tabs.get.mock.calls.length;
    mocks.listeners.tabActivated[0]?.({ tabId: 1 });
    mocks.listeners.tabUpdated[0]?.(1, { status: 'complete' }, optedOutTab);
    await vi.waitFor(() => {
      expect(mocks.browserMock.tabs.get.mock.calls.length)
        .toBeGreaterThanOrEqual(readsBeforeNavigation + 2);
    });
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();

    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [],
      groups: [],
      manualOptOuts: [{ tabId: 1, windowId: 1 }],
      version: 1,
    });

    const newTab = netsuiteTab(2);
    mocks.control.tabs = [optedOutTab, newTab];
    vi.clearAllMocks();
    const { entry: restartedEntry } = await loadEntry();
    activeEntry = restartedEntry;
    await restartedEntry.onEnable?.({ url: '' });

    expect(optedOutTab.groupId).toBe(-1);
    expect(newTab.groupId).toBe(50);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 2, createProperties: { windowId: 1 } });
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      ...ownedState(50, [2]),
      manualOptOuts: [{ tabId: 1, windowId: 1 }],
    });

    mocks.control.tabs = [newTab];
    mocks.listeners.tabRemoved[0]?.(1, { windowId: 1 });
    await vi.waitFor(() => {
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(
        ownedState(50, [2]),
      );
    });
  });

  it.each(['group-removed-first', 'tab-updated-first'] as const)(
    'preserves a manual opt-out when %s',
    async (eventOrder) => {
      mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
      const group = {
        color: 'grey',
        id: 50,
        title: '3050000 - TSTDRV',
        windowId: 1,
      };
      mocks.control.groups.set(50, group);
      const tab = netsuiteTab(1, { groupId: 50 });
      mocks.control.tabs = [tab];
      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({ url: '' });
      vi.clearAllMocks();

      tab.groupId = -1;
      mocks.control.groups.delete(50);
      if (eventOrder === 'group-removed-first') {
        mocks.listeners.groupRemoved[0]?.(group);
        mocks.listeners.tabUpdated[0]?.(1, { groupId: -1 }, tab);
      } else {
        mocks.listeners.tabUpdated[0]?.(1, { groupId: -1 }, tab);
        mocks.listeners.groupRemoved[0]?.(group);
      }

      await vi.waitFor(() => {
        expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
          assignments: [],
          groups: [],
          manualOptOuts: [{ tabId: 1, windowId: 1 }],
          version: 1,
        });
      });

      const readsBeforeNavigation = mocks.browserMock.tabs.get.mock.calls.length;
      mocks.listeners.tabUpdated[0]?.(1, { status: 'complete' }, tab);
      await vi.waitFor(() => {
        expect(mocks.browserMock.tabs.get.mock.calls.length)
          .toBeGreaterThan(readsBeforeNavigation);
      });
      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    },
  );

  it.each(['group-removed-first', 'tab-removed-first'] as const)(
    'does not tombstone a closed tab when %s',
    async (eventOrder) => {
      mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
      const group = {
        color: 'grey',
        id: 50,
        title: '3050000 - TSTDRV',
        windowId: 1,
      };
      mocks.control.groups.set(50, group);
      mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({ url: '' });

      mocks.control.tabs = [];
      mocks.control.groups.delete(50);
      if (eventOrder === 'group-removed-first') {
        mocks.listeners.groupRemoved[0]?.(group);
        mocks.listeners.tabRemoved[0]?.(1, { windowId: 1 });
      } else {
        mocks.listeners.tabRemoved[0]?.(1, { windowId: 1 });
        mocks.listeners.groupRemoved[0]?.(group);
      }

      await vi.waitFor(() => {
        expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
          assignments: [],
          groups: [],
          version: 1,
        });
      });
    },
  );

  it('does not apply a stale opt-out when a tab id belongs to another window', async () => {
    mocks.control.windows.set(2, { id: 2, type: 'normal' });
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = {
      assignments: [],
      groups: [],
      manualOptOuts: [{ tabId: 1, windowId: 1 }],
      version: 1,
    };
    mocks.control.tabs = [netsuiteTab(1, { windowId: 2 })];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 2 } });
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [{ groupId: 50, tabId: 1 }],
      groups: [{
        bucketKey: '3050000:TSTDRV',
        expectedColor: 'grey',
        expectedTitle: '3050000 - TSTDRV',
        groupId: 50,
        windowId: 2,
      }],
      version: 1,
    });
  });

  it('leaves moved and manually added tabs untouched during cleanup', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState(50, [1, 2]);
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.groups.set(77, {
      color: 'blue',
      id: 77,
      title: 'User group',
      windowId: 1,
    });
    mocks.control.tabs = [
      netsuiteTab(1, { groupId: 50 }),
      netsuiteTab(2, { groupId: 77 }),
      netsuiteTab(3, { groupId: 50 }),
    ];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });
    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(mocks.control.tabs.find((tab) => tab.id === 2)?.groupId).toBe(77);
    expect(mocks.control.tabs.find((tab) => tab.id === 3)?.groupId).toBe(50);
  });

  it('moves only the owned tab when it navigates to another account bucket', async () => {
    mocks.control.nextGroupId = 51;
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState(50, [1, 2]);
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [
      netsuiteTab(1, {
        groupId: 50,
        url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl',
      }),
      netsuiteTab(2, { groupId: 50 }),
    ];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(51, {
      color: 'yellow',
      title: '12345 - SB1',
    });
    expect(mocks.control.tabs.find((tab) => tab.id === 2)?.groupId).toBe(50);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [
        { groupId: 50, tabId: 2 },
        { groupId: 51, tabId: 1 },
      ],
      groups: [
        ownedState(50, [2]).groups[0],
        {
          bucketKey: '12345:SB1',
          expectedColor: 'yellow',
          expectedTitle: '12345 - SB1',
          groupId: 51,
          windowId: 1,
        },
      ],
      version: 1,
    });
  });

  it('relinquishes a group changed by the user instead of cleaning it', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'purple',
      id: 50,
      title: 'My renamed group',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });
    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
  });

  it.each(['title-whitespace', 'recolored', 'missing-color'] as const)(
    'requires the exact owned fingerprint and never readopts a %s group for a new tab', async (change) => {
      mocks.control.nextGroupId = 60;
      mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
      const personalGroup: MockGroup = {
        id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey',
      };
      if (change === 'title-whitespace') personalGroup.title += ' ';
      if (change === 'recolored') personalGroup.color = 'yellow';
      if (change === 'missing-color') delete (personalGroup as { color?: string }).color;
      const preservedGroup = clone(personalGroup);
      mocks.control.groups.set(50, personalGroup);
      mocks.control.tabs = [netsuiteTab(1, { groupId: 50 }), netsuiteTab(2)];
      const { entry } = await loadEntry(); activeEntry = entry;

      await entry.onEnable?.({ url: '' });

      expect(mocks.control.tabs.map((tab) => tab.groupId)).toEqual([50, 60]);
      expect(mocks.control.groups.get(50)).toEqual(preservedGroup);
      expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
      expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({
        tabIds: 2, createProperties: { windowId: 1 },
      });
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalledWith(50, expect.anything());
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(ownedState(60, [2]));

      await entry.onDisable?.({ url: '' }); activeEntry = undefined;
      expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(1);
      expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(2);
      expect(mocks.control.tabs[0]?.groupId).toBe(50);
    },
  );

  it('preserves ownership while the browser temporarily masks the tab URL', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50, url: undefined })];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(ownedState());
  });

  it('keeps account-related external pages grouped by default', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, {
      groupId: 50,
      url: 'https://www.google.com/search?q=site%3Anetsuite.com+transaction',
    })];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(ownedState());
  });

  it('detaches an owned tab outside NetSuite when the setting is enabled', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, {
      groupId: 50,
      url: 'https://www.google.com/search?q=site%3Anetsuite.com+transaction',
    })];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({
      settings: { detachNonNetSuiteTabs: true },
      url: '',
    });

    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(mocks.control.tabs[0]?.groupId).toBe(-1);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [],
      groups: [],
      version: 1,
    });
  });

  it('applies a changed external-tab policy without re-enabling the feature', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    const tab = netsuiteTab(1, { groupId: 50 });
    mocks.control.tabs = [tab];
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });

    mocks.listeners.storageChanged[0]?.({
      featureSettings: {
        newValue: { 'tab-grouping': { detachNonNetSuiteTabs: true } },
      },
    }, 'local');
    tab.url = 'https://www.google.com/search?q=netsuite+saved+search';
    mocks.listeners.tabUpdated[0]?.(tab.id, { status: 'complete' }, tab);

    await vi.waitFor(() => expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1));
    expect(tab.groupId).toBe(-1);
  });

  it('tombstones ownership if persisting a user-driven relinquishment fails', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    const group = {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    };
    mocks.control.groups.set(50, group);
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });

    mocks.browserMock.storage.session.set.mockRejectedValueOnce(new Error('quota failure'));
    group.title = 'User-owned group';
    mocks.listeners.groupUpdated[0]?.(group);

    await vi.waitFor(() => {
      expect(mocks.browserMock.storage.session.remove).toHaveBeenCalledWith(
        TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
      );
      expect(mocks.control.sessionData).not.toHaveProperty(
        TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
      );
    });
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
  });

  it('ignores a delayed initial group snapshot after the owned update completes', async () => {
    mocks.control.tabs = [netsuiteTab(1)];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(
      ownedState(),
    );

    mocks.listeners.groupUpdated[0]?.({
      color: 'grey',
      id: 50,
      title: '',
      windowId: 1,
    });

    await vi.waitFor(() => {
      expect(mocks.browserMock.tabGroups.get).toHaveBeenLastCalledWith(50);
    });
    expect(mocks.control.groups.get(50)).toEqual({
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(
      ownedState(),
    );
  });

  it('serializes concurrent tab events and creates only one group', async () => {
    const tab = netsuiteTab(1);
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    mocks.control.tabs = [tab];

    mocks.listeners.tabUpdated[0]?.(1, { status: 'complete' }, tab);
    mocks.listeners.tabActivated[0]?.({ tabId: 1 });

    await vi.waitFor(() => {
      expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(
        ownedState(),
      );
    });
  });

  it('waits for an in-flight grouping operation before cleanup', async () => {
    const tab = netsuiteTab(1);
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    mocks.control.tabs = [tab];

    let releaseGroup: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { releaseGroup = resolve; });
    mocks.browserMock.tabs.group.mockImplementationOnce(async () => {
      await gate;
      tab.groupId = 50;
      mocks.control.groups.set(50, {
        color: 'grey',
        id: 50,
        title: '',
        windowId: 1,
      });
      for (const listener of mocks.listeners.groupCreated) listener(clone(mocks.control.groups.get(50)!));
      return 50;
    });

    mocks.listeners.tabUpdated[0]?.(1, { status: 'complete' }, tab);
    await vi.waitFor(() => expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1));
    const disabling = entry.onDisable?.({ url: '' });
    releaseGroup?.();
    await disabling;
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
  });

  it('rejects a real cleanup failure while permission remains granted', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    mocks.browserMock.tabs.ungroup.mockRejectedValue(new Error('cleanup failed'));

    await expect(entry.onDisable?.({ url: '' })).rejects.toThrow('cleanup failed');

    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      ...ownedState(),
      pendingCleanup: true,
    });
  });

  it('keeps a pending-cleanup tombstone without using protected APIs after revocation', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    vi.clearAllMocks();
    mocks.control.permissionGranted = false;

    await expect(entry.onDisable?.({ url: '' })).resolves.toBeUndefined();
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.query).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.get).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.get).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      ...ownedState(),
      pendingCleanup: true,
    });
  });

  it('trusts the native revocation signal when the permission probe is stale', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    vi.clearAllMocks();

    await expect(entry.onDisable?.({
      revokedPermissions: ['tabGroups'],
      url: '',
    })).resolves.toBeUndefined();
    activeEntry = undefined;

    expect(mocks.control.permissionGranted).toBe(true);
    expect(mocks.browserMock.tabs.query).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.get).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.get).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      ...ownedState(),
      pendingCleanup: true,
    });
  });

  it('keeps the pending ledger when a stale grant resolves ungroup without applying it', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    vi.clearAllMocks();
    mocks.browserMock.tabs.ungroup.mockResolvedValueOnce(undefined);

    await expect(entry.onDisable?.({ url: '' })).resolves.toBeUndefined();
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      ...ownedState(),
      pendingCleanup: true,
    });
  });

  it('keeps the pending ledger when permission is revoked during a cleanup get', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    const tab = netsuiteTab(1, { groupId: 50 });
    mocks.control.tabs = [tab];
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });
    vi.clearAllMocks();
    mocks.browserMock.tabs.get.mockImplementationOnce(async () => {
      mocks.control.permissionGranted = false;
      return tab;
    });

    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      ...ownedState(),
      pendingCleanup: true,
    });
  });

  it('retains and later cleans ownership when update and rollback both fail', async () => {
    const tab = netsuiteTab(1);
    mocks.control.tabs = [tab];
    mocks.browserMock.tabGroups.update.mockRejectedValueOnce(new Error('update failed'));
    mocks.browserMock.tabs.ungroup.mockRejectedValueOnce(new Error('rollback failed'));
    const { entry } = await loadEntry();
    activeEntry = entry;

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow('update failed');

    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [{ groupId: 50, tabId: 1 }],
      groups: [{
        bucketKey: '3050000:TSTDRV',
        expectedColor: 'grey',
        expectedTitle: '__NSP_UNNAMED_NEW_GROUP__',
        groupId: 50,
        windowId: 1,
      }],
      pendingCleanup: true,
      version: 1,
    });
    expect(tab.groupId).toBe(50);

    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.ungroup).toHaveBeenLastCalledWith(1);
    expect(tab.groupId).toBe(-1);
    expect(mocks.control.sessionData).not.toHaveProperty(
      TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
    );
  });

  it('rolls back its desired fingerprint when update applies but its acknowledgement rejects', async () => {
    const tab = netsuiteTab(1);
    mocks.control.tabs = [tab];
    mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => {
      Object.assign(mocks.control.groups.get(groupId)!, update);
      throw new Error('Update acknowledgement lost');
    });
    const { entry } = await loadEntry(); activeEntry = entry;

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow('Update acknowledgement lost');

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(tab.groupId).toBe(-1);
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
  });

  it('retains the applied desired fingerprint when the lost update acknowledgement is followed by failed rollback', async () => {
    const tab = netsuiteTab(1);
    mocks.control.tabs = [tab];
    mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => {
      Object.assign(mocks.control.groups.get(groupId)!, update);
      throw new Error('Update acknowledgement lost');
    });
    mocks.browserMock.tabs.ungroup.mockRejectedValueOnce(new Error('Rollback unavailable'));
    const { entry } = await loadEntry(); activeEntry = entry;

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow('Update acknowledgement lost');

    expect(tab.groupId).toBe(50);
    expect(mocks.control.groups.get(50)?.title).toBe('3050000 - TSTDRV');
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      ...ownedState(), pendingCleanup: true,
    });

    await entry.onDisable?.({ url: '' }); activeEntry = undefined;
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(2);
    expect(tab.groupId).toBe(-1);
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
  });

  it.each(['moved-tab', 'renamed-group'] as const)(
    'does not compensate a personal %s after an update applies and then rejects', async (change) => {
      const tab = netsuiteTab(1);
      mocks.control.tabs = [tab];
      mocks.control.groups.set(77, { id: 77, windowId: 1, title: 'Personal destination', color: 'purple' });
      mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => {
        Object.assign(mocks.control.groups.get(groupId)!, update);
        if (change === 'moved-tab') tab.groupId = 77;
        else mocks.control.groups.get(groupId)!.title = 'Personal renamed group';
        throw new Error('Update acknowledgement lost');
      });
      const { entry } = await loadEntry(); activeEntry = entry;

      await expect(entry.onEnable?.({ url: '' })).rejects.toThrow('Update acknowledgement lost');

      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(tab.groupId).toBe(change === 'moved-tab' ? 77 : 50);
      if (change === 'moved-tab') {
        expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
          assignments: [], groups: [], manualOptOuts: [{ tabId: 1, windowId: 1 }], version: 1,
        });
      } else {
        expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
      }
      await entry.onDisable?.({ url: '' }); activeEntry = undefined;
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    },
  );

  it('rechecks the tab location after reading the rollback group fingerprint', async () => {
    const tab = netsuiteTab(1);
    mocks.control.tabs = [tab];
    mocks.control.groups.set(77, { id: 77, windowId: 1, title: 'Personal destination', color: 'purple' });
    let updateRejected = false;
    let movedDuringFingerprintRead = false;
    mocks.browserMock.tabGroups.update.mockImplementationOnce(async () => {
      updateRejected = true;
      throw new Error('Update failed');
    });
    mocks.browserMock.tabGroups.get.mockImplementation(async (groupId: number) => {
      const snapshot = clone(mocks.control.groups.get(groupId));
      if (updateRejected && groupId === 50 && !movedDuringFingerprintRead) {
        movedDuringFingerprintRead = true;
        tab.groupId = 77;
      }
      if (!snapshot) throw new Error('Missing group');
      return snapshot;
    });
    const { entry } = await loadEntry(); activeEntry = entry;

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow('Update failed');

    expect(movedDuringFingerprintRead).toBe(true);
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(tab.groupId).toBe(77);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [], groups: [], manualOptOuts: [{ tabId: 1, windowId: 1 }], version: 1,
    });
  });

  it('retains a Chrome fallback fingerprint when get and rollback both fail', async () => {
    const tab = netsuiteTab(1);
    mocks.control.tabs = [tab];
    mocks.browserMock.tabGroups.get.mockRejectedValueOnce(new Error('get failed'));
    mocks.browserMock.tabs.ungroup.mockRejectedValueOnce(new Error('rollback failed'));
    const { entry } = await loadEntry();
    activeEntry = entry;

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow('get failed');

    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [{ groupId: 50, tabId: 1 }],
      groups: [{
        bucketKey: '3050000:TSTDRV',
        expectedColor: 'grey',
        expectedTitle: '__NSP_UNNAMED_NEW_GROUP__',
        groupId: 50,
        windowId: 1,
      }],
      pendingCleanup: true,
      version: 1,
    });
    expect(tab.groupId).toBe(50);

    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;

    expect(mocks.browserMock.tabs.ungroup).toHaveBeenLastCalledWith(1);
    expect(tab.groupId).toBe(-1);
    expect(mocks.control.sessionData).not.toHaveProperty(
      TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
    );
  });

  it('retries the pending ledger when its first post-group persistence fails', async () => {
    const tab = netsuiteTab(1);
    mocks.control.tabs = [tab];
    mocks.browserMock.storage.session.set.mockRejectedValueOnce(
      new Error('transient storage failure'),
    );
    mocks.browserMock.tabs.ungroup.mockRejectedValueOnce(new Error('rollback failed'));
    const { entry } = await loadEntry();
    activeEntry = entry;

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow(
      'Unable to persist the tab-grouping ownership reduction.',
    );

    expect(tab.groupId).toBe(50);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [{ groupId: 50, tabId: 1 }],
      groups: [{
        bucketKey: '3050000:TSTDRV',
        expectedColor: 'grey',
        expectedTitle: '__NSP_UNNAMED_NEW_GROUP__',
        groupId: 50,
        windowId: 1,
      }],
      pendingCleanup: true,
      version: 1,
    });

    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;
    expect(tab.groupId).toBe(-1);
    expect(mocks.control.sessionData).not.toHaveProperty(
      TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
    );
  });

  it('retains the desired fingerprint when final persistence and rollback fail', async () => {
    const tab = netsuiteTab(1);
    mocks.control.tabs = [tab];
    let finalWriteFailed = false;
    mocks.browserMock.storage.session.set.mockImplementation(
      async (values: Record<string, unknown>) => {
        const state = values[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] as TabGroupingOwnershipState | undefined;
        if (!finalWriteFailed && state && state.pendingCleanup !== true && state.groups.some((group) =>
          group.groupId === 50 && group.expectedTitle === '3050000 - TSTDRV')) {
          finalWriteFailed = true;
          throw new Error('final persistence failed');
        }
        Object.assign(mocks.control.sessionData, clone(values));
      },
    );
    mocks.browserMock.tabs.ungroup.mockRejectedValueOnce(new Error('rollback failed'));
    const { entry } = await loadEntry();
    activeEntry = entry;

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow(
      'Unable to persist the tab-grouping ownership reduction.',
    );

    expect(finalWriteFailed).toBe(true);
    expect(mocks.control.groups.get(50)).toEqual({
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      ...ownedState(),
      pendingCleanup: true,
    });

    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;
    expect(tab.groupId).toBe(-1);
    expect(mocks.control.sessionData).not.toHaveProperty(
      TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
    );
  });

  it('cleans pending owned assignments after the next grant before regrouping', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = {
      ...ownedState(),
      pendingCleanup: true,
    };
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    mocks.control.nextGroupId = 51;
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(mocks.browserMock.tabs.ungroup.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.browserMock.tabs.group.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
    );
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(
      ownedState(51),
    );
  });

  it('fails closed without re-adopting a stale group after a tombstone write failure', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = ownedState();
    mocks.control.groups.set(50, {
      color: 'grey',
      id: 50,
      title: '3050000 - TSTDRV',
      windowId: 1,
    });
    mocks.control.tabs = [netsuiteTab(1, { groupId: 50 })];
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });

    vi.clearAllMocks();
    mocks.control.permissionGranted = false;
    mocks.browserMock.storage.session.set.mockRejectedValueOnce(
      new Error('session storage unavailable'),
    );

    await expect(entry.onDisable?.({ url: '' })).rejects.toThrow(
      'Unable to persist the tab-grouping ownership reduction.',
    );
    activeEntry = undefined;

    expect(mocks.browserMock.storage.session.remove).toHaveBeenCalledWith(
      TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
    );
    expect(mocks.browserMock.tabs.query).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.get).not.toHaveBeenCalled();
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);

    mocks.control.permissionGranted = true;
    vi.clearAllMocks();
    const { entry: restartedEntry } = await loadEntry();
    activeEntry = restartedEntry;
    await restartedEntry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
  });

  it('relinquishes pending ownership when the user renamed, recolored, or moved tabs', async () => {
    mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = {
      ...ownedState(50, [1, 2]),
      pendingCleanup: true,
    };
    mocks.control.groups.set(50, {
      color: 'purple',
      id: 50,
      title: 'My renamed group',
      windowId: 1,
    });
    mocks.control.groups.set(77, {
      color: 'blue',
      id: 77,
      title: 'User group',
      windowId: 1,
    });
    mocks.control.tabs = [
      netsuiteTab(1, { groupId: 50 }),
      netsuiteTab(2, { groupId: 77 }),
    ];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.control.tabs[0]?.groupId).toBe(50);
    expect(mocks.control.tabs[1]?.groupId).toBe(77);
    expect(mocks.control.sessionData).not.toHaveProperty(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
  });

  it('uses an in-memory fail-safe ledger when storage.session is unavailable', async () => {
    const session = mocks.browserMock.storage.session;
    (mocks.browserMock.storage as { session?: unknown }).session = undefined;
    mocks.control.tabs = [netsuiteTab(1)];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });
    await entry.onDisable?.({ url: '' });
    activeEntry = undefined;
    mocks.browserMock.storage.session = session;

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
  });

  it('rejects activation when the native tabGroups API is missing and retries cleanly', async () => {
    mocks.control.tabs = [netsuiteTab(1)];
    const tabGroupsApi = mocks.browserMock.tabGroups;
    delete (mocks.browserMock as { tabGroups?: unknown }).tabGroups;
    const { entry } = await loadEntry();

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow(
      'Tab Groups API is unavailable after permission grant.',
    );
    expect(mocks.listeners.tabUpdated).toHaveLength(0);
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();

    (mocks.browserMock as { tabGroups?: unknown }).tabGroups = tabGroupsApi;
    activeEntry = entry;
    await expect(entry.onEnable?.({ url: '' })).resolves.toBeUndefined();

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(mocks.listeners.tabUpdated).toHaveLength(1);
  });

  it('removes captured listeners after the public tabGroups API disappears', async () => {
    const tabGroupsApi = mocks.browserMock.tabGroups;
    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });

    delete (mocks.browserMock as { tabGroups?: unknown }).tabGroups;
    await expect(entry.onDisable?.({ url: '' })).resolves.toBeUndefined();
    activeEntry = undefined;
    (mocks.browserMock as { tabGroups?: unknown }).tabGroups = tabGroupsApi;

    expect(mocks.listeners.tabUpdated).toHaveLength(0);
    expect(mocks.listeners.tabActivated).toHaveLength(0);
    expect(mocks.listeners.tabRemoved).toHaveLength(0);
    expect(mocks.listeners.groupRemoved).toHaveLength(0);
    expect(mocks.listeners.groupUpdated).toHaveLength(0);
  });

  it('retries cleanup after a partial listener install and removal failure', async () => {
    mocks.browserMock.tabs.onActivated.addListener.mockImplementationOnce(
      (listener: (info: { tabId: number }) => void) => {
        mocks.listeners.tabActivated.push(listener);
        throw new Error('partial listener install');
      },
    );
    mocks.browserMock.tabs.onUpdated.removeListener.mockImplementationOnce(() => {
      throw new Error('listener removal failed');
    });
    const { entry } = await loadEntry();
    activeEntry = entry;

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow(
      'partial listener install',
    );

    expect(mocks.listeners.tabUpdated).toHaveLength(1);
    expect(mocks.listeners.tabActivated).toHaveLength(0);
    expect(mocks.listeners.tabRemoved).toHaveLength(0);
    expect(mocks.listeners.groupRemoved).toHaveLength(0);
    expect(mocks.listeners.groupUpdated).toHaveLength(0);

    await expect(entry.onDisable?.({ url: '' })).resolves.toBeUndefined();
    activeEntry = undefined;

    expect(mocks.listeners.tabUpdated).toHaveLength(0);
    expect(mocks.listeners.tabActivated).toHaveLength(0);
    expect(mocks.listeners.tabRemoved).toHaveLength(0);
    expect(mocks.listeners.groupRemoved).toHaveLength(0);
    expect(mocks.listeners.groupUpdated).toHaveLength(0);
  });

  it('rejects every partial grouping contract before installing any listener', async () => {
    const scenarios: Array<{
      label: string;
      removeCapability: () => () => void;
    }> = [
      {
        label: 'tabGroups.update',
        removeCapability: () => {
          const original = mocks.browserMock.tabGroups.update;
          delete (mocks.browserMock.tabGroups as { update?: unknown }).update;
          return () => { mocks.browserMock.tabGroups.update = original; };
        },
      },
      {
        label: 'tabGroups.onRemoved.removeListener',
        removeCapability: () => {
          const original = mocks.browserMock.tabGroups.onRemoved.removeListener;
          delete (mocks.browserMock.tabGroups.onRemoved as { removeListener?: unknown })
            .removeListener;
          return () => {
            mocks.browserMock.tabGroups.onRemoved.removeListener = original;
          };
        },
      },
      {
        label: 'tabs.query',
        removeCapability: () => {
          const original = mocks.browserMock.tabs.query;
          delete (mocks.browserMock.tabs as { query?: unknown }).query;
          return () => { mocks.browserMock.tabs.query = original; };
        },
      },
    ];

    for (const scenario of scenarios) {
      configureMocks();
      const restore = scenario.removeCapability();
      try {
        const { entry } = await loadEntry();
        await expect(entry.onEnable?.({ url: '' }), scenario.label).rejects.toThrow(
          'Tab Groups API is unavailable after permission grant.',
        );
        expect(mocks.listeners.tabUpdated, scenario.label).toHaveLength(0);
        expect(mocks.listeners.tabActivated, scenario.label).toHaveLength(0);
        expect(mocks.listeners.tabRemoved, scenario.label).toHaveLength(0);
        expect(mocks.listeners.groupRemoved, scenario.label).toHaveLength(0);
        expect(mocks.listeners.groupUpdated, scenario.label).toHaveLength(0);
      } finally {
        restore();
      }
    }
  });

  it('rejects activation when tabGroups permission is absent and retries after a grant', async () => {
    mocks.control.tabs = [netsuiteTab(1)];
    mocks.control.permissionGranted = false;
    const { entry } = await loadEntry();

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow(
      'Tab Groups permission is unavailable after grant.',
    );
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.listeners.tabUpdated).toHaveLength(0);

    mocks.control.permissionGranted = true;
    activeEntry = entry;
    await expect(entry.onEnable?.({ url: '' })).resolves.toBeUndefined();

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(mocks.listeners.tabUpdated).toHaveLength(1);
  });

  it('fails closed when tabGroups permission disappears during activation', async () => {
    mocks.browserMock.permissions.contains
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const { entry } = await loadEntry();

    await expect(entry.onEnable?.({ url: '' })).rejects.toThrow(
      'Tab Groups permission is unavailable after grant.',
    );

    expect(mocks.listeners.tabUpdated).toHaveLength(0);
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
  });

  it('rejects staging hosts in the production runtime profile', async () => {
    mocks.control.tabs = [netsuiteTab(1, {
      url: 'https://12345.app.netsuite-staging.com/app/center/card.nl',
    })];
    const { entry } = await loadEntry();
    activeEntry = entry;

    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
  });

  it('repairs mixed owned groups while preserving personal groups and masked URLs', async () => {
    mocks.control.groups.set(50, {
      color: 'green',
      id: 50,
      title: '3720000 - PROD',
      windowId: 1,
    });
    mocks.control.groups.set(51, {
      color: 'yellow',
      id: 51,
      title: '6840000 - SB2',
      windowId: 1,
    });
    mocks.control.groups.set(52, {
      color: 'purple',
      id: 52,
      title: 'P1 USER PRESERVED',
      windowId: 1,
    });
    mocks.control.tabs = [
      netsuiteTab(1, { groupId: 50, url: 'https://3720000.app.netsuite.com/app/center/card.nl' }),
      netsuiteTab(2, { groupId: 50, url: 'https://6840000-sb2.app.netsuite.com/app/common/search/search.nl' }),
      // Chrome redacts URLs for hosts outside the extension's host permissions.
      netsuiteTab(3, { groupId: 50, index: 5, url: undefined }),
      netsuiteTab(4, { groupId: 51, index: 3, url: 'https://6840000-sb2.app.netsuite.com/app/center/card.nl' }),
      netsuiteTab(5, { groupId: 52, index: 4, url: 'https://3720000.app.netsuite.com/app/common/search/search.nl' }),
    ];
    seedOwnedGroups([
      { groupId: 50, bucketKey: '3720000:PROD', tabIds: [1, 2, 3] },
      { groupId: 51, bucketKey: '6840000:SB2', tabIds: [4] },
    ]);
    const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();

    const { preview } = await collectRepairSnapshot();
    expect(preview).toMatchObject({
      candidateGroups: 2,
      duplicateGroups: 0,
      fragmentedGroups: 0,
      ignoredTabs: 1,
      movableTabs: 1,
    });

    await expect(repairCanonicalGroups(preview.digest)).resolves.toMatchObject({
      normalizedGroups: 0,
      repairedTabs: 1,
    });
    expect(mocks.control.tabs.find((tab) => tab.id === 2)?.groupId).toBe(51);
    expect(mocks.control.tabs.find((tab) => tab.id === 3)?.groupId).toBe(50);
    expect(mocks.control.tabs.find((tab) => tab.id === 3)?.index).toBe(5);
    expect(mocks.control.tabs.find((tab) => tab.id === 5)?.groupId).toBe(52);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toMatchObject({
      assignments: expect.arrayContaining([
        { groupId: 50, tabId: 1 },
        { groupId: 51, tabId: 2 },
        { groupId: 51, tabId: 4 },
      ]),
    });

    const maskedPreview = (await collectRepairSnapshot(true)).preview;
    expect(maskedPreview.detachableNonNetSuiteTabs).toBe(0);
    expect(maskedPreview.ignoredTabs).toBe(1);
    expect(maskedPreview).toMatchObject({ fragmentedGroups: 0 });
    await expect(repairCanonicalGroups(maskedPreview.digest, true)).resolves.toMatchObject({
      repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0,
    });
    expect(mocks.control.tabs.find((tab) => tab.id === 3)?.groupId).toBe(50);
    expect(mocks.control.tabs.find((tab) => tab.id === 3)?.index).toBe(5);

    // Only a later visible external URL supplies evidence for detachment.
    mocks.control.tabs.find((tab) => tab.id === 3)!.url = 'https://example.com/reference';
    const detachPreview = (await collectRepairSnapshot(true)).preview;
    expect(detachPreview.detachableNonNetSuiteTabs).toBe(1);
    expect(detachPreview.ignoredTabs).toBe(0);
    await expect(repairCanonicalGroups(detachPreview.digest, true)).resolves.toMatchObject({ repairedTabs: 1 });
    expect(mocks.control.tabs.find((tab) => tab.id === 3)?.groupId).toBe(-1);
    expect(mocks.control.tabs.find((tab) => tab.id === 5)?.groupId).toBe(52);
  });

  it('refuses a repair preview after the native group state changes', async () => {
    mocks.control.groups.set(50, {
      color: 'green',
      id: 50,
      title: '3720000 - PROD',
      windowId: 1,
    });
    mocks.control.tabs = [
      netsuiteTab(1, { groupId: 50, url: 'https://6840000-sb2.app.netsuite.com/app/center/card.nl' }),
    ];
    seedOwnedGroups([{ groupId: 50, bucketKey: '3720000:PROD', tabIds: [1] }]);
    const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();
    const { preview } = await collectRepairSnapshot();
    mocks.control.groups.get(50)!.color = 'red';

    await expect(repairCanonicalGroups(preview.digest)).rejects.toThrow(
      'The tab layout changed after the scan',
    );
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
  });

  it('never repairs or normalizes a manually added tab in an otherwise owned group', async () => {
    mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.groups.set(51, { id: 51, windowId: 1, title: '12345 - SB1', color: 'yellow' });
    mocks.control.tabs = [
      netsuiteTab(1, { groupId: 50, index: 0 }),
      netsuiteTab(2, { groupId: 50, index: 2, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl' }),
      netsuiteTab(3, { groupId: 51, index: 1, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl' }),
    ];
    seedOwnedGroups([
      { groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1] },
      { groupId: 51, bucketKey: '12345:SB1', tabIds: [3] },
    ]);
    const originalLedger = clone(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]);
    const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();

    const { preview } = await collectRepairSnapshot();
    expect(preview).toMatchObject({ candidateGroups: 2, ignoredTabs: 1, movableTabs: 0, fragmentedGroups: 0 });
    await expect(repairCanonicalGroups(preview.digest)).resolves.toMatchObject({
      repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0,
    });

    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.control.tabs.find((tab) => tab.id === 2)?.groupId).toBe(50);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(originalLedger);
  });

  it.each(['moved-tab', 'renamed-destination', 'renamed-source'] as const)(
    'refuses an owned repair if %s changes during the final destination lookup', async (change) => {
      mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
      mocks.control.groups.set(51, { id: 51, windowId: 1, title: '12345 - SB1', color: 'yellow' });
      mocks.control.groups.set(77, { id: 77, windowId: 1, title: 'Personal destination', color: 'purple' });
      const movingTab = netsuiteTab(1, {
        groupId: 50, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl',
      });
      mocks.control.tabs = [movingTab, netsuiteTab(2, {
        groupId: 51, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl',
      })];
      seedOwnedGroups([
        { groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1] },
        { groupId: 51, bucketKey: '12345:SB1', tabIds: [2] },
      ]);
      const originalLedger = clone(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]);
      const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();
      const { preview } = await collectRepairSnapshot();
      expect(preview.movableTabs).toBe(1);
      let destinationReads = 0;
      let raceApplied = false;
      mocks.browserMock.tabGroups.get.mockImplementation(async (groupId: number) => {
        if (groupId === 51 && ++destinationReads === 2) {
          raceApplied = true;
          if (change === 'moved-tab') movingTab.groupId = 77;
          if (change === 'renamed-destination') mocks.control.groups.get(51)!.title = 'Personal renamed destination';
          if (change === 'renamed-source') mocks.control.groups.get(50)!.title = 'Personal renamed source';
        }
        const group = mocks.control.groups.get(groupId);
        if (!group) throw new Error('Missing group');
        return clone(group);
      });

      await expect(repairCanonicalGroups(preview.digest)).rejects.toMatchObject({
        message: expect.stringContaining('The tab layout changed after the scan'),
        confirmed: { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 },
      });

      expect(raceApplied).toBe(true);
      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expect(movingTab.groupId).toBe(change === 'moved-tab' ? 77 : 50);
      if (change === 'renamed-destination') expect(mocks.control.groups.get(51)?.title).toBe('Personal renamed destination');
      if (change === 'renamed-source') expect(mocks.control.groups.get(50)?.title).toBe('Personal renamed source');
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(originalLedger);
    },
  );

  it('counts only native moves whose postconditions were observed and ownership was persisted', async () => {
    mocks.control.groups.set(50, { id: 50, windowId: 1, title: '3050000 - TSTDRV', color: 'grey' });
    mocks.control.groups.set(51, { id: 51, windowId: 1, title: '12345 - SB1', color: 'yellow' });
    mocks.control.tabs = [
      netsuiteTab(1, { groupId: 50, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl' }),
      netsuiteTab(2, { groupId: 50, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl' }),
      netsuiteTab(3, { groupId: 51, url: 'https://12345-sb1.app.netsuite.com/app/center/card.nl' }),
    ];
    seedOwnedGroups([
      { groupId: 50, bucketKey: '3050000:TSTDRV', tabIds: [1, 2] },
      { groupId: 51, bucketKey: '12345:SB1', tabIds: [3] },
    ]);
    const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();
    const { preview } = await collectRepairSnapshot();
    const nativeGroup = mocks.browserMock.tabs.group.getMockImplementation()!;
    let requests = 0;
    mocks.browserMock.tabs.group.mockImplementation(async (options) => {
      requests += 1;
      if (requests === 2) return 51; // Acknowledgement without the native move.
      return await nativeGroup(options);
    });

    await expect(repairCanonicalGroups(preview.digest)).rejects.toMatchObject({
      outcome: 'uncertain', recoveryBlocked: true,
      confirmed: { repairedTabs: 1, normalizedGroups: 0, outdatedGroups: 0 },
    });

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(2);
    expect(mocks.control.tabs.map((tab) => tab.groupId)).toEqual([51, 50, 51]);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toMatchObject({
      assignments: expect.arrayContaining([
        { groupId: 51, tabId: 1 }, { groupId: 50, tabId: 2 }, { groupId: 51, tabId: 3 },
      ]),
    });
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
  });

  it('sanitizes untrusted session ledgers without recovering unknown groups', () => {
    expect(sanitizeTabGroupingOwnershipState({
      assignments: [{ groupId: 999, tabId: 1 }],
      groups: [{
        bucketKey: 'unsafe',
        expectedColor: 'invalid',
        expectedTitle: 'Collision',
        groupId: 999,
        windowId: 1,
      }],
      version: 1,
    })).toEqual({ assignments: [], groups: [], version: 1 });

    expect(sanitizeTabGroupingOwnershipState({
      ...ownedState(),
      pendingCleanup: true,
    })).toEqual({
      ...ownedState(),
      pendingCleanup: true,
    });
    expect(sanitizeTabGroupingOwnershipState({
      ...ownedState(),
      pendingCleanup: 'yes',
    })).toEqual({ assignments: [], groups: [], version: 1 });
    expect(sanitizeTabGroupingOwnershipState(ownedState())).toEqual(ownedState());
    expect(sanitizeTabGroupingOwnershipState({
      assignments: [],
      groups: [],
      manualOptOuts: [{ tabId: 7, windowId: 2 }],
      version: 1,
    })).toEqual({
      assignments: [],
      groups: [],
      manualOptOuts: [{ tabId: 7, windowId: 2 }],
      version: 1,
    });
    expect(sanitizeTabGroupingOwnershipState({
      ...ownedState(),
      manualOptOuts: [{ tabId: 1, windowId: 1 }],
    })).toEqual({ assignments: [], groups: [], version: 1 });
  });

  it('consolidates duplicate explicitly owned groups in the same window', async () => {
    mocks.control.groups.set(10, {
      color: 'yellow',
      id: 10,
      title: '7510000 - SB2',
      windowId: 1,
    });
    mocks.control.groups.set(11, {
      color: 'yellow',
      id: 11,
      title: '7510000 - SB2',
      windowId: 1,
    });
    mocks.control.tabs = [
      netsuiteTab(1, { groupId: 10, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' }),
      netsuiteTab(2, { groupId: 11, url: 'https://7510000-sb2.app.netsuite.com/app/common/search/search.nl' }),
    ];
    seedOwnedGroups([
      { groupId: 10, bucketKey: '7510000:SB2', tabIds: [1] },
      { groupId: 11, bucketKey: '7510000:SB2', tabIds: [2] },
    ]);

    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({
      groupId: 10,
      tabIds: 2,
    });
    expect(mocks.control.tabs.find((t) => t.id === 2)?.groupId).toBe(10);
  });

  it.each(['7510000 - SB2', 'ILC - SB2', 'Personal project tabs'])(
    'does not adopt duplicate personal groups titled %s when a matching new tab opens', async (title) => {
    mocks.control.groups.set(20, {
      color: 'yellow',
      id: 20,
      title,
      windowId: 1,
    });
    mocks.control.groups.set(21, {
      color: 'yellow',
      id: 21,
      title,
      windowId: 1,
    });
    mocks.control.tabs = [
      netsuiteTab(1, { groupId: 20, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' }),
      netsuiteTab(2, { groupId: 21, url: 'https://7510000-sb2.app.netsuite.com/app/common/search/search.nl' }),
    ];

    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    const newTab = netsuiteTab(3, { url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' });
    mocks.control.tabs.push(newTab);
    mocks.listeners.tabUpdated[0]?.(3, { status: 'complete' }, clone(newTab));
    await vi.waitFor(() => expect(newTab.groupId).toBe(50));
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 3, createProperties: { windowId: 1 } });
    expect(mocks.control.tabs.slice(0, 2).map((tab) => tab.groupId)).toEqual([20, 21]);
    expect(mocks.control.groups.get(20)).toEqual({ id: 20, windowId: 1, title, color: 'yellow' });
    expect(mocks.control.groups.get(21)).toEqual({ id: 21, windowId: 1, title, color: 'yellow' });
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
  });

  it('creates a separate owned group instead of adopting a personal canonical-title match', async () => {
    mocks.control.groups.set(30, {
      color: 'yellow',
      id: 30,
      title: '7130000 - SB1',
      windowId: 1,
    });
    const tab1 = netsuiteTab(1, { groupId: 30, url: 'https://7130000-sb1.app.netsuite.com/app/center/card.nl' });
    const tab2 = netsuiteTab(2, { groupId: -1, url: 'https://7130000-sb1.app.netsuite.com/app/common/custom/custrecord.nl' });
    mocks.control.tabs = [tab1, tab2];

    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({
      tabIds: 2,
      createProperties: { windowId: 1 },
    });
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.control.tabs.find((t) => t.id === 1)?.groupId).toBe(30);
    expect(mocks.control.tabs.find((t) => t.id === 2)?.groupId).toBe(50);
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalledWith(30, expect.anything());
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toMatchObject({
      assignments: [{ groupId: 50, tabId: 2 }],
      groups: [expect.objectContaining({ groupId: 50 })],
    });
  });

  it('automatically updates and moves a tab when navigating between accounts', async () => {
    mocks.control.groups.set(10, {
      color: 'yellow',
      id: 10,
      title: '7510000 - SB2',
      windowId: 1,
    });
    mocks.control.groups.set(20, {
      color: 'yellow',
      id: 20,
      title: '7130000 - SB1',
      windowId: 1,
    });
    const tab1 = netsuiteTab(1, { groupId: 10, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' });
    const tab2 = netsuiteTab(2, { groupId: 20, url: 'https://7130000-sb1.app.netsuite.com/app/center/card.nl' });
    mocks.control.tabs = [tab1, tab2];
    seedOwnedGroups([
      { groupId: 10, bucketKey: '7510000:SB2', tabIds: [1] },
      { groupId: 20, bucketKey: '7130000:SB1', tabIds: [2] },
    ]);

    const { entry } = await loadEntry();
    activeEntry = entry;
    await entry.onEnable?.({ url: '' });

    tab1.url = 'https://7130000-sb1.app.netsuite.com/app/center/card.nl';
    mocks.listeners.tabUpdated[0]?.(1, { status: 'complete', url: tab1.url }, tab1);

    await vi.waitFor(() => {
      expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({
        groupId: 20,
        tabIds: 1,
      });
    });
    expect(tab1.groupId).toBe(20);
  });

  describe('3-letter account initials (trigrams)', () => {
    it('correctly derives 3 letters from various account names and aliases', async () => {
      const { computeAccountTrigram } = await loadEntry();

      expect(computeAccountTrigram('Illustrative Logistics Company')).toBe('ILC');
      expect(computeAccountTrigram('ILC')).toBe('ILC');
      expect(computeAccountTrigram('ILC International')).toBe('ILC');
      expect(computeAccountTrigram('Acme Creative Examples, Inc.')).toBe('ACE');
      expect(computeAccountTrigram('Acme Corp')).toBe('ACM');
      expect(computeAccountTrigram('Acme Corporation')).toBe('ACM');
      expect(computeAccountTrigram('Acme Products')).toBe('ACP');
      expect(computeAccountTrigram('Dexample')).toBe('DEX');
      expect(computeAccountTrigram('Dexample Group')).toBe('DEX');
      expect(computeAccountTrigram('Oracle')).toBe('ORA');
      expect(computeAccountTrigram('ILC (Sandbox 2)')).toBe('ILC');
      expect(computeAccountTrigram('7510000')).toBe('');
      expect(computeAccountTrigram('7510000_SB2')).toBe('');
      expect(computeAccountTrigram(null)).toBe('');
      expect(computeAccountTrigram('')).toBe('');
    });

    function setupLocalStorage(data: Record<string, unknown>) {
      mocks.control.localData = clone(data);
      mocks.browserMock.storage.local = {
        get: vi.fn(async (keys?: string | string[]) => {
          if (typeof keys === 'string') {
            return { [keys]: clone(mocks.control.localData[keys]) };
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map((key) => [key, clone(mocks.control.localData[key])]));
          }
          return clone(mocks.control.localData);
        }),
        set: vi.fn(async (values: Record<string, unknown>) => {
          Object.assign(mocks.control.localData, clone(values));
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete mocks.control.localData[key];
          }
        }),
      };
    }

    it('names tab groups with 3 letters when account alias or root name is available in storage', async () => {
      setupLocalStorage({
        featureSettings: {
          'account-switcher-grouping': {
            configJson: JSON.stringify({
              accountFamilyAliases: {
                'account-7130000': 'DEX',
              },
              roots: {
                'account-7510000': 'Illustrative Logistics Company',
              },
            }),
          },
        },
      });

      const tab1 = netsuiteTab(1, { groupId: -1, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' });
      const tab2 = netsuiteTab(2, { groupId: -1, url: 'https://7130000-sb1.app.netsuite.com/app/center/card.nl' });
      mocks.control.tabs = [tab1, tab2];

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({ url: '' });

      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, expect.objectContaining({
        title: 'ILC - SB2',
      }));
      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(51, expect.objectContaining({
        title: 'DEX - SB1',
      }));
    });

    it('falls back to raw numerical account ID when no name or alias is available', async () => {
      setupLocalStorage({});

      const tab1 = netsuiteTab(1, { groupId: -1, url: 'https://9999999-sb1.app.netsuite.com/app/center/card.nl' });
      mocks.control.tabs = [tab1];

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({ url: '' });

      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, expect.objectContaining({
        title: '9999999 - SB1',
      }));
    });

    it('automatically updates open group titles when account names become available via storage change', async () => {
      setupLocalStorage({});

      const tab1 = netsuiteTab(1, { groupId: -1, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' });
      mocks.control.tabs = [tab1];

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({ url: '' });

      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, expect.objectContaining({
        title: '7510000 - SB2',
      }));

      const newSettings = {
        'account-switcher-grouping': {
          configJson: JSON.stringify({
            roots: {
              'account-7510000': 'Illustrative Logistics Company',
            },
          }),
        },
      };
      mocks.control.localData.featureSettings = newSettings;

      mocks.listeners.storageChanged[0]?.({
        featureSettings: { newValue: newSettings },
      }, 'local');

      await vi.waitFor(() => {
        expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, {
          color: 'yellow', title: 'ILC - SB2',
        });
      });
    });

    it('respects the useAccountInitials setting when disabled', async () => {
      setupLocalStorage({
        featureSettings: {
          'account-switcher-grouping': {
            configJson: JSON.stringify({
              roots: {
                'account-7510000': 'Illustrative Logistics Company',
              },
            }),
          },
          'tab-grouping': {
            useAccountInitials: false,
          },
        },
      });

      const tab1 = netsuiteTab(1, { groupId: -1, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' });
      mocks.control.tabs = [tab1];

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({
        settings: { useAccountInitials: false },
        url: '',
      });

      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, expect.objectContaining({
        title: '7510000 - SB2',
      }));
    });

    it('previews and repairs explicitly owned trigram-titled groups, including duplicates', async () => {
      setupLocalStorage({
        featureSettings: {
          'account-switcher-grouping': {
            configJson: JSON.stringify({
              roots: {
                'account-7510000': 'Illustrative Logistics Company',
              },
            }),
          },
        },
      });

      mocks.control.groups.set(60, {
        color: 'yellow',
        id: 60,
        title: 'ILC - SB2',
        windowId: 1,
      });
      mocks.control.groups.set(61, {
        color: 'yellow',
        id: 61,
        title: 'ILC - SB2',
        windowId: 1,
      });
      mocks.control.tabs = [
        netsuiteTab(1, { groupId: 60, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' }),
        netsuiteTab(2, { groupId: 61, url: 'https://7510000-sb2.app.netsuite.com/app/common/search/search.nl' }),
      ];
      seedOwnedGroups([
        { groupId: 60, bucketKey: '7510000:SB2', tabIds: [1] },
        { groupId: 61, bucketKey: '7510000:SB2', tabIds: [2] },
      ]);

      const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();
      const { preview } = await collectRepairSnapshot();

      expect(preview).toMatchObject({
        candidateGroups: 2,
        duplicateGroups: 2,
      });

      const result = await repairCanonicalGroups(preview.digest);
      expect(result.repairedTabs).toBe(1);
      expect(mocks.control.tabs.find((t) => t.id === 2)?.groupId).toBe(60);
    });

    it('detects and updates outdated numeric group titles to 3-letter initials during repair', async () => {
      setupLocalStorage({
        featureSettings: {
          'account-switcher-grouping': {
            configJson: JSON.stringify({
              roots: {
                'account-7510000': 'Illustrative Logistics Company',
              },
            }),
          },
        },
      });

      mocks.control.groups.set(70, {
        color: 'yellow',
        id: 70,
        title: '7510000 - SB2',
        windowId: 1,
      });
      mocks.control.tabs = [
        netsuiteTab(1, { groupId: 70, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' }),
      ];
      seedOwnedGroups([{ groupId: 70, bucketKey: '7510000:SB2', tabIds: [1] }]);

      const { collectRepairSnapshot, repairCanonicalGroups } = await loadEntry();
      const { preview } = await collectRepairSnapshot();

      expect(preview.outdatedGroups).toBe(1);

      await repairCanonicalGroups(preview.digest);
      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(70, expect.objectContaining({
        title: 'ILC - SB2',
      }));
    });

    it('reuses an explicitly owned trigram-titled group for newly opened tabs', async () => {
      setupLocalStorage({
        featureSettings: {
          'account-switcher-grouping': {
            configJson: JSON.stringify({
              roots: {
                'account-7510000': 'Mock Logistics',
              },
            }),
          },
        },
      });

      mocks.control.groups.set(80, {
        color: 'green',
        id: 80,
        title: 'MOV - PROD',
        windowId: 1,
      });
      const tab1 = netsuiteTab(1, { groupId: 80, url: 'https://7510000.app.netsuite.com/app/center/card.nl' });
      const tab2 = netsuiteTab(2, { groupId: -1, url: 'https://7510000.app.netsuite.com/app/common/search/search.nl' });
      mocks.control.tabs = [tab1, tab2];
      seedOwnedGroups([{ groupId: 80, bucketKey: '7510000:PROD', tabIds: [1] }]);

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({ url: '' });

      expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({
        groupId: 80,
        tabIds: 2,
      });
      expect(mocks.control.tabs.find((t) => t.id === 2)?.groupId).toBe(80);
      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalledWith({ tabIds: 2, createProperties: { windowId: 1 } });
    });

    it('consolidates duplicate explicitly owned trigram-titled groups in the same window', async () => {
      setupLocalStorage({
        featureSettings: {
          'account-switcher-grouping': {
            configJson: JSON.stringify({
              roots: {
                'account-7510000': 'Mock Logistics',
              },
            }),
          },
        },
      });

      mocks.control.groups.set(81, {
        color: 'green',
        id: 81,
        title: 'MOV - PROD',
        windowId: 1,
      });
      mocks.control.groups.set(82, {
        color: 'green',
        id: 82,
        title: 'MOV - PROD',
        windowId: 1,
      });
      const tab1 = netsuiteTab(1, { groupId: 81, url: 'https://7510000.app.netsuite.com/app/center/card.nl' });
      const tab2 = netsuiteTab(2, { groupId: 82, url: 'https://7510000.app.netsuite.com/app/common/search/search.nl' });
      mocks.control.tabs = [tab1, tab2];
      seedOwnedGroups([
        { groupId: 81, bucketKey: '7510000:PROD', tabIds: [1] },
        { groupId: 82, bucketKey: '7510000:PROD', tabIds: [2] },
      ]);

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({ url: '' });

      expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({
        groupId: 81,
        tabIds: 2,
      });
      expect(mocks.control.tabs.find((t) => t.id === 2)?.groupId).toBe(81);
    });

    it('keeps owned group intact and does not relinquish it when onGroupUpdated fires with trigram title', async () => {
      setupLocalStorage({
        featureSettings: {
          'account-switcher-grouping': {
            configJson: JSON.stringify({
              roots: {
                'account-7510000': 'Mock Logistics',
              },
            }),
          },
        },
      });

      mocks.control.groups.set(90, {
        color: 'green',
        id: 90,
        title: '7510000 - PROD',
        windowId: 1,
      });
      const tab1 = netsuiteTab(1, { groupId: 90, url: 'https://7510000.app.netsuite.com/app/center/card.nl' });
      mocks.control.tabs = [tab1];
      mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] = {
        assignments: [{ groupId: 90, tabId: 1 }],
        groups: [{
          bucketKey: '7510000:PROD',
          expectedColor: 'green',
          expectedTitle: '7510000 - PROD',
          groupId: 90,
          windowId: 1,
        }],
        version: 1,
      };

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({ url: '' });

      const group90 = mocks.control.groups.get(90)!;
      expect(group90.title).toBe('MOL - PROD');
      expect(mocks.control.localData[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]).toMatchObject({
        groups: [expect.objectContaining({ groupId: 90, expectedTitle: 'MOL - PROD' })],
      });
      mocks.listeners.groupUpdated[0]?.(clone(group90));

      const tab2 = netsuiteTab(2, { groupId: -1, url: 'https://7510000.app.netsuite.com/app/common/search/search.nl' });
      mocks.control.tabs.push(tab2);
      mocks.listeners.tabUpdated[0]?.(2, { status: 'complete', url: tab2.url }, tab2);

      await vi.waitFor(() => {
        expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({
          groupId: 90,
          tabIds: 2,
        });
      });
    });
  });
});

describe('automatic creation ownership boundaries', () => {
  const desiredTitle = '3050000 - TSTDRV';

  function setupCreation() {
    const tab = netsuiteTab(1);
    const personalGroup: MockGroup = {
      id: 77, windowId: 1, title: 'Personal reference group', color: 'purple',
    };
    const personalTab = netsuiteTab(99, {
      groupId: 77, index: 2, url: 'https://example.invalid/personal-reference',
    });
    mocks.control.groups.set(personalGroup.id, clone(personalGroup));
    mocks.control.tabs = [tab, personalTab];
    return { tab, personalGroup, personalTab: clone(personalTab) };
  }

  function expectUnrelatedUnchanged(fixture: ReturnType<typeof setupCreation>): void {
    expect(mocks.control.groups.get(77)).toEqual(fixture.personalGroup);
    expect(mocks.control.tabs.find((tab) => tab.id === 99)).toEqual(fixture.personalTab);
    expect(mocks.browserMock.tabGroups.update.mock.calls.some(([groupId]) => groupId === 77)).toBe(false);
    expect(mocks.browserMock.tabs.ungroup.mock.calls.some(([ids]) =>
      (Array.isArray(ids) ? ids : [ids]).includes(99))).toBe(false);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
  }

  function persistedOwnershipWrites(): TabGroupingOwnershipState[] {
    return mocks.browserMock.storage.session.set.mock.calls.flatMap(([values]: [Record<string, unknown>]) => {
      const state = (values as Record<string, unknown>)[TAB_GROUPING_OWNERSHIP_STORAGE_KEY];
      return state ? [state as TabGroupingOwnershipState] : [];
    });
  }

  function expectNoCurrentCreationClaim(): void {
    const state = mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] as TabGroupingOwnershipState | undefined;
    if (state) expect(sanitizeTabGroupingOwnershipState(state)).toEqual(state);
    expect(state?.groups.some((group) => group.groupId === 50) ?? false).toBe(false);
    expect(state?.assignments.some((assignment) => assignment.tabId === 1) ?? false).toBe(false);
  }

  function expectNoFinalDesiredClaim(): void {
    const finalWrites = persistedOwnershipWrites().filter((state) => state.pendingCleanup !== true);
    expect(finalWrites.some((state) => state.groups.some((group) =>
      group.groupId === 50 && group.expectedTitle === desiredTitle))).toBe(false);
  }

  function makePersonal(change: 'rename' | 'recolor'): MockGroup {
    const group = mocks.control.groups.get(50)!;
    if (change === 'rename') group.title = 'Personal creation choice';
    else group.color = 'purple';
    return clone(group);
  }

  type LateRollbackRead = 'after group read' | 'after final window read';

  it.each(['blue', 'red', 'yellow', 'pink', 'purple', 'orange'])(
    'names a newly created %s group using its creation event', async (color) => {
      const fixture = setupCreation();
      mocks.control.newGroupColor = color;
      const { entry } = await loadEntry(); activeEntry = entry;
      await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);
      expect(mocks.control.groups.get(50)).toEqual({ id: 50, windowId: 1, title: desiredTitle, color: 'grey' });
      expect(fixture.tab.groupId).toBe(50);
      expect(mocks.listeners.groupCreated).toHaveLength(0);
    },
  );

  it('leaves the group untouched when its creation event is missing', async () => {
    setupCreation();
    mocks.browserMock.tabGroups.onCreated.addListener.mockImplementationOnce(() => undefined);
    const { entry } = await loadEntry(); activeEntry = entry;
    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);
    expect(mocks.control.groups.get(50)).toEqual({ id: 50, windowId: 1, title: '', color: 'grey' });
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expectNoCurrentCreationClaim();
    expect(mocks.listeners.groupCreated).toHaveLength(0);
  });

  it('preserves a recolor after a non-grey creation event', async () => {
    setupCreation();
    mocks.control.newGroupColor = 'blue';
    const groupTabs = mocks.browserMock.tabs.group.getMockImplementation()!;
    mocks.browserMock.tabs.group.mockImplementationOnce(async (options) => {
      const id = await groupTabs(options);
      mocks.control.groups.get(id)!.color = 'red';
      return id;
    });
    const { entry } = await loadEntry(); activeEntry = entry;
    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);
    expect(mocks.control.groups.get(50)).toEqual({ id: 50, windowId: 1, title: '', color: 'red' });
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expectNoCurrentCreationClaim();
  });

  it('captures a creation event delivered during the membership read after acknowledgement', async () => {
    const { tab } = setupCreation();
    mocks.browserMock.tabs.group.mockImplementationOnce(async () => {
      tab.groupId = 50;
      mocks.control.groups.set(50, { id: 50, windowId: 1, title: '', color: 'blue' });
      return 50;
    });
    const query = mocks.browserMock.tabs.query.getMockImplementation()!;
    let delivered = false;
    mocks.browserMock.tabs.query.mockImplementation(async (options) => {
      if (!delivered && mocks.control.groups.has(50)) {
        delivered = true;
        for (const listener of mocks.listeners.groupCreated) listener(clone(mocks.control.groups.get(50)!));
      }
      return query(options);
    });
    const { entry } = await loadEntry(); activeEntry = entry;
    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);
    expect(delivered).toBe(true);
    expect(mocks.control.groups.get(50)?.title).toBe(desiredTitle);
    expect(mocks.listeners.groupCreated).toHaveLength(0);
  });

  it('does not create a group if creation listener registration fails', async () => {
    setupCreation();
    mocks.browserMock.tabGroups.onCreated.addListener.mockImplementationOnce((listener) => {
      mocks.listeners.groupCreated.push(listener);
      throw new Error('registration failed');
    });
    const { entry } = await loadEntry(); activeEntry = entry;
    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);
    expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    expect(mocks.listeners.groupCreated).toHaveLength(0);
  });

  it('does not create a group when the creation event API is unavailable', async () => {
    setupCreation();
    const add = mocks.browserMock.tabGroups.onCreated.addListener;
    try {
      (mocks.browserMock.tabGroups.onCreated as any).addListener = undefined;
      const { entry } = await loadEntry(); activeEntry = entry;
      await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);
      expect(mocks.browserMock.tabs.group).not.toHaveBeenCalled();
    } finally {
      mocks.browserMock.tabGroups.onCreated.addListener = add;
    }
  });

  it('removes the creation listener if native grouping rejects', async () => {
    setupCreation();
    mocks.browserMock.tabs.group.mockRejectedValueOnce(new Error('grouping failed'));
    const { entry } = await loadEntry(); activeEntry = entry;
    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);
    expect(mocks.browserMock.tabs.group).toHaveBeenCalled();
    expect(mocks.listeners.groupCreated).toHaveLength(0);
  });

  function interceptLateRollbackReads(
    intercept: (phase: LateRollbackRead, snapshot: MockTab) => Partial<MockTab>,
  ): string[] {
    const phases: string[] = [];
    const getGroup = mocks.browserMock.tabGroups.get.getMockImplementation()!;
    const getWindow = mocks.browserMock.windows.get.getMockImplementation()!;
    const getTab = mocks.browserMock.tabs.get.getMockImplementation()!;
    mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => {
      phases.push('update-ack');
      // An apparently successful ACK with no native effect enters the real
      // compensation path and requires its original unnamed fingerprint.
      return { ...clone(mocks.control.groups.get(groupId)!), ...update };
    });
    mocks.browserMock.tabGroups.get.mockImplementation(async (groupId: number) => {
      const snapshot = await getGroup(groupId);
      if (groupId === 50 && snapshot.title === '') {
        if (phases.at(-1) === 'update-ack') phases.push('no-effect-native-read');
        else if (phases.at(-1) === 'rollback-initial-tab-read') phases.push('rollback-group-read');
        else if (phases.at(-1) === 'after group read') phases.push('rollback-current-group-read');
      }
      return snapshot;
    });
    mocks.browserMock.windows.get.mockImplementation(async (windowId: number) => {
      const snapshot = await getWindow(windowId);
      if (windowId === 1 && phases.at(-1) === 'rollback-current-group-read') {
        phases.push('rollback-final-window-read');
      }
      return snapshot;
    });
    mocks.browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      const snapshot = await getTab(tabId) as MockTab;
      if (tabId === 1) {
        if (phases.at(-1) === 'no-effect-native-read') {
          phases.push('rollback-initial-tab-read');
        } else if (phases.at(-1) === 'rollback-group-read') {
          phases.push('after group read');
          return intercept('after group read', snapshot);
        } else if (phases.at(-1) === 'rollback-final-window-read') {
          phases.push('after final window read');
          return intercept('after final window read', snapshot);
        }
      }
      return snapshot;
    });
    return phases;
  }

  it.each(['rename', 'recolor'] as const)(
    'automatic creation preserves a user %s before the first new-group read', async (change) => {
      const fixture = setupCreation();
      const groupTabs = mocks.browserMock.tabs.group.getMockImplementation()!;
      let personal: MockGroup | undefined;
      mocks.browserMock.tabs.group.mockImplementationOnce(async (options) => {
        const id = await groupTabs(options);
        personal = makePersonal(change);
        return id;
      });
      const { entry } = await loadEntry(); activeEntry = entry;

      await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

      expect(personal).toBeDefined();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expect(mocks.control.groups.get(50)).toEqual(personal);
      expect(fixture.tab.groupId).toBe(50);
      expectNoCurrentCreationClaim();
      expect(persistedOwnershipWrites().some((state) => state.groups.some((group) =>
        group.groupId === 50
        && group.expectedTitle === (personal!.title || '__NSP_UNNAMED_NEW_GROUP__')
        && group.expectedColor === personal!.color))).toBe(false);

      await entry.onDisable?.({ url: '' }); activeEntry = undefined;
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(mocks.control.groups.get(50)).toEqual(personal);
      expect(fixture.tab.groupId).toBe(50);
      expectUnrelatedUnchanged(fixture);
    },
  );

  it.each(['rename', 'recolor'] as const)(
    'automatic creation rechecks a user %s during pending ownership persistence', async (change) => {
      const fixture = setupCreation();
      const store = mocks.browserMock.storage.session.set.getMockImplementation()!;
      let personal: MockGroup | undefined;
      mocks.browserMock.storage.session.set.mockImplementation(async (values: Record<string, unknown>) => {
        await store(values);
        const state = values[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] as TabGroupingOwnershipState | undefined;
        if (!personal && state?.pendingCleanup === true && state.groups.some((group) =>
          group.groupId === 50 && group.expectedTitle === desiredTitle)) {
          expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
          personal = makePersonal(change);
        }
      });
      const { entry } = await loadEntry(); activeEntry = entry;

      await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

      expect(personal, 'The user intervention must occur at the pending-write boundary.').toBeDefined();
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expect(mocks.control.groups.get(50)).toEqual(personal);
      expectNoCurrentCreationClaim();
      expectNoFinalDesiredClaim();
      await entry.onDisable?.({ url: '' }); activeEntry = undefined;
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(fixture.tab.groupId).toBe(50);
      expect(mocks.control.groups.get(50)).toEqual(personal);
      expectUnrelatedUnchanged(fixture);
    },
  );

  it.each(['disable', 'permission loss'] as const)(
    'automatic creation stops updates after %s during a late native read', async (change) => {
      const fixture = setupCreation();
      const { entry } = await loadEntry(); activeEntry = entry;
      const getGroup = mocks.browserMock.tabGroups.get.getMockImplementation()!;
      let interrupted = false;
      let disabling: Promise<unknown> | undefined;
      mocks.browserMock.tabGroups.get.mockImplementation(async (groupId: number) => {
        const snapshot = await getGroup(groupId);
        if (groupId === 50 && !interrupted) {
          interrupted = true;
          if (change === 'disable') {
            disabling = Promise.resolve(entry.onDisable?.({ url: '' })).catch(() => undefined);
          } else mocks.control.permissionGranted = false;
        }
        return snapshot;
      });

      await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);
      if (disabling) { await disabling; activeEntry = undefined; }

      expect(interrupted).toBe(true);
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expectNoFinalDesiredClaim();
      if (change === 'permission loss') {
        expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
        expect(fixture.tab.groupId).toBe(50);
      }
      expectUnrelatedUnchanged(fixture);
    },
  );

  it('automatic creation does not finalize ownership from an update acknowledgement with no native effect', async () => {
    const fixture = setupCreation();
    mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => ({
      ...clone(mocks.control.groups.get(groupId)!), ...update,
    }));
    const { entry } = await loadEntry(); activeEntry = entry;

    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, { color: 'grey', title: desiredTitle });
    expect(mocks.control.groups.get(50)?.title).toBe('');
    expectNoFinalDesiredClaim();
    const state = mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] as TabGroupingOwnershipState | undefined;
    expect(state?.pendingCleanup === true || !state?.assignments.some((assignment) => assignment.tabId === 1)).toBe(true);
    expectUnrelatedUnchanged(fixture);
  });

  it.each(['rename', 'recolor'] as const)(
    'automatic creation relinquishes a user %s after the update acknowledgement', async (change) => {
      const fixture = setupCreation();
      const updateGroup = mocks.browserMock.tabGroups.update.getMockImplementation()!;
      let personal: MockGroup | undefined;
      mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => {
        const acknowledgement = clone(await updateGroup(groupId, update));
        // Preserve the acknowledged result while native state changes before
        // the caller's next continuation. No synthetic runtime event is needed.
        queueMicrotask(() => { personal = makePersonal(change); });
        return acknowledgement;
      });
      const { entry } = await loadEntry(); activeEntry = entry;

      await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

      expect(personal).toBeDefined();
      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledTimes(1);
      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, { color: 'grey', title: desiredTitle });
      expect(mocks.control.groups.get(50)).toEqual(personal);
      expectNoCurrentCreationClaim();
      expectNoFinalDesiredClaim();
      await entry.onDisable?.({ url: '' }); activeEntry = undefined;
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(fixture.tab.groupId).toBe(50);
      expect(mocks.control.groups.get(50)).toEqual(personal);
      expectUnrelatedUnchanged(fixture);
    },
  );

  it.each([
    { label: 'an already canonical title', title: desiredTitle },
    { label: 'a whitespace-only title', title: '   ' },
  ])('automatic creation rejects $label instead of adopting the first fingerprint', async ({ title }) => {
    const fixture = setupCreation();
    const groupTabs = mocks.browserMock.tabs.group.getMockImplementation()!;
    let changed = false;
    mocks.browserMock.tabs.group.mockImplementationOnce(async (options) => {
      const id = await groupTabs(options);
      mocks.control.groups.get(id)!.title = title;
      changed = true;
      return id;
    });
    const { entry } = await loadEntry(); activeEntry = entry;

    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

    expect(changed).toBe(true);
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.control.groups.get(50)).toEqual({ id: 50, windowId: 1, title, color: 'grey' });
    expectNoCurrentCreationClaim();
    expect(persistedOwnershipWrites().some((state) => state.groups.some((group) =>
      group.groupId === 50 && group.expectedTitle === title))).toBe(false);
    await entry.onDisable?.({ url: '' }); activeEntry = undefined;
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(fixture.tab.groupId).toBe(50);
    expect(mocks.control.groups.get(50)?.title).toBe(title);
    expectUnrelatedUnchanged(fixture);
  });

  it.each(['URL', 'group', 'window'] as const)(
    'automatic creation stops a %s change during pending desired ownership persistence', async (change) => {
      const fixture = setupCreation();
      const store = mocks.browserMock.storage.session.set.getMockImplementation()!;
      let changed = false;
      mocks.browserMock.storage.session.set.mockImplementation(async (values: Record<string, unknown>) => {
        await store(values);
        const state = values[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] as TabGroupingOwnershipState | undefined;
        if (!changed && state?.pendingCleanup === true && state.groups.some((group) =>
          group.groupId === 50 && group.expectedTitle === desiredTitle)) {
          changed = true;
          if (change === 'URL') fixture.tab.url = 'https://example.invalid/new-destination';
          else if (change === 'group') fixture.tab.groupId = 77;
          else {
            mocks.control.windows.set(2, { id: 2, type: 'normal' });
            fixture.tab.windowId = 2;
            mocks.control.groups.get(50)!.windowId = 2;
          }
        }
      });
      const { entry } = await loadEntry(); activeEntry = entry;

      await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

      expect(changed, 'The target must change during the pending-write acknowledgement.').toBe(true);
      expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
      expectNoFinalDesiredClaim();
      expectNoCurrentCreationClaim();
      if (change === 'URL') expect(fixture.tab.url).toBe('https://example.invalid/new-destination');
      else {
        expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
        expect(fixture.tab.groupId).toBe(change === 'group' ? 77 : 50);
        expect(fixture.tab.windowId).toBe(change === 'window' ? 2 : 1);
      }
      await entry.onDisable?.({ url: '' }); activeEntry = undefined;
      if (change !== 'URL') expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expectUnrelatedUnchanged(fixture);
    },
  );

  it('automatic creation retains the actual unnamed fingerprint when an ineffective update cannot be rolled back', async () => {
    const fixture = setupCreation();
    mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => ({
      ...clone(mocks.control.groups.get(groupId)!), ...update,
    }));
    mocks.browserMock.tabs.ungroup.mockRejectedValueOnce(new Error('Synthetic rollback refusal'));
    const { entry } = await loadEntry(); activeEntry = entry;

    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, { color: 'grey', title: desiredTitle });
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(fixture.tab.groupId).toBe(50);
    expect(mocks.control.groups.get(50)?.title).toBe('');
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [{ groupId: 50, tabId: 1 }],
      groups: [{
        bucketKey: '3050000:TSTDRV', expectedColor: 'grey', expectedTitle: '__NSP_UNNAMED_NEW_GROUP__',
        groupId: 50, windowId: 1,
      }],
      pendingCleanup: true, version: 1,
    });
    expectNoFinalDesiredClaim();

    await entry.onDisable?.({ url: '' }); activeEntry = undefined;
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(2);
    expect(fixture.tab.groupId).toBe(-1);
    expectNoCurrentCreationClaim();
    expectUnrelatedUnchanged(fixture);
  });

  it('automatic creation retains only its native fallback after permission loss during pending desired persistence', async () => {
    const fixture = setupCreation();
    const store = mocks.browserMock.storage.session.set.getMockImplementation()!;
    let revoked = false;
    mocks.browserMock.storage.session.set.mockImplementation(async (values: Record<string, unknown>) => {
      await store(values);
      const state = values[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] as TabGroupingOwnershipState | undefined;
      if (!revoked && state?.pendingCleanup === true && state.groups.some((group) =>
        group.groupId === 50 && group.expectedTitle === desiredTitle)) {
        revoked = true;
        mocks.control.permissionGranted = false;
      }
    });
    const { entry } = await loadEntry(); activeEntry = entry;

    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

    expect(revoked).toBe(true);
    expect(mocks.browserMock.tabGroups.update).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(fixture.tab.groupId).toBe(50);
    expect(mocks.control.groups.get(50)?.title).toBe('');
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual({
      assignments: [{ groupId: 50, tabId: 1 }],
      groups: [{
        bucketKey: '3050000:TSTDRV', expectedColor: 'grey', expectedTitle: '__NSP_UNNAMED_NEW_GROUP__',
        groupId: 50, windowId: 1,
      }],
      pendingCleanup: true, version: 1,
    });
    expectNoFinalDesiredClaim();

    mocks.control.permissionGranted = true;
    await entry.onDisable?.({ url: '' }); activeEntry = undefined;
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(fixture.tab.groupId).toBe(-1);
    expectNoCurrentCreationClaim();
    expectUnrelatedUnchanged(fixture);
  });

  it('automatic creation refuses rollback after permission loss in the final tab read following its window check', async () => {
    const fixture = setupCreation();
    const phases: string[] = [];
    const getGroup = mocks.browserMock.tabGroups.get.getMockImplementation()!;
    const getWindow = mocks.browserMock.windows.get.getMockImplementation()!;
    const getTab = mocks.browserMock.tabs.get.getMockImplementation()!;
    mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => {
      phases.push('update-ack');
      // The acknowledgement looks successful, but the native group remains unnamed.
      return { ...clone(mocks.control.groups.get(groupId)!), ...update };
    });
    mocks.browserMock.tabGroups.get.mockImplementation(async (groupId: number) => {
      const snapshot = await getGroup(groupId);
      if (groupId === 50 && phases.at(-1) === 'update-ack' && snapshot.title === '') {
        phases.push('no-effect-native-read');
      }
      return snapshot;
    });
    mocks.browserMock.windows.get.mockImplementation(async (windowId: number) => {
      const snapshot = await getWindow(windowId);
      if (windowId === 1 && phases.at(-1) === 'no-effect-native-read') {
        phases.push('compensation-window-read');
      }
      return snapshot;
    });
    mocks.browserMock.tabs.get.mockImplementation(async (tabId: number) => {
      const snapshot = await getTab(tabId);
      if (tabId === 1 && phases.at(-1) === 'compensation-window-read') {
        expect(snapshot).toEqual(fixture.tab);
        phases.push('permission-revoked-on-final-tab-read');
        mocks.control.permissionGranted = false;
      }
      return snapshot;
    });
    const { entry } = await loadEntry(); activeEntry = entry;

    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

    expect(phases).toEqual([
      'update-ack', 'no-effect-native-read', 'compensation-window-read', 'permission-revoked-on-final-tab-read',
    ]);
    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, { color: 'grey', title: desiredTitle });
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(fixture.tab.groupId).toBe(50);
    expect(mocks.control.groups.get(50)).toEqual({ id: 50, windowId: 1, title: '', color: 'grey' });
    expectNoFinalDesiredClaim();
    const fallbackPending = {
      assignments: [{ groupId: 50, tabId: 1 }],
      groups: [{
        bucketKey: '3050000:TSTDRV', expectedColor: 'grey', expectedTitle: '__NSP_UNNAMED_NEW_GROUP__',
        groupId: 50, windowId: 1,
      }],
      pendingCleanup: true, version: 1,
    };
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(fallbackPending);

    await entry.onDisable?.({ url: '' }); activeEntry = undefined;
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(fallbackPending);
    expectUnrelatedUnchanged(fixture);
  });

  it.each([
    { phase: 'pending desired', resume: 'onUpdated' },
    { phase: 'pending desired', resume: 'onActivated' },
    { phase: 'update ACK', resume: 'onUpdated' },
    { phase: 'update ACK', resume: 'onActivated' },
  ] as const)('automatic creation respects a manual departure during $phase when $resume resumes afterwards', async ({ phase, resume }) => {
    const fixture = setupCreation();
    let departed = false;
    const store = mocks.browserMock.storage.session.set.getMockImplementation()!;
    const updateGroup = mocks.browserMock.tabGroups.update.getMockImplementation()!;
    mocks.browserMock.storage.session.set.mockImplementation(async (values: Record<string, unknown>) => {
      await store(values);
      const state = values[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] as TabGroupingOwnershipState | undefined;
      if (phase === 'pending desired' && !departed && state?.pendingCleanup === true
        && state.groups.some((group) => group.groupId === 50 && group.expectedTitle === desiredTitle)) {
        departed = true;
        fixture.tab.groupId = -1;
      }
    });
    if (phase === 'update ACK') {
      mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => {
        const acknowledgement = clone(await updateGroup(groupId, update));
        queueMicrotask(() => {
          departed = true;
          fixture.tab.groupId = -1;
        });
        return acknowledgement;
      });
    }
    const { entry } = await loadEntry(); activeEntry = entry;

    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

    expect(departed, 'The user must leave the group before the creation finishes.').toBe(true);
    expect(fixture.tab.groupId).toBe(-1);
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledTimes(phase === 'update ACK' ? 1 : 0);
    if (phase === 'update ACK') {
      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, { color: 'grey', title: desiredTitle });
    }
    expectNoFinalDesiredClaim();
    expect(mocks.listeners.tabUpdated[0]).toBeTypeOf('function');
    expect(mocks.listeners.tabActivated[0]).toBeTypeOf('function');

    if (resume === 'onUpdated') {
      mocks.listeners.tabUpdated[0](1, { groupId: -1, status: 'complete' }, clone(fixture.tab));
    } else mocks.listeners.tabActivated[0]({ tabId: 1 });
    // The real read-only scan runs through the same queue after the native
    // callback, proving that negative assertions are not racing that callback.
    expect((await dispatchRepairRequest({ action: 'scan' })).ok).toBe(true);

    const optedOut = {
      assignments: [], groups: [], manualOptOuts: [{ tabId: 1, windowId: 1 }], version: 1,
    };
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(optedOut);
    expect(fixture.tab.groupId).toBe(-1);
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expectUnrelatedUnchanged(fixture);

    // Further ordinary completion/activation events must retain the same
    // tab-and-window opt-out, without turning it into a global account opt-out.
    mocks.listeners.tabUpdated[0](1, { groupId: -1, status: 'complete' }, clone(fixture.tab));
    mocks.listeners.tabActivated[0]({ tabId: 1 });
    expect((await dispatchRepairRequest({ action: 'scan' })).ok).toBe(true);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(optedOut);
    expect(fixture.tab.groupId).toBe(-1);
    expectUnrelatedUnchanged(fixture);
  });

  it.each(['after group read', 'after final window read'] as const)(
    'automatic creation preserves a manual departure observed %s during rollback', async (targetPhase) => {
      const fixture = setupCreation();
      let departed = false;
      const phases = interceptLateRollbackReads((phase, snapshot) => {
        if (phase !== targetPhase) return snapshot;
        expect(snapshot).toEqual(fixture.tab);
        departed = true;
        fixture.tab.groupId = -1;
        return clone(fixture.tab);
      });
      const { entry } = await loadEntry(); activeEntry = entry;

      await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

      expect(departed, 'The native departure must happen at the requested rollback read.').toBe(true);
      expect(phases.at(-1)).toBe(targetPhase);
      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledTimes(1);
      expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, { color: 'grey', title: desiredTitle });
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expect(fixture.tab.groupId).toBe(-1);
      expect(mocks.control.groups.get(50)).toEqual({ id: 50, windowId: 1, title: '', color: 'grey' });
      expectNoFinalDesiredClaim();
      const optedOut = {
        assignments: [], groups: [], manualOptOuts: [{ tabId: 1, windowId: 1 }], version: 1,
      };
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(optedOut);
      expectUnrelatedUnchanged(fixture);

      expect(mocks.listeners.tabUpdated[0]).toBeTypeOf('function');
      expect(mocks.listeners.tabActivated[0]).toBeTypeOf('function');
      mocks.listeners.tabUpdated[0](1, { groupId: -1, status: 'complete' }, clone(fixture.tab));
      mocks.listeners.tabActivated[0]({ tabId: 1 });
      // Queue the real read-only scan behind both native callbacks.
      expect((await dispatchRepairRequest({ action: 'scan' })).ok).toBe(true);
      expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(optedOut);
      expect(fixture.tab.groupId).toBe(-1);
      expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
      expectUnrelatedUnchanged(fixture);
    },
  );

  it.each([
    { phase: 'after group read', defect: 'wrong id' },
    { phase: 'after group read', defect: 'missing windowId' },
    { phase: 'after group read', defect: 'missing groupId' },
    { phase: 'after final window read', defect: 'wrong id' },
    { phase: 'after final window read', defect: 'missing windowId' },
    { phase: 'after final window read', defect: 'missing groupId' },
  ] as const)('automatic creation retains pending ownership for $defect $phase instead of inferring departure', async ({ phase: targetPhase, defect }) => {
    const fixture = setupCreation();
    let returnedUncertainSnapshot = false;
    const phases = interceptLateRollbackReads((phase, snapshot) => {
      if (phase !== targetPhase) return snapshot;
      expect(snapshot).toEqual(fixture.tab);
      returnedUncertainSnapshot = true;
      // Only the browser response is incomplete: neither the native target nor
      // the personal tab with the other id changes in this fixture.
      const uncertain: Partial<MockTab> = clone(snapshot);
      if (defect === 'wrong id') uncertain.id = 99;
      else if (defect === 'missing windowId') delete uncertain.windowId;
      else delete uncertain.groupId;
      return uncertain;
    });
    const { entry } = await loadEntry(); activeEntry = entry;

    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);

    expect(returnedUncertainSnapshot, 'The malformed response must reach the requested rollback read.').toBe(true);
    expect(phases.at(-1)).toBe(targetPhase);
    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabGroups.update).toHaveBeenCalledWith(50, { color: 'grey', title: desiredTitle });
    expect(mocks.browserMock.tabs.ungroup).not.toHaveBeenCalled();
    expect(fixture.tab).toEqual(netsuiteTab(1, { groupId: 50 }));
    expect(mocks.control.groups.get(50)).toEqual({ id: 50, windowId: 1, title: '', color: 'grey' });
    expectNoFinalDesiredClaim();
    const fallbackPending = {
      assignments: [{ groupId: 50, tabId: 1 }],
      groups: [{
        bucketKey: '3050000:TSTDRV', expectedColor: 'grey', expectedTitle: '__NSP_UNNAMED_NEW_GROUP__',
        groupId: 50, windowId: 1,
      }],
      pendingCleanup: true, version: 1,
    };
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(fallbackPending);
    expectUnrelatedUnchanged(fixture);
  });

  it('automatic creation does not invent a manual opt-out after its own successful compensation', async () => {
    const fixture = setupCreation();
    const ungroup = mocks.browserMock.tabs.ungroup.getMockImplementation()!;
    let compensated = false;
    mocks.browserMock.tabGroups.update.mockImplementationOnce(async (groupId: number, update: Partial<MockGroup>) => ({
      ...clone(mocks.control.groups.get(groupId)!), ...update,
    }));
    mocks.browserMock.tabs.ungroup.mockImplementationOnce(async (tabIds: number | number[]) => {
      await ungroup(tabIds);
      compensated = true;
      expect(fixture.tab.groupId).toBe(-1);
      expect(mocks.listeners.tabUpdated[0]).toBeTypeOf('function');
      // Emit the native group-change notification caused by the actual mocked
      // browser API effect, not a user action or a fabricated runtime handler.
      mocks.listeners.tabUpdated[0](1, { groupId: -1 }, clone(fixture.tab));
    });
    const { entry } = await loadEntry(); activeEntry = entry;

    await Promise.resolve(entry.onEnable?.({ url: '' })).catch(() => undefined);
    expect((await dispatchRepairRequest({ action: 'scan' })).ok).toBe(true);

    expect(compensated).toBe(true);
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledWith(1);
    expect(fixture.tab.groupId).toBe(-1);
    expectNoCurrentCreationClaim();
    expectNoFinalDesiredClaim();
    const afterCompensation = mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY] as TabGroupingOwnershipState | undefined;
    expect(afterCompensation?.manualOptOuts ?? []).toEqual([]);
    expectUnrelatedUnchanged(fixture);

    expect(mocks.listeners.tabActivated[0]).toBeTypeOf('function');
    mocks.listeners.tabActivated[0]({ tabId: 1 });
    expect((await dispatchRepairRequest({ action: 'scan' })).ok).toBe(true);

    expect(mocks.browserMock.tabs.group).toHaveBeenCalledTimes(2);
    expect(mocks.browserMock.tabs.group).toHaveBeenLastCalledWith({ tabIds: 1, createProperties: { windowId: 1 } });
    expect(fixture.tab.groupId).toBe(51);
    expect(mocks.control.sessionData[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]).toEqual(ownedState(51, [1]));
    expect(mocks.browserMock.tabs.ungroup).toHaveBeenCalledTimes(1);
    expect(mocks.browserMock.tabGroups.update).toHaveBeenLastCalledWith(51, { color: 'grey', title: desiredTitle });
    expect(mocks.control.groups.get(77)).toEqual(fixture.personalGroup);
    expect(mocks.control.tabs.find((tab) => tab.id === 99)).toEqual(fixture.personalTab);
  });

  describe('duplicate NetSuite group reconciliation and alphabetical sorting', () => {
    it('scans and merges duplicate unowned NetSuite groups while preserving personal user groups', async () => {
      // Two duplicate unowned groups created by browser restart/tab restores
      mocks.control.groups.set(10, {
        color: 'yellow',
        id: 10,
        title: '7510000 - SB2',
        windowId: 1,
      });
      mocks.control.groups.set(11, {
        color: 'yellow',
        id: 11,
        title: '7510000 - SB2',
        windowId: 1,
      });
      // Personal user group with a NetSuite tab inside
      mocks.control.groups.set(20, {
        color: 'purple',
        id: 20,
        title: 'P1 USER PRESERVED',
        windowId: 1,
      });

      mocks.control.tabs = [
        netsuiteTab(1, { groupId: 10, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' }),
        netsuiteTab(2, { groupId: 11, url: 'https://7510000-sb2.app.netsuite.com/app/common/search/search.nl' }),
        netsuiteTab(3, { groupId: 20, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' }),
      ];

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({ url: '' });

      // Scan groups
      const scanResponse = await dispatchRepairRequest({ action: 'scan' });
      expect(scanResponse.ok).toBe(true);
      expect(scanResponse.action).toBe('scan');
      if (scanResponse.action !== 'scan' || !scanResponse.ok) throw new Error('Expected successful scan response');

      // Candidate groups are the two NetSuite duplicate groups (10 and 11). Personal group (20) must be ignored.
      expect(scanResponse.preview.candidateGroups).toBe(2);
      expect(scanResponse.preview.duplicateGroups).toBe(2);
      expect(scanResponse.preview.groups.some((g: { groupId: number }) => g.groupId === 20)).toBe(false);

      // Perform Repair
      const repairResponse = await dispatchRepairRequest({
        action: 'repair',
        expectedDigest: scanResponse.preview.digest,
      });
      expect(repairResponse.ok).toBe(true);
      expect(repairResponse.action).toBe('repair');
      if (repairResponse.action !== 'repair') throw new Error('Expected repair response');
      expect(repairResponse.outcome).toBe('complete');

      // Tab 2 has been merged into canonical Group 10
      expect(mocks.control.tabs.find((t) => t.id === 2)?.groupId).toBe(10);
      // Personal group and tab remain untouched
      expect(mocks.control.tabs.find((t) => t.id === 3)?.groupId).toBe(20);
      expect(mocks.control.groups.get(20)?.title).toBe('P1 USER PRESERVED');

      // Subsequent scan shows 0 duplicates
      const afterScan = await dispatchRepairRequest({ action: 'scan' });
      if (afterScan.action !== 'scan' || !afterScan.ok) throw new Error('Expected successful scan response');
      expect(afterScan.preview.duplicateGroups).toBe(0);
    });

    it('sorts tab groups alphabetically in ascending order', async () => {
      // Unsorted NetSuite groups in window
      mocks.control.groups.set(10, {
        color: 'grey',
        id: 10,
        title: '3050000 - TSTDRV',
        windowId: 1,
      });
      mocks.control.groups.set(11, {
        color: 'yellow',
        id: 11,
        title: '1234567 - SB1',
        windowId: 1,
      });
      mocks.control.groups.set(12, {
        color: 'green',
        id: 12,
        title: '2345678 - PROD',
        windowId: 1,
      });

      mocks.control.tabs = [
        netsuiteTab(1, { groupId: 10, index: 0, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' }),
        netsuiteTab(2, { groupId: 11, index: 1, url: 'https://1234567-sb1.app.netsuite.com/app/center/card.nl' }),
        netsuiteTab(3, { groupId: 12, index: 2, url: 'https://2345678.app.netsuite.com/app/center/card.nl' }),
        { groupId: -1, id: 4, index: 3, url: 'https://example.com', windowId: 1 },
      ];

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({
        settings: { sortGroupsAlphabetically: true },
        url: '',
      });

      const scanResponse = await dispatchRepairRequest({ action: 'scan' });
      if (scanResponse.action !== 'scan' || !scanResponse.ok) throw new Error('Expected successful scan response');
      expect(scanResponse.preview.unsortedGroups).toBe(1);

      const repairResponse = await dispatchRepairRequest({
        action: 'repair',
        expectedDigest: scanResponse.preview.digest,
      });
      expect(repairResponse.ok).toBe(true);

      // Verify that tabGroups.move was called to sort groups in order:
      // 1234567 - SB1, 2345678 - PROD, 3050000 - TSTDRV
      expect(mocks.browserMock.tabGroups.move).toHaveBeenCalled();
      const movedGroupIds = mocks.browserMock.tabGroups.move.mock.calls.map((call) => call[0]);
      expect(movedGroupIds).toEqual([11, 12, 10]);

      // Ungrouped tab 4 remains after the sorted groups
      const tab4 = mocks.control.tabs.find((t) => t.id === 4);
      expect(tab4?.groupId).toBe(-1);
    });

    it('reconciles duplicate group containing an IP tab and detaches external tab', async () => {
      // Group 10 has valid NetSuite URL
      mocks.control.groups.set(10, {
        color: 'yellow',
        id: 10,
        title: '7510000 - SB2',
        windowId: 1,
      });
      // Group 11 has the same title but only an IP tab
      mocks.control.groups.set(11, {
        color: 'yellow',
        id: 11,
        title: '7510000 - SB2',
        windowId: 1,
      });

      mocks.control.tabs = [
        netsuiteTab(1, { groupId: 10, url: 'https://7510000-sb2.app.netsuite.com/app/center/card.nl' }),
        { groupId: 11, id: 2, index: 1, url: 'http://192.168.1.50/dev', windowId: 1 },
      ];

      const { entry } = await loadEntry();
      activeEntry = entry;
      await entry.onEnable?.({
        settings: { detachNonNetSuiteTabs: true },
        url: '',
      });

      const scanResponse = await dispatchRepairRequest({
        action: 'scan',
        detachNonNetSuiteTabs: true,
      });
      if (scanResponse.action !== 'scan' || !scanResponse.ok) throw new Error('Expected successful scan');

      // Both groups are identified as candidates
      expect(scanResponse.preview.candidateGroups).toBe(2);
      expect(scanResponse.preview.duplicateGroups).toBe(2);
      expect(scanResponse.preview.detachableNonNetSuiteTabs).toBe(1);

      const repairResponse = await dispatchRepairRequest({
        action: 'repair',
        detachNonNetSuiteTabs: true,
        expectedDigest: scanResponse.preview.digest,
      });
      expect(repairResponse.ok).toBe(true);

      // IP Tab 2 has been detached (ungrouped)
      expect(mocks.control.tabs.find((t) => t.id === 2)?.groupId).toBe(-1);
      // Canonical group 10 retains tab 1
      expect(mocks.control.tabs.find((t) => t.id === 1)?.groupId).toBe(10);
    });
  });
});


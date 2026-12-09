export const TAB_GROUPING_REPAIR_MESSAGE = 'nsp:tab-grouping-repair';
export const TAB_GROUPING_REPAIR_SOURCE = 'nsp:options:tab-grouping-repair';

export interface TabGroupingRepairGroupPreview {
  bucketKey: string;
  duplicate: boolean;
  fragmented: boolean;
  groupId: number;
  ignoredTabs: number;
  movableTabs: number;
  outdated?: boolean;
  tabCount: number;
  title: string;
  windowId: number;
}

export interface TabGroupingRepairPreview {
  candidateGroups: number;
  digest: string;
  duplicateGroups: number;
  fragmentedGroups: number;
  groups: TabGroupingRepairGroupPreview[];
  ignoredTabs: number;
  nonNetSuiteTabs: number;
  outdatedGroups?: number;
  unsortedGroups?: number;
  detachableNonNetSuiteTabs: number;
  movableTabs: number;
  scannedTabs: number;
}

export type TabGroupingRepairRequest = {
  action: 'scan';
  correlationId: string;
  detachNonNetSuiteTabs: boolean;
  source: typeof TAB_GROUPING_REPAIR_SOURCE;
  type: typeof TAB_GROUPING_REPAIR_MESSAGE;
} | {
  action: 'repair';
  correlationId: string;
  detachNonNetSuiteTabs: boolean;
  expectedDigest: string;
  source: typeof TAB_GROUPING_REPAIR_SOURCE;
  type: typeof TAB_GROUPING_REPAIR_MESSAGE;
};

export interface TabGroupingRepairConfirmedCounts {
  repairedTabs: number;
  normalizedGroups: number;
  outdatedGroups: number;
  sortedWindows?: number;
}

export type TabGroupingRepairOutcome = 'complete' | 'partial' | 'uncertain' | 'refused';

export type TabGroupingRepairResponse = { correlationId: string } & (
  | { action: 'scan'; ok: true; preview: TabGroupingRepairPreview; recoveryBlocked: boolean }
  | { action: 'scan'; ok: false; error: string; recoveryBlocked: boolean }
  | {
    action: 'repair'; ok: true; outcome: 'complete';
    confirmed: TabGroupingRepairConfirmedCounts;
    preview: TabGroupingRepairPreview; recoveryBlocked: false;
  }
  | {
    action: 'repair'; ok: false; outcome: Exclude<TabGroupingRepairOutcome, 'complete'>;
    confirmed: TabGroupingRepairConfirmedCounts; error: string; recoveryBlocked: boolean;
  }
);

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000;
const isBrowserId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isDigest = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
const isCorrelationId = (value: unknown): value is string =>
  typeof value === 'string' && /^nsp_tab_repair_[a-z0-9_-]{8,96}$/i.test(value);

function hasOnlyKeys(value: Record<string, unknown>, required: string[], optional: string[] = []): boolean {
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key))
    && Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
}

export function isTabGroupingRepairPreview(value: unknown): value is TabGroupingRepairPreview {
  if (!isObject(value) || !hasOnlyKeys(value, [
    'candidateGroups', 'digest', 'duplicateGroups', 'fragmentedGroups', 'groups',
    'ignoredTabs', 'nonNetSuiteTabs', 'detachableNonNetSuiteTabs', 'movableTabs', 'scannedTabs',
  ], ['outdatedGroups', 'unsortedGroups']) || !isDigest(value.digest) || !Array.isArray(value.groups)
    || value.groups.length > 10_000) return false;
  const counts = ['candidateGroups', 'duplicateGroups', 'fragmentedGroups', 'ignoredTabs',
    'nonNetSuiteTabs', 'detachableNonNetSuiteTabs', 'movableTabs', 'scannedTabs'];
  if (!counts.every((key) => isCount(value[key]))
    || ('outdatedGroups' in value && value.outdatedGroups !== undefined && !isCount(value.outdatedGroups))
    || ('unsortedGroups' in value && value.unsortedGroups !== undefined && !isCount(value.unsortedGroups))) return false;
  const ids = new Set<number>();
  for (const group of value.groups) {
    if (!isObject(group) || !hasOnlyKeys(group, [
      'bucketKey', 'duplicate', 'fragmented', 'groupId', 'ignoredTabs', 'movableTabs',
      'tabCount', 'title', 'windowId',
    ], ['outdated']) || typeof group.bucketKey !== 'string' || !group.bucketKey.length
      || group.bucketKey.length > 256 || typeof group.title !== 'string' || group.title.length > 4096
      || typeof group.duplicate !== 'boolean' || typeof group.fragmented !== 'boolean'
      || ('outdated' in group && typeof group.outdated !== 'boolean')
      || !isBrowserId(group.groupId) || !isBrowserId(group.windowId)
      || !isCount(group.tabCount) || !isCount(group.ignoredTabs) || !isCount(group.movableTabs)
      || group.ignoredTabs + group.movableTabs > group.tabCount || ids.has(group.groupId)) return false;
    ids.add(group.groupId);
  }
  const preview = value as unknown as TabGroupingRepairPreview;
  return preview.candidateGroups === preview.groups.length
    && preview.duplicateGroups === preview.groups.filter((group) => group.duplicate).length
    && preview.fragmentedGroups === preview.groups.filter((group) => group.fragmented).length
    && (preview.outdatedGroups ?? 0) === preview.groups.filter((group) => group.outdated).length
    && preview.scannedTabs === preview.groups.reduce((sum, group) => sum + group.tabCount, 0)
    && preview.ignoredTabs === preview.groups.reduce((sum, group) => sum + group.ignoredTabs, 0)
    && preview.movableTabs === preview.groups.reduce((sum, group) => sum + group.movableTabs, 0)
    && preview.nonNetSuiteTabs <= preview.scannedTabs
    && preview.detachableNonNetSuiteTabs <= preview.nonNetSuiteTabs;
}

/** Counts describe confirmed operations only, never intended or rolled-back work. */
export function isTabGroupingRepairResponse(
  value: unknown,
  expected: Pick<TabGroupingRepairRequest, 'action' | 'correlationId'>,
): value is TabGroupingRepairResponse {
  if (!isObject(value) || !isCorrelationId(value.correlationId)
    || value.correlationId !== expected.correlationId || value.action !== expected.action
    || typeof value.ok !== 'boolean' || typeof value.recoveryBlocked !== 'boolean') return false;
  const common = ['action', 'correlationId', 'ok', 'recoveryBlocked'];
  const validError = () => typeof value.error === 'string' && value.error.length > 0 && value.error.length <= 512;
  if (value.action === 'scan') {
    return value.ok
      ? hasOnlyKeys(value, [...common, 'preview']) && isTabGroupingRepairPreview(value.preview)
      : hasOnlyKeys(value, [...common, 'error']) && validError();
  }
  if (value.action !== 'repair' || !isObject(value.confirmed)
    || !hasOnlyKeys(value.confirmed, ['repairedTabs', 'normalizedGroups', 'outdatedGroups'], ['sortedWindows'])
    || !Object.values(value.confirmed).every(isCount)) return false;
  return value.ok
    ? hasOnlyKeys(value, [...common, 'outcome', 'confirmed', 'preview'])
      && value.outcome === 'complete' && value.recoveryBlocked === false && isTabGroupingRepairPreview(value.preview)
    : hasOnlyKeys(value, [...common, 'outcome', 'confirmed', 'error'])
      && typeof value.outcome === 'string' && ['partial', 'uncertain', 'refused'].includes(value.outcome) && validError();
}

export function hasTabGroupingRepairChanges(preview: TabGroupingRepairPreview | null): boolean {
  return Boolean(preview && (preview.movableTabs || preview.duplicateGroups || preview.fragmentedGroups
    || preview.detachableNonNetSuiteTabs || preview.outdatedGroups || preview.unsortedGroups));
}

export function isTabGroupingRepairRequest(value: unknown): value is TabGroupingRepairRequest {
  if (!isObject(value)) return false;
  const request = value as Partial<TabGroupingRepairRequest>;
  if (
    request.type !== TAB_GROUPING_REPAIR_MESSAGE
    || request.source !== TAB_GROUPING_REPAIR_SOURCE
    || !isCorrelationId(request.correlationId)
    || typeof request.detachNonNetSuiteTabs !== 'boolean'
  ) return false;
  const keys = ['action', 'correlationId', 'detachNonNetSuiteTabs', 'source', 'type'];
  if (request.action === 'scan') return hasOnlyKeys(value, keys);
  return request.action === 'repair'
    && hasOnlyKeys(value, [...keys, 'expectedDigest']) && isDigest(request.expectedDigest);
}

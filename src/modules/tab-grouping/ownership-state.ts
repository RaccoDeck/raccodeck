import type { TabGroupingGroupColor, TabGroupingOwnershipState } from './ownership';
import { isTabGroupingGroupColor, readTabGroupingDataRecord as readRecord } from './storage-data';

export type TabGroupingOwnershipStateParseResult =
  | { status: 'valid'; state: TabGroupingOwnershipState }
  | { status: 'invalid' };

const MAX_GROUPS = 1_000;
const MAX_TABS = 10_000;
const MAX_TEXT_LENGTH = 160;

/** Reject sparse/decorated arrays and accessors without reading their values. */
function readArray(value: unknown, maximum: number): unknown[] | null {
  if (!Array.isArray(value)) return null;
  const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
  if (!Number.isSafeInteger(length) || length < 0 || length > maximum) return null;
  if (Reflect.ownKeys(value).length !== length + 1) return null;
  const items: unknown[] = [];
  for (let index = 0; index < length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !('value' in descriptor)) return null;
    items.push(descriptor.value);
  }
  return items;
}

function isId(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT_LENGTH;
}

/**
 * Strict, bounded snapshot parsing only. Validity does not prove native ownership
 * or session continuity. Invalid input never becomes a valid empty ledger.
 */
export function parseTabGroupingOwnershipState(value: unknown): TabGroupingOwnershipStateParseResult {
  try {
    const record = readRecord(value, ['version', 'groups', 'assignments', 'manualOptOuts', 'pendingCleanup']);
    if (!record || record.version !== 1
      || (record.pendingCleanup !== undefined && record.pendingCleanup !== true)) return { status: 'invalid' };
    const rawGroups = readArray(record.groups, MAX_GROUPS);
    const rawAssignments = readArray(record.assignments, MAX_TABS);
    const rawOptOuts = record.manualOptOuts === undefined ? [] : readArray(record.manualOptOuts, MAX_TABS);
    if (!rawGroups || !rawAssignments || !rawOptOuts) return { status: 'invalid' };

    const groups: TabGroupingOwnershipState['groups'] = [];
    const windowsByGroup = new Map<number, number>();
    for (const item of rawGroups) {
      const group = readRecord(item, ['groupId', 'windowId', 'bucketKey', 'expectedTitle', 'expectedColor']);
      if (!group || !isId(group.groupId) || !isId(group.windowId)
        || !isText(group.bucketKey) || !isText(group.expectedTitle)
        || !isTabGroupingGroupColor(group.expectedColor)
        || windowsByGroup.has(group.groupId)) return { status: 'invalid' };
      windowsByGroup.set(group.groupId, group.windowId);
      groups.push({
        groupId: group.groupId,
        windowId: group.windowId,
        bucketKey: group.bucketKey,
        expectedTitle: group.expectedTitle,
        expectedColor: group.expectedColor as TabGroupingGroupColor,
      });
    }

    const assignments: TabGroupingOwnershipState['assignments'] = [];
    const assignedWindows = new Map<number, number>();
    for (const item of rawAssignments) {
      const assignment = readRecord(item, ['groupId', 'tabId']);
      if (!assignment || !isId(assignment.groupId) || !isId(assignment.tabId)
        || !windowsByGroup.has(assignment.groupId) || assignedWindows.has(assignment.tabId)) return { status: 'invalid' };
      assignedWindows.set(assignment.tabId, windowsByGroup.get(assignment.groupId)!);
      assignments.push({ groupId: assignment.groupId, tabId: assignment.tabId });
    }

    const manualOptOuts: NonNullable<TabGroupingOwnershipState['manualOptOuts']> = [];
    const optedOutTabs = new Set<string>();
    for (const item of rawOptOuts) {
      const optOut = readRecord(item, ['tabId', 'windowId']);
      if (!optOut || !isId(optOut.tabId) || !isId(optOut.windowId)
        || assignedWindows.get(optOut.tabId) === optOut.windowId) return { status: 'invalid' };
      const optOutKey = `${optOut.windowId}:${optOut.tabId}`;
      if (optedOutTabs.has(optOutKey)) return { status: 'invalid' };
      optedOutTabs.add(optOutKey);
      manualOptOuts.push({ tabId: optOut.tabId, windowId: optOut.windowId });
    }

    return {
      status: 'valid',
      state: {
        version: 1,
        groups,
        assignments,
        ...(manualOptOuts.length ? { manualOptOuts } : {}),
        ...(record.pendingCleanup === true ? { pendingCleanup: true as const } : {}),
      },
    };
  } catch {
    // Unreadable object descriptors are malformed input, not empty ownership.
    return { status: 'invalid' };
  }
}

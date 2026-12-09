import { describe, expect, it } from 'vitest';
import {
  isTabGroupingRepairRequest,
  isTabGroupingRepairResponse,
  hasTabGroupingRepairChanges,
  type TabGroupingRepairPreview,
  TAB_GROUPING_REPAIR_MESSAGE,
  TAB_GROUPING_REPAIR_SOURCE,
} from '../src/modules/tab-grouping/repair-contract';

describe('tab grouping repair message contract', () => {
  const correlationId = 'nsp_tab_repair_12345678';
  const preview: TabGroupingRepairPreview = {
    candidateGroups: 1, digest: 'A'.repeat(64), duplicateGroups: 0, fragmentedGroups: 0,
    outdatedGroups: 1, ignoredTabs: 0, nonNetSuiteTabs: 0, detachableNonNetSuiteTabs: 0,
    movableTabs: 0, scannedTabs: 2,
    groups: [{ bucketKey: '1000000:PROD', duplicate: false, fragmented: false, outdated: true,
      groupId: 50, ignoredTabs: 0, movableTabs: 0, tabCount: 2, title: '1000000 - PROD', windowId: 1 }],
  };
  const confirmed = { repairedTabs: 1, normalizedGroups: 0, outdatedGroups: 1 };

  it('accepts bounded scan and repair requests', () => {
    expect(isTabGroupingRepairRequest({
      action: 'scan', correlationId, detachNonNetSuiteTabs: false,
      source: TAB_GROUPING_REPAIR_SOURCE, type: TAB_GROUPING_REPAIR_MESSAGE,
    })).toBe(true);
    expect(isTabGroupingRepairRequest({
      action: 'repair', correlationId, detachNonNetSuiteTabs: true, expectedDigest: 'A'.repeat(64),
      source: TAB_GROUPING_REPAIR_SOURCE, type: TAB_GROUPING_REPAIR_MESSAGE,
    })).toBe(true);
  });

  it('rejects malformed, surplus and stale-digest requests', () => {
    expect(isTabGroupingRepairRequest({
      action: 'scan', correlationId, detachNonNetSuiteTabs: false, arbitrary: true,
      source: TAB_GROUPING_REPAIR_SOURCE, type: TAB_GROUPING_REPAIR_MESSAGE,
    })).toBe(false);
    expect(isTabGroupingRepairRequest({
      action: 'scan', correlationId, detachNonNetSuiteTabs: false, expectedDigest: 'A'.repeat(64),
      source: TAB_GROUPING_REPAIR_SOURCE, type: TAB_GROUPING_REPAIR_MESSAGE,
    })).toBe(false);
    expect(isTabGroupingRepairRequest({
      action: 'repair', correlationId, detachNonNetSuiteTabs: false, expectedDigest: 'not-a-digest',
      source: TAB_GROUPING_REPAIR_SOURCE, type: TAB_GROUPING_REPAIR_MESSAGE,
    })).toBe(false);
    expect(isTabGroupingRepairRequest({
      action: 'scan', correlationId,
      source: TAB_GROUPING_REPAIR_SOURCE, type: TAB_GROUPING_REPAIR_MESSAGE,
    })).toBe(false);
  });

  it('accepts correlated scan and complete repair responses with confirmed counters', () => {
    expect(isTabGroupingRepairResponse({ action: 'scan', correlationId, ok: true, preview, recoveryBlocked: false }, { action: 'scan', correlationId })).toBe(true);
    expect(isTabGroupingRepairResponse({ action: 'repair', correlationId, ok: true, outcome: 'complete', confirmed, preview, recoveryBlocked: false }, { action: 'repair', correlationId })).toBe(true);
  });

  it.each(['partial', 'uncertain', 'refused'] as const)('requires a failure response for the %s outcome', (outcome) => {
    const response = { action: 'repair', correlationId, ok: false, outcome, confirmed, error: 'operation-failed', recoveryBlocked: true };
    expect(isTabGroupingRepairResponse(response, { action: 'repair', correlationId })).toBe(true);
    expect(isTabGroupingRepairResponse({ ...response, ok: true }, { action: 'repair', correlationId })).toBe(false);
    expect(isTabGroupingRepairResponse({ ...response, confirmed: undefined }, { action: 'repair', correlationId })).toBe(false);
    expect(isTabGroupingRepairResponse({ ...response, preview }, { action: 'repair', correlationId })).toBe(false);
  });

  it('accepts a blocked read-only scan but never a blocked complete repair', () => {
    expect(isTabGroupingRepairResponse({ action: 'scan', correlationId, ok: true, preview, recoveryBlocked: true }, { action: 'scan', correlationId })).toBe(true);
    expect(isTabGroupingRepairResponse({ action: 'scan', correlationId, ok: false, error: 'unavailable', recoveryBlocked: true }, { action: 'scan', correlationId })).toBe(true);
    expect(isTabGroupingRepairResponse({ action: 'repair', correlationId, ok: true, outcome: 'complete', confirmed, preview, recoveryBlocked: true }, { action: 'repair', correlationId })).toBe(false);
  });

  it.each([null, [], {}, { action: 'scan', correlationId, ok: true },
    { action: 'scan', correlationId, ok: true, preview, recoveryBlocked: false, arbitrary: true },
    { action: 'scan', correlationId: 'nsp_tab_repair_87654321', ok: true, preview, recoveryBlocked: false },
    { action: 'repair', correlationId, ok: true, outcome: 'complete', confirmed, preview, recoveryBlocked: false },
  ])('rejects malformed, extra, stale or wrong-action scan responses %#', (response) => {
    expect(isTabGroupingRepairResponse(response, { action: 'scan', correlationId })).toBe(false);
  });

  it.each([-1, 0.5, NaN, Infinity, 1_000_001, '2', undefined])('rejects invalid confirmed counts: %s', (count) => {
    expect(isTabGroupingRepairResponse({ action: 'repair', correlationId, ok: true, outcome: 'complete',
      confirmed: { ...confirmed, repairedTabs: count }, preview, recoveryBlocked: false }, { action: 'repair', correlationId })).toBe(false);
  });

  it.each([
    { ...preview, candidateGroups: 2 }, { ...preview, digest: 'bad' },
    { ...preview, ignoredTabs: -1 }, { ...preview, scannedTabs: 0 },
    { ...preview, detachableNonNetSuiteTabs: 1 }, { ...preview, outdatedGroups: 0 },
    { ...preview, groups: [{ ...preview.groups[0], arbitrary: true }] },
    { ...preview, groups: [{ ...preview.groups[0], windowId: -1 }] },
    { ...preview, groups: [preview.groups[0], preview.groups[0]], candidateGroups: 2, scannedTabs: 4, outdatedGroups: 2 },
  ])('rejects inconsistent or unbounded previews %#', (invalidPreview) => {
    expect(isTabGroupingRepairResponse({ action: 'scan', correlationId, ok: true, preview: invalidPreview, recoveryBlocked: false }, { action: 'scan', correlationId })).toBe(false);
  });

  it('shares repair availability for outdated-only groups, including the empty state', () => {
    expect(hasTabGroupingRepairChanges(preview)).toBe(true);
    expect(hasTabGroupingRepairChanges(null)).toBe(false);
    expect(hasTabGroupingRepairChanges({ ...preview, outdatedGroups: 0 })).toBe(false);
  });
});

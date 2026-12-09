import { describe, expect, it } from 'vitest';
import {
  validateSavedSearchSummaryNativeOperation,
  validateSavedSearchSummaryNativeResult,
  type SavedSearchSummaryNativeApply,
} from '../src/core/page-bridge/saved-search-summary-native-contract';
import {
  validatePageWriteOperationResult,
  validateWriteOperation,
} from '../src/core/messaging/page-write-operations';

const issuedAt = Date.now();
const operation: SavedSearchSummaryNativeApply = {
  kind: 'savedSearchSummaryNativeApply', featureId: 'saved-search-summary-mass-setter', selection: 'group',
  inputId: 'inpt_rfsummary_15', inputName: 'inpt_rfsummary', formId: 'returnfields_form', tableId: 'returnfields_splits',
  rowId: 'returnfields_row_1', rowLine: 1, targetFingerprint: 'a'.repeat(64), baselineFingerprint: 'b'.repeat(64), batchFingerprint: 'c'.repeat(64), auditPayloadHash: 'd'.repeat(64), auditId: 'audit-1', nonce: 'nsp-summary-123', issuedAt, expiresAt: issuedAt + 1_000,
  url: 'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
};

describe('saved-search Summary native controller contract', () => {
  it('accepts only the exact value-free controller request shape', () => {
    expect(validateSavedSearchSummaryNativeOperation(operation)).toBe(true);
    expect(validateSavedSearchSummaryNativeOperation({ ...operation, selector: '.dropdownDiv' })).toBe(false);
    expect(validateSavedSearchSummaryNativeOperation({ ...operation, accountFingerprint: 'b'.repeat(64) })).toBe(false);
    expect(validateSavedSearchSummaryNativeOperation({ ...operation, selection: 'sum' })).toBe(false);
    expect(validateSavedSearchSummaryNativeOperation({ ...operation, expiresAt: operation.issuedAt })).toBe(false);
  });

  it('rejects a future-issued or expired controller operation before it can be reserved', () => {
    const now = Date.now();
    expect(validateSavedSearchSummaryNativeOperation({ ...operation, issuedAt: now + 1_000, expiresAt: now + 2_000 })).toBe(false);
    expect(validateSavedSearchSummaryNativeOperation({ ...operation, issuedAt: now - 2_000, expiresAt: now - 1_000 })).toBe(false);
  });

  it('accepts only bounded public result labels and one-row outcomes', () => {
    expect(validateSavedSearchSummaryNativeResult(operation, {
      kind: operation.kind, selection: 'group', outcome: 'committed-visible', affectedCount: 1, displayLabel: 'Group',
    })).toBe(true);
    expect(validateSavedSearchSummaryNativeResult(operation, {
      kind: operation.kind, selection: 'group', outcome: 'committed-visible', affectedCount: 1, displayLabel: 'Group', controller: {},
    })).toBe(false);
    expect(validateSavedSearchSummaryNativeResult(operation, {
      kind: operation.kind, selection: 'group', outcome: 'blocked', affectedCount: 1,
    })).toBe(false);
  });

  it('admits only the exact Summary operation and verified receiver result through page-write routing', () => {
    const requested = { ...operation, url: operation.url };
    const committed = {
      affectedCount: 1 as const,
      displayLabel: 'Group',
      kind: 'savedSearchSummaryNativeApply' as const,
      outcome: 'committed-visible' as const,
      selection: 'group' as const,
    };

    expect(validateWriteOperation(requested)).toBe(true);
    expect(validatePageWriteOperationResult(requested, committed)).toBe(true);
    expect(validatePageWriteOperationResult(requested, { ...committed, displayLabel: '' })).toBe(false);
    expect(validatePageWriteOperationResult(requested, { ...committed, affectedCount: 0 })).toBe(false);
  });
});

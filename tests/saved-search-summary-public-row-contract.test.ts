import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as contracts from '../src/core/page-bridge/saved-search-summary-native-contract';
import { validateWriteOperation, validatePageWriteOperationResult } from '../src/core/messaging/page-write-operations';

// Schema tests only. No receiver, native owner, authorization or successful
// mutation is supplied by this fixture.
const boundary = contracts as unknown as Record<string, (...args: unknown[]) => unknown>;
const accepts = (value: unknown) => typeof boundary.validateSavedSearchSummaryPublicRowOperation === 'function'
  && boundary.validateSavedSearchSummaryPublicRowOperation(value);
const acceptsResult = (operation: unknown, value: unknown) => typeof boundary.validateSavedSearchSummaryPublicRowResult === 'function'
  && boundary.validateSavedSearchSummaryPublicRowResult(operation, value);
const now = 1_790_000_000_000;
const key = '11111111-1111-4111-8111-111111111111';
function request(selection = 'group') {
  return { kind: 'savedSearchSummaryPublicRowApply', featureId: 'saved-search-summary-mass-setter', selection,
    formId: 'returnfields_form', tableId: 'returnfields_splits', rowId: 'returnfields_row_1', rowLine: 1, rowKey: key,
    baselineFingerprint: 'a'.repeat(64), cohortFingerprint: 'b'.repeat(64), batchFingerprint: 'c'.repeat(64),
    auditPayloadHash: 'd'.repeat(64), auditId: 'summary-audit-1', markerId: 'nsp-summary-public-row-1',
    nonce: 'nsp-summary-row-1', issuedAt: now, expiresAt: now + 5000,
    url: 'https://123.app.netsuite.com/app/common/search/search.nl?id=42&e=T' };
}
function success(operation = request()) {
  const requestHash = typeof boundary.savedSearchSummaryPublicRowRequestHash === 'function'
    ? boundary.savedSearchSummaryPublicRowRequestHash(operation) : 'e'.repeat(64);
  return { kind: operation.kind, selection: operation.selection, outcome: 'committed-visible', affectedCount: 1,
    displayLabel: operation.selection === 'group' ? 'Group' : '', receipt: {
      auditId: operation.auditId, nonce: operation.nonce, markerId: operation.markerId, requestHash,
      rowKey: operation.rowKey, beforeFingerprint: operation.baselineFingerprint,
      cohortFingerprint: operation.cohortFingerprint, finalFingerprint: 'f'.repeat(64),
    } };
}
describe('public Summary row request and correlated result boundary', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
  afterEach(() => { vi.useRealTimers(); });
  it.each(['group', 'none'])('accepts the bounded committed-row %s operation without an active editor', selection => {
    expect(accepts(request(selection))).toBe(true);
  });
  it.each([
    ['unexpected selector', { selector: 'td' }], ['active input', { inputId: 'inpt_rfsummary_3' }],
    ['masked value', { nativeValue: 'GROUP' }], ['arbitrary option', { selection: 'sum' }],
    ['foreign form', { formId: 'other_form' }], ['different row line', { rowLine: 2 }],
    ['line outside bound', { rowId: 'returnfields_row_501', rowLine: 501 }],
    ['noncanonical key', { rowKey: '1' }], ['unbounded marker', { markerId: 'x'.repeat(200) }],
    ['unknown nonce family', { nonce: 'nsp-other-1' }], ['malformed hash', { cohortFingerprint: 'abc' }],
    ['future issue', { issuedAt: now + 1 }], ['expired', { expiresAt: now }],
    ['extended lifetime', { expiresAt: now + 5001 }], ['NaN deadline', { expiresAt: NaN }],
    ['foreign host', { url: 'https://example.com/app/common/search/search.nl' }],
    ['staging in production', { url: 'https://123.app.netsuite-staging.com/app/common/search/search.nl' }],
    ['URL credentials', { url: 'https://user:pass@123.app.netsuite.com/app/common/search/search.nl' }],
    ['other route', { url: 'https://123.app.netsuite.com/app/common/search/searchresults.nl' }],
  ])('refuses %s', (_name, changes) => expect(accepts({ ...request(), ...changes })).toBe(false));
  it('requires every exact request field', () => {
    for (const field of Object.keys(request())) {
      const candidate: Record<string, unknown> = { ...request() }; delete candidate[field];
      expect(accepts(candidate), field).toBe(false);
    }
  });
  it.each(['group', 'none'])('accepts only the exact correlated %s success', selection => {
    const operation = request(selection); expect(acceptsResult(operation, success(operation))).toBe(true);
  });
  it.each(['auditId', 'nonce', 'markerId', 'requestHash', 'rowKey', 'beforeFingerprint', 'cohortFingerprint'])('rejects receipt mismatch in %s', field => {
    const operation = request(), result = success(operation);
    (result.receipt as Record<string, unknown>)[field] = field.endsWith('Fingerprint') || field === 'requestHash' ? '0'.repeat(64) : 'different';
    expect(acceptsResult(operation, result)).toBe(false);
  });
  it('rejects a success receipt copied to a different selection/request', () => {
    expect(acceptsResult(request('none'), { ...success(), selection: 'none', displayLabel: '' })).toBe(false);
  });
  it('rejects missing, malformed, extra or expired success evidence', () => {
    const operation = request(), result = success(operation);
    expect(acceptsResult(operation, { ...result, receipt: undefined })).toBe(false);
    expect(acceptsResult(operation, { ...result, affectedCount: 0 })).toBe(false);
    expect(acceptsResult(operation, { ...result, receipt: { ...result.receipt, finalFingerprint: 'invalid' } })).toBe(false);
    expect(acceptsResult(operation, { ...result, extra: true })).toBe(false);
    vi.setSystemTime(now + 5000); expect(acceptsResult(operation, result)).toBe(false);
  });
  it.each(['blocked', 'unsupported', 'unknown'])('keeps %s result distinct from committed state', outcome => {
    const operation = request();
    const result = { kind: operation.kind, selection: operation.selection, outcome, affectedCount: 0 };
    expect(acceptsResult(operation, result)).toBe(true);
    expect(acceptsResult(operation, { ...result, receipt: success(operation).receipt })).toBe(false);
    expect(acceptsResult(operation, { ...result, affectedCount: 1 })).toBe(false);
  });
  it('refuses a non-string failure outcome instead of coercing it', () => {
    const operation = request();
    expect(acceptsResult(operation, { kind: operation.kind, selection: operation.selection,
      outcome: ['unknown'], affectedCount: 0 })).toBe(false);
  });
  it('hashes the whole request in a stable exact-key order', () => {
    const operation = request(), fn = boundary.savedSearchSummaryPublicRowRequestHash;
    expect(typeof fn === 'function').toBe(true);
    if (typeof fn !== 'function') return;
    expect(fn(operation)).toMatch(/^[a-f0-9]{64}$/);
    expect(fn(Object.fromEntries(Object.entries(operation).reverse()))).toBe(fn(operation));
    for (const changes of [{ selection: 'none' }, { nonce: 'nsp-summary-row-2' }, { markerId: 'nsp-summary-public-row-2' },
      { rowKey: '00000000-0000-4000-8000-000000000001' }, { baselineFingerprint: '0'.repeat(64) }]) {
      expect(fn({ ...operation, ...changes })).not.toBe(fn(operation));
    }
  });
  it('routes only the exact public-row request and its correlated result', () => {
    const operation = request(); expect(validateWriteOperation(operation)).toBe(true);
    if (!validateWriteOperation(operation)) return;
    expect(validatePageWriteOperationResult(operation, success())).toBe(true);
    expect(validatePageWriteOperationResult(operation, { ...success(), displayLabel: '' })).toBe(false);
    expect(validateWriteOperation({ ...operation, selector: 'td' })).toBe(false);
  });
});

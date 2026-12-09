import { beforeEach, describe, expect, it, vi } from 'vitest';

const authorizationBrowser = vi.hoisted(() => {
  let state: Record<string, unknown> = {};
  return {
    setState: (next: Record<string, unknown>) => { state = next; },
    storage: {
      local: {
        get: vi.fn(async (keys?: string | string[] | Record<string, unknown>) => {
          const requested = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : keys ? Object.keys(keys) : Object.keys(state);
          return Object.fromEntries(requested.map(key => [key, state[key]]));
        }),
      },
    },
  };
});

vi.mock('wxt/browser', () => ({ browser: authorizationBrowser }));

import type { SavedSearchSummaryNativeApply } from '../src/core/page-bridge/saved-search-summary-native-contract';
import type { SavedSearchSummaryPublicRowApply } from '../src/core/page-bridge/saved-search-summary-native-contract';
import { sha256Hex } from '../src/core/security/hash';
import { createHighRiskAuditEntryV2, type HighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../src/core/storage/write-power-mode';
import { authorizeSavedSearchSummaryDispatch } from '../src/core/write/saved-search-summary-authorization';

const PAGE_URL = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42';
const NONCE_CAPACITY = 512;

function operation(nonce: string, auditId: string, issuedAt = Date.now(), expiresAt = issuedAt + 5_000): SavedSearchSummaryNativeApply {
  const batchFingerprint = 'a'.repeat(64);
  return {
    auditId,
    auditPayloadHash: sha256Hex(JSON.stringify({ targetValue: 'GROUP', label: 'Group', batchFingerprint })),
    baselineFingerprint: 'b'.repeat(64), batchFingerprint, expiresAt, featureId: 'saved-search-summary-mass-setter',
    formId: 'returnfields_form', inputId: 'inpt_rfsummary_1', inputName: 'inpt_rfsummary', issuedAt,
    kind: 'savedSearchSummaryNativeApply', nonce, rowId: 'returnfields_row_1', rowLine: 1, selection: 'group',
    tableId: 'returnfields_splits', targetFingerprint: 'c'.repeat(64), url: PAGE_URL,
  };
}

function intent(candidate: SavedSearchSummaryNativeApply, timestamp = new Date(Date.now()).toISOString()): HighRiskAuditEntryV2 {
  return createHighRiskAuditEntryV2({
    actionId: 'apply-visible-summary-controller', featureId: 'saved-search-summary-mass-setter',
    id: candidate.auditId, operation: 'savedSearchSummaryApply', pageUrl: PAGE_URL, result: 'Intent recorded; execution pending.',
    riskLevel: 'write', safeguards: {
      backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false,
      payload: { hash: `sha256:${candidate.auditPayloadHash}`, marker: 'summary-controller:group' },
    }, status: 'intent-recorded', target: 'Visible Summary controller', targetUrl: PAGE_URL, timestamp,
  });
}

describe('Saved Search Summary dispatch nonce retention', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-25T12:00:00.000Z'));
    authorizationBrowser.setState({
      [FEATURE_TOGGLES_STORAGE_KEY]: { 'saved-search-summary-mass-setter': true },
      [HIGH_RISK_AUDIT_LOG_STORAGE_KEY]: [],
    });
  });

  it('retains consumed nonces through the durable-intent window, fails closed at capacity, and later permits a fresh intent', async () => {
    const entries: HighRiskAuditEntryV2[] = [];
    authorizationBrowser.setState({
      [FEATURE_TOGGLES_STORAGE_KEY]: { 'saved-search-summary-mass-setter': true },
      [HIGH_RISK_AUDIT_LOG_STORAGE_KEY]: entries,
    });
    const duplicate = operation('nsp-summary-duplicate', 'summary-nonce-duplicate');
    entries.push(intent(duplicate));
    const concurrent = await Promise.all([
      authorizeSavedSearchSummaryDispatch(PAGE_URL, duplicate),
      authorizeSavedSearchSummaryDispatch(PAGE_URL, duplicate),
    ]);
    expect(concurrent).toEqual([undefined, 'Saved Search Summary operation nonce was already consumed.']);

    const expired = operation('nsp-summary-expired', 'summary-nonce-expired', Date.now() - 6_000, Date.now() - 1);
    entries.push(intent(expired));
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, expired)).resolves.toContain('expired');

    const original = operation('nsp-summary-renewal', 'summary-nonce-renewal');
    entries.push(intent(original));
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, original)).resolves.toBeUndefined();
    vi.setSystemTime(Date.now() + 6_000);
    const renewed = operation('nsp-summary-renewal', original.auditId);
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, renewed)).resolves.toBe('Saved Search Summary operation nonce was already consumed.');

    let retained: SavedSearchSummaryNativeApply | undefined;
    for (let index = 0; index < NONCE_CAPACITY - 2; index += 1) {
      const candidate = operation(`nsp-summary-capacity-${index}`, `summary-nonce-capacity-${index}`);
      entries.push(intent(candidate));
      await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, candidate)).resolves.toBeUndefined();
      retained = candidate;
    }
    const exhausted = operation('nsp-summary-capacity-exhausted', 'summary-nonce-capacity-exhausted');
    entries.push(intent(exhausted));
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, exhausted)).resolves.toBe('Saved Search Summary nonce capacity is temporarily unavailable.');
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, retained!)).resolves.toBe('Saved Search Summary operation nonce was already consumed.');

    vi.setSystemTime(Date.now() + 30_001);
    const fresh = operation('nsp-summary-fresh', 'summary-nonce-fresh');
    entries.push(intent(fresh));
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, fresh)).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
  it('rejects a malformed public-row request even with a matching durable intent', async () => {
    const legacy = operation('nsp-summary-row-malformed', 'public-malformed');
    const { inputId: _inputId, inputName: _inputName, targetFingerprint: _targetFingerprint, ...common } = legacy;
    const candidate = { ...common, kind: 'savedSearchSummaryPublicRowApply', rowKey: '00000000-0000-4000-8000-000000000001',
      markerId: 'nsp-summary-public-row-malformed', cohortFingerprint: 'e'.repeat(64), expiresAt: legacy.issuedAt + 5001 };
    authorizationBrowser.setState({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'saved-search-summary-mass-setter': true },
      [HIGH_RISK_AUDIT_LOG_STORAGE_KEY]: [intent(legacy)] });
    // Exercise the previously legacy-only entry with an actual new wire shape.
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, candidate as unknown as SavedSearchSummaryNativeApply)).resolves.toContain('contract');
    vi.useRealTimers();
  });
  it('rechecks public-row preferences and spends each nonce once', async () => {
    const legacy = operation('nsp-summary-row-fresh-public', 'public-fresh');
    const { inputId: _inputId, inputName: _inputName, targetFingerprint: _targetFingerprint, ...common } = legacy;
    const candidate: SavedSearchSummaryPublicRowApply = { ...common, kind: 'savedSearchSummaryPublicRowApply',
      rowKey: '00000000-0000-4000-8000-000000000001', markerId: 'nsp-summary-public-row-fresh-public', cohortFingerprint: 'e'.repeat(64) };
    const entries = [intent(legacy)]; authorizationBrowser.setState({
      [FEATURE_TOGGLES_STORAGE_KEY]: { 'saved-search-summary-mass-setter': true }, [HIGH_RISK_AUDIT_LOG_STORAGE_KEY]: entries });
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, candidate as unknown as SavedSearchSummaryNativeApply)).resolves.toBeUndefined();
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, candidate as unknown as SavedSearchSummaryNativeApply)).resolves.toContain('already consumed');
    authorizationBrowser.setState({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'saved-search-summary-mass-setter': false }, [HIGH_RISK_AUDIT_LOG_STORAGE_KEY]: entries });
    await expect(authorizeSavedSearchSummaryDispatch(PAGE_URL, { ...candidate, nonce: 'nsp-summary-row-fresh-next' } as unknown as SavedSearchSummaryNativeApply)).resolves.toContain('disabled');
    vi.useRealTimers();
  });
});

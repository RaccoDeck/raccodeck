import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({} as Record<string, unknown>));
const browserMock = vi.hoisted(() => ({
  runtime: { id: 'high-risk-v2-test-extension' },
  storage: {
    local: {
      get: vi.fn(async (keys?: string | string[]) => {
        if (Array.isArray(keys)) return Object.fromEntries(keys.map((key) => [key, storageState[key]]));
        if (typeof keys === 'string') return { [keys]: storageState[keys] };
        return { ...storageState };
      }),
      set: vi.fn(async (values: Record<string, unknown>) => {
        Object.assign(storageState, JSON.parse(JSON.stringify(values)));
      }),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
  AUDIT_STORAGE_MUTATION_SOURCE,
  createAuditStorageMutationRequest,
} from '../src/core/messaging/audit-storage-mutations';
import {
  HIGH_RISK_AUDIT_NOT_APPLICABLE,
  HIGH_RISK_AUDIT_SCHEMA_VERSION,
  HIGH_RISK_AUDIT_UNKNOWN,
  HIGH_RISK_AUDIT_URL_MAX_LENGTH,
  createHighRiskAuditEntryV2,
  isHighRiskAuditEntryV2,
  sanitizeHighRiskAuditText,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditHash,
  type HighRiskAuditSafeguardsV2,
} from '../src/core/storage/high-risk-audit';
import {
  AuditStorageMutationExecutor,
  runAuditStorageMutationInBackground,
} from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import {
  appendHighRiskAuditEntry,
  authorizeHighRiskDelegation,
  beginHighRiskAction,
  completeHighRiskAction,
  getHighRiskAuditLog,
  isHighRiskAuditEntry,
  pruneStaleAuditEntries,
  recordHighRiskAction,
} from '../src/core/storage/write-power-mode';

const PAGE_URL = 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl';
const TARGET_URL = 'https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl';
const HASH_A = `sha256:${'a'.repeat(64)}` as HighRiskAuditHash;
const HASH_B_UPPER = `sha256:${'B'.repeat(64)}` as HighRiskAuditHash;

function safeguards(): HighRiskAuditSafeguardsV2 {
  return {
    backup: { hash: HASH_B_UPPER, state: 'created' },
    dryRun: false,
    payload: { hash: HASH_A, marker: 'record:customer:9' },
  };
}

function input(
  overrides: Partial<CreateHighRiskAuditEntryV2Input> = {},
): CreateHighRiskAuditEntryV2Input {
  return {
    actionId: 'save-record',
    featureId: 'record-editor-power-mode',
    id: 'audit-v2-test',
    operation: 'bodyField',
    pageUrl: PAGE_URL,
    result: 'saved',
    riskLevel: 'write',
    role: 'Administrator',
    safeguards: safeguards(),
    status: 'success',
    target: 'customer:9',
    targetUrl: `${TARGET_URL}?id=9`,
    timestamp: '2026-07-31T12:00:00.000Z',
    ...overrides,
  };
}

let uninstallAuditExecutor: (() => void) | undefined;

describe('high-risk audit V2 contract', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-31T12:00:00.000Z'));
    for (const key of Object.keys(storageState)) delete storageState[key];
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    const executor = new AuditStorageMutationExecutor(browserMock.storage.local);
    uninstallAuditExecutor = installLocalAuditStorageMutationExecutor(
      (mutation) => executor.execute(mutation),
    );
  });

  afterEach(() => {
    uninstallAuditExecutor?.();
    uninstallAuditExecutor = undefined;
    vi.useRealTimers();
  });

  it('creates a complete V2 entry while redacting secrets before truncation', () => {
    const jwt = 'eyJabcdefghijk.abcdefghijk.abcdefghijk';
    const basicSecret = 'dXNlcjpwYXNzd29yZA==';
    const shortBasicSecret = 'Og==';
    const cookieSecret = 'session-cookie-secret';
    const privateKey = `-----BEGIN PRIVATE KEY-----${'P'.repeat(2_000)}-----END PRIVATE KEY-----`;
    const rawResult = `auth_token=result-secret id_token=id-secret client_secret=client-secret session_id=session-secret consumerSecret=consumer-secret token_secret=token-secret Bearer bearer-secret ${jwt}\nAuthorization: Basic ${basicSecret}\nStandalone Basic ${shortBasicSecret}\nCookie: first=${cookieSecret}; second=secondary-cookie-secret\n{"client_secret":"json-secret","password":"json-password"}\n{"password":"abc\\\"suffix-secret"}\n${privateKey}\n-----BEGIN PRIVATE KEY-----truncated-private-key`;
    const sanitizedResult = sanitizeHighRiskAuditText(rawResult);
    expect(sanitizeHighRiskAuditText(sanitizedResult)).toBe(sanitizedResult);
    const entry = createHighRiskAuditEntryV2(input({
      pageUrl: `${PAGE_URL}?id=1208&ns-at=session-secret&api_key=url-api-secret&apikey=url-api-secret-2&redirect=${encodeURIComponent(`${PAGE_URL}?auth_token=nested-secret`)}&opaque=${encodeURIComponent(`Basic ${shortBasicSecret}`)}&jwt=${jwt}#client_secret=fragment-secret`,
      result: rawResult,
      role: 'Administrator\nclient_secret=role-secret',
      target: 'customer:9 session_id=target-secret',
      targetUrl: `${TARGET_URL}?id=9&_csrf=csrf-secret&opaque=${encodeURIComponent(`Basic ${shortBasicSecret}`)}#auth_token=fragment-secret`,
    }));

    expect(entry).toMatchObject({
      account: 'TD3050000',
      actionId: 'save-record',
      environment: 'test-drive',
      featureId: 'record-editor-power-mode',
      pageUrl: PAGE_URL,
      profile: 'production',
      role: 'Administrator client_secret=[REDACTED]',
      schemaVersion: HIGH_RISK_AUDIT_SCHEMA_VERSION,
      status: 'success',
      targetLabel: 'customer:9 session_id=[REDACTED]',
      targetUrl: TARGET_URL,
    });
    expect(entry.safeguards.backup.hash).toBe(`sha256:${'b'.repeat(64)}`);
    expect(entry.resultPreview).toContain('[REDACTED PRIVATE KEY]');
    expect(isHighRiskAuditEntryV2(entry)).toBe(true);

    const serialized = JSON.stringify(entry);
    for (const secret of [
      'session-secret', 'nested-secret', 'query-secret', 'result-secret',
      'id-secret', 'client-secret', 'bearer-secret', 'role-secret',
      'target-secret', 'csrf-secret', 'fragment-secret', 'url-api-secret',
      'url-api-secret-2', jwt, basicSecret, shortBasicSecret, cookieSecret,
      'secondary-cookie-secret', 'json-secret', 'json-password',
      'consumer-secret', 'token-secret', 'suffix-secret',
      'truncated-private-key', 'P'.repeat(200),
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(() => createAuditStorageMutationRequest({
      entry,
      type: 'audit.append-high-risk-v2',
    })).not.toThrow();
    expect(() => createAuditStorageMutationRequest({
      entry: entry as unknown as import('../src/core/storage/high-risk-audit').HighRiskAuditEntry,
      type: 'audit.append-high-risk',
    })).toThrow(/invalid/i);
  });

  it('removes every query and fragment from audit URLs, including arbitrary PII parameters', () => {
    const pagePii = {
      custpage_free_form: 'custom private value',
      email: 'person@example.invalid',
      id: '1208',
      memo: 'Confidential customer note',
      totallyArbitraryName: 'arbitrary private value',
    };
    const targetPii = {
      custrecord_contact_email: 'target@example.invalid',
      id: '9',
      name: 'Private Person',
    };
    const pageUrl = new URL(PAGE_URL);
    const targetUrl = new URL(TARGET_URL);
    for (const [key, value] of Object.entries(pagePii)) pageUrl.searchParams.set(key, value);
    for (const [key, value] of Object.entries(targetPii)) targetUrl.searchParams.set(key, value);
    pageUrl.hash = 'memo=fragment-private';
    targetUrl.hash = 'email=fragment@example.invalid';

    const entry = createHighRiskAuditEntryV2(input({
      pageUrl: pageUrl.href,
      targetUrl: targetUrl.href,
    }));

    expect(entry.pageUrl).toBe(PAGE_URL);
    expect(entry.targetUrl).toBe(TARGET_URL);
    const serialized = JSON.stringify(entry);
    for (const privateValue of [
      pagePii.custpage_free_form,
      pagePii.email,
      pagePii.memo,
      pagePii.totallyArbitraryName,
      targetPii.custrecord_contact_email,
      targetPii.name,
      'fragment-private',
      'fragment@example.invalid',
    ]) {
      expect(serialized).not.toContain(privateValue);
    }
    expect(isHighRiskAuditEntryV2(entry)).toBe(true);
  });

  it('uses explicit unknown/not-applicable values and a non-observable delegation status', () => {
    const entry = createHighRiskAuditEntryV2(input({
      pageUrl: 'https://system.netsuite.com/app/center/card.nl',
      result: HIGH_RISK_AUDIT_UNKNOWN,
      role: undefined,
      safeguards: {
        backup: {
          hash: HIGH_RISK_AUDIT_NOT_APPLICABLE,
          state: HIGH_RISK_AUDIT_NOT_APPLICABLE,
        },
        dryRun: HIGH_RISK_AUDIT_UNKNOWN,
        payload: {
          hash: HIGH_RISK_AUDIT_NOT_APPLICABLE,
          marker: HIGH_RISK_AUDIT_NOT_APPLICABLE,
        },
      },
      status: 'delegated-unobservable',
      target: HIGH_RISK_AUDIT_NOT_APPLICABLE,
      targetUrl: HIGH_RISK_AUDIT_NOT_APPLICABLE,
    }));

    expect(entry).toMatchObject({
      account: HIGH_RISK_AUDIT_UNKNOWN,
      environment: 'unknown',
      resultPreview: HIGH_RISK_AUDIT_UNKNOWN,
      role: HIGH_RISK_AUDIT_UNKNOWN,
      status: 'delegated-unobservable',
      targetLabel: HIGH_RISK_AUDIT_NOT_APPLICABLE,
      targetUrl: HIGH_RISK_AUDIT_NOT_APPLICABLE,
    });
    expect(isHighRiskAuditEntry(entry)).toBe(true);
    expect(() => createHighRiskAuditEntryV2({
      ...input(),
      status: 'dryRun',
    } as unknown as CreateHighRiskAuditEntryV2Input)).toThrow(/status/i);

    expect(() => createHighRiskAuditEntryV2(input({
      safeguards: {
        ...safeguards(),
        payload: { hash: HASH_A, marker: 'eyJabcdefghijk.abcdefghijk.abcdefghijk' },
      },
    }))).toThrow(/marker/i);

    const generatedIdInput = input({
      actionId: `action-${'a'.repeat(121)}`,
      featureId: `feature-${'f'.repeat(120)}`,
      id: undefined,
    });
    const generatedIdEntry = createHighRiskAuditEntryV2(generatedIdInput);
    const secondContextEquivalent = createHighRiskAuditEntryV2(generatedIdInput);
    expect(generatedIdEntry.id.length).toBeLessThanOrEqual(128);
    expect(secondContextEquivalent.id).not.toBe(generatedIdEntry.id);
    expect(isHighRiskAuditEntryV2(generatedIdEntry)).toBe(true);
  });

  it('rejects unsafe URLs, future dates, malformed safeguards, secrets, and excess shape', async () => {
    const valid = createHighRiskAuditEntryV2(input());

    expect(() => createHighRiskAuditEntryV2(input({
      targetUrl: 'https://1234567.app.netsuite.com/app/center/card.nl',
    }))).toThrow(/origin/i);
    expect(() => createHighRiskAuditEntryV2(input({
      pageUrl: `${PAGE_URL}?${'x'.repeat(HIGH_RISK_AUDIT_URL_MAX_LENGTH)}`,
    }))).toThrow(/too long/i);
    expect(() => createHighRiskAuditEntryV2(input({
      timestamp: '2026-08-01T12:00:00.001Z',
    }))).toThrow(/future/i);
    expect(() => createHighRiskAuditEntryV2(input({
      timestamp: '2025-01-01T00:00:00.000Z',
    }))).toThrow(/retention/i);
    expect(() => createHighRiskAuditEntryV2(input({
      safeguards: {
        ...safeguards(),
        backup: { hash: HASH_A, state: 'not-created' },
      },
    }))).toThrow(/safeguards/i);

    expect(isHighRiskAuditEntryV2({
      ...valid,
      resultPreview: 'auth_token=raw-secret',
    })).toBe(false);
    expect(isHighRiskAuditEntryV2({
      ...valid,
      pageUrl: `${PAGE_URL}?opaque=${encodeURIComponent('Bearer raw-secret')}`,
    })).toBe(false);
    expect(isHighRiskAuditEntryV2({ ...valid, unexpected: true })).toBe(false);

    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    const response = await runAuditStorageMutationInBackground({
      correlationId: 'invalid-v2-secret',
      mutation: {
        entry: { ...valid, resultPreview: 'client_secret=raw-secret' },
        type: 'audit.append-high-risk-v2',
      },
      schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
      source: AUDIT_STORAGE_MUTATION_SOURCE,
    }, { id: browserMock.runtime.id }, new AuditStorageMutationExecutor(browserMock.storage.local));
    expect(response).toMatchObject({ ok: false, error: expect.stringMatching(/invalid/i) });
    expect(browserMock.storage.local.get).not.toHaveBeenCalled();
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('reads V1 without rewriting, writes V2, and deduplicates legacy projections by key', async () => {
    storageState.writeAuditLog = [{
      fieldId: 'memo',
      operation: 'bodyField',
      status: 'success',
      timestamp: '2026-07-31T10:00:00.000Z',
    }];
    storageState.highRiskAuditLog = [{
      confirmationPhrase: 'LEGACY ONLY',
      id: 'legacy-v1',
      operation: 'settingsExport',
      riskLevel: 'session',
      status: 'success',
      timestamp: '2026-07-31T09:00:00.000Z',
    }];

    const legacyView = await getHighRiskAuditLog();
    const legacyProjection = legacyView.find((entry) => entry.legacyWriteAuditKey);
    expect(legacyProjection?.legacyWriteAuditKey).toBeTruthy();
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ confirmationPhrase: 'LEGACY ONLY', id: 'legacy-v1' }),
    ]);

    const v2 = await recordHighRiskAction(input({
      id: 'audit-v2-deduplicated',
      legacyWriteAuditKey: legacyProjection!.legacyWriteAuditKey,
      status: 'delegated-unobservable',
    }));
    expect(v2.schemaVersion).toBe(2);
    expect((storageState.highRiskAuditLog as Array<Record<string, unknown>>)[0]).toMatchObject({
      id: 'audit-v2-deduplicated',
      schemaVersion: 2,
      status: 'delegated-unobservable',
    });

    const combined = await getHighRiskAuditLog();
    expect(combined.filter((entry) => entry.legacyWriteAuditKey)).toHaveLength(1);
    expect(combined.map((entry) => entry.id)).toEqual([
      'audit-v2-deduplicated',
      'legacy-v1',
    ]);
    await pruneStaleAuditEntries(new Date('2026-07-31T12:00:00.000Z'));
    expect((storageState.highRiskAuditLog as Array<Record<string, unknown>>)[0])
      .toMatchObject({ status: 'delegated-unobservable', schemaVersion: 2 });
  });

  it('persists an intent first and replaces the same entry with its final outcome', async () => {
    const intent = await beginHighRiskAction({
      ...input(),
      id: undefined,
      result: 'Write intent recorded; outcome pending.',
    });

    expect(intent.status).toBe('intent-recorded');
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: intent.id, status: 'intent-recorded' }),
    ]);

    const delegated = await authorizeHighRiskDelegation(intent);
    expect(delegated.status).toBe('delegation-authorized');
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: intent.id, status: 'delegation-authorized' }),
    ]);

    await expect(completeHighRiskAction(intent, {
      result: 'Stale caller must not overwrite delegation.',
      status: 'error',
    })).rejects.toThrow(/stale/i);

    const completed = await completeHighRiskAction(delegated, {
      legacyWriteAuditKey: 'write:correlation:1',
      result: 'Write completed.',
      status: 'success',
    });

    expect(completed).toMatchObject({
      id: intent.id,
      legacyWriteAuditKey: 'write:correlation:1',
      status: 'success',
      timestamp: intent.timestamp,
    });
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: intent.id, status: 'success' }),
    ]);
    await expect(completeHighRiskAction(delegated, {
      result: 'Invalid second completion.',
      status: 'success',
    })).rejects.toThrow(/stale/i);
  });

  it('allows exactly one concurrent terminal transition and keeps the winner immutable', async () => {
    const intent = await beginHighRiskAction({
      ...input({ id: 'concurrent-terminal' }),
      result: 'Concurrent intent.',
    });

    const results = await Promise.allSettled([
      completeHighRiskAction(intent, { result: 'First terminal.', status: 'success' }),
      completeHighRiskAction(intent, { result: 'Second terminal.', status: 'error' }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const stored = (storageState.highRiskAuditLog as Array<Record<string, unknown>>)
      .filter((entry) => entry.id === intent.id);
    const winnerStatus = results[0].status === 'fulfilled'
      ? results[0].value.status
      : results[1].status === 'fulfilled'
        ? results[1].value.status
        : undefined;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      id: intent.id,
      status: winnerStatus,
    });
  });

  it('rejects duplicate V2 appends and never overwrites their terminal state', async () => {
    const first = await recordHighRiskAction(input({
      id: 'immutable-direct-v2',
      result: 'Original terminal result.',
      status: 'success',
    }));

    await expect(recordHighRiskAction(input({
      id: first.id,
      result: 'Attempted overwrite.',
      status: 'error',
    }))).rejects.toThrow(/already exists/i);
    await expect(appendHighRiskAuditEntry({
      id: first.id,
      operation: 'settingsExport',
      riskLevel: 'session',
      status: 'error',
      timestamp: first.timestamp,
    })).rejects.toThrow(/already exists/i);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({
        id: first.id,
        resultPreview: 'Original terminal result.',
        status: 'success',
      }),
    ]);
  });

  it('deduplicates a matching legacy V1 key but rejects a V2 key conflict', async () => {
    storageState.highRiskAuditLog = [{
      id: 'legacy-correlated',
      legacyWriteAuditKey: 'write:shared-correlation',
      operation: 'bodyField',
      riskLevel: 'write',
      status: 'success',
      timestamp: '2026-07-31T11:00:00.000Z',
    }];

    await recordHighRiskAction(input({
      id: 'v2-correlated',
      legacyWriteAuditKey: 'write:shared-correlation',
    }));
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: 'v2-correlated', schemaVersion: 2 }),
    ]);

    await expect(recordHighRiskAction(input({
      id: 'conflicting-v2-correlation',
      legacyWriteAuditKey: 'write:shared-correlation',
    }))).rejects.toThrow(/already exists/i);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: 'v2-correlated', schemaVersion: 2 }),
    ]);
  });

  it('rejects direct append of the delegation-only intermediate status before storage I/O', () => {
    const delegated = createHighRiskAuditEntryV2(input({
      id: 'direct-delegation-forbidden',
      status: 'delegation-authorized',
    }));

    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    expect(() => createAuditStorageMutationRequest({
      entry: delegated,
      type: 'audit.append-high-risk-v2',
    })).toThrow(/invalid/i);
    expect(browserMock.storage.local.get).not.toHaveBeenCalled();
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('retains the incomplete intent when final audit persistence fails', async () => {
    const intent = await beginHighRiskAction({
      ...input(),
      id: undefined,
    });
    browserMock.storage.local.set.mockRejectedValueOnce(new Error('storage unavailable'));

    await expect(completeHighRiskAction(intent, {
      result: 'Write completed.',
      status: 'success',
    })).rejects.toThrow(/storage unavailable/i);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: intent.id, status: 'intent-recorded' }),
    ]);
  });

  it('fails closed and retains the intent when delegation authorization cannot persist', async () => {
    const intent = await beginHighRiskAction({
      ...input({ id: 'delegation-persistence-failure' }),
    });
    browserMock.storage.local.set.mockRejectedValueOnce(new Error('storage unavailable'));

    await expect(authorizeHighRiskDelegation(intent)).rejects.toThrow(/storage unavailable/i);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: intent.id, status: 'intent-recorded' }),
    ]);
  });
});

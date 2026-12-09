import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({} as Record<string, unknown>));

const browserMock = vi.hoisted(() => ({
  storage: {
    local: {
      get: vi.fn(async (keys?: string | string[]) => {
        if (Array.isArray(keys)) return Object.fromEntries(keys.map((key) => [key, storageState[key]]));
        if (typeof keys === 'string') return { [keys]: storageState[keys] };
        return { ...storageState };
      }),
      set: vi.fn(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      }),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import {
  AUDIT_TTL_DAYS,
  appendHighRiskAuditEntry,
  clearHighRiskAuditLog,
  clearWriteAuditLog,
  getHighRiskMode,
  getHighRiskAuditLog,
  getWriteAuditLog,
  getWritePowerModeEnabled,
  getWritePowerModeIndicatorVisible,
  pruneStaleAuditEntries,
  setHighRiskMode,
  setWritePowerModeEnabled,
  setWritePowerModeIndicatorVisible,
} from '../src/core/storage/write-power-mode';

const auditStorageExecutor = new AuditStorageMutationExecutor(browserMock.storage.local);
installLocalAuditStorageMutationExecutor((mutation) => auditStorageExecutor.execute(mutation));

describe('Power Mode audit privacy controls', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-26T00:00:00.000Z'));
    for (const key of Object.keys(storageState)) delete storageState[key];
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps recent audit entries and prunes entries older than the TTL', async () => {
    storageState.writeAuditLog = [
      {
        fieldId: 'memo',
        operation: 'bodyField',
        status: 'success',
        timestamp: '2026-05-01T00:00:00.000Z',
      },
      {
        fieldId: 'entity',
        operation: 'bodyField',
        status: 'success',
        timestamp: '2026-01-01T00:00:00.000Z',
      },
    ];
    storageState.highRiskAuditLog = [
      {
        id: 'mode',
        operation: 'highRiskModeChange',
        riskLevel: 'session',
        status: 'success',
        timestamp: '2026-05-23T11:00:00.000Z',
      },
      {
        id: 'recent',
        operation: 'settingsExport',
        riskLevel: 'session',
        status: 'success',
        timestamp: '2026-05-01T00:00:00.000Z',
      },
      {
        id: 'old',
        operation: 'settingsExport',
        riskLevel: 'session',
        status: 'success',
        timestamp: '2026-01-01T00:00:00.000Z',
      },
    ];

    await pruneStaleAuditEntries(new Date('2026-05-26T00:00:00.000Z'));

    expect(AUDIT_TTL_DAYS).toBe(90);
    expect(storageState.writeAuditLog).toEqual([
      expect.objectContaining({ fieldId: 'memo' }),
    ]);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: 'mode' }),
      expect.objectContaining({ id: 'recent' }),
    ]);
  });

  it('returns a pruned view without rewriting storage and projects only recent legacy entries', async () => {
    storageState.writeAuditLog = [
      {
        fieldId: 'memo',
        operation: 'bodyField',
        status: 'success',
        timestamp: '2026-05-23T10:00:00.000Z',
      },
      {
        fieldId: 'oldmemo',
        operation: 'bodyField',
        status: 'success',
        timestamp: '2026-01-01T00:00:00.000Z',
      },
    ];
    storageState.highRiskAuditLog = [
      {
        id: 'mode',
        operation: 'highRiskModeChange',
        riskLevel: 'session',
        status: 'success',
        timestamp: '2026-05-23T11:00:00.000Z',
      },
    ];

    const writeEntries = await getWriteAuditLog();
    const highRiskEntries = await getHighRiskAuditLog();

    expect(writeEntries.map((entry) => entry.fieldId)).toEqual(['memo']);
    expect(highRiskEntries).toHaveLength(2);
    expect(highRiskEntries).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'mode',
        operation: 'highRiskModeChange',
      }),
    ]));
    expect(highRiskEntries.find((entry) => entry.legacyWriteAuditKey)).toMatchObject({
      fieldId: 'memo',
      legacyWriteAuditKey: expect.stringContaining('bodyField'),
    });
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('reads legacy confirmation fields without rewriting them and never writes one on a new audit', async () => {
    const legacyEntry = {
      confirmationPhrase: 'LEGACY CONFIRMATION',
      id: 'legacy-confirmation',
      operation: 'settingsExport',
      riskLevel: 'session',
      status: 'success',
      timestamp: '2026-05-25T00:00:00.000Z',
    };
    storageState.highRiskAuditLog = [legacyEntry];

    const entries = await getHighRiskAuditLog();

    expect(entries).toHaveLength(1);
    expect((entries[0] as unknown as { confirmationPhrase?: string }).confirmationPhrase)
      .toBe('LEGACY CONFIRMATION');
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    await appendHighRiskAuditEntry({
      confirmationPhrase: 'SHOULD NOT BE WRITTEN',
      id: 'new-audit',
      operation: 'settingsExport',
      riskLevel: 'session',
      status: 'success',
      timestamp: '2026-05-25T01:00:00.000Z',
    } as Parameters<typeof appendHighRiskAuditEntry>[0] & { confirmationPhrase: string });

    const stored = storageState.highRiskAuditLog as Array<Record<string, unknown>>;
    expect(stored[0]).toMatchObject({ id: 'new-audit' });
    expect(stored[0]).not.toHaveProperty('confirmationPhrase');
    expect(stored[1]).toMatchObject({
      confirmationPhrase: 'LEGACY CONFIRMATION',
      id: 'legacy-confirmation',
    });
  });

  it('clears audit logs without touching feature settings or toggles', async () => {
    storageState.featureToggles = { 'field-id-overlay': true };
    storageState.featureSettings = { 'color-theme': { themeMode: 'dark' } };
    storageState.writeAuditLog = [{ fieldId: 'memo', operation: 'bodyField', status: 'success', timestamp: '2026-05-01T00:00:00.000Z' }];
    storageState.highRiskAuditLog = [{ id: 'audit', operation: 'settingsExport', riskLevel: 'session', status: 'success', timestamp: '2026-05-01T00:00:00.000Z' }];

    await clearHighRiskAuditLog();
    await clearWriteAuditLog();

    expect(storageState.highRiskAuditLog).toEqual([]);
    expect(storageState.writeAuditLog).toEqual([]);
    expect(storageState.featureToggles).toEqual({ 'field-id-overlay': true });
    expect(storageState.featureSettings).toEqual({ 'color-theme': { themeMode: 'dark' } });
  });

  it('reads legacy global-mode storage without rearming, displaying, or rewriting it', async () => {
    storageState.powerToysHighRiskMode = 'god-user';
    storageState.writePowerModeEnabled = true;
    storageState.writePowerModeIndicatorVisible = true;

    expect(await getHighRiskMode()).toBe('off');
    expect(await getWritePowerModeEnabled()).toBe(false);
    expect(await getWritePowerModeIndicatorVisible()).toBe(false);

    await setHighRiskMode('power-user');
    await setWritePowerModeEnabled(true);
    await setWritePowerModeIndicatorVisible(true);

    expect(storageState.powerToysHighRiskMode).toBe('god-user');
    expect(storageState.writePowerModeEnabled).toBe(true);
    expect(storageState.writePowerModeIndicatorVisible).toBe(true);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });
});

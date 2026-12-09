import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({} as Record<string, unknown>));

const browserMock = vi.hoisted(() => {
  const clone = <T,>(value: T): T => {
    if (value === undefined) return value;
    return JSON.parse(JSON.stringify(value)) as T;
  };

  return {
    runtime: {
      id: 'audit-storage-test-extension',
      sendMessage: vi.fn(),
    },
    storage: {
      local: {
        get: vi.fn(async (keys?: string | string[]) => {
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map((key) => [key, clone(storageState[key])]));
          }
          if (typeof keys === 'string') {
            return { [keys]: clone(storageState[keys]) };
          }
          return clone(storageState);
        }),
        set: vi.fn(async (values: Record<string, unknown>) => {
          Object.assign(storageState, clone(values));
        }),
      },
    },
  };
});

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  AUDIT_STORAGE_MUTATION_MAX_BYTES,
  AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
  AUDIT_STORAGE_MUTATION_SOURCE,
  createAuditStorageMutationRequest,
} from '../src/core/messaging/audit-storage-mutations';
import {
  AuditStorageMutationExecutor,
  runAuditStorageMutationInBackground,
} from '../src/core/storage/audit-storage-background';
import {
  installLocalAuditStorageMutationExecutor,
  runAuditStorageMutation,
} from '../src/core/storage/audit-storage-client';
import {
  appendHighRiskAuditEntry,
  appendWriteAuditEntry,
  clearHighRiskAuditLog,
  getHighRiskAuditLog,
  getRecordValueTemplates,
  getWriteAuditLog,
  pruneStaleAuditEntries,
  saveRecordValueTemplate,
  type HighRiskAuditEntry,
  type RecordValueTemplate,
  type WriteAuditEntry,
} from '../src/core/storage/write-power-mode';

let uninstallLocalAuditStorageExecutor: (() => void) | undefined;

function makeHighRiskAuditEntry(
  id: string,
  timestamp: string,
): HighRiskAuditEntry {
  return {
    id,
    operation: 'settingsExport',
    riskLevel: 'session',
    status: 'success',
    timestamp,
  };
}

function makeWriteAuditEntry(
  fieldId: string,
  timestamp: string,
): WriteAuditEntry {
  return {
    fieldId,
    operation: 'bodyField',
    status: 'success',
    timestamp,
  };
}

function makeRecordTemplate(
  id: string,
  name: string,
): RecordValueTemplate {
  return {
    createdAt: '2026-07-30T12:00:00.000Z',
    fields: [{ afterValue: name, fieldId: 'memo' }],
    id,
    name,
    recordType: 'salesorder',
  };
}

function useRuntimeAuditStorageRoundTrip(): void {
  uninstallLocalAuditStorageExecutor?.();
  uninstallLocalAuditStorageExecutor = undefined;

  const executor = new AuditStorageMutationExecutor(browserMock.storage.local);
  browserMock.runtime.sendMessage.mockImplementation((message: unknown) =>
    runAuditStorageMutationInBackground(
      message,
      { id: browserMock.runtime.id },
      executor,
    ),
  );
}

describe('P1 serialized audit and record-template storage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-30T12:00:00.000Z'));
    for (const key of Object.keys(storageState)) delete storageState[key];
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    browserMock.runtime.sendMessage.mockReset();

    const executor = new AuditStorageMutationExecutor(browserMock.storage.local);
    uninstallLocalAuditStorageExecutor = installLocalAuditStorageMutationExecutor(
      (mutation) => executor.execute(mutation),
    );
  });

  afterEach(() => {
    uninstallLocalAuditStorageExecutor?.();
    uninstallLocalAuditStorageExecutor = undefined;
    vi.useRealTimers();
  });

  it('keeps audit getters pure while returning a pruned, normalized view', async () => {
    storageState.writeAuditLog = [
      makeWriteAuditEntry('memo', '2026-07-29T12:00:00.000Z'),
      makeWriteAuditEntry('stale', '2025-01-01T00:00:00.000Z'),
      { operation: 'bodyField', timestamp: '2026-07-29T12:00:00.000Z' },
    ];
    storageState.highRiskAuditLog = [
      makeHighRiskAuditEntry('recent', '2026-07-29T13:00:00.000Z'),
      makeHighRiskAuditEntry('stale', '2025-01-01T00:00:00.000Z'),
      { id: 'invalid', timestamp: '2026-07-29T12:00:00.000Z' },
    ];

    const writeEntries = await getWriteAuditLog();
    const highRiskEntries = await getHighRiskAuditLog();

    expect(writeEntries.map((entry) => entry.fieldId)).toEqual(['memo']);
    expect(highRiskEntries.map((entry) => entry.id)).toEqual([
      'recent',
      expect.stringMatching(/^legacy-write:/),
    ]);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(storageState.writeAuditLog).toHaveLength(3);
    expect(storageState.highRiskAuditLog).toHaveLength(3);
  });

  it('preserves concurrent appends to each audit ledger', async () => {
    storageState.writeAuditLog = [];
    storageState.highRiskAuditLog = [];

    await Promise.all([
      appendWriteAuditEntry(makeWriteAuditEntry('memo', '2026-07-30T10:00:00.000Z')),
      appendWriteAuditEntry(makeWriteAuditEntry('entity', '2026-07-30T11:00:00.000Z')),
      appendHighRiskAuditEntry(makeHighRiskAuditEntry('export-a', '2026-07-30T10:00:00.000Z')),
      appendHighRiskAuditEntry(makeHighRiskAuditEntry('export-b', '2026-07-30T11:00:00.000Z')),
    ]);

    expect((storageState.writeAuditLog as WriteAuditEntry[]).map((entry) => entry.fieldId))
      .toEqual(['entity', 'memo']);
    expect((storageState.highRiskAuditLog as HighRiskAuditEntry[]).map((entry) => entry.id))
      .toEqual(['export-b', 'export-a']);
  });

  it('linearizes clear after append and append after clear in call order', async () => {
    storageState.highRiskAuditLog = [];

    await Promise.all([
      appendHighRiskAuditEntry(makeHighRiskAuditEntry('before-clear', '2026-07-30T10:00:00.000Z')),
      clearHighRiskAuditLog(),
    ]);
    expect(storageState.highRiskAuditLog).toEqual([]);

    await Promise.all([
      clearHighRiskAuditLog(),
      appendHighRiskAuditEntry(makeHighRiskAuditEntry('after-clear', '2026-07-30T11:00:00.000Z')),
    ]);
    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: 'after-clear' }),
    ]);
  });

  it('does not let pruning erase an append that was queued first', async () => {
    storageState.highRiskAuditLog = [
      makeHighRiskAuditEntry('stale', '2025-01-01T00:00:00.000Z'),
    ];

    await Promise.all([
      appendHighRiskAuditEntry(makeHighRiskAuditEntry('fresh', '2026-07-30T11:00:00.000Z')),
      pruneStaleAuditEntries(new Date('2026-07-30T12:00:00.000Z')),
    ]);

    expect(storageState.highRiskAuditLog).toEqual([
      expect.objectContaining({ id: 'fresh' }),
    ]);
  });

  it('preserves distinct concurrent record-template upserts', async () => {
    storageState.recordValueTemplates = [];

    await Promise.all([
      saveRecordValueTemplate(makeRecordTemplate('template-a', 'First')),
      saveRecordValueTemplate(makeRecordTemplate('template-b', 'Second')),
    ]);

    expect((await getRecordValueTemplates()).map((template) => template.id))
      .toEqual(['template-b', 'template-a']);
  });

  it('applies the last queued record-template upsert for a matching id', async () => {
    storageState.recordValueTemplates = [];

    await Promise.all([
      saveRecordValueTemplate(makeRecordTemplate('shared', 'First')),
      saveRecordValueTemplate(makeRecordTemplate('shared', 'Updated')),
    ]);

    expect(await getRecordValueTemplates()).toEqual([
      expect.objectContaining({ id: 'shared', name: 'Updated' }),
    ]);
  });

  it('returns a minimal correlated ACK for a record-template background upsert', async () => {
    const request = createAuditStorageMutationRequest({
      template: makeRecordTemplate('minimal-ack', 'Minimal ACK'),
      type: 'record-template.upsert',
    });

    const response = await runAuditStorageMutationInBackground(
      request,
      { id: browserMock.runtime.id },
      new AuditStorageMutationExecutor(browserMock.storage.local),
    );

    expect(response).toEqual({
      correlationId: request.correlationId,
      ok: true,
      schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
      source: AUDIT_STORAGE_MUTATION_SOURCE,
    });
  });

  it('saves and re-reads templates when the stored collection exceeds the IPC limit', async () => {
    const largeTemplates = Array.from({ length: 50 }, (_, index) => ({
      ...makeRecordTemplate(`large-${index}`, `Large ${index}`),
      fields: [{
        afterValue: `${index}:`.padEnd(24_000, 'x'),
        fieldId: 'memo',
      }],
    }));
    expect(new TextEncoder().encode(JSON.stringify(largeTemplates)).byteLength)
      .toBeGreaterThan(AUDIT_STORAGE_MUTATION_MAX_BYTES);
    storageState.recordValueTemplates = largeTemplates;
    useRuntimeAuditStorageRoundTrip();

    const saved = await saveRecordValueTemplate(
      makeRecordTemplate('after-large-collection', 'Saved after large collection'),
    );

    expect(saved).toHaveLength(50);
    expect(saved[0]).toEqual(expect.objectContaining({
      id: 'after-large-collection',
    }));
    expect((await getRecordValueTemplates())[0]).toEqual(expect.objectContaining({
      id: 'after-large-collection',
    }));
  });

  it('saves and re-reads when a stored legacy template has an extra property', async () => {
    storageState.recordValueTemplates = [{
      ...makeRecordTemplate('legacy-template', 'Legacy'),
      legacyDescription: 'Preserved legacy metadata',
    }];
    useRuntimeAuditStorageRoundTrip();

    const saved = await saveRecordValueTemplate(
      makeRecordTemplate('after-legacy-template', 'Saved after legacy template'),
    );

    expect(saved.map((template) => template.id)).toEqual([
      'after-legacy-template',
      'legacy-template',
    ]);
    expect((await getRecordValueTemplates()).map((template) => template.id)).toEqual([
      'after-legacy-template',
      'legacy-template',
    ]);
  });

  it('rejects a foreign sender without reading or writing storage', async () => {
    const request = createAuditStorageMutationRequest({
      type: 'audit.clear-write',
    });
    const executor = new AuditStorageMutationExecutor(browserMock.storage.local);

    const response = await runAuditStorageMutationInBackground(
      request,
      { id: 'foreign-extension' },
      executor,
    );

    expect(response).toEqual(expect.objectContaining({
      correlationId: request.correlationId,
      error: expect.stringMatching(/not authorized/i),
      ok: false,
    }));
    expect(browserMock.storage.local.get).not.toHaveBeenCalled();
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('rejects an unknown operation and malformed payload without storage I/O', async () => {
    const invalidRequest = {
      correlationId: 'invalid-operation',
      mutation: {
        type: 'audit.overwrite-everything',
        entries: [],
      },
      schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
      source: AUDIT_STORAGE_MUTATION_SOURCE,
    };

    const response = await runAuditStorageMutationInBackground(
      invalidRequest,
      { id: browserMock.runtime.id },
      new AuditStorageMutationExecutor(browserMock.storage.local),
    );

    expect(response).toEqual(expect.objectContaining({
      correlationId: invalidRequest.correlationId,
      error: expect.stringMatching(/invalid/i),
      ok: false,
    }));
    expect(browserMock.storage.local.get).not.toHaveBeenCalled();
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('rejects an audit with an invalid timestamp before any storage I/O', async () => {
    const request = {
      correlationId: 'invalid-audit-timestamp',
      mutation: {
        entry: makeWriteAuditEntry('invalid-timestamp', 'not-a-timestamp'),
        type: 'audit.append-write',
      },
      schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
      source: AUDIT_STORAGE_MUTATION_SOURCE,
    };

    const response = await runAuditStorageMutationInBackground(
      request,
      { id: browserMock.runtime.id },
      new AuditStorageMutationExecutor(browserMock.storage.local),
    );

    expect.soft(response).toEqual(expect.objectContaining({
      correlationId: request.correlationId,
      error: expect.stringMatching(/invalid/i),
      ok: false,
    }));
    expect.soft(browserMock.storage.local.get).not.toHaveBeenCalled();
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('rejects an audit timestamp more than 24 hours in the future before storage I/O', async () => {
    const request = {
      correlationId: 'future-audit-timestamp',
      mutation: {
        entry: makeWriteAuditEntry('future-timestamp', '2026-07-31T13:00:00.000Z'),
        type: 'audit.append-write',
      },
      schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
      source: AUDIT_STORAGE_MUTATION_SOURCE,
    };

    const response = await runAuditStorageMutationInBackground(
      request,
      { id: browserMock.runtime.id },
      new AuditStorageMutationExecutor(browserMock.storage.local),
    );

    expect.soft(response).toEqual(expect.objectContaining({
      correlationId: request.correlationId,
      error: expect.stringMatching(/invalid/i),
      ok: false,
    }));
    expect.soft(browserMock.storage.local.get).not.toHaveBeenCalled();
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('prunes a far-future audit entry that is already stored', async () => {
    storageState.writeAuditLog = [
      makeWriteAuditEntry('far-future', '2036-07-30T12:00:00.000Z'),
      makeWriteAuditEntry('current', '2026-07-30T11:00:00.000Z'),
    ];

    await pruneStaleAuditEntries(new Date('2026-07-30T12:00:00.000Z'));

    expect(storageState.writeAuditLog).toEqual([
      expect.objectContaining({ fieldId: 'current' }),
    ]);
  });

  it('does not write after a storage read failure and lets the FIFO recover', async () => {
    browserMock.storage.local.get.mockRejectedValueOnce(new Error('storage read failed'));

    await expect(
      appendWriteAuditEntry(makeWriteAuditEntry('failed', '2026-07-30T10:00:00.000Z')),
    ).rejects.toThrow('storage read failed');
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    await appendWriteAuditEntry(
      makeWriteAuditEntry('recovered', '2026-07-30T11:00:00.000Z'),
    );

    expect(storageState.writeAuditLog).toEqual([
      expect.objectContaining({ fieldId: 'recovered' }),
    ]);
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
  });

  it('round-trips through runtime messaging with matching correlation', async () => {
    uninstallLocalAuditStorageExecutor?.();
    uninstallLocalAuditStorageExecutor = undefined;

    const executor = new AuditStorageMutationExecutor(browserMock.storage.local);
    let observedRequest: unknown;
    let observedResponse: unknown;
    browserMock.runtime.sendMessage.mockImplementation(async (message: unknown) => {
      observedRequest = message;
      observedResponse = await runAuditStorageMutationInBackground(
        message,
        { id: browserMock.runtime.id },
        executor,
      );
      return observedResponse;
    });

    await runAuditStorageMutation({
      entry: makeWriteAuditEntry('runtime', '2026-07-30T11:00:00.000Z'),
      type: 'audit.append-write',
    });

    expect(observedRequest).toEqual(expect.objectContaining({
      correlationId: expect.stringMatching(/^asm-/),
      source: AUDIT_STORAGE_MUTATION_SOURCE,
    }));
    expect(observedResponse).toEqual(expect.objectContaining({
      correlationId: (observedRequest as { correlationId: string }).correlationId,
      ok: true,
      source: AUDIT_STORAGE_MUTATION_SOURCE,
    }));
    expect(storageState.writeAuditLog).toEqual([
      expect.objectContaining({ fieldId: 'runtime' }),
    ]);
  });
});

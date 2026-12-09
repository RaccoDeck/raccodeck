import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { readTabGroupingRepairContext, requestTabGroupingRepair, TAB_GROUPING_REPAIR_TIMEOUT_MS } from '../src/modules/tab-grouping/repair-client';
import { TAB_GROUPING_REPAIR_MESSAGE, TAB_GROUPING_REPAIR_SOURCE } from '../src/modules/tab-grouping/repair-contract';

const browserMock = vi.hoisted(() => ({
  storage: { local: { get: vi.fn() } },
  runtime: { sendMessage: vi.fn() },
}));
vi.mock('wxt/browser', () => ({ browser: browserMock }));

const request = {
  action: 'scan', correlationId: 'nsp_tab_repair_12345678', detachNonNetSuiteTabs: false,
  type: TAB_GROUPING_REPAIR_MESSAGE, source: TAB_GROUPING_REPAIR_SOURCE,
};
const preview = {
  candidateGroups: 0, digest: 'A'.repeat(64), duplicateGroups: 0, fragmentedGroups: 0,
  groups: [], ignoredTabs: 0, nonNetSuiteTabs: 0, detachableNonNetSuiteTabs: 0,
  movableTabs: 0, scannedTabs: 0,
};
const response = { action: 'scan', correlationId: request.correlationId, ok: true, preview, recoveryBlocked: false };

function deferred() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  return { promise, resolve, reject };
}

describe('Tab Grouping repair client boundary', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    browserMock.storage.local.get.mockReset();
    browserMock.runtime.sendMessage.mockReset();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('reads one strict snapshot and never infers activation from absent values', async () => {
    browserMock.storage.local.get.mockResolvedValue({});
    expect(await readTabGroupingRepairContext()).toEqual({ enabled: false, detach: false });
    expect(browserMock.storage.local.get).toHaveBeenCalledExactlyOnceWith([FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY]);
  });

  it('accepts only explicit booleans for this feature, without validating unrelated settings', async () => {
    browserMock.storage.local.get.mockResolvedValue({
      featureToggles: { 'tab-grouping': true, 'other-feature': 'legacy-value' },
      featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: true, useAccountInitials: false }, 'other-feature': [1] },
    });
    expect(await readTabGroupingRepairContext()).toEqual({ enabled: true, detach: true });
    expect(browserMock.storage.local.get).toHaveBeenCalledTimes(1);
  });

  it('propagates storage failure instead of translating it into defaults', async () => {
    browserMock.storage.local.get.mockRejectedValue(new Error('storage unavailable'));
    await expect(readTabGroupingRepairContext()).rejects.toThrow('storage unavailable');
  });

  it.each([
    undefined, null, [], new Date(0),
    { featureToggles: null }, { featureToggles: [] }, { featureSettings: [] },
    { featureToggles: { 'tab-grouping': 'true' } },
    { featureToggles: { 'tab-grouping': 1 } },
    { featureSettings: { 'tab-grouping': null } },
    { featureSettings: { 'tab-grouping': [] } },
    { featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: 'false' } } },
    { featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: null } } },
  ])('rejects malformed stored records or feature booleans %#', async (raw) => {
    browserMock.storage.local.get.mockResolvedValue(raw);
    await expect(readTabGroupingRepairContext()).rejects.toMatchObject({ code: 'invalid-context' });
  });

  it('validates the real response contract and releases timer and abort listener on completion', async () => {
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    browserMock.runtime.sendMessage.mockResolvedValue(response);
    expect(await requestTabGroupingRepair(request, { signal: controller.signal })).toEqual(response);
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledExactlyOnceWith(request);
  });

  it('rejects malformed requests without dispatching or arming a timer', async () => {
    await expect(requestTabGroupingRepair({ ...request, extra: true })).rejects.toMatchObject({ code: 'invalid-request' });
    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects malformed or stale responses and never replaces them with successful defaults', async () => {
    browserMock.runtime.sendMessage.mockResolvedValue({ ...response, correlationId: 'nsp_tab_repair_87654321' });
    await expect(requestTabGroupingRepair(request)).rejects.toMatchObject({ code: 'invalid-response' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['scan', 'repair'])('times out one %s request without retrying or accepting a late result', async (action) => {
    const pending = deferred();
    browserMock.runtime.sendMessage.mockReturnValue(pending.promise);
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    const payload = { ...request, action, ...(action === 'repair' ? { expectedDigest: preview.digest } : {}) };
    const operation = requestTabGroupingRepair(payload, { signal: controller.signal });
    const rejection = expect(operation).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(TAB_GROUPING_REPAIR_TIMEOUT_MS);
    await rejection;
    pending.resolve(response);
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
    await expect(operation).rejects.toMatchObject({ code: 'timeout' });
  });

  it('rejects a pre-aborted request without sending it', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(requestTabGroupingRepair(request, { signal: controller.signal })).rejects.toMatchObject({ code: 'aborted' });
    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts only the wait, releases resources and consumes a late transport rejection', async () => {
    const pending = deferred();
    browserMock.runtime.sendMessage.mockReturnValue(pending.promise);
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    const operation = requestTabGroupingRepair(request, { signal: controller.signal });
    const rejection = expect(operation).rejects.toMatchObject({ code: 'aborted' });
    controller.abort();
    await rejection;
    pending.reject(new Error('late background rejection'));
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
  });

  it.each(['sync', 'async'])('releases resources after a %s transport failure', async (kind) => {
    if (kind === 'sync') browserMock.runtime.sendMessage.mockImplementation(() => { throw new Error('private'); });
    else browserMock.runtime.sendMessage.mockRejectedValue(new Error('private'));
    await expect(requestTabGroupingRepair(request)).rejects.toMatchObject({ code: 'unavailable' });
    expect(vi.getTimerCount()).toBe(0);
  });
});

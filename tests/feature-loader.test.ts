import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLoadedFeatureEntry, loadFeatureEntry } from '../src/core/feature-loader';
import type { RegisteredFeatureDefinition } from '../src/core/feature-contract';

describe('feature loader resilience', () => {
  beforeEach(() => {
    clearLoadedFeatureEntry('test-feature');
    clearLoadedFeatureEntry('failing-feature');
    vi.restoreAllMocks();
  });

  it('loads and caches a feature entry', async () => {
    const mockEntry = { onEnable: vi.fn() };
    const loadFn = vi.fn(async () => mockEntry);
    const feature = { id: 'test-feature', load: loadFn } as unknown as RegisteredFeatureDefinition;

    const first = await loadFeatureEntry(feature);
    const second = await loadFeatureEntry(feature);

    expect(first).toBe(mockEntry);
    expect(second).toBe(mockEntry);
    expect(loadFn).toHaveBeenCalledTimes(1);
  });

  it('shares an in-flight load across simultaneous consumers', async () => {
    let complete!: (entry: object) => void;
    const load = vi.fn(() => new Promise<object>((resolve) => { complete = resolve; }));
    const feature = { id: 'test-feature', load } as unknown as RegisteredFeatureDefinition;
    const first = loadFeatureEntry(feature);
    const second = loadFeatureEntry(feature);
    expect(first).toBe(second);
    complete({});
    await Promise.all([first, second]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps a replacement cache generation when an obsolete load fails', async () => {
    let rejectOld!: (error: Error) => void;
    const current = {};
    const load = vi.fn().mockImplementationOnce(() => new Promise((_, reject) => { rejectOld = reject; })).mockResolvedValue(current);
    const feature = { id: 'test-feature', load } as unknown as RegisteredFeatureDefinition;
    const obsolete = loadFeatureEntry(feature, 0);
    const rejected = expect(obsolete).rejects.toThrow('obsolete');
    clearLoadedFeatureEntry('test-feature');
    expect(await loadFeatureEntry(feature)).toBe(current);
    rejectOld(new Error('obsolete'));
    await rejected;
    expect(await loadFeatureEntry(feature)).toBe(current);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('retries on transient "Failed to fetch dynamically imported module" errors and succeeds', async () => {
    const mockEntry = { onPageLoad: vi.fn() };
    let attempts = 0;
    const loadFn = vi.fn(async () => {
      attempts += 1;
      if (attempts < 2) {
        throw new TypeError('Failed to fetch dynamically imported module: chrome-extension://abc/chunk.js');
      }
      return mockEntry;
    });
    const feature = { id: 'test-feature', load: loadFn } as unknown as RegisteredFeatureDefinition;

    const result = await loadFeatureEntry(feature, 2, 10);
    expect(result).toBe(mockEntry);
    expect(loadFn).toHaveBeenCalledTimes(2);
  });

  it('exhausts retries and throws if dynamic import permanently fails', async () => {
    const loadFn = vi.fn(async () => {
      throw new TypeError('Failed to fetch dynamically imported module: chrome-extension://abc/missing.js');
    });
    const feature = { id: 'failing-feature', load: loadFn } as unknown as RegisteredFeatureDefinition;

    await expect(loadFeatureEntry(feature, 2, 10)).rejects.toThrow('Failed to fetch dynamically imported module');
    expect(loadFn).toHaveBeenCalledTimes(3);
  });

  it('does not retry non-dynamic-import errors', async () => {
    const loadFn = vi.fn(async () => {
      throw new Error('Syntax error or initialization error in module');
    });
    const feature = { id: 'failing-feature', load: loadFn } as unknown as RegisteredFeatureDefinition;

    await expect(loadFeatureEntry(feature, 2, 10)).rejects.toThrow('Syntax error or initialization error in module');
    expect(loadFn).toHaveBeenCalledTimes(1);
  });

  it('clears cached entry with clearLoadedFeatureEntry', async () => {
    const mockEntry1 = { onEnable: vi.fn() };
    const mockEntry2 = { onEnable: vi.fn() };
    let calls = 0;
    const loadFn = vi.fn(async () => {
      calls += 1;
      return calls === 1 ? mockEntry1 : mockEntry2;
    });
    const feature = { id: 'test-feature', load: loadFn } as unknown as RegisteredFeatureDefinition;

    const first = await loadFeatureEntry(feature);
    expect(first).toBe(mockEntry1);

    clearLoadedFeatureEntry('test-feature');

    const second = await loadFeatureEntry(feature);
    expect(second).toBe(mockEntry2);
    expect(loadFn).toHaveBeenCalledTimes(2);
  });
});

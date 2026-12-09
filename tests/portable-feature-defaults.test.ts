import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const storageMock = vi.hoisted(() => ({
  get: vi.fn(async (keys: string | string[]) => {
    const requested = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(
      requested.filter((key) => key in storageState.value).map((key) => [key, storageState.value[key]]),
    );
  }),
  set: vi.fn(async (updates: Record<string, unknown>) => {
    Object.assign(storageState.value, updates);
  }),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: storageMock,
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  },
}));

import { featureRegistry } from '../src/core/feature-registry';
import {
  getFeatureToggles,
  isFeatureEnabled,
  resetFeatureSettings,
  type FeatureToggles,
} from '../src/core/storage/feature-toggles';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';

const preview = featureRegistry.find((feature) => feature.id === 'in-search-preview')!;
const commandPalette = featureRegistry.find((feature) => feature.id === 'command-palette')!;
let executor: FeatureStorageMutationExecutor;
let uninstallExecutor: (() => void) | undefined;

function enabledIds(toggles: FeatureToggles): string[] {
  return featureRegistry.filter((feature) => isFeatureEnabled(feature, toggles)).map((feature) => feature.id);
}

describe('portable feature activation defaults', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    storageState.value = {};
    storageMock.get.mockClear();
    storageMock.set.mockClear();
    executor = new FeatureStorageMutationExecutor(storageMock);
    uninstallExecutor = installLocalFeatureStorageMutationExecutor((mutation) => executor.execute(mutation));
  });

  afterEach(() => {
    uninstallExecutor?.();
    vi.unstubAllGlobals();
  });

  it.each([undefined, 'manifest'])('keeps normal manifest defaults with build policy %s', (policy) => {
    if (policy !== undefined) vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', policy);
    expect(featureRegistry.some((feature) => feature.defaultEnabled)).toBe(true);
    expect(featureRegistry.some((feature) => !feature.defaultEnabled)).toBe(true);
    for (const feature of featureRegistry) {
      expect(isFeatureEnabled(feature, {}), feature.id).toBe(feature.defaultEnabled);
    }
  });

  it.each(['off', 'invalid-policy'])('disables absent toggles with build policy %s', (policy) => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', policy);
    expect(enabledIds({})).toEqual([]);
  });

  it.each(['off', 'manifest'])('preserves explicit true and false with build policy %s', (policy) => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', policy);
    for (const feature of featureRegistry) {
      expect(isFeatureEnabled(feature, { [feature.id]: true }), feature.id).toBe(true);
      expect(isFeatureEnabled(feature, { [feature.id]: false }), feature.id).toBe(false);
    }
  });

  it('does not seed or rewrite a clean portable installation', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    const toggles = await getFeatureToggles();
    expect(toggles).toEqual({});
    expect(enabledIds(toggles)).toEqual([]);
    expect(storageMock.set).not.toHaveBeenCalled();
    expect(storageState.value).toEqual({});
  });

  it('falls back to all-off when storage is unavailable', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    storageMock.get.mockRejectedValueOnce(new Error('Synthetic storage failure'));
    const toggles = await getFeatureToggles();
    expect(toggles).toEqual({});
    expect(enabledIds(toggles)).toEqual([]);
    expect(storageMock.set).not.toHaveBeenCalled();
  });

  it('keeps absent and non-Boolean entries off in a partial stored map', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    storageState.value = {
      featureToggles: { 'command-palette': true, 'in-search-preview': 'true' },
    };
    const toggles = await getFeatureToggles();
    expect(enabledIds(toggles)).toEqual(['command-palette']);
  });

  it('returns to all-off after the stored toggle map is removed', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    storageState.value = { featureToggles: { 'in-search-preview': true } };
    expect(isFeatureEnabled(preview, await getFeatureToggles())).toBe(true);
    delete storageState.value.featureToggles;
    expect(enabledIds(await getFeatureToggles())).toEqual([]);
  });

  it('retains a migrated legacy choice without activating unrelated defaults', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    storageState.value = { featureToggles: { 'saved-search-split-view': true } };
    const toggles = await getFeatureToggles();
    expect(toggles).toMatchObject({ 'in-search-preview': true, 'saved-search-split-view': false });
    expect(enabledIds(toggles)).toEqual(['in-search-preview']);
    storageMock.set.mockClear();
    expect(await getFeatureToggles()).toEqual(toggles);
    expect(storageMock.set).not.toHaveBeenCalled();
  });

  it('retains explicit canonical off over migrated legacy on', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    storageState.value = {
      featureToggles: { 'in-search-preview': false, 'saved-search-split-view': true },
    };
    expect(enabledIds(await getFeatureToggles())).toEqual([]);
  });

  it('resetting one module settings does not discard its explicit enabled choice', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    storageState.value = {
      featureToggles: { 'in-search-preview': true },
      featureSettings: { 'in-search-preview': { previewMode: 'split' } },
    };
    await resetFeatureSettings('in-search-preview');
    expect(enabledIds(await getFeatureToggles())).toEqual(['in-search-preview']);
    expect(storageState.value.featureSettings).not.toHaveProperty('in-search-preview');
  });

  it('an explicit replacement enables only the selected feature and an empty replacement disables all', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    // Exercise the actual background mutation used by settings import/reset,
    // not a test-only receiver or a seeded map bypassing activation policy.
    await executor.execute({
      type: 'feature.activation-state-replace',
      approvedRiskFeatureIds: [],
      featureToggles: { 'command-palette': true },
      featureSettings: {},
    });
    expect(isFeatureEnabled(commandPalette, await getFeatureToggles())).toBe(true);
    expect(enabledIds(await getFeatureToggles())).toEqual(['command-palette']);
    await executor.execute({
      type: 'feature.activation-state-replace',
      approvedRiskFeatureIds: [],
      featureToggles: {},
      featureSettings: {},
    });
    expect(enabledIds(await getFeatureToggles())).toEqual([]);
  });

  it('does not bypass high-risk activation consent in the portable build', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    await expect(executor.execute({
      type: 'feature.activation-state-replace',
      approvedRiskFeatureIds: [],
      featureToggles: { 'saved-search-native-actions': true },
      featureSettings: {},
    })).rejects.toThrow('Activation consent is required');
    expect(enabledIds(await getFeatureToggles())).toEqual([]);
    expect(storageMock.set).not.toHaveBeenCalled();
  });
});

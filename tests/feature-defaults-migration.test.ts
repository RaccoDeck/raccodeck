import { beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const storageMock = vi.hoisted(() => ({
  get: vi.fn(async (keys: string | string[]) => {
    if (Array.isArray(keys)) {
      return Object.fromEntries(keys.filter((key) => key in storageState.value).map((key) => [key, storageState.value[key]]));
    }
    return keys in storageState.value ? { [keys]: storageState.value[keys] } : {};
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
  FEATURE_TOGGLE_MIGRATION_VERSION,
  FEATURE_TOGGLE_MIGRATION_VERSION_KEY,
  getFeatureSettings,
  getFeatureToggles,
  isFeatureEnabled,
  migrateFeatureStorageState,
  requiresFeatureActivationConsent,
} from '../src/core/storage/feature-toggles';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { createFeatureActivationService } from '../src/core/feature-activation-service';

const featureStorageExecutor = new FeatureStorageMutationExecutor(storageMock);
installLocalFeatureStorageMutationExecutor((mutation) => featureStorageExecutor.execute(mutation));

describe('P0 defaults and feature storage migration', () => {
  beforeEach(() => {
    storageState.value = {};
    storageMock.get.mockClear();
    storageMock.set.mockClear();
  });

  it('uses manifest defaults when storage has no explicit toggle while preserving explicit choices', () => {
    expect(featureRegistry.length).toBeGreaterThan(0);
    for (const feature of featureRegistry) {
      expect(isFeatureEnabled(feature, {}), feature.id).toBe(feature.defaultEnabled);
      expect(isFeatureEnabled(feature, { [feature.id]: false }), feature.id).toBe(false);
    }
  });

  it('keeps File Cabinet readers and exporters opt-in without granting upload authority', () => {
    const explorer = featureRegistry.find((feature) => feature.id === 'file-cabinet-explorer')!;
    const download = featureRegistry.find((feature) => feature.id === 'file-cabinet-folder-download')!;
    const upload = featureRegistry.find((feature) => feature.id === 'filing-cabinet-upload')!;
    const preview = featureRegistry.find((feature) => feature.id === 'file-cabinet-drag-drop')!;

    expect(isFeatureEnabled(explorer, {})).toBe(false);
    expect(isFeatureEnabled(explorer, { [explorer.id]: true })).toBe(true);
    expect(isFeatureEnabled(explorer, { [explorer.id]: false })).toBe(false);
    expect(isFeatureEnabled(upload, { [explorer.id]: true })).toBe(false);
    expect(explorer.riskLevel).toBe('export');
    expect(download.riskLevel).toBe('export');
    expect(upload.riskLevel).toBe('write');
    expect(preview.riskLevel).toBe('read');
    expect(preview.defaultEnabled).toBe(false);
  });

  it('keeps pagination opt-in while preserving saved activation and requiring write consent', () => {
    const feature = featureRegistry.find((row) => row.id === 'sublist-pagination-enhancer')!;
    expect(isFeatureEnabled(feature, {})).toBe(false);
    expect(isFeatureEnabled(feature, { [feature.id]: true })).toBe(true);
    expect(isFeatureEnabled(feature, { [feature.id]: false })).toBe(false);
    expect(requiresFeatureActivationConsent(feature)).toBe(true);
  });

  it('keeps the existing Saved Search defaults except explicitly opt-in writers', () => {
    const ids = new Set(featureRegistry.filter((feature) => feature.defaultEnabled).map((feature) => feature.id));
    for (const id of [
      'in-search-preview',
      'search-result-column-inspector',
    ]) expect(ids.has(id), id).toBe(true);
    for (const id of ['saved-search-exporter', 'saved-search-native-actions', 'formula-helper-documenter', 'search-formula-autocomplete', 'field-option-inspector', 'saved-search-draft-editor']) {
      expect(ids.has(id), `${id} requires explicit write-risk activation`).toBe(false);
    }
  });

  it.each([true, false])('preserves the historical inspector choice %s without granting draft editing', async (enabled) => {
    storageState.value = {
      featureToggles: { 'field-option-inspector': enabled },
      featureSettings: { 'field-option-inspector': { selectedTab: 'results' } },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
    };
    const toggles = await getFeatureToggles();
    expect(toggles['field-option-inspector']).toBe(enabled);
    expect(toggles).not.toHaveProperty('saved-search-draft-editor');
    expect(isFeatureEnabled(featureRegistry.find((feature) => feature.id === 'saved-search-draft-editor')!, toggles)).toBe(false);
    expect(await getFeatureSettings()).toMatchObject({ 'field-option-inspector': { selectedTab: 'results' } });
    expect(storageMock.set).not.toHaveBeenCalled();
  });

  it('requires fresh writer consent through the real activation broker with the old inspector enabled', async () => {
    storageState.value = {
      featureToggles: { 'field-option-inspector': true },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
    };
    const service = createFeatureActivationService({
      definitions: featureRegistry.filter((feature) => ['field-option-inspector', 'saved-search-draft-editor'].includes(feature.id)),
      readToggles: getFeatureToggles,
      mutate: (mutation) => featureStorageExecutor.execute(mutation),
    });
    await expect(service.setFeatureEnabled('saved-search-draft-editor', true)).rejects.toMatchObject({ code: 'ACTIVATION_CONSENT_REQUIRED' });
    expect(storageMock.set).not.toHaveBeenCalled();
    const declined = await service.setFeatureEnabled('saved-search-draft-editor', true, { confirmActivation: () => false });
    expect(declined.status).toBe('cancelled');
    expect(storageMock.set).not.toHaveBeenCalled();
    const confirmActivation = vi.fn(() => true);
    const accepted = await service.setFeatureEnabled('saved-search-draft-editor', true, { confirmActivation });
    expect(accepted.status).toBe('applied');
    expect(confirmActivation).toHaveBeenCalledOnce();
    expect(await getFeatureToggles()).toMatchObject({ 'field-option-inspector': true, 'saved-search-draft-editor': true });
  });

  it.each([true, false])('preserves exporter and absorbed-template choice %s without granting native actions', async (enabled) => {
    const native = featureRegistry.find((feature) => feature.id === 'saved-search-native-actions')!;
    const exporter = featureRegistry.find((feature) => feature.id === 'saved-search-exporter')!;
    for (const id of ['saved-search-exporter', 'saved-search-templates']) {
      const migrated = migrateFeatureStorageState({ [id]: enabled }, {});
      expect(isFeatureEnabled(exporter, migrated.toggles)).toBe(enabled);
      expect(migrated.toggles).not.toHaveProperty(native.id);
      expect(isFeatureEnabled(native, migrated.toggles)).toBe(false);
    }
    expect(isFeatureEnabled(native, { [native.id]: true })).toBe(true);
    expect(requiresFeatureActivationConsent(native)).toBe(true);
  });

  it('requires fresh native-action consent without inheriting exporter or draft activation', async () => {
    storageState.value = {
      featureToggles: { 'command-palette': true, 'saved-search-exporter': true, 'saved-search-draft-editor': true },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
    };
    const service = createFeatureActivationService({
      definitions: featureRegistry,
      readToggles: getFeatureToggles,
      mutate: (mutation) => featureStorageExecutor.execute(mutation),
    });
    await expect(service.setFeatureEnabled('saved-search-native-actions', true)).rejects.toMatchObject({ code: 'ACTIVATION_CONSENT_REQUIRED' });
    expect(storageMock.set).not.toHaveBeenCalled();
    const confirmActivation = vi.fn(() => true);
    await service.setFeatureEnabled('saved-search-native-actions', true, { confirmActivation });
    expect(confirmActivation).toHaveBeenCalledOnce();
    expect(await getFeatureToggles()).toMatchObject({ 'saved-search-native-actions': true, 'saved-search-exporter': true, 'saved-search-draft-editor': true });
  });

  it('does not write migration state on a clean installation', async () => {
    await expect(getFeatureToggles()).resolves.toEqual({});
    await expect(getFeatureSettings()).resolves.toEqual({});
    expect(storageMock.set).not.toHaveBeenCalled();
  });

  it('migrates approved owners and settings without overriding canonical choices', () => {
    const migrated = migrateFeatureStorageState(
      {
        'advanced-pdf-editor-enhancements': true,
        'csv-response-viewer': true,
        'coloured-field-groups': true,
        'filing-cabinet-upload': true,
        'fixed-sublist-column': false,
        'fixed-tabs': true,
        'in-search-preview': false,
        'load-n-module': false,
        'record-to-console': true,
        'role-finder': false,
        'account-switcher-grouping': true,
        'account-switcher-collapse': false,
        'saved-search-split-view': true,
        'saved-search-templates': true,
        'script-file-lab': false,
        'script-upload': true,
        'smaller-dropdown-options': true,
        'smaller-navigation-options': true,
        'smaller-sublist-headers': true,
        'workflow-searcher': true,
      },
      {
        'fixed-sublist-headers': { stickyTabs: false },
        'advanced-pdf-editor-enhancements': { livePreview: true, previewWidthPercent: 70 },
        'advanced-pdf-template-documenter': { previewWidthPercent: 55 },
        'smaller-dropdown-options': { 'dropdown-pixel-height': 18 },
        'smaller-navigation-options': { 'navigation-pixel-height': '26' },
        'account-switcher-grouping': { configJson: '{"schemaVersion":1}' },
        'account-switcher-collapse': {
          collapsePolicyJson: '{"schemaVersion":1}',
          defaultCollapseMode: 'favorites-open',
        },
      },
    );

    expect(migrated.toggles).toMatchObject({
      'advanced-pdf-template-documenter': true,
      'advanced-pdf-editor-enhancements': false,
      'console-module-loader': true,
      'csv-import-status-exporter': true,
      'fixed-sublist-headers': true,
      'filing-cabinet-upload': true,
      'in-search-preview': false,
      'role-account-switcher': true,
      'role-finder': false,
      'account-switcher-grouping': false,
      'account-switcher-collapse': false,
      'saved-search-split-view': false,
      'script-file-lab': false,
      'script-upload': false,
      'saved-search-exporter': true,
      'workflow-field-finder': true,
      'workflow-searcher': false,
    });
    expect(migrated.toggles).not.toHaveProperty('file-cabinet-write-lab');
    expect(migrated.settings['in-search-preview']).toMatchObject({ previewMode: 'split' });
    expect(migrated.settings['advanced-pdf-template-documenter']).toMatchObject({
      livePreview: true,
      previewWidthPercent: 55,
    });
    expect(migrated.settings['fixed-sublist-headers']).toMatchObject({
      colorFieldGroups: true,
      compactDropdownOptions: true,
      compactNavigation: true,
      constrainSublistHeight: false,
      dropdownPixelHeight: 18,
      freezeFirstColumn: false,
      navigationPixelHeight: 26,
      nowrapHeaders: true,
      stickyTabs: false,
    });
    expect(migrated.settings['role-account-switcher']).toEqual({
      collapsePolicyJson: '{"schemaVersion":1}',
      configJson: '{"schemaVersion":1}',
      defaultCollapseMode: 'favorites-open',
    });
  });

  it('preserves explicit canonical role switcher choices over legacy values', () => {
    const migrated = migrateFeatureStorageState(
      {
        'role-account-switcher': false,
        'role-finder': true,
        'account-switcher-grouping': true,
      },
      {
        'role-account-switcher': { configJson: 'canonical', defaultCollapseMode: 'all-expanded' },
        'account-switcher-grouping': { configJson: 'legacy' },
        'account-switcher-collapse': { defaultCollapseMode: 'all-collapsed' },
      },
    );

    expect(migrated.toggles['role-account-switcher']).toBe(false);
    expect(migrated.toggles['role-finder']).toBe(false);
    expect(migrated.toggles['account-switcher-grouping']).toBe(false);
    expect(migrated.settings['role-account-switcher']).toMatchObject({
      configJson: 'canonical',
      defaultCollapseMode: 'all-expanded',
    });
  });

  it('persists the migration once and remains idempotent', async () => {
    storageState.value = {
      featureSettings: {},
      featureToggles: { 'script-upload': true },
    };

    await expect(getFeatureToggles()).resolves.toMatchObject({
      'script-file-lab': true,
      'script-upload': false,
    });
    expect(storageState.value[FEATURE_TOGGLE_MIGRATION_VERSION_KEY]).toBe(FEATURE_TOGGLE_MIGRATION_VERSION);
    expect(storageMock.set).toHaveBeenCalledTimes(1);

    await expect(getFeatureToggles()).resolves.toMatchObject({ 'script-file-lab': true });
    expect(storageMock.set).toHaveBeenCalledTimes(1);
  });

  it('requires activation consent only for privileged risk levels', () => {
    const byRisk = new Map(featureRegistry.map((feature) => [feature.riskLevel, feature]));
    for (const riskLevel of ['write', 'destructive', 'session', 'debug'] as const) {
      expect(requiresFeatureActivationConsent(byRisk.get(riskLevel)!)).toBe(true);
    }
    for (const riskLevel of ['read', 'export'] as const) {
      expect(requiresFeatureActivationConsent(byRisk.get(riskLevel)!)).toBe(false);
    }
  });
});

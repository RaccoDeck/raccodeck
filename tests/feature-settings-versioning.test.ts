import { describe, expect, it } from 'vitest';
import type { FeatureSettingDefinition } from '../src/core/feature-contract';
import {
  migrateFeatureSettingsState,
  type FeatureSettingsMigrationDefinition,
} from '../src/platform/runtime/feature-settings-migration';
import { validateModuleSettingsContract } from '../src/platform/contracts';

const settingDefinitions: readonly FeatureSettingDefinition[] = [
  {
    control: 'select',
    defaultValue: 'docked',
    key: 'mode',
    labelKey: 'modeLabel',
    options: [
      { labelKey: 'dockedLabel', value: 'docked' },
      { labelKey: 'splitLabel', value: 'split' },
    ],
  },
  { control: 'text', defaultValue: '', key: 'copied', labelKey: 'copiedLabel' },
  { control: 'toggle', defaultValue: true, key: 'enabled', labelKey: 'enabledLabel' },
  {
    control: 'select',
    defaultValue: 'comfortable',
    key: 'density',
    labelKey: 'densityLabel',
    options: [
      { labelKey: 'comfortableLabel', value: 'comfortable' },
      { labelKey: 'compactLabel', value: 'compact' },
    ],
  },
];

const definition: FeatureSettingsMigrationDefinition = {
  id: 'fixture-module',
  settingDefinitions,
  contract: {
    version: 2,
    migrations: [
      {
        fromVersion: 0,
        toVersion: 1,
        operations: [
          { type: 'rename', from: 'legacyMode', to: 'mode' },
          { type: 'copy', from: 'legacyCopy', to: 'copied' },
          { type: 'set-default', key: 'enabled' },
        ],
      },
      {
        fromVersion: 1,
        toVersion: 2,
        operations: [{ type: 'set-default', key: 'density' }],
      },
    ],
  },
};

describe('versioned feature settings', () => {
  it('derives values and validation from manifest settings while preserving unknown data', () => {
    const result = migrateFeatureSettingsState(
      {
        'fixture-module': {
          legacyCopy: 'memo',
          legacyMode: 'split',
          unknownFutureFlag: true,
        },
        'unrelated-module': { untouched: 42 },
      },
      {},
      [definition],
    );

    expect(result.settings).toEqual({
      'fixture-module': {
        copied: 'memo',
        density: 'comfortable',
        enabled: true,
        legacyCopy: 'memo',
        mode: 'split',
        unknownFutureFlag: true,
      },
      'unrelated-module': { untouched: 42 },
    });
    expect(result.versions).toEqual({ 'fixture-module': 2 });
    expect(result.outcomes).toContainEqual({
      featureId: 'fixture-module',
      fromVersion: 0,
      status: 'migrated',
      toVersion: 2,
    });
  });

  it('never overwrites destinations and only removes a renamed source after a safe copy', () => {
    const result = migrateFeatureSettingsState(
      {
        'fixture-module': {
          copied: 'current copy',
          legacyCopy: 'legacy copy',
          legacyMode: 'split',
          mode: 'docked',
        },
      },
      {},
      [definition],
    );

    expect(result.settings['fixture-module']).toMatchObject({
      copied: 'current copy',
      legacyCopy: 'legacy copy',
      legacyMode: 'split',
      mode: 'docked',
    });
  });

  it('is idempotent once the stored version reaches the contract', () => {
    const first = migrateFeatureSettingsState(
      { 'fixture-module': { legacyMode: 'split' } },
      {},
      [definition],
    );
    const second = migrateFeatureSettingsState(
      first.settings,
      first.versions,
      [definition],
    );

    expect(second.changed).toBe(false);
    expect(second.settings).toEqual(first.settings);
    expect(second.versions).toEqual(first.versions);
    expect(second.outcomes).toContainEqual({
      featureId: 'fixture-module',
      fromVersion: 2,
      status: 'current',
      toVersion: 2,
    });
  });

  it.each([
    ['future-version', 3],
    ['invalid-version', 'corrupt'],
    ['invalid-version', -1],
    ['invalid-version', 0.5],
  ] as const)('leaves %s markers and their settings untouched', (status, storedVersion) => {
    const settings = { 'fixture-module': { legacyMode: 'split', preserved: true } };
    const result = migrateFeatureSettingsState(
      settings,
      { 'fixture-module': storedVersion },
      [definition],
    );

    expect(result.changed).toBe(false);
    expect(result.settings).toEqual(settings);
    expect(result.versions).toEqual({ 'fixture-module': storedVersion });
    expect(result.outcomes[0]).toMatchObject({ featureId: 'fixture-module', status });
  });

  it('keeps a gapped module atomic while migrating an unrelated valid module', () => {
    const gapped: FeatureSettingsMigrationDefinition = {
      ...definition,
      id: 'gapped-module',
      contract: {
        version: 2,
        migrations: [{
          fromVersion: 0,
          toVersion: 1,
          operations: [{ type: 'set-default', key: 'enabled' }],
        }],
      },
    };
    const valid: FeatureSettingsMigrationDefinition = {
      id: 'valid-module',
      settingDefinitions: [settingDefinitions[2]],
      contract: {
        version: 1,
        migrations: [{
          fromVersion: 0,
          toVersion: 1,
          operations: [{ type: 'set-default', key: 'enabled' }],
        }],
      },
    };
    const result = migrateFeatureSettingsState(
      {
        'gapped-module': { legacyMode: 'split' },
        'valid-module': { unknown: 'keep' },
      },
      {},
      [gapped, valid],
    );

    expect(result.settings['gapped-module']).toEqual({ legacyMode: 'split' });
    expect(result.versions).not.toHaveProperty('gapped-module');
    expect(result.outcomes).toContainEqual(expect.objectContaining({
      featureId: 'gapped-module',
      status: 'missing-migration',
    }));
    expect(result.settings['valid-module']).toEqual({ enabled: true, unknown: 'keep' });
    expect(result.versions['valid-module']).toBe(1);
  });

  it('reports contract mistakes without throwing across module boundaries', () => {
    const invalid: FeatureSettingsMigrationDefinition = {
      id: 'invalid-module',
      settingDefinitions,
      contract: {
        version: 1,
        migrations: [{
          fromVersion: 0,
          toVersion: 1,
          operations: [{ type: 'set-default', key: 'missingField' }],
        }],
      },
    };
    const errors = validateModuleSettingsContract(
      invalid.settingDefinitions,
      invalid.contract,
    );
    const result = migrateFeatureSettingsState(
      { 'invalid-module': { preserve: true } },
      {},
      [invalid],
    );

    expect(errors).toContain('set-default targets unknown manifest setting "missingField".');
    expect(result.changed).toBe(false);
    expect(result.settings['invalid-module']).toEqual({ preserve: true });
    expect(result.outcomes[0]).toMatchObject({ status: 'invalid-contract' });
  });
});

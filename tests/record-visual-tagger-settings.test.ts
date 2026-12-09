import { describe, expect, it } from 'vitest';
import taggerDefinition from '../src/modules/record-visual-tagger/module.definition';
import {
  migrateFeatureSettingsState,
  type FeatureSettingsMigrationDefinition,
} from '../src/platform/runtime/feature-settings-migration';

const migration: FeatureSettingsMigrationDefinition = {
  id: taggerDefinition.manifest.id,
  settingDefinitions: taggerDefinition.manifest.settings ?? [],
  contract: taggerDefinition.settings!,
};
const FEATURE_ID = 'record-visual-tagger';

describe('record visual tagger settings migration pilot', () => {
  it('defines an adjacent v0 to v1 migration without claiming a qualified stable feature', () => {
    expect(taggerDefinition.settings).toEqual({
      version: 1,
      migrations: [{
        fromVersion: 0,
        toVersion: 1,
        operations: [{ type: 'set-default', key: 'enableBuiltinRules' }],
      }],
    });
    expect(taggerDefinition.status).toBe('experimental');
    expect(taggerDefinition.manifest).toMatchObject({ version: '1.1.0', experimental: true, recommended: false });
  });

  it('adds only the missing default while preserving unknown fields, unrelated modules and the input state', () => {
    const settings = {
      [FEATURE_ID]: { futureFlag: 'keep' },
      'unrelated-module': { enabled: false, memo: 'keep too' },
    };
    const versions = { 'unrelated-module': 7 };

    const result = migrateFeatureSettingsState(settings, versions, [migration]);

    expect(result.settings).toEqual({
      ...settings,
      [FEATURE_ID]: { futureFlag: 'keep', enableBuiltinRules: true },
    });
    expect(result.versions).toEqual({ ...versions, [FEATURE_ID]: 1 });
    expect(settings[FEATURE_ID]).toEqual({ futureFlag: 'keep' });
    expect(versions).toEqual({ 'unrelated-module': 7 });
    expect(result.outcomes).toEqual([{ featureId: FEATURE_ID, fromVersion: 0, toVersion: 1, status: 'migrated' }]);
  });

  it('preserves an explicit false value and is idempotent on the second run', () => {
    const settings = { [FEATURE_ID]: { enableBuiltinRules: false, futureField: 42 } };
    const first = migrateFeatureSettingsState(settings, {}, [migration]);
    const second = migrateFeatureSettingsState(first.settings, first.versions, [migration]);

    expect(first.settings).toEqual(settings);
    expect(first.versions).toEqual({ [FEATURE_ID]: 1 });
    expect(second.settings).toEqual(first.settings);
    expect(second.versions).toEqual(first.versions);
    expect(second.changed).toBe(false);
    expect(second.outcomes).toEqual([{ featureId: FEATURE_ID, fromVersion: 1, toVersion: 1, status: 'current' }]);
  });

  it.each([
    { version: 2, expectedStatus: 'future-version' },
    { version: 'corrupt', expectedStatus: 'invalid-version' },
    { version: -1, expectedStatus: 'invalid-version' },
    { version: 0.5, expectedStatus: 'invalid-version' },
  ])('preserves a $expectedStatus marker ($version) and its original values', ({ version, expectedStatus }) => {
    const settings = {
      [FEATURE_ID]: { enableBuiltinRules: false, unknownFutureValue: 'retain' },
      'unrelated-module': { untouched: true },
    };
    const versions = { [FEATURE_ID]: version, 'unrelated-module': 3 };

    const result = migrateFeatureSettingsState(settings, versions, [migration]);

    expect(result.changed).toBe(false);
    expect(result.settings).toEqual(settings);
    expect(result.versions).toEqual(versions);
    expect(result.outcomes[0]).toMatchObject({ featureId: FEATURE_ID, status: expectedStatus });
  });
});

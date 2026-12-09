import { describe, expect, it } from 'vitest';
import definition from '../src/modules/field-id-overlay/module.definition';
import {
  migrateFeatureSettingsState,
  type FeatureSettingsMigrationDefinition,
} from '../src/platform/runtime/feature-settings-migration';

const FEATURE_ID = 'field-id-overlay';
const migration: FeatureSettingsMigrationDefinition = {
  id: definition.manifest.id,
  settingDefinitions: definition.manifest.settings ?? [],
  contract: definition.settings!,
};

describe('field ID overlay settings migration', () => {
  it('versions visibility and copyFormat without enabling an experimental feature or claiming Safari support', () => {
    expect(definition.settings).toEqual({
      version: 2,
      migrations: [
        {
          fromVersion: 0,
          toVersion: 1,
          operations: [{ type: 'set-default', key: 'visibility' }],
        },
        {
          fromVersion: 1,
          toVersion: 2,
          operations: [{ type: 'set-default', key: 'copyFormat' }],
        },
      ],
    });
    expect(definition.status).toBe('experimental');
    expect(definition.manifest).toMatchObject({
      experimental: true,
      recommended: false,
      defaultEnabled: false,
      uiIsolation: 'shadow',
      browserSupport: { safari: false },
    });
    expect(definition.manifest.settings?.find(({ key }) => key === 'visibility')).toMatchObject({
      control: 'select',
      defaultValue: 'show_all',
      options: [{ value: 'show_all' }, { value: 'shift_click_only' }, { value: 'hide' }],
    });
    expect(definition.manifest.settings?.find(({ key }) => key === 'copyFormat')).toMatchObject({
      control: 'select',
      defaultValue: 'field_id',
      options: [{ value: 'field_id' }, { value: 'suitescript_get' }, { value: 'suitescript_set' }],
    });
  });

  it('adds missing visibility and copyFormat defaults and preserves disabled state and unrelated values', () => {
    const settings = {
      [FEATURE_ID]: { enabled: false, futureSetting: 'preserve' },
      'record-visual-tagger': { enableBuiltinRules: false },
    };
    const versions = { 'record-visual-tagger': 1 };

    const result = migrateFeatureSettingsState(settings, versions, [migration]);

    expect(result.settings).toEqual({
      ...settings,
      [FEATURE_ID]: { ...settings[FEATURE_ID], visibility: 'show_all', copyFormat: 'field_id' },
    });
    expect(result.versions).toEqual({ ...versions, [FEATURE_ID]: 2 });
    expect(settings[FEATURE_ID]).toEqual({ enabled: false, futureSetting: 'preserve' });
    expect(versions).toEqual({ 'record-visual-tagger': 1 });
    expect(result.outcomes).toEqual([{ featureId: FEATURE_ID, fromVersion: 0, toVersion: 2, status: 'migrated' }]);
  });

  it('migrates from version 1 to 2 by adding copyFormat default', () => {
    const settings = {
      [FEATURE_ID]: { visibility: 'shift_click_only', enabled: true },
    };
    const versions = { [FEATURE_ID]: 1 };

    const result = migrateFeatureSettingsState(settings, versions, [migration]);

    expect(result.settings).toEqual({
      [FEATURE_ID]: { visibility: 'shift_click_only', copyFormat: 'field_id', enabled: true },
    });
    expect(result.versions).toEqual({ [FEATURE_ID]: 2 });
    expect(result.outcomes).toEqual([{ featureId: FEATURE_ID, fromVersion: 1, toVersion: 2, status: 'migrated' }]);
  });

  it.each(['show_all', 'shift_click_only', 'hide'])('preserves existing %s visibility and is idempotent', (visibility) => {
    const settings = {
      [FEATURE_ID]: { visibility, copyFormat: 'field_id', enabled: false, futureSetting: 42 },
      'other-module': { enabled: false, value: 'keep' },
    };
    const versions = { [FEATURE_ID]: 2, 'other-module': 7 };

    const first = migrateFeatureSettingsState(settings, versions, [migration]);
    const second = migrateFeatureSettingsState(first.settings, first.versions, [migration]);

    expect(first.settings).toEqual(settings);
    expect(first.versions).toEqual(versions);
    expect(second.settings).toEqual(first.settings);
    expect(second.versions).toEqual(first.versions);
    expect(second.changed).toBe(false);
    expect(second.outcomes).toEqual([{ featureId: FEATURE_ID, fromVersion: 2, toVersion: 2, status: 'current' }]);
  });

  it.each([
    { version: 3, status: 'future-version' },
    { version: 'corrupt', status: 'invalid-version' },
    { version: -1, status: 'invalid-version' },
    { version: 0.5, status: 'invalid-version' },
  ])('preserves a $status marker and all settings ($version)', ({ version, status }) => {
    const settings = { [FEATURE_ID]: { visibility: 'hide', enabled: false, futureSetting: 'keep' } };
    const versions = { [FEATURE_ID]: version, 'other-module': 4 };

    const result = migrateFeatureSettingsState(settings, versions, [migration]);

    expect(result.settings).toEqual(settings);
    expect(result.versions).toEqual(versions);
    expect(result.changed).toBe(false);
    expect(result.outcomes[0]).toMatchObject({ featureId: FEATURE_ID, status });
  });

  it('does not initialize an absent feature implicitly', () => {
    const result = migrateFeatureSettingsState({}, {}, [migration]);

    expect(result.settings).toEqual({});
    expect(result.versions).toEqual({});
    expect(result.changed).toBe(false);
    expect(result.outcomes).toEqual([{ featureId: FEATURE_ID, status: 'not-present' }]);
  });
});

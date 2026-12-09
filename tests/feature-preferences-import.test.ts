import { describe, expect, it } from 'vitest';
import { buildExportConfig, parseImportConfig, validateImportConfig } from '../src/core/feature-presets';
import {
  preparePreferencesImport, planPreferencesImport, planPreferencesImportRestore,
  samePreferencesImportRaw, validatePreferencesImportRaw,
} from '../src/core/storage/feature-preferences-import';
import { migrateFeatureSettingsState, type FeatureSettingsMigrationDefinition } from '../src/platform/runtime/feature-settings-migration';
import { isModuleSettingValueCompatible } from '../src/platform/contracts/module-settings';

const definition: FeatureSettingsMigrationDefinition = {
  id: 'owner',
  settingDefinitions: [
    { key: 'mode', control: 'select', labelKey: 'mode', options: [{ value: 'compact', labelKey: 'compact' }, { value: 'wide', labelKey: 'wide' }] },
    { key: 'count', control: 'number', labelKey: 'count', min: 1, max: 10, defaultValue: 3 },
    { key: 'enabled', control: 'toggle', labelKey: 'enabled', defaultValue: true },
    { key: 'copy', control: 'text', labelKey: 'copy' },
  ],
  contract: { version: 1, migrations: [{ fromVersion: 0, toVersion: 1, operations: [
    { type: 'rename', from: 'oldMode', to: 'mode' }, { type: 'copy', from: 'legacyCopy', to: 'copy' },
    { type: 'set-default', key: 'enabled' }, { type: 'set-default', key: 'count' },
  ] }] },
};
const known = new Set(['owner', 'dependency']);
const prepare = (input: unknown) => preparePreferencesImport(parseImportConfig(input), known, [definition]);

describe('strict preference import preparation and selective restoration', () => {
  it('preserves format0.1.0 and explicitfalse; accepts documented versionless legacy only with strict shape', () => {
    const exported = buildExportConfig({ owner: false }, { owner: { enabled: false } });
    expect(parseImportConfig(exported)).toEqual(exported);
    expect(parseImportConfig({ toggles: { owner: false } })).toMatchObject({ version: '0.1.0', toggles: { owner: false } });
    for (const bad of [[], { toggles: [] }, { toggles: { owner: 1 } }, { toggles: {}, version: '0.2.0' },
      { toggles: {}, version: null }, { toggles: {}, settings: [] }, { toggles: {}, settings: { owner: { enabled: null } } },
      JSON.parse('{"toggles":{"__proto__":true}}'), { toggles: {}, extra: true }]) expect(validateImportConfig(bad)).toBeNull();
    expect(() => parseImportConfig({ toggles: { owner: true }, exportDate: 1 })).toThrow();
  });
  it('keeps foreign imported owners inert and reports safe unknown setting keys', () => {
    const prepared = prepare({ toggles: { owner: false, foreign: true }, settings: { foreign: { enabled: true }, owner: { futureFlag: false } } });
    expect(prepared.toggleUpdates).toEqual({ owner: false });
    expect(prepared.settings.foreign).toBeUndefined();
    expect(prepared.settings.owner).toBeUndefined();
    expect(prepared.versions.owner).toBeUndefined();
    expect(prepared.warnings).toContainEqual({ code: 'unknown-owner', featureId: 'foreign' });
    expect(prepared.warnings).toContainEqual({ code: 'unknown-setting', featureId: 'owner', settingKey: 'futureFlag' });
    const plan = planPreferencesImport({ featureToggles: { foreign: false }, featureSettingsVersions: { foreign: 'future' } }, prepared);
    expect(plan.next.featureToggles).toEqual({ foreign: false, owner: false });
    expect(plan.next.featureSettingsVersions?.foreign).toBe('future');
    const retained = planPreferencesImport({ featureSettings: { owner: { futureFlag: true } } }, prepared);
    expect(retained.next.featureSettings?.owner.futureFlag).toBe(true);
  });
  it('propagates only successful explicit copies/renames and never marks inferred defaults', () => {
    const prepared = prepare({ toggles: {}, settings: { owner: { oldMode: 'compact', legacyCopy: 'memo' } } });
    expect(prepared.explicitKeys.owner).toEqual(['mode', 'copy']);
    expect(prepared.explicitKeys.owner).not.toContain('oldMode');
    expect(prepared.explicitKeys.owner).not.toContain('enabled');
    expect(prepared.settingSources.owner).toMatchObject({ mode: 'migrated', copy: 'migrated', enabled: 'default' });
    expect(prepared.settings.owner.legacyCopy).toBeUndefined();
    const failedCopy = prepare({ toggles: {}, settings: { owner: { legacyCopy: 4 } } });
    expect(failedCopy.settings.owner).toBeUndefined();
    expect(failedCopy.explicitKeys.owner).toEqual([]);
    const occupied = prepare({ toggles: {}, settings: { owner: { oldMode: 'compact', mode: 'wide' } } });
    expect(occupied.settings.owner.oldMode).toBeUndefined();
    expect(occupied.settingSources.owner.mode).toBe('imported');
  });
  it('merges imported assignments over latest while inferred defaults preserve current choices and empty settings do nothing', () => {
    const current = { featureToggles: { owner: false }, featureSettings: { owner: { mode: 'wide', count: 9, enabled: false, retained: 'yes' } }, featureSettingsVersions: { owner: 1, foreign: 999 } };
    const prepared = prepare({ toggles: {}, settings: { owner: { oldMode: 'compact' } } });
    const plan = planPreferencesImport(current, prepared);
    expect(plan.next.featureSettings?.owner).toEqual({ mode: 'compact', count: 9, enabled: false, retained: 'yes' });
    expect(plan.next.featureSettingsVersions).toEqual({ owner: 1, foreign: 999 });
    expect(plan.settingSources).toEqual({ owner: { mode: 'migrated' } });
    expect(current.featureSettings.owner.mode).toBe('wide');
    expect(planPreferencesImport(current, prepare({ toggles: {}, settings: {} })).next).toEqual(current);
    expect(planPreferencesImport(current, prepare({ toggles: {}, settings: { owner: {} } })).next).toEqual(current);
  });
  it('enforces imported known bounds/types including current versions without changing default stored compatibility', () => {
    expect(() => prepare({ toggles: {}, settings: { owner: { count: 0 } } })).toThrow();
    expect(() => prepare({ toggles: {}, settings: { owner: { mode: 'invalid' } } })).toThrow();
    expect(() => prepare({ toggles: {}, settings: { owner: { enabled: 'false' } } })).toThrow();
    expect(isModuleSettingValueCompatible(definition.settingDefinitions[1], 20)).toBe(true);
    const legacy = migrateFeatureSettingsState({ owner: { count: 20 } }, { owner: 1 }, [definition]);
    expect(legacy.outcomes[0].status).toBe('current');
    const strict = migrateFeatureSettingsState({ owner: { count: 20 } }, { owner: 1 }, [definition], { validateKnownValues: true });
    expect(strict.outcomes[0].status).toBe('invalid-value');
    expect(strict.settings.owner.count).toBe(20);
    const prepared = prepare({ toggles: {}, settings: { owner: { count: 5 } } });
    expect(() => planPreferencesImport({ featureSettingsVersions: { owner: 2 } }, prepared)).toThrow();
  });
  it('rejects a migration gap rather than partially importing an affected owner', () => {
    const gapped = { ...definition, contract: { version: 2, migrations: definition.contract.migrations } };
    expect(() => preparePreferencesImport(parseImportConfig({ toggles: {}, settings: { owner: { count: 4 } } }), known, [gapped])).toThrow();
  });
  it('restores all affected absence exactly and retains unrelated sibling choices, settings and versions', () => {
    const prepared = prepare({ toggles: { owner: false }, settings: { owner: { count: 5 } } });
    const plan = planPreferencesImport({}, prepared, { ...prepared.toggleUpdates, dependency: true });
    expect(plan.next.featureToggleMigrationVersion).toBe(2);
    expect(planPreferencesImportRestore(plan.next, plan.slots).next).toEqual({});
    const latest = structuredClone(plan.next);
    latest.featureToggles!.later = true;
    latest.featureSettings!.owner.later = 'new';
    latest.featureSettingsVersions!.foreign = 'retain';
    const restored = planPreferencesImportRestore(latest, plan.slots);
    expect(restored.next).toEqual({ featureToggles: { later: true }, featureSettings: { owner: { later: 'new' } }, featureSettingsVersions: { owner: 1, foreign: 'retain' }, featureToggleMigrationVersion: 2 });
    expect(restored.settingSources.owner.count).toBe('restore');
    const conflict = structuredClone(plan.next); conflict.featureSettings!.owner.count = 6;
    expect(() => planPreferencesImportRestore(conflict, plan.slots)).toThrow('changed');
    expect(conflict.featureSettings!.owner.count).toBe(6);
  });
  it('distinguishes absent/empty maps and false while validating complete snapshots and retaining empty original containers', () => {
    expect(samePreferencesImportRaw({}, { featureToggles: {} })).toBe(false);
    expect(samePreferencesImportRaw({}, { featureToggles: { owner: false } })).toBe(false);
    expect(() => validatePreferencesImportRaw({ featureToggles: [] })).toThrow();
    expect(() => validatePreferencesImportRaw({ featureSettingsVersions: { foreign: undefined } })).toThrow();
    const before = { featureSettings: { owner: {} }, featureSettingsVersions: {} };
    const plan = planPreferencesImport(before, prepare({ toggles: {}, settings: { owner: { count: 4 } } }));
    expect(planPreferencesImportRestore(plan.next, plan.slots).next).toEqual(before);
  });
});

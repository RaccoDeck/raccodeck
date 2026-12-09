import { describe, expect, it } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import {
  ROLE_PRESETS,
  buildExportConfig,
  validateImportConfig,
} from '../src/core/feature-presets';

describe('feature-presets', () => {
  it('declares 5 standard role presets with valid registered feature IDs', () => {
    expect(ROLE_PRESETS.length).toBe(5);

    const validFeatureIds = new Set(featureRegistry.map((f) => f.id));

    for (const preset of ROLE_PRESETS) {
      expect(preset.id).toBeTruthy();
      expect(preset.nameKey).toBeTruthy();
      expect(preset.descriptionKey).toBeTruthy();
      expect(preset.recommendedFeatureIds.length).toBeGreaterThan(0);

      // Verify all recommended feature IDs exist in the registry
      for (const featureId of preset.recommendedFeatureIds) {
        expect(validFeatureIds.has(featureId), `${preset.id} references invalid feature: ${featureId}`).toBe(true);
      }
    }
  });

  it('builds export configuration payload with timestamp and version', () => {
    const toggles = { 'suiteql-scratchpad-readonly': true, 'field-id-overlay': false };
    const settings = { 'fixed-sublist-columns': { maxSublistHeightVh: 80 } };

    const exported = buildExportConfig(toggles, settings, '0.1.0');
    expect(exported.version).toBe('0.1.0');
    expect(exported.toggles).toEqual(toggles);
    expect(exported.settings).toEqual(settings);
    expect(typeof exported.exportDate).toBe('string');
  });

  it('validates import configuration without silently dropping malformed toggles', () => {
    expect(validateImportConfig(null)).toBeNull();
    expect(validateImportConfig('invalid-string')).toBeNull();
    expect(validateImportConfig({ toggles: 'not-an-object' })).toBeNull();

    const validPayload = {
      exportDate: '2026-08-15T20:00:00.000Z',
      settings: { 'fixed-sublist-columns': { freezeHeader: true } },
      toggles: {
        'suiteql-scratchpad-readonly': true,
        'field-id-overlay': false,
      },
      version: '0.1.0',
    };

    const validated = validateImportConfig(validPayload);
    expect(validated).toBeTruthy();
    expect(validated?.toggles['suiteql-scratchpad-readonly']).toBe(true);
    expect(validated?.toggles['field-id-overlay']).toBe(false);
    expect(validateImportConfig({ ...validPayload, toggles: { ...validPayload.toggles, malformed: 'string-not-bool' } })).toBeNull();
    expect(validated?.version).toBe('0.1.0');
  });
});

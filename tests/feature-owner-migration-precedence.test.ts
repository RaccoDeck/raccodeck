import { describe, expect, it } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import {
  FEATURE_TOGGLE_OWNER_MIGRATIONS,
  isFeatureEnabled,
  migrateFeatureStorageState,
} from '../src/core/storage/feature-toggles';

describe('feature owner migration precedence matrix', () => {
  for (const migration of FEATURE_TOGGLE_OWNER_MIGRATIONS) {
    describe(`${migration.canonicalId} <= ${migration.legacyIds.join(', ')}`, () => {
      const owner = featureRegistry.find((feature) => feature.id === migration.canonicalId);

      it('keeps absence at the registered default without inventing a stored toggle', () => {
        expect(owner, `${migration.canonicalId} must be registered`).toBeDefined();
        const migrated = migrateFeatureStorageState({});

        expect(migrated.toggles[migration.canonicalId]).toBeUndefined();
        expect(isFeatureEnabled(owner!, migrated.toggles)).toBe(owner!.defaultEnabled);
      });

      it.each([true, false])('gives an explicit canonical %s absolute precedence', (canonicalValue) => {
        const toggles = Object.fromEntries([
          [migration.canonicalId, canonicalValue],
          ...migration.legacyIds.map((legacyId) => [legacyId, !canonicalValue]),
        ]);
        const migrated = migrateFeatureStorageState(toggles);

        expect(migrated.toggles[migration.canonicalId]).toBe(canonicalValue);
        for (const legacyId of migration.legacyIds) {
          expect(migrated.toggles[legacyId], legacyId).toBe(false);
        }
      });

      for (const legacyId of migration.legacyIds) {
        it.each([true, false])(`migrates explicit ${legacyId}=%s when canonical is absent`, (legacyValue) => {
          const migrated = migrateFeatureStorageState({ [legacyId]: legacyValue });

          expect(migrated.toggles[migration.canonicalId]).toBe(legacyValue);
          expect(migrated.toggles[legacyId]).toBe(false);
        });
      }

      it('ORs mixed explicit legacy values and retires every supplied legacy toggle', () => {
        const toggles = Object.fromEntries(
          migration.legacyIds.map((legacyId, index) => [legacyId, index === 0]),
        );
        const migrated = migrateFeatureStorageState(toggles);

        expect(migrated.toggles[migration.canonicalId]).toBe(true);
        for (const legacyId of migration.legacyIds) {
          expect(migrated.toggles[legacyId], legacyId).toBe(false);
        }
      });
    });
  }
});
